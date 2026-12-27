package todos

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	_ "modernc.org/sqlite"

	"petalbook.app/core/client/localstate"
	"petalbook.app/core/internal/sqlitefile"
)

// versions make the schema: the first a new file's, each later one the next version of
// what the one before it left. What is here is never changed, as files have it: another
// version is added at the end. The number of a file (PRAGMA user_version) is how many it
// has had. The to-dos are nowhere else, so a file is converted and never made anew.
//
// The columns are those of the server's table, but for the person's and what sends
// reminders. rrule, channels, fired_at and late are reserved.
var versions = []string{`
CREATE TABLE todos (
  id         TEXT PRIMARY KEY,
  space_id   TEXT,
  page_id    TEXT NOT NULL DEFAULT '',
  title      TEXT NOT NULL DEFAULT '',
  page_title TEXT NOT NULL DEFAULT '',
  remind_at  INTEGER,
  sort_key   INTEGER NOT NULL,
  tz         TEXT NOT NULL DEFAULT '',
  rrule      TEXT NOT NULL DEFAULT '',
  channels   INTEGER NOT NULL DEFAULT 1,
  done_at    INTEGER,
  fired_at   INTEGER,
  lost_at    INTEGER,
  late       INTEGER NOT NULL DEFAULT 0,
  rev        INTEGER NOT NULL DEFAULT 1,
  created    INTEGER NOT NULL,
  updated    INTEGER NOT NULL,
  CHECK ((space_id IS NULL AND page_id = '') OR (space_id IS NOT NULL AND page_id <> ''))
);
CREATE INDEX todos_open ON todos(sort_key, id) WHERE done_at IS NULL;
CREATE INDEX todos_done ON todos(done_at DESC, id) WHERE done_at IS NOT NULL;
CREATE UNIQUE INDEX todos_page ON todos(space_id, page_id);
`}

// noTime is the sort key of an open to-do with no time: after every time that can be set.
const noTime = int64(8e15)

var (
	// ErrNotFound: there is no such to-do.
	ErrNotFound = errors.New("todos: no such to-do")
	// ErrFull: there are MaxOpen open ones.
	ErrFull = errors.New("todos: too many open to-dos")
	// ErrExists: the page has one.
	ErrExists = errors.New("todos: the page has a to-do")
	// ErrChanged: it is not at the revision the change was made from.
	ErrChanged = errors.New("todos: the to-do was changed")
	// ErrCursor: a list gave no such cursor.
	ErrCursor = errors.New("todos: not a cursor of the list")

	errClosed = errors.New("todos: the file is closed")
)

// Store is the file of the to-dos. It is safe for concurrent use.
type Store struct {
	path string
	log  *slog.Logger

	mu     sync.Mutex
	db     *sql.DB // nil until it could be opened
	closed bool
}

// New is the store in the file at path. It opens nothing yet: what cannot be opened now, as
// on a full disk, is tried again by the next call that needs it.
func New(path string, log *slog.Logger) *Store { return &Store{path: path, log: log} }

// Open opens the file, or makes it. A damaged one is set aside (localstate.SetAside),
// never deleted, and another begins. One of a later version is an error, and stays.
func (s *Store) Open(ctx context.Context) error {
	_, err := s.open(ctx)
	return err
}

func (s *Store) open(ctx context.Context) (*sql.DB, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil, errClosed
	}
	if s.db != nil {
		return s.db, nil
	}
	if err := localstate.Tidy(s.path); err != nil {
		return nil, err
	}
	db, err := openFile(ctx, s.path, versions)
	if localstate.Damaged(err) {
		to, aerr := localstate.SetAside(s.path)
		if aerr != nil {
			return nil, errors.Join(err, aerr)
		}
		s.log.Error("the file of the to-dos was damaged and is set aside; another begins", "file", filepath.Base(to), "error", err)
		db, err = openFile(ctx, s.path, versions)
	}
	if err != nil {
		return nil, err
	}
	s.db = db
	return db, nil
}

// openFile opens a file, checks all of it and brings it to the last of versions.
func openFile(ctx context.Context, path string, versions []string) (*sql.DB, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	// As client/localstate has it: one connection, and on the disk when it is answered.
	uri, err := sqlitefile.URI(abs, "_pragma=journal_mode(WAL)&_pragma=synchronous(FULL)&_pragma=fullfsync(1)&_pragma=checkpoint_fullfsync(1)"+
		"&_pragma=busy_timeout(10000)&_txlock=immediate")
	if err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", uri)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if err = localstate.CheckDB(ctx, db); err == nil {
		err = convert(ctx, db, versions)
	}
	if err != nil {
		db.Close()
		return nil, fmt.Errorf("todos: %s: %w", abs, err)
	}
	return db, nil
}

