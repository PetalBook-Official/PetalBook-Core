package copies

import (
	"cmp"
	"context"
	"errors"
	"slices"
	"strings"
	"time"

	"petalbook.app/core/engine/filestore"
)

// Unsent is what a copy without Git has to say of what was written in it.
type Unsent struct {
	Items []Item `json:"items"`
	// Conflicts are those of the last sent change that had any, since the start.
	Conflicts []Conflict `json:"conflicts"`
	// Aside is how many texts are kept beside the copy, and in the export, that the
	// person was not told of yet: the server was put back to an older state, and
	// does not have them, or the space had no place for them (ShowedAside).
	Aside int `json:"aside,omitempty"`
	// Seen is a mark of all this, and of the drafts and what is kept beside the
	// copy, for who has it deleted after they were shown it (Agree). "" when nothing
	// would be lost with the copy; it may be there without Items, as for the last copy
	// of a space.
	Seen string `json:"seen,omitempty"`
	// Gone is ReasonGone where the server does not have the space any more, so that all
	// of the copy would be lost with it, and ReasonUnshared where the person has no
	// access to it any more. Beside is how many texts and files are kept beside the
	// copy, also those the person was told of.
	Gone   string `json:"gone,omitempty"`
	Beside int    `json:"beside,omitempty"`
}

// Item is one page, or another file, that has something here the server does not
// have. A page is one Item whatever was done to it, also with a draft.
type Item struct {
	Page string `json:"page,omitempty"` // the id, "" for what is no page
	// Path is where it is, or was at the server when it is deleted. It is "" when that is not
	// known: of a draft, and where Kind is ItemUnreadable or ItemNewer.
	Path string `json:"path,omitempty"`
	// From is where the server has it, for ItemMoved.
	From string `json:"from,omitempty"`
	Kind string `json:"kind"`
	// Held is why the server does not take it, one of the Held reasons, and Limit
	// the size it is over for HeldTooLarge. "" when it goes with the next change.
	Held string `json:"held,omitempty"`
	// Allowed are, for HeldType, the types the server said the space takes.
	Allowed []string `json:"allowed,omitempty"`
	Limit   int64    `json:"limit,omitempty"`
	blob    string   // the content here
}

// The kinds of an Item.
const (
	ItemNew     = "new"
	ItemChanged = "changed"
	// ItemMoved: it is at another place, and its text may have changed as well.
	ItemMoved   = "moved"
	ItemDeleted = "deleted"
	// ItemDraft: only a draft of it is here, which is in no file yet.
	ItemDraft = "draft"
	// ItemUnreadable: what is not sent of it was damaged on the disk. It stays.
	ItemUnreadable = "unreadable"
	// ItemNewer: a later version of the app wrote what is not sent of it. It is whole,
	// and an update shows and sends it. No sign-out deletes it (newerIn).
	ItemNewer = "newer"
)

// Conflict is what the server could not combine of a change, as its answer to an
// apply says it (docs/api.md). A kind that is not known is passed over by who
// shows them.
type Conflict struct {
	Kind string `json:"kind"`
	Page string `json:"page,omitempty"`
	Path string `json:"path,omitempty"`
	// CopyPage and CopyPath are the page that has the device's version.
	CopyPage string `json:"copyPage,omitempty"`
	CopyPath string `json:"copyPath,omitempty"`
}

