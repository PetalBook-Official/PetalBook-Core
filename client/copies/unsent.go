package copies

import (
	"cmp"
	"context"
	"slices"
	"strings"
)

// Unsent is what a copy without Git has to say of what was written in it.
type Unsent struct {
	Items []Item `json:"items"`
	// Conflicts are those of the last sent change that had any, since the start.
	Conflicts []Conflict `json:"conflicts"`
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
	Held  string `json:"held,omitempty"`
	Limit int64  `json:"limit,omitempty"`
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
	s.mu.Lock()
	defer s.mu.Unlock()
	if c := s.copies[id]; c != nil {
		out.Conflicts = append(out.Conflicts, c.conflictPages...)
	}
	return out, nil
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
	held := map[string]Held{}
	for _, h := range r.Held {
		held[h.Path] = h
	}
	out := make([]Item, 0, len(files)+len(drafts))
	for _, f := range files {
		it := Item{Page: f.Page, Path: cmp.Or(f.Path, f.From), Kind: ItemChanged}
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
		if h, ok := held[it.Path]; ok && it.Path != "" {
			it.Held, it.Limit = h.Reason, h.Limit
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
	if r.State == stateMaking {
		return "", nil
	}
	return s.unsentIn(ctx, r), nil
}
