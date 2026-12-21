package spaces

import (
	"context"

	"petalbook.app/core/engine/space"
)

// Provider is what the engine's API asks of the spaces there are: the Manager
// of a data directory with several, or Fixed for the one a --space names.
// Get, List and Personal answer from memory and never open a space.
type Provider interface {
	// Acquire returns the space of an id and the release to call when done
	// with it; an id there is none of is ErrNotFound.
	Acquire(ctx context.Context, id string) (*space.Space, func(), error)
	Get(id string) (Entry, bool)
	// List is every space, the personal one first. The slice must not be
	// changed.
	List() []Entry
	// Personal is the space that holds the person's preferences.
	Personal() (Entry, bool)
	// EachOpen calls fn for every space that is open now, and opens nothing.
	EachOpen(fn func(e Entry, sp *space.Space))
}

// Pinner is what a provider of several spaces adds: the person's pins and
// visits, kept with the list. Fixed has none (one space has nothing to pin).
type Pinner interface {
	// Pin and Unpin: ErrNotFound for an id there is none of; Pin is ErrPinLimit
	// at MaxPinned.
	Pin(ctx context.Context, id string) error
	Unpin(ctx context.Context, id string) error
	// Visit notes that the space was opened (at most once every VisitEvery,
	// from memory); FlushVisits writes what was noted.
	Visit(id string)
	FlushVisits(ctx context.Context) error
}

var (
	_ Provider = (*Manager)(nil)
	_ Pinner   = (*Manager)(nil)
)

// fixed is the one space of a --space engine: always open, never closed by
// this package, the caller closes it.
type fixed struct {
	id, inbox string
	sp        *space.Space
}

// NewFixed is a provider of one space, which is always open and always the
// personal one. The caller owns the space and closes it. The name is the
// space's own, read when asked, so a rename through the space shows.
func NewFixed(id string, sp *space.Space, inbox string) Provider {
	return fixed{id: id, inbox: inbox, sp: sp}
}

func (f fixed) entry() Entry {
	inbox := f.inbox
	if own, ok := f.sp.Inbox(); ok {
		inbox = own // the space's own file says; the flag is for a space that does not
	}
	return Entry{ID: f.id, Name: f.sp.Name(), Inbox: inbox, Personal: true, Sync: SyncLocal, Remote: "{}"}
}

func (f fixed) Acquire(_ context.Context, id string) (*space.Space, func(), error) {
	if id != f.id {
		return nil, nil, ErrNotFound
	}
	return f.sp, func() {}, nil
}

func (f fixed) Get(id string) (Entry, bool) {
	if id != f.id {
		return Entry{}, false
	}
	return f.entry(), true
}

func (f fixed) List() []Entry { return []Entry{f.entry()} }

func (f fixed) Personal() (Entry, bool) { return f.entry(), true }

func (f fixed) EachOpen(fn func(e Entry, sp *space.Space)) { fn(f.entry(), f.sp) }