func convert(ctx context.Context, db *sql.DB, versions []string) error {
	return inTx(ctx, db, func(tx *sql.Tx) error {
		var v, tables int
		if err := tx.QueryRowContext(ctx, `PRAGMA user_version`).Scan(&v); err != nil {
			return err
		}
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master WHERE type = 'table'`).Scan(&tables); err != nil {
			return err
		}
		switch {
		case v == len(versions):
			return nil
		case v > len(versions):
			return fmt.Errorf("the file is of version %d; this app reads up to %d", v, len(versions))
		case v < 0 || v == 0 && tables != 0:
			return fmt.Errorf("%w: it has tables and no version", localstate.ErrDamaged)
		}
		for _, stmt := range versions[v:] {
			if _, err := tx.ExecContext(ctx, stmt); err != nil {
				return err
			}
		}
		_, err := tx.ExecContext(ctx, `PRAGMA user_version = `+strconv.Itoa(len(versions)))
		return err
	})
}

func inTx(ctx context.Context, db *sql.DB, f func(tx *sql.Tx) error) error {
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	if err := f(tx); err != nil {
		tx.Rollback()
		return err
	}
	return tx.Commit()
}

func (s *Store) tx(ctx context.Context, f func(tx *sql.Tx) error) error {
	db, err := s.open(ctx)
	if err != nil {
		return err
	}
	return inTx(ctx, db, f)
}

// Fold brings what is in the log beside the file into the file (localstate.State.Fold).
func (s *Store) Fold(ctx context.Context) error {
	db, err := s.open(ctx)
	if err != nil {
		return err
	}
	return localstate.FoldDB(ctx, db)
}

// Close closes the file.
func (s *Store) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.closed = true
	if s.db == nil {
		return nil
	}
	err := s.db.Close()
	s.db = nil
	return err
}

const columns = `id, space_id, page_id, title, page_title, remind_at, tz, done_at, lost_at, rev, created, updated`

type querier interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

func scan(sc interface{ Scan(...any) error }) (t Todo, err error) {
	var space sql.NullString
	var remind, done, lost sql.NullInt64
	var created, updated int64
	if err := sc.Scan(&t.ID, &space, &t.Page, &t.Title, &t.PageTitle, &remind, &t.TZ, &done, &lost, &t.Rev, &created, &updated); err != nil {
		return Todo{}, err
	}
	t.Space, t.RemindAt, t.DoneAt, t.LostAt = space.String, at(remind), at(done), at(lost)
	t.Created, t.Updated = time.UnixMilli(created).UTC(), time.UnixMilli(updated).UTC()
	return t, nil
}

func at(v sql.NullInt64) time.Time {
	if !v.Valid {
		return time.Time{}
	}
	return time.UnixMilli(v.Int64).UTC()
}

func ms(t time.Time) any {
	if t.IsZero() {
		return nil
	}
	return t.UnixMilli()
}

func (t Todo) sortKey() int64 {
	if t.RemindAt.IsZero() {
		return noTime
	}
	return t.RemindAt.UnixMilli()
}

func one(ctx context.Context, q querier, where string, args ...any) (Todo, error) {
	t, err := scan(q.QueryRowContext(ctx, `SELECT `+columns+` FROM todos WHERE `+where, args...))
	if errors.Is(err, sql.ErrNoRows) {
		err = ErrNotFound
	}
	return t, err
}

// Get is the to-do with an id.
func (s *Store) Get(ctx context.Context, id string) (Todo, error) {
	db, err := s.open(ctx)
	if err != nil {
		return Todo{}, err
	}
	return one(ctx, db, `id = ?`, id)
}

// OfPage is the to-do of a page.
func (s *Store) OfPage(ctx context.Context, space, page string) (Todo, error) {
	db, err := s.open(ctx)
	if err != nil {
		return Todo{}, err
	}
	return one(ctx, db, `space_id = ? AND page_id = ?`, space, page)
}

// room is ErrFull when no more to-dos may be open.
func room(ctx context.Context, tx *sql.Tx) error {
	var n int
	if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM todos WHERE done_at IS NULL`).Scan(&n); err != nil {
		return err
	}
	if n >= MaxOpen {
		return ErrFull
	}
	return nil
}

// trim deletes the done ones past the newest MaxDone.
func trim(ctx context.Context, tx *sql.Tx) error {
	_, err := tx.ExecContext(ctx, `DELETE FROM todos WHERE id IN (SELECT id FROM todos WHERE done_at IS NOT NULL ORDER BY done_at DESC, id LIMIT -1 OFFSET ?)`, MaxDone)
	return err
}

// Add adds a to-do, once for its id: one that is there is given back as it is now, and
// nothing is written. ErrFull, or ErrExists for a second one of a page.
func (s *Store) Add(ctx context.Context, t Todo) (row Todo, made bool, err error) {
	err = s.tx(ctx, func(tx *sql.Tx) error {
		var err error
		if row, err = one(ctx, tx, `id = ?`, t.ID); !errors.Is(err, ErrNotFound) {
			return err
		}
		if t.HasPage() {
			if _, err := one(ctx, tx, `space_id = ? AND page_id = ?`, t.Space, t.Page); err == nil {
				return ErrExists
			} else if !errors.Is(err, ErrNotFound) {
				return err
			}
		}
		if t.DoneAt.IsZero() {
			if err := room(ctx, tx); err != nil {
				return err
			}
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO todos(id, space_id, page_id, title, page_title, remind_at, sort_key, tz, done_at, rev, created, updated)
			VALUES (?, NULLIF(?, ''), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			t.ID, t.Space, t.Page, t.Title, t.PageTitle, ms(t.RemindAt), t.sortKey(), t.TZ, ms(t.DoneAt), t.Rev, ms(t.Created), ms(t.Updated)); err != nil {
			return err
		}
		row, made = t, true
		if !t.DoneAt.IsZero() {
			return trim(ctx, tx)
		}
		return nil
	})
	return row, made && err == nil, err
}

// Save writes next in the place of prev, one revision later. ErrChanged when prev is not
// what is there any more, ErrFull when it is opened again and there is no room.
func (s *Store) Save(ctx context.Context, prev, next Todo) (Todo, error) {
	next.Rev = prev.Rev + 1
	err := s.tx(ctx, func(tx *sql.Tx) error {
		if !prev.DoneAt.IsZero() && next.DoneAt.IsZero() {
			if err := room(ctx, tx); err != nil {
				return err
			}
		}
		res, err := tx.ExecContext(ctx, `UPDATE todos SET title = ?, remind_at = ?, sort_key = ?, tz = ?, done_at = ?, rev = ?, updated = ? WHERE id = ? AND rev = ?`,
			next.Title, ms(next.RemindAt), next.sortKey(), next.TZ, ms(next.DoneAt), next.Rev, ms(next.Updated), prev.ID, prev.Rev)
		if err != nil {
			return err
		}
		if n, err := res.RowsAffected(); err != nil {
			return err
		} else if n == 0 {
			return ErrChanged
		}
		if !next.DoneAt.IsZero() && prev.DoneAt.IsZero() {
			return trim(ctx, tx)
		}
		return nil
	})
	return next, err
}

func (s *Store) exec(ctx context.Context, stmt string, args ...any) (int64, error) {
	db, err := s.open(ctx)
	if err != nil {
		return 0, err
	}
	res, err := db.ExecContext(ctx, stmt, args...)
	if err != nil {
		return 0, err
	}
	return res.RowsAffected()
}

// Delete deletes the to-do with an id.
func (s *Store) Delete(ctx context.Context, id string) error {
	return found(s.exec(ctx, `DELETE FROM todos WHERE id = ?`, id))
}

// DeleteOfPage deletes the to-do of a page.
func (s *Store) DeleteOfPage(ctx context.Context, space, page string) error {
	return found(s.exec(ctx, `DELETE FROM todos WHERE space_id = ? AND page_id = ?`, space, page))
}

func found(n int64, err error) error {
	if err == nil && n == 0 {
		return ErrNotFound
	}
	return err
}

// Forget deletes the to-dos of a space that is removed.
func (s *Store) Forget(ctx context.Context, space string) error {
	_, err := s.exec(ctx, `DELETE FROM todos WHERE space_id = ?`, space)
	return err
}

// SetPageTitle notes the title of the page of a to-do as it was read last.
func (s *Store) SetPageTitle(ctx context.Context, id, title string) error {
	_, err := s.exec(ctx, `UPDATE todos SET page_title = ? WHERE id = ?`, title, id)
	return err
}

// Cursor is where a list goes on after t.
func (t Todo) Cursor() string {
	key := t.sortKey()
	if !t.DoneAt.IsZero() {
		key = t.DoneAt.UnixMilli()
	}
	return strconv.FormatInt(key, 10) + ":" + t.ID
}

// List reads up to limit of the open to-dos (by time, those with none last) or of the
// done ones (the newest first), after a cursor ("" for the start).
func (s *Store) List(ctx context.Context, done bool, cursor string, limit int) ([]Todo, error) {
	where, order, after := `done_at IS NULL`, `sort_key, id`, ` AND (sort_key > ? OR (sort_key = ? AND id > ?))`
	if done {
		where, order, after = `done_at IS NOT NULL`, `done_at DESC, id`, ` AND (done_at < ? OR (done_at = ? AND id > ?))`
	}
	var args []any
	if cursor != "" {
		key, id, _ := strings.Cut(cursor, ":")
		n, err := strconv.ParseInt(key, 10, 64)
		if err != nil || n < 0 || !ValidID(id) {
			return nil, ErrCursor
		}
		where, args = where+after, []any{n, n, id}
	}
	return s.rows(ctx, where+` ORDER BY `+order+` LIMIT ?`, append(args, limit)...)
}

// Due reads up to MaxDue of the open to-dos with a time before an instant whose space is
// not missing.
func (s *Store) Due(ctx context.Context, before time.Time) ([]Todo, error) {
	return s.rows(ctx, `done_at IS NULL AND sort_key < ? AND lost_at IS NULL ORDER BY sort_key, id LIMIT ?`, min(before.UnixMilli(), noTime), MaxDue)
}

func (s *Store) rows(ctx context.Context, where string, args ...any) (out []Todo, err error) {
	db, err := s.open(ctx)
	if err != nil {
		return nil, err
	}
	rows, err := db.QueryContext(ctx, `SELECT `+columns+` FROM todos WHERE `+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		t, err := scan(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, t)
	}
	return out, rows.Err()
}

// MarkSpace notes that the space of to-dos is missing since now, or that it is there again.
// No revision changes: the person changed nothing.
func (s *Store) MarkSpace(ctx context.Context, space string, missing bool, now time.Time) error {
	stmt, args := `UPDATE todos SET lost_at = NULL WHERE space_id = ? AND lost_at IS NOT NULL`, []any{space}
	if missing {
		stmt, args = `UPDATE todos SET lost_at = ? WHERE space_id = ? AND lost_at IS NULL`, []any{now.UnixMilli(), space}
	}
	_, err := s.exec(ctx, stmt, args...)
	return err
}

// Sweep brings the marks of all to-dos in line with which spaces there are, and deletes
// those whose space has been missing for LostKeep.
func (s *Store) Sweep(ctx context.Context, there func(space string) bool, now time.Time) error {
	return s.tx(ctx, func(tx *sql.Tx) error {
		rows, err := tx.QueryContext(ctx, `SELECT space_id, MAX(lost_at IS NULL), MAX(lost_at IS NOT NULL) FROM todos WHERE space_id IS NOT NULL GROUP BY space_id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		var lost, back []string
		for rows.Next() {
			var id string
			var plain, marked bool
			if err := rows.Scan(&id, &plain, &marked); err != nil {
				return err
			}
			if here := there(id); here && marked {
				back = append(back, id)
			} else if !here && plain {
				lost = append(lost, id)
			}
		}
		if err := errors.Join(rows.Err(), rows.Close()); err != nil {
			return err
		}
		for _, id := range back {
			if _, err := tx.ExecContext(ctx, `UPDATE todos SET lost_at = NULL WHERE space_id = ?`, id); err != nil {
				return err
			}
		}
		for _, id := range lost {
			if _, err := tx.ExecContext(ctx, `UPDATE todos SET lost_at = ? WHERE space_id = ? AND lost_at IS NULL`, now.UnixMilli(), id); err != nil {
				return err
			}
		}
		res, err := tx.ExecContext(ctx, `DELETE FROM todos WHERE lost_at < ?`, now.Add(-LostKeep).UnixMilli())
		if err != nil {
			return err
		}
		if n, _ := res.RowsAffected(); n > 0 {
			s.log.Info("deleted the to-dos of spaces that were missing for long", "count", n)
		}
		return nil
	})
}