// Unsent says what of a copy is not at the server, page by page, and what of the
// sent could not be combined. It opens the space if it is not open, and reads no
// file of it. One that cannot be opened is looked at on the disk, as it is before it
// is deleted (seen): so a person can be shown whatever they will be asked for. A copy with Git is no such copy here (ErrNoCopy).
func (s *Service) Unsent(ctx context.Context, id string) (Unsent, error) {
	r, ok := s.row(id)
	if !ok || r.State == stateMaking || s.opt.Stores == nil {
		return Unsent{}, ErrNoCopy
	}
	var st receiver
	sp, release, err := s.opt.Manager.AcquireQuiet(ctx, id)
	if err == nil {
		defer release()
		st, ok = sp.Taker().(receiver)
	} else if ctx.Err() != nil {
		return Unsent{}, err
	} else {
		s.log.Warn("a space that does not open is looked at for what is not sent", "space", id, "error", err)
		look, done := s.store(id)
		defer done()
		st, ok = look.(receiver)
	}
	if !ok {
		return Unsent{}, errNoReceiver
	}
	out := Unsent{Conflicts: []Conflict{}}
	beside, err := s.besideMark(ctx, r)
	if err != nil {
		return Unsent{}, err
	}
	if out.Items, err = s.items(ctx, r, st); err != nil {
		return Unsent{}, err
	}
	kept, err := s.keptFiles(id)
	if err != nil {
		return Unsent{}, err
	}
	out.Beside = len(kept)
	switch {
	case r.Gone.last():
		out.Gone = ReasonGone
	case r.Gone.held():
		out.Gone = ReasonUnshared
	}
	if len(out.Items) > 0 || r.Gone.last() || out.Beside > 0 || s.onlyHere(ctx, r) != "" {
		out.Seen = markOf(beside, out.Items)
	}
	s.Readable(ctx, id)
	for i := range out.Items {
		out.Items[i].blob = ""
	}
	if err := s.lookAside(ctx, id, nil, false); err != nil {
		s.log.Warn("what is kept beside a copy could not be counted", "space", id, "error", err)
	}
	s.mu.Lock()
	if c := s.copies[id]; c != nil {
		out.Aside = c.Aside.New
		out.Conflicts = append(out.Conflicts, c.conflictPages...)
		r = c.row
	}
	s.mu.Unlock()
	if len(out.Items) != r.Unsent {
		s.Recount(id)
	}
	return out, nil
}

// Recount has the number of what is not sent (Status.Unsent) counted anew, beside:
// something was written in the copy, or a draft of it. It opens no space, but after a count that failed. Many calls at a time are one
// count, and only another number is written down. Paused, it waits for Resume.
func (s *Service) Recount(id string) {
	if s.opt.Stores == nil || !s.opt.Writes {
		return
	}
	s.mu.Lock()
	c := s.copies[id]
	start := c != nil && c.State != stateMaking && !c.counting
	if c != nil {
		c.uncounted = true
		c.counting = c.counting || start
	}
	s.mu.Unlock()
	if start {
		s.spawn(func() { s.recount(id, c) })
	}
}

func (s *Service) recount(id string, c *copyState) {
	for {
		ctx, done, err := s.begin(s.stop)
		s.mu.Lock()
		if err != nil || !c.uncounted {
			c.counting = false
			s.mu.Unlock()
			if err == nil {
				done()
			}
			return
		}
		c.uncounted = false
		s.mu.Unlock()
		err = func() error {
			sp, release, ok := s.opt.Manager.AcquireOpen(id)
			if !ok {
				s.mu.Lock()
				failed := c.countFails > 0
				s.mu.Unlock()
				if !failed {
					return nil // it is counted as it is opened (Attach)
				}
				// Nobody may open it for a long time, and its number is a wrong one.
				var err error
				if sp, release, err = s.opt.Manager.AcquireQuiet(ctx, id); err != nil {
					return err
				}
			}
			defer release()
			st, ok := sp.Taker().(receiver)
			if !ok {
				return errNoReceiver
			}
			return s.count(ctx, id, st, func(*row) {})
		}()
		done()
		if err != nil {
			s.log.Info("what is not sent of a copy could not be counted", "space", id, "error", err)
			s.mu.Lock()
			c.counting = false
			c.uncounted = c.uncounted || errors.Is(context.Cause(ctx), ErrPaused)
			s.mu.Unlock()
			if !errors.Is(err, ErrNoCopy) && !errors.Is(err, errNoReceiver) {
				s.countLater(id, c)
			}
			return
		}
		s.mu.Lock()
		c.countFails = 0
		s.mu.Unlock()
	}
}

// The first wait after a count that failed, and the longest.
const countFirst, countLongest = time.Second, time.Minute

