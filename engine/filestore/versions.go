package filestore

import (
	"cmp"
	"context"
	"crypto/sha1"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync/atomic"
	"time"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/convert"
	"petalbook.app/core/internal/osfile"
)

// versionsFile is the name of the older versions of a space that the store owns,
// in Options.Kept. Unlike copy.db it cannot be made again: it is only added to,
// and a change of its form has to convert it, never to begin anew.
const versionsFile = "versions.db"

// versionsSteps are the versions of the file. Another one is another step at the end,
// with a sample of it (forms_test.go): what is here is never changed.
var versionsSteps = convert.Steps{First: 1, SQL: []string{versionsSchema}}

// versionsTables are those of the last version.
var versionsTables = []string{"change", "version", "text"}

// versionsSchema:
//
//	change   what was done at once, like a commit: id is 40 hexadecimal digits, made
//	         of the one before and of what changed; at is in Unix milliseconds
//	version  each file a change made another one. was is the earlier path of one
//	         that moved, page the id in the header of a page, blob the content it has
//	         since ('' for one that is gone) and old the one before ('' for a new
//	         one). n counts within the change, what is gone first.
//	text     contents by id, each once, as in copy.db. Those of attachments are not
//	         here: they are files.
const versionsSchema = `
CREATE TABLE change (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, at INTEGER NOT NULL);
CREATE TABLE version (
	change INTEGER NOT NULL, n INTEGER NOT NULL, kind TEXT NOT NULL, path TEXT NOT NULL, was TEXT NOT NULL, page TEXT NOT NULL,
	mode TEXT NOT NULL, size INTEGER NOT NULL, blob TEXT NOT NULL, old TEXT NOT NULL, PRIMARY KEY (change, n)
) WITHOUT ROWID;
CREATE INDEX version_path ON version(path, change, n);
CREATE INDEX version_was ON version(was, change) WHERE was <> '';
CREATE INDEX version_page ON version(page, change, n) WHERE kind = 'removed';
CREATE TABLE text (blob TEXT PRIMARY KEY, size INTEGER NOT NULL, packed INTEGER NOT NULL, data BLOB NOT NULL);
`

// The kinds of a version.
const (
	kindAdded   = "added"
	kindChanged = "changed"
	kindMoved   = "moved" // and perhaps changed
	kindRemoved = "removed"
)

// owned is what a store that owns its space has beside the others. db is nil only
// after it could not be opened again.
type owned struct {
	db *sql.DB
	// damaged: a question found the versions damaged. PutRight puts them aside.
	damaged atomic.Bool
	// behind: copy.db and the versions may not say the same (stateHead), so that
	// PutRight has to compare the space with its newest versions.
	behind atomic.Bool
	// fresh: copy.db was just filled from the folder, whose files were read for that.
	fresh bool
	// distrust: a record could not be read, so that copy.db may be older than the
	// folder.
	distrust bool
}

// version is a row of that table.
type version struct {
	change                int64
	n                     int
	kind                  string
	path, was, page, mode string
	size                  int64
	blob, old             string

	data   []byte // to be kept with it, nil when it is there or is a file's only
	inFile bool   // the text is read from the file when it is added
}

const versionColumns = `change, n, kind, path, was, page, mode, size, blob, old`

func scanVersion(sc interface{ Scan(...any) error }) (v version, err error) {
	err = sc.Scan(&v.change, &v.n, &v.kind, &v.path, &v.was, &v.page, &v.mode, &v.size, &v.blob, &v.old)
	return v, scanned(err)
}

// versionsError is an error of versions.db, which copy.db is not to blame for
// (unusable).
type versionsError struct{ err error }

func (e *versionsError) Error() string { return "the older versions of the space: " + e.err.Error() }
func (e *versionsError) Unwrap() error { return e.err }

