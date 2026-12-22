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
	"petalbook.app/core/engine/space"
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

// ErrCopy: the space is a copy of a server's space (Entry.Account), which is
// renamed, removed and connected as one (client/copies), never as a space of
// the engine's own.
var ErrCopy error = &InvalidError{Msg: "This space is a copy of a space on a server; it is managed with the server's spaces kept on this device."}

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
	// PinnedAt is when the person pinned the space (milliseconds; the pin
	// order), 0 when it is not pinned.
	PinnedAt int64
	// VisitedAt is when the person last opened the space, as far as the
	// registry has noted (it notes a visit at most once every VisitEvery); the
	// zero time when never.
	VisitedAt time.Time
	// Account is the account a copy of a server's space belongs to, "" for a
	// space of the engine's own. A copy is never the personal space.
	Account string
}

// IsCopy reports whether the space is a copy of a server's space.
func (e Entry) IsCopy() bool { return e.Account != "" }

// MaxPinned is how many spaces the person may pin.
const MaxPinned = 20

// VisitEvery is the least time between two visits the registry notes of one
// space: a visit is kept in memory and written with FlushVisits.
const VisitEvery = 10 * time.Minute

// ErrPinLimit: MaxPinned spaces are pinned already.
var ErrPinLimit = errors.New("as many spaces are pinned as may be")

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
	// wmu serializes changes, so the file and the memory change in one order.
	wmu sync.Mutex

	mu   sync.RWMutex
	byID map[string]Entry
	// list is the entries in listing order: the personal space first, then by
	// name. It is replaced, never changed, so a reader keeps what it was given.
	list []Entry
	// dirty is the spaces whose visit is in memory and not yet in the file.
	dirty map[string]bool
	// lastPin is the PinnedAt last given, so two pins never share one.
	lastPin int64
}

const entryCols = `id, path, name, inbox, personal, position, created, sync, remote`

