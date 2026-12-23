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

	_ "modernc.org/sqlite" // the driver

	"petalbook.app/core/internal/osfile"
	"petalbook.app/core/internal/sqlitefile"
)

// layoutVersion is that of copy.db. A file of another one is not changed but
// built anew from the folder (rebuild.go): it holds nothing of the person's.
const layoutVersion = 1

// schema: only what the server has. What is not sent is in the records.
//
//	file    each page by its id, each other file by its path. commit_id is the
//	        commit it is from, '' while that is not confirmed. here is 0 for what
//	        is listed and not in the folder: attachments, links.
//	text    contents by id, that the other tables refer to; packed says whether
//	        they are compressed
//	state   tip and flags, by name
const schema = `
CREATE TABLE file (
	key TEXT PRIMARY KEY, path TEXT NOT NULL, mode TEXT NOT NULL, size INTEGER NOT NULL, blob TEXT NOT NULL, commit_id TEXT NOT NULL,
	here INTEGER NOT NULL
) WITHOUT ROWID;
CREATE INDEX file_path ON file(path);
CREATE INDEX file_blob ON file(blob);
CREATE TABLE text (blob TEXT PRIMARY KEY, size INTEGER NOT NULL, packed INTEGER NOT NULL, data BLOB NOT NULL);
CREATE TABLE state (name TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`

// errLayout: the database is of another layout, or no database of this package.
var errLayout = errors.New("the database is of another layout")

// openDB opens copy.db, made when it is not there. made says that it is new.
func openDB(ctx context.Context, path string) (db *sql.DB, made bool, err error) {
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
		if v == layoutVersion {
			return nil
		}
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master`).Scan(&tables); err != nil {
			return err
		}
		if v != 0 || tables != 0 {
			return errLayout
		}
		made = true
		_, err := tx.ExecContext(ctx, schema+fmt.Sprintf("PRAGMA user_version = %d;", layoutVersion))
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

// setAside gives copy.db, with what SQLite keeps beside it, another name.
func setAside(path string) error {
	for i := 1; ; i++ {
		to := fmt.Sprintf("%s.old-%d", path, i)
		if _, err := os.Lstat(to); err == nil {
			continue
		} else if !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		// The database first: what is beside it means nothing without it.
		for _, end := range []string{"", "-wal", "-shm"} {
			if err := osfile.Rename(path+end, to+end); err != nil && !errors.Is(err, fs.ErrNotExist) {
				return err
			}
		}
		return osfile.SyncDir(filepath.Dir(path))
	}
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

const rowColumns = `key, path, mode, size, blob, commit_id, here`

func scanRow(sc interface{ Scan(...any) error }) (r row, err error) {
	err = sc.Scan(&r.key, &r.side.Path, &r.side.Mode, &r.side.Size, &r.side.Blob, &r.side.Commit, &r.here)
	return r, err
}

func putRow(ctx context.Context, q asker, r row) error {
	_, err := q.ExecContext(ctx, `INSERT OR REPLACE INTO file (`+rowColumns+`) VALUES (?, ?, ?, ?, ?, ?, ?)`,
		r.key, r.side.Path, r.side.Mode, r.side.Size, r.side.Blob, r.side.Commit, r.here)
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
		return nil, false, err
	}
	if packed {
		out := bytes.NewBuffer(make([]byte, 0, size))
		if _, err := io.Copy(out, flate.NewReader(bytes.NewReader(data))); err != nil {
			return nil, false, fmt.Errorf("a text of the copy cannot be read: %w", err)
		}
		data = out.Bytes()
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