// damagedVersions says whether an error is about what is in versions.db. That a
// question is wrong is no damage: this file is not given up for a fault of ours.
func damagedVersions(err error) bool {
	if errors.Is(err, errNewerLayout) {
		return false // it is whole, and that version of the app can read it
	}
	if errors.Is(err, errLayout) || errors.Is(err, errDamaged) {
		return true
	}
	var se *sqlite.Error
	if !errors.As(err, &se) {
		return false
	}
	code := se.Code() & 0xff
	return se.Code() == sqlite3.SQLITE_IOERR_SHORT_READ || code == sqlite3.SQLITE_CORRUPT || code == sqlite3.SQLITE_NOTADB
}

func (s *Store) versionsPath() string { return filepath.Join(s.opt.Kept, versionsFile) }

// openVersions opens versions.db. One that cannot be used is put aside, and
// versions begin with the pages as they are. Hold mu.
func (s *Store) openVersions(ctx context.Context) error {
	s.own.damaged.Store(false)
	db, _, err := openFile(ctx, s.versionsPath(), versionsSteps, versionsTables...)
	if damagedVersions(err) {
		var aside string
		if aside, err = s.versionsAside(err); err != nil {
			return &versionsError{err}
		}
		s.opt.Log("the older versions of the space cannot be used; they are kept, and new ones begin with the pages as they are", "file", aside)
		s.own.behind.Store(true)
		db, _, err = openFile(ctx, s.versionsPath(), versionsSteps, versionsTables...)
	}
	if err != nil {
		return &versionsError{err}
	}
	s.own.db = db
	return nil
}

// versionsAside gives versions.db another name, that none before it has.
func (s *Store) versionsAside(why error) (to string, err error) {
	s.opt.Log("the older versions of the space are damaged", "error", why)
	from := s.versionsPath()
	for i := 1; ; i++ {
		to = fmt.Sprintf("%s.damaged-%d", from, i)
		if olds, err := filepath.Glob(escapeGlob(to) + "*"); err != nil {
			return to, err
		} else if len(olds) == 0 {
			break
		}
	}
	// What is beside it first: without the database SQLite would throw it away. After
	// a stop in between, what is left is an older state, and is compared (behind).
	for _, end := range slices.Backward(dbEnds) {
		if err := osfile.Rename(from+end, to+end); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return to, err
		}
	}
	return to, osfile.SyncDir(filepath.Dir(from))
}