// Load reads the registry from the state file.
func Load(ctx context.Context, db DB) (*Registry, error) {
	rows, err := db.Q().Query(ctx, `SELECT `+entryCols+`, pinned_at, visited_at, account FROM spaces`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	r := &Registry{db: db, byID: map[string]Entry{}, dirty: map[string]bool{}}
	for rows.Next() {
		var (
			e        Entry
			personal int
			created  int64
			pinned   sql.NullInt64
			visited  sql.NullInt64
		)
		if err := rows.Scan(&e.ID, &e.Path, &e.Name, &e.Inbox, &personal, &e.Position, &created, &e.Sync, &e.Remote, &pinned, &visited, &e.Account); err != nil {
			return nil, err
		}
		e.PinnedAt = pinned.Int64
		if visited.Valid {
			e.VisitedAt = time.UnixMilli(visited.Int64).UTC()
		}
		r.lastPin = max(r.lastPin, e.PinnedAt)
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
// registry that has no personal space becomes it, unless it is a copy. It
// returns the entry as stored.
func (r *Registry) Insert(ctx context.Context, e Entry) (Entry, error) {
	return r.InsertWith(ctx, e, nil)
}

// InsertWith is Insert with more to write in the same transaction (with, when
// not nil).
func (r *Registry) InsertWith(ctx context.Context, e Entry, with func(q userstate.Q) error) (Entry, error) {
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
	if !hasPersonal && !e.IsCopy() {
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
	err := r.db.Tx(ctx, "", func(q userstate.Q) error {
		_, err := q.Exec(ctx, `INSERT INTO spaces(`+entryCols+`, account) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			e.ID, e.Path, e.Name, e.Inbox, personal, e.Position, e.Created.UnixMilli(), e.Sync, e.Remote, e.Account)
		if err != nil || with == nil {
			return err
		}
		return with(q)
	})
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

// RefreshInbox brings the cached inbox of a space in line with its space.yml,
// where a key wins: it comes in with a pull, a restore or a copy of the
// repository. A file with no key has no opinion: the cache stays (also when a
// key was taken away; it is not a reset). Nothing is written when it is the
// same; a failure is the caller's to log (the cache is only a cache).
func (r *Registry) RefreshInbox(ctx context.Context, id string, sp *space.Space) error {
	want, ok := sp.Inbox()
	if !ok {
		return nil
	}
	e, found := r.Get(id)
	if !found || e.Inbox == want || e.Name == "" {
		return nil
	}
	return r.UpdateNameInbox(ctx, id, e.Name, want)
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
// favorites and folder moves have in the person's state. When it was the
// personal space, the oldest of the others that is not a copy becomes it;
// promoted is its id, or "" when nothing changed hands.
func (r *Registry) Delete(ctx context.Context, id string) (promoted string, err error) {
	return r.DeleteWith(ctx, id, nil)
}

// DeleteWith is Delete with more to write in the same transaction (with, when
// not nil).
func (r *Registry) DeleteWith(ctx context.Context, id string, with func(q userstate.Q) error) (promoted string, err error) {
	r.wmu.Lock()
	defer r.wmu.Unlock()
	gone, ok := r.Get(id)
	if !ok {
		return "", ErrNotFound
	}
	var next *Entry
	if gone.Personal {
		for _, o := range r.List() {
			if o.ID == id || o.IsCopy() {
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
		if err := userstate.ForgetSpace(ctx, q, id); err != nil || with == nil {
			return err
		}
		return with(q)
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

// Pin pins a space for the person, as the last of the pinned ones; pinning a
// pinned space changes nothing. ErrPinLimit at MaxPinned pinned spaces.
func (r *Registry) Pin(ctx context.Context, id string) error {
	r.wmu.Lock()
	defer r.wmu.Unlock()
	e, ok := r.Get(id)
	if !ok {
		return ErrNotFound
	}
	if e.PinnedAt != 0 {
		return nil
	}
	n := 0
	for _, o := range r.List() {
		if o.PinnedAt != 0 {
			n++
		}
	}
	if n >= MaxPinned {
		return ErrPinLimit
	}
	at := max(time.Now().UnixMilli(), r.lastPin+1)
	if _, err := r.db.Q().Exec(ctx, `UPDATE spaces SET pinned_at = ? WHERE id = ?`, at, id); err != nil {
		return err
	}
	r.lastPin = at
	e.PinnedAt = at
	r.put(e)
	return nil
}

// Unpin unpins a space; one that is not pinned stays as it is.
func (r *Registry) Unpin(ctx context.Context, id string) error {
	r.wmu.Lock()
	defer r.wmu.Unlock()
	e, ok := r.Get(id)
	if !ok {
		return ErrNotFound
	}
	if e.PinnedAt == 0 {
		return nil
	}
	if _, err := r.db.Q().Exec(ctx, `UPDATE spaces SET pinned_at = NULL WHERE id = ?`, id); err != nil {
		return err
	}
	e.PinnedAt = 0
	r.put(e)
	return nil
}

// Visit notes that the person opened the space, unless a visit was noted less
// than VisitEvery ago. It only changes memory (and says so with a flag for
// FlushVisits), so a read never costs a write.
func (r *Registry) Visit(id string) {
	r.VisitAt(id, time.Now())
}

// VisitAt is Visit at a time of the caller's choosing.
func (r *Registry) VisitAt(id string, now time.Time) {
	now = time.UnixMilli(now.UnixMilli()).UTC()
	r.mu.RLock()
	e, ok := r.byID[id]
	r.mu.RUnlock()
	if !ok || (!e.VisitedAt.IsZero() && now.Sub(e.VisitedAt) < VisitEvery) {
		return
	}
	r.mu.Lock()
	// Look again under the lock: another request may have noted it.
	e, ok = r.byID[id]
	if !ok || (!e.VisitedAt.IsZero() && now.Sub(e.VisitedAt) < VisitEvery) {
		r.mu.Unlock()
		return
	}
	e.VisitedAt = now
	r.byID[id] = e
	for i := range r.list {
		if r.list[i].ID == id {
			// The listing is replaced, never changed, so a reader keeps what it was given.
			l := slices.Clone(r.list)
			l[i] = e
			r.list = l
			break
		}
	}
	r.dirty[id] = true
	r.mu.Unlock()
}

// FlushVisits writes the visits noted since the last call, in one
// transaction. A visit of a space removed since is dropped.
func (r *Registry) FlushVisits(ctx context.Context) error {
	r.mu.Lock()
	if len(r.dirty) == 0 {
		r.mu.Unlock()
		return nil
	}
	batch := make(map[string]int64, len(r.dirty))
	for id := range r.dirty {
		if e, ok := r.byID[id]; ok {
			batch[id] = e.VisitedAt.UnixMilli()
		}
	}
	r.dirty = map[string]bool{}
	r.mu.Unlock()
	err := r.db.Tx(ctx, "", func(q userstate.Q) error {
		for id, at := range batch {
			if _, err := q.Exec(ctx, `UPDATE spaces SET visited_at = ? WHERE id = ?`, at, id); err != nil {
				return err
			}
		}
		return nil
	})
	if err != nil {
		// Keep them for the next try.
		r.mu.Lock()
		for id := range batch {
			r.dirty[id] = true
		}
		r.mu.Unlock()
	}
	return err
}
