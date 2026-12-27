package localstate

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"

	"petalbook.app/core/internal/osfile"
)

// For a host whose spaces can be found again without this file: it may go on
// without a damaged one.

var (
	errNotOurs = errors.New("the file is not an engine's state: it has tables and no schema version")
	// ErrDamaged is that something is wrong in the file, for who has another database
	// to keep like this one (client/todos).
	ErrDamaged = errors.New("the file is damaged")
)

// Damaged says whether an error, of Open or of a statement, is about what is in the
// file and will be the same the next time. A full disk, a file that cannot be read
// now and one of another version are no damage.
func Damaged(err error) bool {
	if errors.Is(err, errNotOurs) || errors.Is(err, ErrDamaged) {
		return true
	}
	var se *sqlite.Error
	if !errors.As(err, &se) {
		return false
	}
	code := se.Code() & 0xff
	return code == sqlite3.SQLITE_CORRUPT || code == sqlite3.SQLITE_NOTADB || se.Code() == sqlite3.SQLITE_IOERR_SHORT_READ
}

// Check reads the whole file. Its error is Damaged when something is wrong in it.
func (s *State) Check(ctx context.Context) error { return CheckDB(ctx, s.db) }

// CheckDB is State.Check for another database.
func CheckDB(ctx context.Context, db *sql.DB) error {
	var said string
	if err := db.QueryRowContext(ctx, `PRAGMA quick_check(1)`).Scan(&said); err != nil {
		return err
	}
	if said != "ok" {
		return fmt.Errorf("%w: %s", ErrDamaged, said)
	}
	return nil
}

// Fold brings what is in the log beside the file into the file, so that a copy of the
// file alone has everything.
func (s *State) Fold(ctx context.Context) error { return FoldDB(ctx, s.db) }

// FoldDB is State.Fold for another database.
func FoldDB(ctx context.Context, db *sql.DB) error {
	var busy, log, done int
	if err := db.QueryRowContext(ctx, `PRAGMA wal_checkpoint(TRUNCATE)`).Scan(&busy, &log, &done); err != nil {
		return err
	}
	if busy != 0 {
		return errors.New("localstate: the log is in use")
	}
	return nil
}

// ends are what the names of the database's files end in.
var ends = []string{"", "-wal", "-shm"}

// SetAside moves the files of the state at path, which nobody has open, beside it
// under the first name "<path>.damaged-<n>" that is free, and says which. The database
// goes first: without it the others mean nothing, and Tidy moves them after a stop.
func SetAside(path string) (to string, err error) {
	for n := 1; ; n++ {
		to = fmt.Sprintf("%s.damaged-%d", path, n)
		free := true
		for _, end := range ends {
			if _, err := os.Lstat(to + end); err == nil {
				free = false
			} else if !errors.Is(err, fs.ErrNotExist) {
				return "", err
			}
		}
		if free {
			break
		}
	}
	for _, end := range ends {
		if err := osfile.Rename(path+end, to+end); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return "", err
		}
	}
	return to, osfile.SyncDir(filepath.Dir(path))
}

// Tidy sets aside the log of a database that is not there any more: SQLite would
// take it for the log of the one that is made next.
func Tidy(path string) error {
	if _, err := os.Lstat(path); !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	for _, end := range ends[1:] {
		if _, err := os.Lstat(path + end); err == nil {
			_, err := SetAside(path)
			return err
		}
	}
	return nil
}
