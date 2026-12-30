package localstate

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"

	"petalbook.app/core/internal/convert"
	"petalbook.app/core/internal/sqlitefile"
)

var (
	// ErrVersion: the file is of a version that this engine does not read, and does not
	// convert either. It is convert.ErrNewer too when a later one made it.
	ErrVersion = errors.New("the file is of another schema version")
	// errUnconverted: Look found a file that Open would convert. That is no lasting
	// error: there was no room for it, say.
	errUnconverted = errors.New("the file is of an earlier version and could not be converted yet")
)

// Busy says whether an error is that another program has the file.
func Busy(err error) bool {
	var se *sqlite.Error
	if !errors.As(err, &se) {
		return false
	}
	code := se.Code() & 0xff
	return code == sqlite3.SQLITE_BUSY || code == sqlite3.SQLITE_LOCKED
}

// Lasting says whether an error, of Open or of what reads the file afterwards, will be
// the same however often it is tried: Damaged, ErrVersion, a table that is missing, or a
// value that is none. A conversion that failed is none of it: what is in the file is whole.
func Lasting(err error) bool {
	if Damaged(err) || errors.Is(err, ErrVersion) || errors.As(err, new(*json.SyntaxError)) || errors.As(err, new(*json.UnmarshalTypeError)) {
		return true
	}
	if errors.Is(err, convert.ErrFailed) {
		return false
	}
	// (What database/sql says of a value of another type has no type of its own.)
	if err != nil && strings.Contains(err.Error(), "sql: Scan error") {
		return true
	}
	var se *sqlite.Error
	return errors.As(err, &se) && se.Code()&0xff == sqlite3.SQLITE_ERROR
}

// Look opens the file to read it only, for when Open fails: also on a full disk, or
// where the file may not be written. Nothing is made or changed, and every write is an
// error. Nobody else in this process has the file.
func Look(ctx context.Context, path string) (*State, error) {
	if _, err := os.Stat(path); err != nil {
		return nil, err
	}
	abs, err := filepath.Abs(path)
	if err != nil {
		return nil, err
	}
	query := "mode=ro&_pragma=busy_timeout(2000)&_pragma=query_only(1)"
	// SQLite makes a file beside a database with a log, to read it, and that takes room.
	// Without a log, or with the empty one that an Open without room leaves, everything is
	// in the file itself.
	switch log, err := os.Stat(abs + "-wal"); {
	case errors.Is(err, fs.ErrNotExist), err == nil && log.Size() == 0:
		query += "&immutable=1"
	case err != nil:
		return nil, err
	}
	uri, err := sqlitefile.URI(abs, query)
	if err != nil {
		return nil, err
	}
	db, err := sql.Open("sqlite", uri)
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1)
	v, err := steps.Check(ctx, db)
	if err = refused(err); err == nil && v == 0 {
		err = fmt.Errorf("%w: it is empty", ErrVersion)
	} else if err == nil && v != Version {
		err = fmt.Errorf("%w: it is of version %d", errUnconverted, v)
	}
	if err != nil {
		db.Close()
		return nil, fmt.Errorf("localstate: %s: %w", abs, refused(steps.Refused(ctx, abs, err)))
	}
	return &State{db: db}, nil
}
