package filestore

import (
	"bytes"
	"compress/flate"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	_ "modernc.org/sqlite" // the driver

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/osfile"
	"petalbook.app/core/internal/sqlitefile"
)

// layoutVersion is that of copy.db. A file of another one is not changed but
// built anew from the folder (rebuild.go): it holds nothing of the person's.
const layoutVersion = 1

// schema: only what the server has. What is not sent is in the records.
//
//	file    each page by its id, each other file by its path. commit_id is the
//	        commit it is from, '' while that is not confirmed, and change_id the
//	        change it was sent in when that commit has something else (side.Change).
//	        here is 0 for what is listed and not in the folder: attachments, links.
//	text    contents by id, that the other tables refer to; packed says whether
//	        they are compressed
//	theirs  the server's newer version of what is left alone here; blocked is for
//	        its name only
//	move    the note of a batch (place.go): each path that changes, with the
//	        content that was there, '' for none
//	coming  a set that is being received (receive.go), and what of it is not
//	        placed yet
//	was     the pages' texts that were replaced, and when, in Unix seconds
//	ahead   what an answer has brought further than the tip (answer.go): pages by
//	        their keys, and other files with what the server had at the tip, a
//	        blob '' for nothing
//	state   tip and flags, by name
const schema = `
CREATE TABLE file (
	key TEXT PRIMARY KEY, path TEXT NOT NULL, mode TEXT NOT NULL, size INTEGER NOT NULL, blob TEXT NOT NULL, commit_id TEXT NOT NULL,
	change_id TEXT NOT NULL, here INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX file_path ON file(path);
CREATE INDEX file_blob ON file(blob);
CREATE TABLE text (blob TEXT PRIMARY KEY, size INTEGER NOT NULL, packed INTEGER NOT NULL, data BLOB NOT NULL);
CREATE TABLE theirs (
	key TEXT PRIMARY KEY, path TEXT NOT NULL, mode TEXT NOT NULL, size INTEGER NOT NULL, blob TEXT NOT NULL, commit_id TEXT NOT NULL,
	gone INTEGER NOT NULL, blocked INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE move (path TEXT PRIMARY KEY, blob TEXT NOT NULL) WITHOUT ROWID;
CREATE TABLE coming (
	name TEXT PRIMARY KEY, page TEXT NOT NULL, mode TEXT NOT NULL, size INTEGER NOT NULL, blob TEXT NOT NULL, deleted INTEGER NOT NULL,
	part INTEGER NOT NULL
) WITHOUT ROWID;
CREATE TABLE was (blob TEXT NOT NULL, key TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (blob, key)) WITHOUT ROWID;
CREATE TABLE ahead (
	key TEXT PRIMARY KEY, mode TEXT NOT NULL, size INTEGER NOT NULL, blob TEXT NOT NULL
) WITHOUT ROWID;
CREATE TABLE state (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`

// errLayout: the database is of another layout, or no database of this package.
var errLayout = errors.New("the database is of another layout")

// errNewerLayout is an errLayout: a later version of this package made it.
var errNewerLayout = fmt.Errorf("%w, of a newer version of the app", errLayout)

// errDamaged: what is in the database cannot be right, though SQLite reads it.
var errDamaged = errors.New("the database is damaged")

// scanned is the error of a Scan: a value of a kind that no column has is damage.
func scanned(err error) error {
	if err != nil && strings.Contains(err.Error(), "Scan error") {
		return fmt.Errorf("%w: %w", errDamaged, err)
	}
	return err
}

// openDB opens copy.db, made when it is not there. made says that it is new.
func openDB(ctx context.Context, path string) (db *sql.DB, made bool, err error) {
	return openFile(ctx, path, layoutVersion, schema, copyTables...)
}

// copyTables are the tables of copy.db.
var copyTables = []string{"file", "text", "theirs", "move", "coming", "was", "ahead", "state"}

