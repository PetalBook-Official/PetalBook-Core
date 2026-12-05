// Package spaces is how the engine keeps several spaces: the registry of the
// spaces it serves (a table of the engine's state file, held in memory) and
// the manager that opens them when a request needs one and closes them when
// none does (docs/design/apps.md §6.3).
//
// It is part of the client set (internal/boundary): it imports the engine's
// space and page packages and userstate, and the state file through a small
// interface, not the package that opens it.
package spaces

import (
	"context"
	"database/sql"
	"errors"
	"slices"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/client/userstate"
)

// Errors of the registry. Callers compare with errors.Is.
var (
	// ErrNotFound: no space has the id.
	ErrNotFound = errors.New("no such space")
	// ErrExists: the id is taken.
	ErrExists = errors.New("a space has this id")
	// ErrPathTaken: another space is kept in this folder.
	ErrPathTaken = errors.New("another space is kept in this folder")
)

// Sync states a registry entry reports (see the Space of the API): what was
// last known, so a listing never has to open a space.
const (
	SyncLocal   = "local"
	SyncOK      = "ok"
	SyncOffline = "offline"
	SyncError   = "error"
)

// Entry is one space of the registry. The values are a snapshot: change a
// space through the registry, never through an Entry.
type Entry struct {
	ID string
	// Path is the folder of an adopted space; "" for one the engine made, which
	// lives in its own place under the data directory.
	Path string
	// Name and Inbox cache what the space itself says.
	Name, Inbox string
	// Personal marks the one space that holds the person's preferences.
	Personal bool
	// Position is reserved for the person's own order.
	Position int
	Created  time.Time
	// Sync is the last known state (SyncLocal ...).
	Sync string
	// Remote is reserved JSON for later sync features.
	Remote string
}

// DB is the state file as the registry needs it. *localstate.State is one.
type DB interface {
	Q() userstate.Q
	Tx(ctx context.Context, lockUser string, fn func(q userstate.Q) error) error
}

// Registry is the table of spaces, loaded into memory when it is opened and
// written through on every change. Reads never touch the file. It is safe for
// concurrent use.
type Registry struct {
	db DB
	// wmu serialises changes, so the file and the memory change in one order.
	wmu sync.Mutex

	mu   sync.RWMutex
	byID map[string]Entry
	// list is the entries in listing order: the personal space first, then by
	// name. It is replaced, never changed, so a reader keeps what it was given.
	list []Entry
}

const entryCols = `id, path, name, inbox, personal, position, created, sync, remote`

// Load reads the registry from the state file.
func Load(ctx context.Context, db DB) (*Registry, error) {
	rows, err := db.Q().Query(ctx, `SELECT `+entryCols+` FROM spaces`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	r := &Registry{db: db, byID: map[string]Entry{}}
	for rows.Next() {
		var (
			e        Entry
			personal int
			created  int64
		)
		if err := rows.Scan(&e.ID, &e.Path, &e.Name, &e.Inbox, &personal, &e.Position, &created, &e.Sync, &e.Remote); err != nil {
			return nil, err
		}
		e.Personal = personal != 0
		e.Created = time.UnixMilli(created).UTC()
		r.byID[e.ID] = e
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	r.rebuild()
	return r, nil
}

// rebuild makes the listing from byID. Call it under mu's write lock, or
// before the registry is shared.
func (r *Registry) rebuild() {
	l := make([]Entry, 0, len(r.byID))
	for _, e := range r.byID {
		l = append(l, e)
	}
	slices.SortFunc(l, func(a, b Entry) int {
		if a.Personal != b.Personal {
			if a.Personal {
				return -1
			}
			return 1
		}
		if c := strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)); c != 0 {
			return c
		}
		return strings.Compare(a.ID, b.ID)
	})
	r.list = l
}

// Get is the entry of an id.
func (r *Registry) Get(id string) (Entry, bool) {
	r.mu.RLock()
	e, ok := r.byID[id]
	r.mu.RUnlock()
	return e, ok
}

// List is every entry, the personal space first, then by name. The slice is
// shared and must not be changed.
func (r *Registry) List() []Entry {
	r.mu.RLock()
	l := r.list
	r.mu.RUnlock()
	return l
}

// Personal is the space that holds the person's preferences.
func (r *Registry) Personal() (Entry, bool) {
	r.mu.RLock()
	defer r.mu.RUnlock()
	if len(r.list) > 0 && r.list[0].Personal {
		return r.list[0], true
	}
	return Entry{}, false
}

// Len is how many spaces there are.
func (r *Registry) Len() int {
	r.mu.RLock()
	defer r.mu.RUnlock()
	return len(r.byID)
}

func (r *Registry) put(e Entry) {
	r.mu.Lock()
	r.byID[e.ID] = e
	r.rebuild()
	r.mu.Unlock()
}

