// Package localstate is the engine's own database: one SQLite file that keeps
// what is a person's, not the space's (drafts, favorites, folder moves, the
// marks of notifications). It runs the statements of client/userstate, the
// same ones the server's state database runs, so the two answer alike.
//
// It is a leaf of the client set (internal/boundary): it imports the engine's
// SQLite driver and userstate, and nothing else of this module. Its rows are
// keyed by space from the start, with no foreign keys: the space is a
// directory, not a row, and what a row names may be gone.
package localstate

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"path/filepath"
	"strconv"
	"time"

	_ "modernc.org/sqlite"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/internal/convert"
	"petalbook.app/core/internal/sqlitefile"
)

// steps are the versions of the file (PRAGMA user_version). Drafts that were not sent
// are nowhere else, so a file of an earlier version is converted, and never made anew.
// One of a later version is refused and left as it is. The first is the oldest that a
// test build for phones had.
//
// Another version is another step at the end, with a sample of it (localstate_test.go):
// what is here is never changed.
var steps = convert.Steps{First: 6, SQL: []string{schema + copiesSchema, typesStep}}

// Version is the one this build writes and reads.
var Version = steps.Version()

// typesStep makes version 7. types is JSON, what may be attached, as the server said
// (client/copies/types.go), and rules the word of heads for max_file and types.
const typesStep = `
ALTER TABLE copies ADD COLUMN types TEXT NOT NULL DEFAULT '[]';
ALTER TABLE copies ADD COLUMN rules TEXT NOT NULL DEFAULT '';
`

// schema makes the tables, as version 6 had them; the steps after it say what came
// later. Text compares as bytes (SQLite's own default), as
// the server's tables are made to.
const schema = `
-- meta holds single values: created (when the person came to be) and seeded
-- (the first start made the first space; removing every space later does not
-- make another).
CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

-- spaces is the registry of the spaces the engine serves (client/spaces).
-- name and inbox cache what the space says, so a listing never opens a space.
-- pinned_at (milliseconds, the pin order) and visited_at are the person's own
-- view of the space; NULL for a space never pinned or visited. account is the
-- account (accounts.id) a copy of a server's space belongs to, '' for a space
-- that is the engine's own.
CREATE TABLE spaces (
  id       TEXT PRIMARY KEY,
  path     TEXT NOT NULL DEFAULT '',
  name     TEXT NOT NULL,
  inbox    TEXT NOT NULL,
  personal INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL,
  created  INTEGER NOT NULL,
  sync     TEXT NOT NULL DEFAULT 'local',
  remote   TEXT NOT NULL DEFAULT '{}',
  pinned_at  INTEGER,
  visited_at INTEGER,
  account    TEXT NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX spaces_path ON spaces(path) WHERE path <> '';

-- The texts are last: SQLite goes through them to reach a column after them.
CREATE TABLE drafts (
  space_id TEXT NOT NULL,
  page_id  TEXT NOT NULL,
  user_id  TEXT NOT NULL,
  base_rev TEXT NOT NULL,
  version  TEXT NOT NULL DEFAULT '',
  created  INTEGER NOT NULL,
  updated  INTEGER NOT NULL,
  held     INTEGER NOT NULL DEFAULT 0,
  due      INTEGER NOT NULL,
  applying INTEGER NOT NULL DEFAULT 0,
  meta     TEXT NOT NULL,
  body     TEXT NOT NULL,
  PRIMARY KEY (space_id, page_id, user_id)
);
CREATE INDEX drafts_due ON drafts(held, due);
CREATE INDEX drafts_applying ON drafts(applying) WHERE applying = 1;
CREATE INDEX drafts_user ON drafts(user_id);

CREATE TABLE favorites (
  user_id  TEXT NOT NULL,
  space_id TEXT NOT NULL,
  kind     TEXT NOT NULL,
  target   TEXT NOT NULL,
  position INTEGER NOT NULL,
  created  INTEGER NOT NULL,
  PRIMARY KEY (user_id, space_id, kind, target)
);
CREATE INDEX favorites_order ON favorites(user_id, space_id, position);
CREATE INDEX favorites_space ON favorites(space_id);

CREATE TABLE folder_moves (
  space_id  TEXT NOT NULL,
  from_path TEXT NOT NULL,
  to_path   TEXT NOT NULL,
  created   INTEGER NOT NULL,
  PRIMARY KEY (space_id, from_path, to_path)
);

-- Nothing writes a row in this version (the server's producers are not
-- here); the shared read path needs the table, and a later version puts
-- notices of its own in it.
CREATE TABLE notifications (
  id        TEXT PRIMARY KEY,
  user_id   TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  kind      TEXT NOT NULL,
  ref       TEXT NOT NULL DEFAULT '',
  payload   TEXT NOT NULL DEFAULT '{}',
  created   INTEGER NOT NULL,
  read_at   INTEGER
);
CREATE INDEX notifications_user ON notifications(user_id, id DESC);
CREATE INDEX notifications_unread ON notifications(user_id) WHERE read_at IS NULL;
CREATE INDEX notifications_tenant ON notifications(tenant_id);

CREATE TABLE notification_seen (
  user_id TEXT NOT NULL,
  key     TEXT NOT NULL,
  sig     TEXT NOT NULL,
  seen    INTEGER NOT NULL,
  PRIMARY KEY (user_id, key)
);
`