// openFile opens a database of a layout with these tables, made when it is not
// there.
func openFile(ctx context.Context, path string, layout int, schema string, names ...string) (db *sql.DB, made bool, err error) {
	// One connection: SQLite has one writer anyway. FULL and, on Apple's systems,
	// fullfsync: a note has to be on the disk before the first file is touched.
	uri, err := sqlitefile.URI(path, "_pragma=journal_mode(WAL)&_pragma=synchronous(FULL)&_pragma=fullfsync(1)&_pragma=checkpoint_fullfsync(1)"+
		"&_pragma=busy_timeout(10000)&_txlock=immediate")
	if err != nil {
		return nil, false, err
	}
	if db, err = sql.Open("sqlite", uri); err != nil {
		return nil, false, err
	}
	db.SetMaxOpenConns(1)
	defer func() {
		if err != nil {
			db.Close()
			db = nil
		}
	}()
	err = inTx(ctx, db, func(tx *sql.Tx) error {
		var v, tables int
		if err := tx.QueryRowContext(ctx, `PRAGMA user_version`).Scan(&v); err != nil {
			return err
		}
		if v == layout {
			return checkLayout(ctx, tx, layout, names)
		}
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master`).Scan(&tables); err != nil {
			return err
		}
		if v > layout {
			return errNewerLayout
		} else if v != 0 || tables != 0 {
			return errLayout
		}
		made = true
		_, err := tx.ExecContext(ctx, schema+fmt.Sprintf("PRAGMA user_version = %d;", layout))
		return err
	})
	if err != nil {
		return db, false, err
	}
	if made {
		err = osfile.SyncDir(filepath.Dir(path))
	}
	return db, made, err
}

// lookDB opens copy.db to read it only.
func lookDB(ctx context.Context, path string) (*sql.DB, error) {
	if _, err := os.Stat(path); err != nil {
		return nil, err // not made by looking
	}
	uri, err := sqlitefile.URI(path, "mode=ro&_pragma=busy_timeout(10000)&_pragma=query_only(1)")
	if err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", uri)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	if err := checkLayout(ctx, db, layoutVersion, copyTables); err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

// checkLayout says whether a database is of this layout, with all its tables.
func checkLayout(ctx context.Context, q asker, layout int, names []string) error {
	var v, tables int
	if err := q.QueryRowContext(ctx, `PRAGMA user_version`).Scan(&v); err != nil {
		return err
	}
	if err := q.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name IN ('`+strings.Join(names, "', '")+`')`).Scan(&tables); err != nil {
		return err
	}
	if v != layout || tables != len(names) {
		return errLayout
	}
	return nil
}

// oldExt is added to the name of a copy.db that could not be used. One is kept:
// nothing in it is not elsewhere, so it is there only to be looked into.
const oldExt = ".old"

// setAside gives copy.db, with what SQLite keeps beside it, another name.
func setAside(path string) error {
	if err := dropOld(path); err != nil {
		return err
	}
	// The database first: without it what is beside it means nothing, and SQLite
	// throws it away. The other way round a stop would leave an older state.
	for _, end := range dbEnds {
		if err := osfile.Rename(path+end, path+oldExt+end); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	return osfile.SyncDir(filepath.Dir(path))
}

// dbEnds are what the names of a database's files end in.
var dbEnds = []string{"", "-wal", "-shm"}

func dropOld(path string) error {
	for _, end := range dbEnds {
		if err := os.Remove(path + oldExt + end); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	return nil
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

// asker is what the database and a transaction both are.
type asker interface {
	ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error)
	QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// row is a line of the table file.
type row struct {
	key  key
	side side
	here bool
}

const rowColumns = `key, path, mode, size, blob, commit_id, change_id, here`

func scanRow(sc interface{ Scan(...any) error }) (r row, err error) {
	err = sc.Scan(&r.key, &r.side.Path, &r.side.Mode, &r.side.Size, &r.side.Blob, &r.side.Commit, &r.side.Change, &r.here)
	return r, scanned(err)
}

func putRow(ctx context.Context, q asker, r row) error {
	_, err := q.ExecContext(ctx, `INSERT OR REPLACE INTO file (`+rowColumns+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		r.key, r.side.Path, r.side.Mode, r.side.Size, r.side.Blob, r.side.Commit, r.side.Change, r.here)
	return err
}

// oneRow is the line that where names, ok false when there is none.
func oneRow(ctx context.Context, q asker, where string, args ...any) (r row, ok bool, err error) {
	r, err = scanRow(q.QueryRowContext(ctx, `SELECT `+rowColumns+` FROM file WHERE `+where, args...))
	if errors.Is(err, sql.ErrNoRows) {
		return row{}, false, nil
	}
	return r, err == nil, err
}

func rows(ctx context.Context, q asker, where string, args ...any) ([]row, error) {
	rs, err := q.QueryContext(ctx, `SELECT `+rowColumns+` FROM file `+where, args...)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	var out []row
	for rs.Next() {
		r, err := scanRow(rs)
		if err != nil {
			return nil, err
		}
		out = append(out, r)
	}
	return out, rs.Err()
}

func putText(ctx context.Context, q asker, blob string, data []byte) error {
	var buf bytes.Buffer
	w, err := flate.NewWriter(&buf, flate.BestSpeed)
	if err != nil {
		return err
	}
	w.Write(data)
	w.Close()
	packed, stored := true, buf.Bytes()
	if len(stored) >= len(data) {
		packed, stored = false, data
	}
	if stored == nil {
		stored = []byte{}
	}
	_, err = q.ExecContext(ctx, `INSERT OR IGNORE INTO text (blob, size, packed, data) VALUES (?, ?, ?, ?)`, blob, len(data), packed, stored)
	return err
}

// getText is a content by its id, ok false when it is not here.
func getText(ctx context.Context, q asker, blob string) (data []byte, ok bool, err error) {
	var size int64
	var packed bool
	err = q.QueryRowContext(ctx, `SELECT size, packed, data FROM text WHERE blob = ?`, blob).Scan(&size, &packed, &data)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, false, nil
	} else if err != nil {
		return nil, false, scanned(err)
	}
	if packed {
		out := bytes.NewBuffer(make([]byte, 0, size))
		if _, err := io.Copy(out, flate.NewReader(bytes.NewReader(data))); err != nil {
			return nil, false, fmt.Errorf("%w: a text cannot be read: %w", errDamaged, err)
		}
		data = out.Bytes()
	}
	if gitstore.BlobID(data) != blob {
		return nil, false, fmt.Errorf("%w: a text is not the one it is named", errDamaged)
	}
	if data == nil {
		data = []byte{}
	}
	return data, true, nil
}

func getState(ctx context.Context, q asker, name string) (v string, err error) {
	err = q.QueryRowContext(ctx, `SELECT value FROM state WHERE name = ?`, name).Scan(&v)
	if errors.Is(err, sql.ErrNoRows) {
		return "", nil
	}
	return v, err
}

func setState(ctx context.Context, q asker, name, v string) error {
	_, err := q.ExecContext(ctx, `INSERT OR REPLACE INTO state (name, value) VALUES (?, ?)`, name, v)
	return err
}