// Insert adds a space. Name and Inbox are required; Sync defaults to
// SyncLocal, Created to now and Position to the end. The first space of a
// registry that has no personal space becomes it. It returns the entry as
// stored.
func (r *Registry) Insert(ctx context.Context, e Entry) (Entry, error) {
	if e.ID == "" || e.Name == "" || e.Inbox == "" {
		return Entry{}, errors.New("spaces: a space needs an id, a name and an inbox")
	}
	r.wmu.Lock()
	defer r.wmu.Unlock()
	r.mu.RLock()
	_, dup := r.byID[e.ID]
	pos, hasPersonal := 0, len(r.list) > 0 && r.list[0].Personal
	for _, o := range r.byID {
		if e.Path != "" && o.Path == e.Path {
			r.mu.RUnlock()
			return Entry{}, ErrPathTaken
		}
		pos = max(pos, o.Position+1)
	}
	r.mu.RUnlock()
	if dup {
		return Entry{}, ErrExists
	}
	if e.Created.IsZero() {
		e.Created = time.Now()
	}
	e.Created = time.UnixMilli(e.Created.UnixMilli()).UTC()
	if e.Sync == "" {
		e.Sync = SyncLocal
	}
	if e.Remote == "" {
		e.Remote = "{}"
	}
	if e.Position == 0 {
		e.Position = pos
	}
	if !hasPersonal {
		e.Personal = true
	} else if e.Personal {
		// Only the first space is personal on insertion; moving it is a
		// separate, deliberate change.
		e.Personal = false
	}
	personal := 0
	if e.Personal {
		personal = 1
	}
	_, err := r.db.Q().Exec(ctx, `INSERT INTO spaces(`+entryCols+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		e.ID, e.Path, e.Name, e.Inbox, personal, e.Position, e.Created.UnixMilli(), e.Sync, e.Remote)
	if err != nil {
		return Entry{}, err
	}
	r.put(e)
	return e, nil
}

// UpdateNameInbox changes the cached name and inbox of a space.
func (r *Registry) UpdateNameInbox(ctx context.Context, id, name, inbox string) error {
	if name == "" || inbox == "" {
		return errors.New("spaces: a space needs a name and an inbox")
	}
	return r.update(ctx, id, `UPDATE spaces SET name = ?, inbox = ? WHERE id = ?`, []any{name, inbox, id}, func(e *Entry) {
		e.Name, e.Inbox = name, inbox
	})
}

// SetSync records the last known sync state of a space.
func (r *Registry) SetSync(ctx context.Context, id, state string) error {
	return r.update(ctx, id, `UPDATE spaces SET sync = ? WHERE id = ?`, []any{state, id}, func(e *Entry) { e.Sync = state })
}

// SetRemote records how a space is connected to the person's own repository
// (the JSON of RemoteConfig, "{}" for none) and the sync state that goes with
// it, in one change.
func (r *Registry) SetRemote(ctx context.Context, id, remote, state string) error {
	if remote == "" {
		remote = "{}"
	}
	return r.update(ctx, id, `UPDATE spaces SET remote = ?, sync = ? WHERE id = ?`, []any{remote, state, id}, func(e *Entry) {
		e.Remote, e.Sync = remote, state
	})
}

func (r *Registry) update(ctx context.Context, id, stmt string, args []any, change func(*Entry)) error {
	r.wmu.Lock()
	defer r.wmu.Unlock()
	e, ok := r.Get(id)
	if !ok {
		return ErrNotFound
	}
	if _, err := r.db.Q().Exec(ctx, stmt, args...); err != nil {
		return err
	}
	change(&e)
	r.put(e)
	return nil
}

// Delete removes a space and, in the same transaction, the rows its drafts,
// favourites and folder moves have in the person's state. When it was the
// personal space, the oldest of the others becomes it; promoted is its id,
// or "" when nothing changed hands.
func (r *Registry) Delete(ctx context.Context, id string) (promoted string, err error) {
	r.wmu.Lock()
	defer r.wmu.Unlock()
	gone, ok := r.Get(id)
	if !ok {
		return "", ErrNotFound
	}
	var next *Entry
	if gone.Personal {
		for _, o := range r.List() {
			if o.ID == id {
				continue
			}
			if next == nil || o.Created.Before(next.Created) || (o.Created.Equal(next.Created) && o.ID < next.ID) {
				o := o
				next = &o
			}
		}
	}
	err = r.db.Tx(ctx, "", func(q userstate.Q) error {
		res, err := q.Exec(ctx, `DELETE FROM spaces WHERE id = ?`, id)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err == nil && n == 0 {
			return sql.ErrNoRows
		}
		if next != nil {
			if _, err := q.Exec(ctx, `UPDATE spaces SET personal = 1 WHERE id = ?`, next.ID); err != nil {
				return err
			}
		}
		return userstate.ForgetSpace(ctx, q, id)
	})
	if err != nil {
		return "", err
	}
	r.mu.Lock()
	delete(r.byID, id)
	if next != nil {
		n := r.byID[next.ID]
		n.Personal = true
		r.byID[next.ID] = n
		promoted = next.ID
	}
	r.rebuild()
	r.mu.Unlock()
	return promoted, nil
}
