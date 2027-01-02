// Package convert brings a file of an earlier version of the app to the form of this
// one. It is for the files that hold what is nowhere else: they are never made anew
// for being of another version. Files that can be made again need none of this.
//
// A database carries its version (PRAGMA user_version). All that is missing is done in
// one transaction, so a stop anywhere leaves the file as it was or converted, and the
// next start goes on from there. When a step fails, or the disk is full, nothing of it
// stays.
package convert

import (
	"context"
	"database/sql"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"os"
	"strconv"
	"time"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"

	"petalbook.app/core/internal/sqlitefile"
)

var (
	// ErrNewer: a later version of the app made the file. It is whole, and is left as it
	// is: the person has to update the app. Every store on the device says it with this
	// one error, whatever the form of its file.
	ErrNewer = errors.New("a newer version of the app made the file")
	// ErrOlder: the file is of a version from before the first that is converted.
	ErrOlder = errors.New("the file is of a version that is not converted any more")
	// ErrNoVersion: a database that has something in it, and no version: none of ours.
	ErrNoVersion = errors.New("the database has tables and no version")
	// ErrFailed: a step could not be done, for whatever reason, which is wrapped too. All
	// is still in the file as it was, and another build of the app may convert it.
	ErrFailed = errors.New("the database could not be converted")
)

// Steps are the versions of a database. The first statement makes version First in an
// empty file, and each one after it makes the next version of what the one before it
// left. A new file has all of them done as well, so it cannot differ from one that was
// converted.
//
// What is in a step is never changed, as files on people's devices have had it: another
// version is another step at the end. converttest.Kept fails when that is forgotten.
type Steps struct {
	First int
	SQL   []string
}

// Version is the one this build reads and writes.
func (s Steps) Version() int { return s.First + len(s.SQL) - 1 }

// Check says of which version a database is, 0 for an empty one. The error is ErrNewer,
// ErrOlder or ErrNoVersion for one that Do refuses. It writes nothing.
func (s Steps) Check(ctx context.Context, q Queryer) (v int, err error) {
	if err := q.QueryRowContext(ctx, `PRAGMA user_version`).Scan(&v); err != nil {
		return 0, err
	}
	switch {
	case v > s.Version():
		return v, fmt.Errorf("%w: it is of version %d, this app reads up to %d", ErrNewer, v, s.Version())
	case v < 0:
		return v, fmt.Errorf("%w: %d", ErrNoVersion, v)
	case v == 0:
		var n int
		if err := q.QueryRowContext(ctx, `SELECT COUNT(*) FROM sqlite_master`).Scan(&n); err != nil {
			return 0, err
		}
		if n != 0 {
			return 0, ErrNoVersion
		}
	case v < s.First:
		return v, fmt.Errorf("%w: it is of version %d, the first that is converted is %d", ErrOlder, v, s.First)
	}
	return v, nil
}

// Refused is the error of an open that failed with err: ErrNewer when a later version of
// the app made the file. SQLite may have said before anybody asked for the version that
// the file is damaged, as its tables are written in a way that it does not know yet. So
// ask this before a file is taken for damaged. The file is closed by now.
func (s Steps) Refused(ctx context.Context, path string, err error) error {
	var se *sqlite.Error
	if !errors.As(err, &se) {
		return err
	}
	switch se.Code() & 0xff {
	case sqlite3.SQLITE_CORRUPT:
	case sqlite3.SQLITE_NOTADB, sqlite3.SQLITE_ERROR:
		// A later SQLite may have written it in a format that this one does not read at all.
		if v, ok := headerVersion(path); ok && v > s.Version() {
			return fmt.Errorf("%w: it is of version %d, this app reads up to %d (%v)", ErrNewer, v, s.Version(), err) // no damage either
		}
		return err
	default:
		return err
	}
	// Nothing is set on this connection: that reads the tables, and this alone does not.
	uri, uerr := sqlitefile.URI(path, "mode=rw&_pragma=busy_timeout(2000)")
	if uerr != nil {
		return err
	}
	db, oerr := sql.Open("sqlite", uri)
	if oerr != nil {
		return err
	}
	defer db.Close()
	// Whoever asked may be gone by now: that is not to decide it.
	ctx, stop := context.WithTimeout(context.WithoutCancel(ctx), 5*time.Second)
	defer stop()
	var v int
	if qerr := db.QueryRowContext(ctx, `PRAGMA user_version`).Scan(&v); qerr != nil {
		return fmt.Errorf("%w (asked for the version after: %v)", qerr, err) // it is no damage unless this is
	}
	if v <= s.Version() {
		return err
	}
	return fmt.Errorf("%w: it is of version %d, this app reads up to %d (%v)", ErrNewer, v, s.Version(), err)
}

// headerVersion is the user_version in the first page of the file, read without SQLite.
// What only the write-ahead log has is not seen: that is no reason to call a file newer.
func headerVersion(path string) (int, bool) {
	f, err := os.Open(path)
	if err != nil {
		return 0, false
	}
	defer f.Close()
	var head [100]byte
	if _, err := io.ReadFull(f, head[:]); err != nil || string(head[:16]) != "SQLite format 3\x00" {
		return 0, false
	}
	// These three are the same in every file. Else it is damage that left the first words.
	if head[21] != 64 || head[22] != 32 || head[23] != 32 {
		return 0, false
	}
	return int(int32(binary.BigEndian.Uint32(head[60:64]))), true
}

// Queryer is what a database and a transaction both are.
type Queryer interface {
	QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row
}

// Do brings the database of tx to Version. from is the version it had, 0 for an empty
// one, which is made. After an error the caller takes tx back.
func (s Steps) Do(ctx context.Context, tx *sql.Tx) (from int, err error) {
	from, err = s.Check(ctx, tx)
	if err != nil || from == s.Version() {
		return from, err
	}
	next := 0
	if from != 0 {
		next = from - s.First + 1
	}
	for i := next; i < len(s.SQL); i++ {
		if _, err := tx.ExecContext(ctx, s.SQL[i]); err != nil {
			return from, fmt.Errorf("%w: version %d, from %d: %w", ErrFailed, s.First+i, from, err)
		}
	}
	// PRAGMA takes no parameters.
	if _, err = tx.ExecContext(ctx, `PRAGMA user_version = `+strconv.Itoa(s.Version())); err != nil {
		return from, fmt.Errorf("%w: %w", ErrFailed, err)
	}
	return from, nil
}