// countLater has a copy counted again after a count that failed, also when nothing
// is written in it any more: the number is not the true one until then. A write
// does not wait for that. Paused, it is Resume that has it counted.
func (s *Service) countLater(id string, c *copyState) {
	s.mu.Lock()
	c.uncounted = true
	if c.countAgain {
		s.mu.Unlock()
		return
	}
	c.countAgain = true
	wait := min(countFirst<<min(c.countFails, 10), countLongest)
	c.countFails++
	s.mu.Unlock()
	s.spawn(func() {
		select {
		case <-s.stop.Done():
			return
		case <-time.After(wait):
		}
		s.mu.Lock()
		c.countAgain = false
		due := c.uncounted && s.copies[id] == c
		s.mu.Unlock()
		if due {
			s.Recount(id)
		}
	})
}

// count notes how much of a copy is not sent, and what of that is held, with what
// else f changes.
func (s *Service) count(ctx context.Context, id string, st receiver, f func(*row)) error {
	s.countMu.Lock() // or an older count could be noted after a newer
	defer s.countMu.Unlock()
	r, ok := s.row(id)
	if !ok {
		return ErrNoCopy
	}
	items, err := s.items(ctx, r, st)
	if err != nil {
		return err
	}
	var held []Held
	for _, it := range items {
		if it.Held != "" {
			held = append(held, Held{Path: it.Path, Reason: it.Held, Blob: it.blob, Limit: it.Limit})
		}
	}
	return s.update(ctx, id, func(r *row) {
		r.Unsent, r.Held = len(items), held
		f(r)
	}, nil)
}

// items are the Items of a copy that st keeps: what the store has in memory, and
// one question for the drafts.
func (s *Service) items(ctx context.Context, r row, st receiver) ([]Item, error) {
	files, err := st.UnsentFiles(ctx)
	if err != nil {
		return nil, err
	}
	drafts, err := s.draftsOf(ctx, r.ID)
	if err != nil {
		return nil, err
	}
	held := map[heldKey]Held{} // what was written since goes again
	for _, h := range r.Held {
		held[heldKey{h.Path, h.Blob}] = h
	}
	out := make([]Item, 0, len(files)+len(drafts))
	for _, f := range files {
		it := itemOf(f)
		if h, ok := held[heldKey{it.Path, it.blob}]; ok && it.Path != "" {
			it.Held, it.Limit = h.Reason, h.Limit
			if h.Reason == HeldType {
				it.Allowed = slices.Clone(r.Types)
			}
		} else {
			it.Held = neverSent(it.Path)
		}
		delete(drafts, f.Page)
		out = append(out, it)
	}
	for p := range drafts {
		out = append(out, Item{Page: p, Kind: ItemDraft})
	}
	slices.SortStableFunc(out[len(files):], func(a, b Item) int { return strings.Compare(a.Page, b.Page) })
	return out, nil
}

// itemOf is the Item of a file, without what is held of it.
func itemOf(f filestore.UnsentFile) Item {
	it := Item{Page: f.Page, Path: cmp.Or(f.Path, f.From), Kind: ItemChanged, blob: f.Blob}
	switch {
	case f.Newer:
		it.Kind = ItemNewer
	case f.Record != "":
		it.Kind = ItemUnreadable
	case f.Path == "":
		it.Kind = ItemDeleted
	case f.From == "":
		it.Kind = ItemNew
	case f.From != f.Path:
		it.Kind, it.From = ItemMoved, f.From
	}
	return it
}

// heldKey is what of a file is held: this content at this path.
type heldKey struct{ path, blob string }

// WouldLose says, for a log, what would be lost if the copy went now, and "" for
// nothing: a draft, a change without an answer, anything unsent. It looks at the
// disk and not at a count, and what cannot be found out counts. It is the
// question before a space goes back to the server. Before the copy is deleted,
// what is kept beside it counts too (nowhereElse).
func (s *Service) WouldLose(ctx context.Context, id string) (string, error) {
	r, ok := s.row(id)
	if !ok {
		return "", ErrNoCopy
	}
	if s.nothingYet(r) {
		return "", nil
	}
	return s.unsentIn(ctx, r), nil
}