// copiesSchema makes the tables of the copies of servers' spaces
// (client/copies, docs/design/milestones/server-spaces-offline.md, 4.1). They
// came with version 4.
const copiesSchema = `
-- accounts are the persons of servers whose spaces are kept here. id is the
-- name of the account's folder. personal_done: the person has said whether
-- their own space is kept here, and is not asked again.
CREATE TABLE accounts (
  id            TEXT PRIMARY KEY,
  origin        TEXT NOT NULL,
  person        TEXT NOT NULL,
  name          TEXT NOT NULL DEFAULT '',
  personal_done INTEGER NOT NULL DEFAULT 0,
  created       INTEGER NOT NULL,
  UNIQUE (origin, person)
);

-- account_credentials are what an account is reached with; the secret itself
-- is in a file. state is ok or ended; ended_copies is what the server said is
-- to become of the copies when it ended ('' when it did not say). pending: it may
-- be a new sign-in, with which the copies are not all registered yet.
CREATE TABLE account_credentials (
  account      TEXT NOT NULL,
  id           TEXT NOT NULL,
  kind         TEXT NOT NULL,
  state        TEXT NOT NULL DEFAULT 'ok',
  ended_copies TEXT NOT NULL DEFAULT '',
  pending      INTEGER NOT NULL DEFAULT 0,
  created      INTEGER NOT NULL,
  PRIMARY KEY (account, id)
);

-- copies are the server's spaces kept here. id is the space's id here
-- (spaces.id; there is no such row yet while state is making), space its id on
-- the server. shared is the last commit both have. looked is the commit of the
-- copy whose changes have all been sent or are held (held, JSON): any other
-- commit means something is to be sent. unsent counts the files that differ
-- from shared. move (JSON) is a move of the files that was begun, '' for none.
-- removing says why the copy is being removed, '' when it is not, and confirm
-- whether the server is told once it is. gone_seen and gone_for are for a space
-- the server does not know, or with gone_lost does not give to the person any
-- more: the latest date at which it said so (NULL while the last word was
-- another), and how many milliseconds that is counted to have lasted by then.
CREATE TABLE copies (
  id         TEXT PRIMARY KEY,
  account    TEXT NOT NULL,
  space      TEXT NOT NULL,
  credential TEXT NOT NULL,
  name       TEXT NOT NULL,
  personal   INTEGER NOT NULL DEFAULT 0,
  role       TEXT NOT NULL DEFAULT '',
  branch     TEXT NOT NULL DEFAULT '',
  assets     TEXT NOT NULL DEFAULT '',
  max_file   INTEGER NOT NULL DEFAULT 0,
  state      TEXT NOT NULL,
  reason     TEXT NOT NULL DEFAULT '',
  shared     TEXT NOT NULL DEFAULT '',
  looked     TEXT NOT NULL DEFAULT '',
  unsent     INTEGER NOT NULL DEFAULT 0,
  held       TEXT NOT NULL DEFAULT '[]',
  move       TEXT NOT NULL DEFAULT '',
  removing   TEXT NOT NULL DEFAULT '',
  confirm    INTEGER NOT NULL DEFAULT 0,
  synced     INTEGER,
  created    INTEGER NOT NULL,
  gone_seen  INTEGER,
  gone_for   INTEGER NOT NULL DEFAULT 0,
  gone_lost  INTEGER NOT NULL DEFAULT 0,
  aside      TEXT NOT NULL DEFAULT '{}', -- JSON: what is kept beside it and was shown (client/copies/kept.go)
  UNIQUE (account, space)
);

-- copy_sends is the one change of a copy that was sent, or was about to be,
-- and is not known to be settled. It is written before the first byte goes.
CREATE TABLE copy_sends (
  copy     TEXT PRIMARY KEY,
  change_id TEXT NOT NULL,
  base     TEXT NOT NULL,
  cut      TEXT NOT NULL,
  files    TEXT NOT NULL,
  accepted TEXT NOT NULL DEFAULT '',
  created  INTEGER NOT NULL
);

-- copy_confirms are the removals the server asked for that were carried out
-- and that it has not been told of ('*' for all of an account).
CREATE TABLE copy_confirms (
  account TEXT NOT NULL,
  space   TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (account, space)
);

-- copy_assets is what an account's attachment cache holds, by the server's
-- space and the path below assets/.
CREATE TABLE copy_assets (
  account TEXT NOT NULL,
  space   TEXT NOT NULL,
  path    TEXT NOT NULL,
  blob    TEXT NOT NULL,
  size    INTEGER NOT NULL,
  used    INTEGER NOT NULL,
  PRIMARY KEY (account, space, path)
);
CREATE INDEX copy_assets_used ON copy_assets(account, used);
`