// escapeGlob is a path that filepath.Glob takes as it is, but on Windows, which
// has no way to say that.
func escapeGlob(p string) string {
	if filepath.Separator == '\\' {
		return p
	}
	return strings.NewReplacer(`\`, `\\`, `*`, `\*`, `?`, `\?`, `[`, `\[`).Replace(p)
}

func (s *Store) closeVersions() {
	if s.own != nil && s.own.db != nil {
		s.own.db.Close()
		s.own.db = nil
	}
}

// inVersions calls f with a transaction of versions.db, and once more with new
// versions when these are found damaged. Hold mu.
func (s *Store) inVersions(ctx context.Context, f func(tx *sql.Tx) error) error {
	if s.own.db == nil || s.own.damaged.Load() {
		if err := s.renewVersions(ctx); err != nil {
			return err
		}
	}
	err := inTx(ctx, s.own.db, f)
	if damagedVersions(err) {
		s.own.damaged.Store(true)
		if err := s.renewVersions(ctx); err != nil {
			return err
		}
		err = inTx(ctx, s.own.db, f)
	}
	if err != nil {
		return &versionsError{err}
	}
	return nil
}

// renewVersions opens the versions again, and puts them aside when they were found
// damaged. Hold mu.
func (s *Store) renewVersions(ctx context.Context) error {
	bad := s.own.damaged.Load()
	s.closeVersions()
	if bad {
		s.own.behind.Store(true)
		if _, err := os.Lstat(s.versionsPath()); err == nil {
			if _, err := s.versionsAside(errDamaged); err != nil {
				return &versionsError{err}
			}
		}
	}
	return s.openVersions(ctx)
}

// askVersions has f read the versions. Hold mu, for reading at least.
func (s *Store) askVersions(f func(db asker) error) error {
	if s.own.db == nil {
		return &versionsError{errDamaged}
	}
	err := f(s.own.db)
	if damagedVersions(err) {
		s.own.damaged.Store(true)
	}
	return err
}

// versionText is a content that is kept with the versions. One that is damaged is
// not there; the others are not doubted for it.
func (s *Store) versionText(ctx context.Context, q asker, blob string) (data []byte, ok bool, err error) {
	if data, ok, err = getText(ctx, q, blob); errors.Is(err, errDamaged) {
		s.opt.Log("a text of an older version is damaged", "id", blob, "error", err)
		return nil, false, nil
	}
	return data, ok, err
}

// --- adding -------------------------------------------------------------------

// keepsText says whether the content of the file at p is kept with its versions.
func keepsText(p string) bool { return !strings.HasPrefix(p, "assets/") }

// pageIn is the id in the header of the page at p, "" for what is none.
func pageIn(p string, data []byte) string {
	if id := page.Parse(data).Meta().ID(); isPage(p) && page.ValidID(id) {
		return id
	}
	return ""
}

// lastChange is the newest change, 0 and "" when there is none.
func lastChange(ctx context.Context, q asker) (seq int64, id string, err error) {
	err = q.QueryRowContext(ctx, `SELECT seq, id FROM change ORDER BY seq DESC LIMIT 1`).Scan(&seq, &id)
	if errors.Is(err, sql.ErrNoRows) {
		return 0, "", nil
	}
	return seq, id, scanned(err)
}

// keepVersionText puts a text among those of the versions, in the place of one that
// is damaged.
func (s *Store) keepVersionText(ctx context.Context, tx *sql.Tx, blob string, data []byte) error {
	if _, ok, err := s.versionText(ctx, tx, blob); err != nil || ok {
		return err
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM text WHERE blob = ?`, blob); err != nil {
		return err
	}
	return putText(ctx, tx, blob, data)
}

// addChange adds what changed at once. Nothing changed is no change. odd are files
// that do not hold what their version says (inFile): these are not added.
func (s *Store) addChange(ctx context.Context, tx *sql.Tx, vs []version) (odd []string, err error) {
	seq, before, err := lastChange(ctx, tx)
	if err != nil {
		return nil, err
	}
	seq++
	at := s.opt.Now().UnixMilli()
	// What is gone comes first: a path can be left and taken in one change.
	slices.SortStableFunc(vs, func(a, b version) int {
		return cmp.Or(cmp.Compare(b2i(a.kind != kindRemoved), b2i(b.kind != kindRemoved)), strings.Compare(a.path, b.path))
	})
	h := sha1.New()
	fmt.Fprintf(h, "change %q %d %d\n", before, seq, at)
	n := 0
	for _, v := range vs {
		if v.inFile {
			if v.data = s.textAt(v.path, v.blob); v.data == nil {
				odd = append(odd, v.path)
				continue
			}
		}
		n++
		v.change, v.n = seq, n
		fmt.Fprintf(h, "%s %q %q %s %s %s\n", v.kind, v.path, v.was, v.page, v.blob, v.old)
		if v.data != nil && v.blob != "" && keepsText(v.path) {
			if err := s.keepVersionText(ctx, tx, v.blob, v.data); err != nil {
				return nil, err
			}
		}
		if _, err := tx.ExecContext(ctx, `INSERT INTO version (`+versionColumns+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			v.change, v.n, v.kind, v.path, v.was, v.page, v.mode, v.size, v.blob, v.old); err != nil {
			return nil, err
		}
	}
	if n == 0 {
		return odd, nil
	}
	_, err = tx.ExecContext(ctx, `INSERT INTO change (seq, id, at) VALUES (?, ?, ?)`, seq, hex.EncodeToString(h.Sum(nil)), at)
	return odd, err
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

// --- asking -------------------------------------------------------------------

// versionBefore is the newest version of the file at p that comes before the n-th of
// a change.
func versionBefore(ctx context.Context, q asker, p string, change int64, n int) (version, bool, error) {
	v, err := scanVersion(q.QueryRowContext(ctx, `SELECT `+versionColumns+` FROM version WHERE path = ? AND (change, n) < (?, ?) ORDER BY change DESC, n DESC LIMIT 1`, p, change, n))
	if errors.Is(err, sql.ErrNoRows) {
		return version{}, false, nil
	}
	return v, err == nil, err
}

// fileAt is the file that was at p after a change, ok false for none.
func fileAt(ctx context.Context, q asker, p string, change int64) (version, bool, error) {
	v, ok, err := versionBefore(ctx, q, p, change+1, 0)
	if err != nil || !ok || v.kind == kindRemoved {
		return version{}, false, err
	}
	// Did it move away since? In the change it came with, it took the place of the
	// one that did.
	var left bool
	err = q.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM version WHERE was = ? AND was <> '' AND change > ? AND change <= ?)`, p, v.change, change).Scan(&left)
	return v, err == nil && !left, scanned(err)
}

// filesAt are all files there were after a change, by path.
func filesAt(ctx context.Context, q asker, change int64) (map[string]version, error) {
	rs, err := q.QueryContext(ctx, `SELECT `+versionColumns+` FROM version WHERE change <= ? ORDER BY change, n`, change)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	out := map[string]version{}
	var one []version
	apply := func() {
		for _, v := range one {
			if v.kind == kindRemoved {
				delete(out, v.path)
			} else if v.was != "" {
				delete(out, v.was)
			}
		}
		for _, v := range one {
			if v.kind != kindRemoved {
				out[v.path] = v
			}
		}
		one = one[:0]
	}
	for rs.Next() {
		v, err := scanVersion(rs)
		if err != nil {
			return nil, err
		}
		if len(one) > 0 && one[0].change != v.change {
			apply()
		}
		one = append(one, v)
	}
	apply()
	return out, rs.Err()
}

// changeOf is the change of a reference: "" and HEAD are the newest one, an id the
// one it names, and with a ^ the one before that. ok is false for none.
func changeOf(ctx context.Context, q asker, ref string) (seq int64, id string, ok bool, err error) {
	name, before := strings.CutSuffix(ref, "^")
	if name == "" || name == "HEAD" {
		seq, id, err = lastChange(ctx, q)
	} else {
		id = name
		err = q.QueryRowContext(ctx, `SELECT seq FROM change WHERE id = ?`, name).Scan(&seq)
	}
	if err == nil && before && seq > 0 {
		err = q.QueryRowContext(ctx, `SELECT seq, id FROM change WHERE seq < ? ORDER BY seq DESC LIMIT 1`, seq).Scan(&seq, &id)
	}
	if errors.Is(err, sql.ErrNoRows) {
		return 0, "", false, nil
	}
	return seq, id, err == nil && seq > 0, scanned(err)
}

// fileHistory is FileHistory of gitstore.Versions. It follows a file through its
// moves, and a page that was deleted and is there again by its id.
func (s *Store) fileHistory(ctx context.Context, q asker, h gitstore.HistoryQuery) (out []gitstore.Version, next *gitstore.Cursor, err error) {
	limit := h.Limit
	if limit < 1 {
		limit = 30
	}
	ref, p, n := h.Start, h.Path, 0
	if h.After != nil {
		ref, p, n = h.After.Head, h.After.Path, h.After.Skip
	}
	change, _, ok, err := changeOf(ctx, q, ref)
	if err != nil {
		return nil, nil, err
	} else if !ok && h.After != nil {
		return nil, nil, gitstore.ErrBadCursor
	} else if !ok {
		return nil, nil, nil
	}
	if n++; n == 1 { // all of the change
		change, n = change+1, 0
	}
	for { // each one is older than the one before
		v, ok, err := versionBefore(ctx, q, p, change, n)
		if err != nil {
			return nil, nil, err
		}
		if !ok {
			break
		}
		blob := cmp.Or(v.blob, v.old)
		wanted := true
		if h.Accept != nil {
			data, ok, err := s.versionText(ctx, q, blob)
			if err != nil {
				return nil, nil, err
			}
			wanted = ok && h.Accept(p, data)
		}
		if wanted {
			g := gitstore.Version{Path: p, From: v.was, Rev: v.blob, OldID: v.old, NewID: v.blob}
			var at int64
			if err := q.QueryRowContext(ctx, `SELECT id, at FROM change WHERE seq = ?`, v.change).Scan(&g.Commit, &at); errors.Is(err, sql.ErrNoRows) {
				return nil, nil, fmt.Errorf("%w: a version is of no change", errDamaged)
			} else if err != nil {
				return nil, nil, scanned(err)
			}
			g.Time = time.UnixMilli(at).UTC()
			switch v.kind {
			case kindAdded:
				g.Status = 'A'
			case kindRemoved:
				g.Status = 'D'
			case kindMoved:
				g.Status = 'R'
				if v.blob == v.old {
					g.Similarity = 100
				}
			default:
				g.Status = 'M'
			}
			if len(out) == limit {
				// Skip says where in its change the next one is.
				return out, &gitstore.Cursor{Head: g.Commit, Path: p, Skip: v.n, Last: out[limit-1].Commit}, nil
			}
			out = append(out, g)
		}
		switch change, n = v.change, v.n; {
		case v.kind == kindMoved:
			p, n = v.was, 0 // as it was before the change
		case v.kind == kindAdded && v.page != "":
			gone, err := scanVersion(q.QueryRowContext(ctx, `SELECT `+versionColumns+` FROM version WHERE kind = 'removed' AND page = ? AND (change, n) < (?, ?) ORDER BY change DESC, n DESC LIMIT 1`, v.page, v.change, v.n))
			if err == nil {
				p, change, n = gone.path, gone.change, gone.n+1
			} else if !errors.Is(err, sql.ErrNoRows) {
				return nil, nil, err
			}
		}
	}
	return out, nil, nil
}

// removals are the attachments that went, below dir, the newest first.
func removals(ctx context.Context, q asker, dir string) (out []gitstore.Removal, err error) {
	rs, err := q.QueryContext(ctx, `SELECT c.id, c.at, v.path, v.old FROM version v JOIN change c ON c.seq = v.change
		WHERE v.kind = 'removed' AND v.path > ? AND v.path < ? ORDER BY v.change DESC, v.n`, dir+"/", dir+"0")
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	for rs.Next() {
		var r gitstore.Removal
		var at int64
		if err := rs.Scan(&r.Commit, &at, &r.Path, &r.OldID); err != nil {
			return nil, scanned(err)
		}
		r.Time = time.UnixMilli(at).UTC()
		out = append(out, r)
	}
	return out, rs.Err()
}

// addedTimes is when each file below dir came, the last time it did.
func addedTimes(ctx context.Context, q asker, dir string) (map[string]time.Time, error) {
	rs, err := q.QueryContext(ctx, `SELECT v.path, MAX(c.at) FROM version v JOIN change c ON c.seq = v.change
		WHERE v.kind IN ('added', 'moved') AND v.path > ? AND v.path < ? GROUP BY v.path`, dir+"/", dir+"0")
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	out := map[string]time.Time{}
	for rs.Next() {
		var p string
		var at int64
		if err := rs.Scan(&p, &at); err != nil {
			return nil, scanned(err)
		}
		out[p] = time.UnixMilli(at).UTC()
	}
	return out, rs.Err()
}
