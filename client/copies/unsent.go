package copies

import (
	"cmp"
	"context"
	"errors"
	"slices"
	"strings"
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
}

// Item is one page, or another file, that has something here the server does not
// have. A page is one Item whatever was done to it, also with a draft.
type Item struct {
	Page string `json:"page,omitempty"` // the id, "" for what is no page
	// Path is where it is, or was at the server when it is deleted. It is "" when that is not
	// known: of a draft, and where Kind is ItemUnreadable.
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
// file of it. A copy with Git is no such copy here (ErrNoCopy).
func (s *Service) Unsent(ctx context.Context, id string) (Unsent, error) {
	r, ok := s.row(id)
	if !ok || r.State == stateMaking || s.opt.Stores == nil {
		return Unsent{}, ErrNoCopy
	}
	sp, release, err := s.opt.Manager.AcquireQuiet(ctx, id)
	if err != nil {
		return Unsent{}, err
	}
	defer release()
	st, ok := sp.Taker().(receiver)
	if !ok {
		return Unsent{}, errNoReceiver
	}
	out := Unsent{Conflicts: []Conflict{}}
	if out.Items, err = s.items(ctx, r, st); err != nil {
		return Unsent{}, err
	}
	for i := range out.Items {
		out.Items[i].blob = ""
	}
	if err := s.lookAside(ctx, id, nil, false); err != nil {
		return Unsent{}, err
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
// something was written in the copy, or a draft of it. It opens no space. Many calls at a time are one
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
				return nil // it is counted as it is opened (Attach)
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
			// The next write, sync or start counts again.
			s.log.Info("what is not sent of a copy could not be counted", "space", id, "error", err)
			s.mu.Lock()
			c.counting = false
			c.uncounted = c.uncounted || errors.Is(context.Cause(ctx), ErrPaused)
			s.mu.Unlock()
			return
		}
	}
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
		it := Item{Page: f.Page, Path: cmp.Or(f.Path, f.From), Kind: ItemChanged, blob: f.Blob}
		switch {
		case f.Record != "":
			it.Kind = ItemUnreadable
		case f.Path == "":
			it.Kind = ItemDeleted
		case f.From == "":
			it.Kind = ItemNew
		case f.From != f.Path:
			it.Kind, it.From = ItemMoved, f.From
		}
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