// State is the engine's database. It is safe for concurrent use.
type State struct {
	db *sql.DB
}

// Open opens the file, making it when it is new, and converts one that an earlier
// version of the app made. When that fails the file is as it was. One of a later
// version is ErrVersion and convert.ErrNewer.
func Open(ctx context.Context, path string) (*State, error) { return open(ctx, path, steps) }

func open(ctx context.Context, path string, steps convert.Steps) (*State, error) {
	if path == "" {
		return nil, errors.New("localstate: no database path")
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	// One connection does everything: SQLite has one writer anyway, and this
	// way a write never fails with SQLITE_BUSY inside the process. FULL: a
	// draft answered with 200 must survive a power cut. On macOS that is so
	// only with fullfsync: fsync there leaves it in the disk's own cache.
	// Elsewhere the two change nothing.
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
	s := &State{db: db}
	if err := s.prepare(ctx, steps); err != nil {
		db.Close()
		return nil, fmt.Errorf("localstate: %s: %w", abs, refused(steps.Refused(ctx, abs, err)))
	}
	return s, nil
}

// prepare makes the tables in a file that has none, and converts one of an earlier
// version.
func (s *State) prepare(ctx context.Context, steps convert.Steps) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	if _, err := steps.Do(ctx, tx); err != nil {
		tx.Rollback()
		return refused(err)
	}
	return tx.Commit()
}

// refused is an error of steps as this package says it.
func refused(err error) error {
	switch {
	case errors.Is(err, ErrVersion):
		return err
	case errors.Is(err, convert.ErrNoVersion):
		return errNotOurs
	case errors.Is(err, convert.ErrNewer), errors.Is(err, convert.ErrOlder):
		return fmt.Errorf("%w: %w", ErrVersion, err)
	}
	return err
}

// Close closes the file.
func (s *State) Close() error { return s.db.Close() }

// runner is what a database and a transaction both are.
type runner interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

type bound struct{ r runner }

func (b bound) Exec(ctx context.Context, q string, a ...any) (sql.Result, error) {
	return b.r.ExecContext(ctx, q, a...)
}

func (b bound) Query(ctx context.Context, q string, a ...any) (*sql.Rows, error) {
	return b.r.QueryContext(ctx, q, a...)
}

func (b bound) QueryRow(ctx context.Context, q string, a ...any) *sql.Row {
	return b.r.QueryRowContext(ctx, q, a...)
}

// Q runs queries outside a transaction. Never call it inside the function of
// Tx: the one connection is the transaction's.
func (s *State) Q() userstate.Q { return bound{s.db} }

// Tx runs fn in one transaction, committed when it returns nil. The file has
// one writer and a transaction takes it when it begins, so two transactions of
// a person cannot interleave and lockUser has nothing more to do. fn is given
// the transaction alone, so nothing it does can read a setting while it is open.
func (s *State) Tx(ctx context.Context, lockUser string, fn func(q userstate.Q) error) error {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	if err := fn(bound{tx}); err != nil {
		tx.Rollback()
		return err
	}
	return tx.Commit()
}

// Created is when the file was made, which is when the person came to be:
// the first time it is asked, it is now (as now says) and kept.
func (s *State) Created(ctx context.Context, now time.Time) (time.Time, error) {
	var created time.Time
	err := s.Tx(ctx, "", func(q userstate.Q) error {
		if _, err := q.Exec(ctx, `INSERT INTO meta(key, value) VALUES ('created', ?) ON CONFLICT (key) DO NOTHING`, strconv.FormatInt(now.UnixMilli(), 10)); err != nil {
			return err
		}
		var raw string
		if err := q.QueryRow(ctx, `SELECT value FROM meta WHERE key = 'created'`).Scan(&raw); err != nil {
			return err
		}
		ms, err := strconv.ParseInt(raw, 10, 64)
		if err != nil {
			return err
		}
		created = time.UnixMilli(ms).UTC()
		return nil
	})
	return created, err
}

// Seeded says whether the first start has made the first space.
func (s *State) Seeded(ctx context.Context) (bool, error) {
	var n int
	err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM meta WHERE key = 'seeded'`).Scan(&n)
	return n > 0, err
}

// MarkSeeded records that the first space has been made, for good.
func (s *State) MarkSeeded(ctx context.Context) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO meta(key, value) VALUES ('seeded', '1') ON CONFLICT (key) DO NOTHING`)
	return err
}

// Storage is what was noted of how much room the spaces take (client/diskuse), "" for
// nothing.
func (s *State) Storage(ctx context.Context) (string, error) {
	var raw string
	err := s.db.QueryRowContext(ctx, `SELECT value FROM meta WHERE key = 'storage'`).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return raw, err
}

// SetStorage notes it.
func (s *State) SetStorage(ctx context.Context, raw string) error {
	_, err := s.db.ExecContext(ctx, `INSERT INTO meta(key, value) VALUES ('storage', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, raw)
	return err
}
