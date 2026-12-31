package filestore

import (
	"bytes"
	"cmp"
	"context"
	"crypto/sha256"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/convert"
	"petalbook.app/core/internal/osfile"
)

// Own keeps a space that is on this device and nowhere else. It is the store of
// this package with three things turned round:
//
//   - Nobody waits for a server. A change is over once it is in the files, in the
//     older versions (versions.go) and in copy.db, in this order, each on the disk
//     before the next; then its record goes. The journal and the records make every
//     change whole after a stop, and to add a version twice adds it once.
//   - The folder is the truth. When copy.db is lost it is filled from the files,
//     and a file it does not know is taken in, never put aside.
//   - Attachments are its own as well: nobody else has them. One that is removed is
//     kept in the folder removed for removedFor, as a file.
//
// In Options.Kept are versions.db and removed; they cannot be made again, unlike
// what is in Options.State and Options.Unsent. Options.Space, Owner and Tip are not
// needed.
//
// It is a gitstore.Keeper and gitstore.Versions, for space.Options.Store, and not a
// gitstore.Taker. Its commits are its changes, one for each transaction of the
// space, with no author.
type Own struct {
	gitstore.Keeper
	s *Store
}

var (
	_ gitstore.Keeper   = (*Own)(nil)
	_ gitstore.Versions = (*Own)(nil)
	_ io.Closer         = (*Own)(nil)
)

// NewOwn is the store of a space that this device owns. Like New it opens nothing
// yet. Options.Look is not for it.
func NewOwn(o Options) *Own {
	s := New(o)
	s.own = &owned{}
	return &Own{Keeper: s, s: s}
}

const (
	// removedDir is the folder in Options.Kept of the attachments that were removed:
	// <the day, in UTC>/<the content's id>.
	removedDir = "removed"
	// removedFor is how long one stays there: the 30 days it is offered for
	// (engine/space, AttachmentRemovedFor), and a day for each end of them.
	removedFor = 32 * 24 * time.Hour
	dayForm    = "2006-01-02"
)

// stateHead, in copy.db, is the newest change it is in step with. Without it, or
// with another one, the space is compared with its versions.
const stateHead = "head"

// Close closes both databases.
func (o *Own) Close() error { return o.s.Close() }

// Fold writes the logs of both databases into their files, so that a copy of the
// files alone has everything.
func (o *Own) Fold(ctx context.Context) error {
	s := o.s
	if err := s.mayWrite(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return errClosed
	}
	var errs []error
	for _, db := range []*sql.DB{s.own.db, s.db} {
		if db == nil {
			continue // it is made anew by the next change
		}
		var busy, log, done int
		if err := db.QueryRowContext(ctx, `PRAGMA wal_checkpoint(TRUNCATE)`).Scan(&busy, &log, &done); err != nil {
			errs = append(errs, err)
		} else if busy != 0 {
			errs = append(errs, errors.New("a database of the space is in use, and its log could not be written into it"))
		}
	}
	return errors.Join(errs...)
}

// beginOwn opens both databases. Hold mu.
func (s *Store) beginOwn(ctx context.Context) error {
	if err := makeDir(s.opt.Kept); err != nil {
		return err
	}
	s.closeVersions() // of an attempt before
	if err := s.openVersions(ctx); err != nil {
		return err
	}
	var err error
	if s.own.distrust {
		err = s.rebuild(ctx, nil)
	} else {
		err = s.openOrRebuild(ctx)
	}
	if err == nil {
		s.own.distrust = false
		err = s.sound(ctx, nil, func() error { return s.lookBehind(ctx) })
	}
	if err == nil && s.own.behind.Load() && !s.own.fresh {
		// Which of the two is the older one is not known, and the folder is newer than
		// either: copy.db says nothing against it.
		err = s.rebuild(ctx, nil)
	}
	return err
}

// ownSchema is what copy.db has besides when the store owns the space:
//
//	seen  when each file was last changed, in Unix nanoseconds, as it was when it
//	      was noted. One with another time is read at the next start: nobody else
//	      writes in the folder, but a backup that is put back can have files that
//	      are newer than the databases.
const ownSchema = `
CREATE TABLE seen (path TEXT PRIMARY KEY, at INTEGER NOT NULL) WITHOUT ROWID;
`

// openCopy opens copy.db.
func (s *Store) openCopy(ctx context.Context) (*sql.DB, error) {
	sql, tables := schema, copyTables
	if s.own != nil {
		sql, tables = schema+ownSchema, append(slices.Clone(tables), "seen")
	}
	// One step: a file of an earlier layout is built anew.
	db, _, err := openFile(ctx, s.dbPath(), convert.Steps{First: layoutVersion, SQL: []string{sql}}, tables...)
	return db, err
}

// saw notes when the file at p was last changed.
func (s *Store) saw(ctx context.Context, q asker, p string) error {
	fi, err := os.Lstat(s.abs(p))
	if gone(err) {
		_, err = q.ExecContext(ctx, `DELETE FROM seen WHERE path = ?`, p)
		return err
	} else if err != nil {
		return err
	}
	_, err = q.ExecContext(ctx, `INSERT OR REPLACE INTO seen (path, at) VALUES (?, ?)`, p, fi.ModTime().UnixNano())
	return err
}

func (s *Store) seenTimes(ctx context.Context) (map[string]int64, error) {
	rs, err := s.db.QueryContext(ctx, `SELECT path, at FROM seen`)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	out := map[string]int64{}
	for rs.Next() {
		var p string
		var at int64
		if err := rs.Scan(&p, &at); err != nil {
			return nil, scanned(err)
		}
		out[p] = at
	}
	return out, rs.Err()
}

// --- the end of a change ------------------------------------------------------

// finish ends changes whose files are written: their versions, their rows, and
// then their records. next has the records with their texts, as far as they are
// known. Done again after a stop anywhere, it does what is missing. Hold mu.
func (s *Store) finish(ctx context.Context, keys []key, next map[key]*record) error {
	slices.Sort(keys)
	keys = slices.DeleteFunc(keys, func(k key) bool { return s.recs[k] == nil })
	if len(keys) > 0 {
		if err := s.finishRows(ctx, keys, next); err != nil {
			return err
		}
	}
	for _, k := range keys {
		if err := os.Remove(s.recordPath(k)); err != nil && !gone(err) {
			return err
		}
		s.forget(k)
	}
	return nil
}

func (s *Store) finishRows(ctx context.Context, keys []key, next map[key]*record) error {
	err := s.inVersions(ctx, func(tx *sql.Tx) error {
		vs, err := s.versionsOf(ctx, tx, keys, next)
		if err != nil {
			return err
		}
		_, err = s.addChange(ctx, tx, vs)
		return err
	})
	if err != nil {
		return err
	}
	if err := s.step("version added"); err != nil {
		return err
	}
	var head string
	if err := s.askVersions(func(q asker) (err error) { _, head, err = lastChange(ctx, q); return err }); err != nil {
		return &versionsError{err}
	}
	err = inTx(ctx, s.db, func(tx *sql.Tx) error {
		for _, k := range keys {
			if _, err := tx.ExecContext(ctx, `DELETE FROM file WHERE key = ?`, k); err != nil {
				return err
			}
			if r := s.recs[k]; !r.To.none() {
				if err := putRow(ctx, tx, row{key: k, side: r.To, here: true}); err != nil {
					return err
				}
			}
		}
		for _, k := range keys {
			for _, p := range []string{s.recs[k].From.Path, s.recs[k].To.Path} {
				if p != "" {
					if err := s.saw(ctx, tx, p); err != nil {
						return err
					}
				}
			}
		}
		if s.own.behind.Load() {
			return nil // what is not compared yet stays to be compared
		}
		return setState(ctx, tx, stateHead, head)
	})
	if err != nil {
		if unusable(err) {
			s.unsound.Store(true)
		}
		return err
	}
	return s.step("row set")
}

// versionsOf are the versions that the changes of keys make, without those there
// are already.
func (s *Store) versionsOf(ctx context.Context, q asker, keys []key, next map[key]*record) ([]version, error) {
	last, _, err := lastChange(ctx, q)
	if err != nil {
		return nil, err
	}
	taken, left := map[string]bool{}, map[string]key{} // paths that get a file, and those of files that went
	for _, k := range keys {
		r := s.recs[k]
		if !r.To.none() {
			taken[r.To.Path] = true
		} else if k.page() == "" {
			left[r.From.Path] = k
		}
	}
	// A file that is known by its path and moves is one that went and a new one: it
	// is told by its content, and is one that moved.
	from := map[key]side{}
	for _, k := range keys {
		if r := s.recs[k]; k.page() == "" && r.From.none() && !r.To.none() {
			for p, old := range left {
				if s.recs[old].From.Blob == r.To.Blob {
					from[k] = s.recs[old].From
					delete(left, p)
					break
				}
			}
		}
	}
	paired := map[string]bool{}
	for _, f := range from {
		paired[f.Path] = true
	}
	var out []version
	for _, k := range keys {
		r := s.recs[k]
		was := r.From
		if f, ok := from[k]; ok {
			was = f
		}
		if r.To.none() && (was.none() || k.page() == "" && paired[was.Path]) {
			continue
		}
		// What the versions have where it was, unless that is already another file,
		// that this change put there before a stop.
		var before version
		var there bool
		if !was.none() {
			if before, there, err = fileAt(ctx, q, was.Path, last); err != nil {
				return nil, err
			}
			there = there && (before.blob == was.Blob || k.page() != "" && before.page == k.page() || k.page() == "" && !taken[was.Path])
		}
		if r.To.none() {
			if there {
				out = append(out, version{kind: kindRemoved, path: was.Path, page: before.page, mode: before.mode, size: before.size, old: before.blob})
			}
			continue
		}
		now, ok, err := fileAt(ctx, q, r.To.Path, last)
		if err != nil {
			return nil, err
		}
		moved := there && was.Path != r.To.Path
		if ok && now.blob == r.To.Blob && !(moved && !taken[was.Path]) {
			continue // it was added before a stop, or nothing changed
		}
		// An earlier state that the versions do not have (they began anew) is none.
		v := version{kind: kindAdded, path: r.To.Path, page: before.page, mode: r.To.Mode, size: r.To.Size, blob: r.To.Blob}
		switch {
		case moved:
			v.kind, v.was, v.old = kindMoved, was.Path, before.blob
		case there:
			v.kind, v.old = kindChanged, before.blob
		}
		if keepsText(v.path) {
			if n := next[k]; n != nil && n.to != nil {
				v.data = n.to
			} else if r.ToText {
				full, err := s.readRecord(k)
				if err != nil {
					return nil, err
				}
				v.data = full.to
			} else if v.data = s.textAt(v.path, v.blob); v.data == nil {
				s.opt.Log("the text of a version is not there", "path", v.path)
			}
			if v.data != nil {
				v.page = pageIn(v.path, v.data)
			}
		}
		out = append(out, v)
	}
	return out, nil
}

// keepReplaced has the older versions keep the texts that a change is about to
// replace, move or take away. They have them, but for one that was damaged or a
// versions.db that was lost: then the file is the last that has it. Hold mu.
func (s *Store) keepReplaced(ctx context.Context, next map[key]*record) error {
	var lost []*record
	for _, r := range next {
		if r.From.none() || !keepsText(r.From.Path) || r.From.same(r.To) {
			continue
		}
		if _, ok, err := s.content(ctx, s.db, r.From.Blob); err != nil {
			return err
		} else if !ok {
			lost = append(lost, r)
		}
	}
	if len(lost) == 0 {
		return nil
	}
	return s.inVersions(ctx, func(tx *sql.Tx) error {
		for _, r := range lost {
			data := s.textAt(r.From.Path, r.From.Blob)
			if data == nil && r.To.Blob == r.From.Blob {
				data = s.textAt(r.To.Path, r.From.Blob)
			}
			if data != nil {
				if err := s.keepVersionText(ctx, tx, r.From.Blob, data); err != nil {
					return err
				}
			}
		}
		return nil
	})
}

// keepRemoved keeps the attachments that a change is about to take away. Hold mu.
func (s *Store) keepRemoved(next map[key]*record) error {
	day := filepath.Join(s.opt.Kept, removedDir, s.opt.Now().UTC().Format(dayForm))
	some := false
	for _, r := range next {
		if r.From.none() || keepsText(r.From.Path) || r.From.same(r.To) {
			continue
		}
		file, to := s.abs(r.From.Path), filepath.Join(day, r.From.Blob)
		if _, err := os.Lstat(to); err == nil {
			continue
		}
		if fi, err := os.Lstat(file); gone(err) || err == nil && !fi.Mode().IsRegular() {
			continue // gone already, before a stop
		} else if err != nil {
			return err
		}
		if err := makeDir(day); err != nil {
			return err
		}
		if os.Link(file, to) != nil { // Android gives apps no hard links
			if err := copyInto(day, file, to); err != nil {
				return err
			}
		}
		some = true
	}
	if some {
		return osfile.WriteOut(day)
	}
	return nil
}

// copyInto copies a file to a name in dir, whole or not at all.
func copyInto(dir, file, to string) error {
	in, err := osfile.Open(file)
	if err != nil {
		return err
	}
	defer in.Close()
	tmp := tempName(dir)
	out, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err == nil {
		err = osfile.WriteOut(tmp)
	}
	if err == nil {
		err = osfile.Rename(tmp, to)
	}
	if err != nil {
		os.Remove(tmp)
	}
	return err
}

// removedFile is where a removed attachment is kept, "" for nowhere.
func (s *Store) removedFile(id string) string {
	days, _ := os.ReadDir(filepath.Join(s.opt.Kept, removedDir))
	for _, d := range slices.Backward(days) {
		file := filepath.Join(s.opt.Kept, removedDir, d.Name(), id)
		if fi, err := os.Lstat(file); err == nil && fi.Mode().IsRegular() {
			return file
		}
	}
	return ""
}

// daysAfter is on how many days something has to be changed after the time of a
// removed attachment is over, before it is deleted.
const daysAfter = 3

// dropRemoved deletes the removed attachments whose time is over. The clock of one
// start is not believed: it can be ahead. Changes on several days after that time
// have to say it too, so that they stay longer where little is changed.
func (s *Store) dropRemoved(ctx context.Context) {
	days, _ := os.ReadDir(filepath.Join(s.opt.Kept, removedDir))
	for _, d := range days {
		day, err := time.Parse(dayForm, d.Name())
		if err != nil || s.opt.Now().Sub(day) <= removedFor {
			continue
		}
		n := 0
		err = s.askVersions(func(q asker) error {
			return q.QueryRowContext(ctx, `SELECT COUNT(DISTINCT at / 86400000) FROM change WHERE at > ? AND at <= ?`, day.Add(removedFor).UnixMilli(), s.opt.Now().UnixMilli()).Scan(&n)
		})
		if err == nil && n >= daysAfter {
			err = os.RemoveAll(filepath.Join(s.opt.Kept, removedDir, d.Name()))
		}
		if err != nil {
			s.opt.Log("attachments that were removed long ago could not be deleted", "error", err)
		}
	}
}

// --- putting right ------------------------------------------------------------

// putRightOwn is putRight of an owner. Hold mu.
func (s *Store) putRightOwn(ctx context.Context) (moved []string, err error) {
	if s.own.db == nil || s.own.damaged.Load() {
		if err := s.renewVersions(ctx); err != nil {
			return nil, err
		}
	}
	all, err := s.view(ctx, "")
	if err != nil {
		return nil, err
	}
	want := make(map[string]row, len(all))
	at := make(map[key]row, len(all))
	for _, r := range all {
		want[r.side.Path], at[r.key] = r, r
	}
	if err := s.clearFolders(want); err != nil {
		return nil, err
	}
	strays, err := s.strays(want)
	if err != nil {
		return nil, err
	}
	there, err := s.inFolder()
	if err != nil {
		return nil, err
	}
	seen, err := s.seenTimes(ctx)
	if err != nil {
		return nil, err
	}
	// What a change moves or deletes, and a stop left where it was, is not new.
	olds := map[string]key{}
	for k, r := range s.recs {
		if !r.From.none() && r.From.Path != r.To.Path {
			olds[r.From.Path] = k
		}
	}
	var take, left []string
	second := map[string]row{} // other names of pages that are there: a stop, or a journal that was lost, left them
	elsewhere := map[key]bool{}
	for _, p := range strays {
		if k, ok := olds[p]; ok {
			if is, err := gitstore.BlobIDOf(s.abs(p)); err != nil {
				return nil, err
			} else if is == s.recs[k].From.Blob {
				left = append(left, p)
				continue
			}
		}
		if isPage(p) {
			k, sd, err := s.fileIn(p)
			if err != nil {
				return nil, err
			}
			if r, ok := at[k]; ok && k.page() != "" {
				if s.recs[k] == nil && !there.has(r.side.Path) {
					elsewhere[k] = true // it is only here: it has moved
				} else if r.side.Blob == sd.Blob {
					second[p] = r
					continue
				}
			}
		}
		take = append(take, p)
	}
	behind := s.own.behind.Load()
	var again []string // files whose time is another one, and that are right
	for _, r := range all {
		if s.held[r.key.fileName()] != nil {
			continue
		}
		if elsewhere[r.key] {
			if err := s.noRow(ctx, r.key); err != nil {
				return moved, err
			}
			continue
		}
		p := r.side.Path
		other := !there.has(p) || seen[p] != there[p]
		whole := s.recs[r.key] != nil || behind && !s.own.fresh || other || s.isOpen(p)
		if ok, err := s.asNoted(r, whole); err != nil {
			return moved, err
		} else if ok {
			if other {
				again = append(again, p)
			}
			continue
		}
		what, err := s.right(ctx, r)
		if err != nil {
			return moved, err
		}
		switch what {
		case asItIs:
			take = append(take, p)
		case written:
			again = append(again, p)
			moved = append(moved, p)
			if err := s.step("file put right"); err != nil {
				return moved, err
			}
		}
	}
	if len(again) > 0 {
		err := inTx(ctx, s.db, func(tx *sql.Tx) error {
			for _, p := range again {
				if err := s.saw(ctx, tx, p); err != nil {
					return err
				}
			}
			return nil
		})
		if err != nil {
			return moved, err
		}
	}
	// No file goes for what a record or copy.db says alone: what it holds has to be
	// somewhere else on the disk.
	if len(left) > 0 {
		if there, err = s.inFolder(); err != nil {
			return moved, err
		}
	}
	for _, p := range left {
		ok, err := s.leave(ctx, p, s.recs[olds[p]], there)
		if err != nil {
			return moved, err
		} else if !ok {
			take = append(take, p)
			continue
		}
		moved = append(moved, p)
		if err := s.step("file gone"); err != nil {
			return moved, err
		}
	}
	for _, p := range slices.Sorted(maps.Keys(second)) {
		if ok, err := s.asNoted(second[p], true); err != nil {
			return moved, err
		} else if !ok {
			take = append(take, p)
			continue
		}
		if err := os.Remove(s.abs(p)); err != nil && !gone(err) {
			return moved, err
		}
		s.dropEmpty(p)
		moved = append(moved, p)
		if err := s.step("file gone"); err != nil {
			return moved, err
		}
	}
	if len(moved) > 0 {
		if err := s.settled(moved); err != nil {
			return moved, err
		}
	}
	if len(take) > 0 {
		if err := s.takeFiles(ctx, take); err != nil {
			return moved, err
		}
		moved = append(moved, take...)
	}
	// A record whose change nobody goes on with: the journal was lost.
	var alone []key
	for k := range s.recs {
		if !s.isNoting(k) {
			alone = append(alone, k)
		}
	}
	if len(alone) > 0 {
		if err := s.finish(ctx, alone, nil); err != nil {
			return moved, err
		}
		if err := osfile.SyncDir(s.opt.Unsent); err != nil {
			return moved, err
		}
	}
	if s.own.behind.Load() {
		if err := s.compare(ctx); err != nil {
			return moved, err
		}
	}
	if !s.righted {
		s.dropRemoved(ctx)
	}
	s.own.fresh = false
	return moved, nil
}

// listing are the files of the folder, spelled as they are there, with the time of
// the last change of each. That a name can be opened says less: some disks take it
// for another one.
type listing map[string]int64

// clearFolders puts aside what is not a folder where files of the space are to
// be in one. A link would lead out of the space: files there would be taken for
// the space's, moved and written over.
func (s *Store) clearFolders(want map[string]row) error {
	seen := map[string]bool{}
	for p := range want {
		var up []string // from the file's folder to the outermost
		for d := path.Dir(p); d != "." && !seen[d]; d = path.Dir(d) {
			seen[d] = true
			up = append(up, d)
		}
		for _, d := range slices.Backward(up) {
			fi, err := os.Lstat(s.abs(d))
			if gone(err) {
				break
			} else if err != nil {
				return err
			}
			if fi.IsDir() {
				continue
			}
			s.opt.Log("something that is no folder was in the place of one, and was moved aside", "path", d)
			if err := s.keepAside(s.abs(d), d); err != nil {
				return err
			}
			break
		}
	}
	return nil
}

func (l listing) has(p string) bool { _, ok := l[p]; return ok }

func (s *Store) inFolder() (listing, error) {
	out := listing{}
	err := filepath.WalkDir(s.opt.Root, func(file string, e os.DirEntry, err error) error {
		if gone(err) {
			return nil
		} else if err != nil || e.IsDir() {
			return err
		}
		fi, err := e.Info()
		if gone(err) {
			return nil
		} else if err != nil {
			return err
		}
		rel, err := filepath.Rel(s.opt.Root, file)
		out[filepath.ToSlash(rel)] = fi.ModTime().UnixNano()
		return err
	})
	return out, err
}

// leave takes away the file at p, that a change moved or deleted and a stop left
// there. done is false for one that has to be taken as it is, as its change was
// given up. Hold mu.
func (s *Store) leave(ctx context.Context, p string, rec *record, there listing) (done bool, err error) {
	if rec == nil {
		return false, nil
	}
	file := s.abs(p)
	if to := rec.To.Path; to != "" && !there.has(to) {
		a, errA := os.Lstat(file)
		b, errB := os.Lstat(s.abs(to))
		if errA == nil && errB == nil && os.SameFile(a, b) {
			// One file, whose name is only to be written otherwise.
			return true, osfile.Rename(file, s.abs(to))
		}
		return false, nil
	}
	ok := !rec.To.none() && rec.To.Blob == rec.From.Blob // seen to be whole just now
	if !ok && keepsText(p) {
		if _, ok, err = s.content(ctx, s.db, rec.From.Blob); err != nil {
			return false, err
		}
	} else if !ok {
		if kept := s.removedFile(rec.From.Blob); kept != "" {
			id, err := gitstore.BlobIDOf(kept)
			if err != nil {
				return false, err
			}
			ok = id == rec.From.Blob
		}
	}
	if !ok {
		s.opt.Log("a file that was replaced is kept nowhere else on this device, and was moved aside", "path", p)
		err = s.keepAside(file, p)
	} else if err = os.Remove(file); gone(err) {
		err = nil
	}
	if err == nil {
		s.dropEmpty(p)
	}
	return true, err
}

// newerText says whether the file at p, which is not as it is noted, holds a text
// of that page that no version has: one that was saved after the databases were.
func (s *Store) newerText(ctx context.Context, r row) (bool, error) {
	p := r.side.Path
	if !isPage(p) {
		return false, nil
	}
	data, err := osfile.ReadFile(s.abs(p))
	if err != nil || !utf8.Valid(data) || bytes.IndexByte(data, 0) >= 0 {
		return false, err
	}
	id := r.key.page()
	if id == "" {
		was, _, err := s.text(ctx, r)
		if err != nil {
			return false, err
		}
		id = pageIn(p, was)
	}
	return id != "" && pageIn(p, data) == id, nil
}

// What right did with a file that is not as it is noted.
type righted int

const (
	written righted = iota // it is again as it was noted
	asItIs                 // the file is to be taken as it is
	dropped                // nothing is known of it any more
)

// right deals with a file that is not as it is noted. Hold mu.
func (s *Store) right(ctx context.Context, r row) (righted, error) {
	p := r.side.Path
	file := s.abs(p)
	is, there := "", false
	if fi, err := os.Lstat(file); err == nil && fi.Mode().IsRegular() {
		if is, err = gitstore.BlobIDOf(file); err != nil {
			return 0, err
		}
		there = true
	} else if err != nil && !gone(err) {
		return 0, err
	}
	rec := s.recs[r.key]
	if rec == nil && there {
		// copy.db can be the older one of the two.
		var last version
		var ok bool
		err := s.askVersions(func(q asker) error {
			seq, _, err := lastChange(ctx, q)
			if err == nil {
				last, ok, err = fileAt(ctx, q, p, seq)
			}
			return err
		})
		if err != nil {
			return 0, &versionsError{err}
		}
		if ok && last.blob == is {
			return asItIs, nil
		}
		if known, err := s.known(ctx, is); err != nil {
			return 0, err
		} else if !known {
			if newer, err := s.newerText(ctx, r); err != nil {
				return 0, err
			} else if newer {
				s.opt.Log("a page is newer than what was noted of it, and is taken as it is", "path", p)
				return asItIs, nil
			}
		}
	}
	data, have, err := s.text(ctx, r)
	if err != nil {
		return 0, err
	}
	kept := ""
	if !have && rec == nil {
		kept = s.removedFile(r.side.Blob)
	}
	if !have && rec != nil && !rec.From.none() && rec.From.Path != p && keepsText(p) {
		data = s.textAt(rec.From.Path, r.side.Blob) // not moved yet
		have = data != nil
	}
	switch {
	case have || kept != "":
		if there {
			if known, err := s.known(ctx, is); err != nil {
				return 0, err
			} else if !known {
				if err := s.keepAside(file, p); err != nil {
					return 0, err
				}
			}
		}
		if kept != "" {
			if err := makeDir(filepath.Dir(file)); err != nil {
				return 0, err
			}
			if err := copyInto(filepath.Dir(file), kept, file); err != nil {
				return 0, err
			}
		} else if err := s.place(r.side, data); err != nil {
			return 0, err
		}
		s.opt.Log("a file of the space was not as it was noted; it was written again", "path", p)
		return written, nil
	case rec != nil && rec.InFolder && rec.From.none() && (s.isOpen(p) || !there):
		// The change was cut short before the file had its name.
		if err := os.Remove(s.recordPath(r.key)); err != nil && !gone(err) {
			return 0, err
		}
		s.forget(r.key)
		if there {
			return asItIs, osfile.SyncDir(s.opt.Unsent)
		}
		return dropped, osfile.SyncDir(s.opt.Unsent)
	case there && rec == nil:
		s.opt.Log("a file of the space is not as it was noted, and is taken as it is", "path", p)
		return asItIs, nil
	case rec != nil:
		// Damage of more than one thing. The rest of the space is not held up by it.
		s.opt.Log("a change of a file cannot be finished, as its content is kept nowhere on this device; what is there is taken", "path", p)
		if err := os.Remove(s.recordPath(r.key)); err != nil && !gone(err) {
			return 0, err
		}
		s.forget(r.key)
		if err := osfile.SyncDir(s.opt.Unsent); err != nil {
			return 0, err
		}
		if err := s.noRow(ctx, r.key); err != nil || !there {
			return dropped, err
		}
		return asItIs, nil
	}
	s.opt.Log("a file of the space is gone, and its content is kept nowhere on this device", "path", p)
	return dropped, s.noRow(ctx, r.key)
}

// known says whether the older versions have a text. Hold mu.
func (s *Store) known(ctx context.Context, blob string) (bool, error) {
	_, ok, err := s.content(ctx, s.db, blob)
	return ok, err
}

// noRow has copy.db know nothing of a file any more. Hold mu.
func (s *Store) noRow(ctx context.Context, k key) error {
	return s.unstep(ctx, func(tx *sql.Tx) error {
		_, err := tx.ExecContext(ctx, `DELETE FROM file WHERE key = ?`, k)
		return err
	})
}

// unstep changes copy.db by what the folder says, which the versions do not have
// yet: they are compared after. Hold mu.
func (s *Store) unstep(ctx context.Context, f func(tx *sql.Tx) error) error {
	s.own.behind.Store(true)
	return inTx(ctx, s.db, func(tx *sql.Tx) error {
		if _, err := tx.ExecContext(ctx, `DELETE FROM state WHERE name = ?`, stateHead); err != nil {
			return err
		}
		return f(tx)
	})
}

// takeFiles notes files as they are in the folder. Hold mu.
func (s *Store) takeFiles(ctx context.Context, ps []string) error {
	return s.unstep(ctx, func(tx *sql.Tx) error {
		// First what was there goes: a page may be at another of these paths now.
		for _, p := range ps {
			if _, err := tx.ExecContext(ctx, `DELETE FROM file WHERE path = ?`, p); err != nil {
				return err
			}
		}
		for _, p := range ps {
			k, sd, err := s.fileIn(p)
			if gone(err) {
				continue
			} else if err != nil {
				return err
			}
			if _, ok, err := oneRow(ctx, tx, `key = ?`, k); err != nil {
				return err
			} else if ok || s.recs[k] != nil {
				k = fileKey(p) // another file has the page's id
			}
			if err := errors.Join(putRow(ctx, tx, row{key: k, side: sd, here: true}), s.saw(ctx, tx, p)); err != nil {
				return err
			}
		}
		return nil
	})
}

// fileIn is a file of the folder as it is, and its key. An attachment is not read
// into memory.
func (s *Store) fileIn(p string) (key, side, error) {
	file := s.abs(p)
	if !keepsText(p) {
		fi, err := os.Lstat(file)
		if err != nil {
			return "", side{}, err
		}
		id, err := gitstore.BlobIDOf(file)
		return fileKey(p), side{Path: p, Blob: id, Mode: modeFile, Size: fi.Size()}, err
	}
	data, err := osfile.ReadFile(file)
	return keyOf(p, data), side{Path: p, Blob: gitstore.BlobID(data), Mode: modeFile, Size: int64(len(data))}, err
}

// compare makes the newest versions say what the space is, but for what is being
// changed just now: that is noted when it is done. Every other time they do, and
// nothing is added. Hold mu.
func (s *Store) compare(ctx context.Context) error {
	for range 3 {
		odd, err := s.compareOnce(ctx)
		if err != nil || len(odd) == 0 {
			return err
		}
		// Not as copy.db says, which knew it from something else than the file.
		if err := s.takeFiles(ctx, odd); err != nil {
			return err
		}
	}
	// The next change looks again (behind). It keeps nobody from the pages.
	s.opt.Log("files of the space change while they are looked at")
	return nil
}

// compareOnce is one try of it. odd are files that are not what copy.db says.
func (s *Store) compareOnce(ctx context.Context) (odd []string, err error) {
	all, err := s.view(ctx, "")
	if err != nil {
		return nil, err
	}
	busy := map[string]bool{}
	for k, r := range s.recs {
		if s.isNoting(k) {
			busy[r.From.Path], busy[r.To.Path] = true, true
		}
	}
	all = slices.DeleteFunc(all, func(r row) bool { return busy[r.side.Path] })
	err = s.inVersions(ctx, func(tx *sql.Tx) error {
		last, _, err := lastChange(ctx, tx)
		if err != nil {
			return err
		}
		was, err := filesAt(ctx, tx, last)
		if err != nil {
			return err
		}
		var out []version
		now := map[string]bool{}
		for _, r := range all {
			now[r.side.Path] = true
			old, ok := was[r.side.Path]
			if ok && old.blob == r.side.Blob {
				continue
			}
			v := version{kind: kindAdded, path: r.side.Path, mode: r.side.Mode, size: r.side.Size, blob: r.side.Blob}
			if keepsText(v.path) {
				if s.held[r.key.fileName()] != nil && s.textAt(v.path, v.blob) == nil {
					continue // it is left as it is
				}
				// The texts are not held here: they can be those of all pages.
				v.inFile = true
				if v.page = r.key.page(); v.page == "" {
					v.page = pageIn(v.path, s.textAt(v.path, v.blob))
				}
			}
			if ok && v.page == old.page {
				v.kind, v.old = kindChanged, old.blob
			} else if ok {
				now[r.side.Path] = false // another page has its place
			}
			out = append(out, v)
		}
		gone := map[string]version{} // by page, what is not where it was
		for p, old := range was {
			if now[p] || busy[p] {
				continue
			}
			if _, two := gone[old.page]; old.page != "" && !two {
				gone[old.page] = old
				continue
			}
			out = append(out, version{kind: kindRemoved, path: p, page: old.page, mode: old.mode, size: old.size, old: old.blob})
		}
		for i := range out {
			v := &out[i]
			if old, ok := gone[v.page]; ok && v.kind == kindAdded && v.page != "" {
				v.kind, v.was, v.old = kindMoved, old.path, old.blob
				delete(gone, v.page)
			}
		}
		for _, old := range gone {
			out = append(out, version{kind: kindRemoved, path: old.path, page: old.page, mode: old.mode, size: old.size, old: old.blob})
		}
		if len(out) > 0 {
			s.opt.Log("the folder of the space is not as its newest versions are; it is taken as it is", "files", len(out))
		}
		odd, err = s.addChange(ctx, tx, out)
		return err
	})
	if err != nil || len(odd) > 0 {
		return odd, err
	}
	if err := s.step("compared"); err != nil {
		return nil, err
	}
	var head string
	if err := s.askVersions(func(q asker) (err error) { _, head, err = lastChange(ctx, q); return err }); err != nil {
		return nil, &versionsError{err}
	}
	if err := setState(ctx, s.db, stateHead, head); err != nil {
		return nil, err
	}
	s.own.behind.Store(false)
	return nil, nil
}

// lookBehind finds out whether copy.db and the versions say the same. Hold mu.
func (s *Store) lookBehind(ctx context.Context) error {
	var at, head string
	err := s.db.QueryRowContext(ctx, `SELECT value FROM state WHERE name = ?`, stateHead).Scan(&at)
	if errors.Is(err, sql.ErrNoRows) {
		s.own.behind.Store(true)
		return nil
	} else if err != nil {
		return err
	}
	if err := s.askVersions(func(q asker) (err error) { _, head, err = lastChange(ctx, q); return err }); err != nil && !damagedVersions(err) {
		return &versionsError{err}
	} else if err != nil || at != head {
		s.own.behind.Store(true)
	}
	return nil
}

// --- gitstore.Store and gitstore.Versions --------------------------------------

// ask has f read the versions, with the records and copy.db as they are together.
func (o *Own) ask(ctx context.Context, f func(q asker) error) error {
	return o.s.use(ctx, func() error {
		if err := o.s.askVersions(f); err != nil {
			return &versionsError{err}
		}
		return nil
	})
}

// Head is the newest change, "" before there is one.
func (o *Own) Head(ctx context.Context) string { return o.CommitOf(ctx, "HEAD") }

// FindCommit knows HEAD, the ids of changes, and each of them with a ^ for the
// one before it.
func (o *Own) FindCommit(ctx context.Context, ref string) (id string, err error) {
	err = o.ask(ctx, func(q asker) error {
		_, found, ok, err := changeOf(ctx, q, ref)
		if ok && ref != "" {
			id = found
		}
		return err
	})
	return id, err
}

// CommitOf is FindCommit without the reason.
func (o *Own) CommitOf(ctx context.Context, ref string) string {
	id, _ := o.FindCommit(ctx, ref)
	return id
}

// now says that a question is about the space as it is.
func now(commit string) bool { return commit == "" || commit == "HEAD" }

func (o *Own) BlobIDAt(ctx context.Context, commit, p string) (id string, err error) {
	if now(commit) {
		return o.s.BlobIDAt(ctx, commit, p)
	}
	err = o.ask(ctx, func(q asker) error {
		seq, _, ok, err := changeOf(ctx, q, commit)
		if err != nil || !ok {
			return err
		}
		v, ok, err := fileAt(ctx, q, p, seq)
		if ok {
			id = v.blob
		}
		return err
	})
	if err == nil && id == "" {
		err = gitstore.ErrNoSuchFile
	}
	return id, err
}

func (o *Own) ReadBlob(ctx context.Context, commit, p string) ([]byte, string, error) {
	id, err := o.BlobIDAt(ctx, commit, p)
	if err != nil {
		return nil, "", err
	}
	got, err := o.ReadBlobsByID(ctx, []string{id})
	return got[id], id, err
}

func (o *Own) ListTree(ctx context.Context, commit string) ([]gitstore.TreeEntry, error) {
	return o.ListTreeUnder(ctx, commit, "")
}

func (o *Own) ListTreeUnder(ctx context.Context, commit, dir string) ([]gitstore.TreeEntry, error) {
	if now(commit) {
		return o.s.ListTreeUnder(ctx, commit, dir)
	}
	var rs []row
	err := o.ask(ctx, func(q asker) error {
		seq, _, ok, err := changeOf(ctx, q, commit)
		if err != nil {
			return err
		} else if !ok {
			return gitstore.ErrNoSuchFile
		}
		all, err := filesAt(ctx, q, seq)
		for p, v := range all {
			if dir == "" || p == dir || strings.HasPrefix(p, dir+"/") {
				rs = append(rs, row{side: side{Path: p, Blob: v.blob, Mode: v.mode}})
			}
		}
		return err
	})
	slices.SortFunc(rs, func(a, b row) int { return strings.Compare(a.side.Path, b.side.Path) })
	return entries(rs), err
}

func (o *Own) TrackedFiles(ctx context.Context, commit string) ([]string, error) {
	es, err := o.ListTree(ctx, commit)
	out := make([]string, len(es))
	for i, e := range es {
		out[i] = e.Path
	}
	return out, err
}

// where is what has a content: the text, or a file.
func (o *Own) where(ctx context.Context, id string) (data []byte, file string, err error) {
	s := o.s
	err = s.use(ctx, func() error {
		var ok bool
		if data, ok, err = s.content(ctx, s.db, id); err != nil || ok {
			return err
		}
		data = nil
		for p, k := range s.at {
			if s.recs[k].To.Blob == id && !keepsText(p) {
				file = s.abs(p)
				return nil
			}
		}
		if r, ok, err := oneRow(ctx, s.db, `blob = ? LIMIT 1`, id); err != nil {
			return err
		} else if ok && s.recs[r.key] == nil && !keepsText(r.side.Path) {
			if fi, err := os.Lstat(s.abs(r.side.Path)); err == nil && fi.Mode().IsRegular() {
				file = s.abs(r.side.Path)
				return nil
			}
		}
		if file = s.removedFile(id); file != "" {
			return nil
		}
		if data, ok, err = s.byID(ctx, s.db, id); err == nil && !ok {
			err = fmt.Errorf("%w: %s", gitstore.ErrMissing, id)
		}
		return err
	})
	return data, file, err
}

// CatBlob does not read an attachment into memory. What it holds is not looked at:
// who puts it anywhere compares it with the id.
func (o *Own) CatBlob(ctx context.Context, id string, w io.Writer) error {
	data, file, err := o.where(ctx, id)
	if err != nil {
		return err
	}
	if file == "" {
		_, err = io.Copy(w, bytes.NewReader(data))
		return err
	}
	f, err := osfile.Open(file)
	if err != nil {
		return err
	}
	defer f.Close()
	_, err = io.Copy(w, f)
	return err
}

func (o *Own) BlobSizes(ctx context.Context, ids []string) (map[string]int64, error) {
	out := make(map[string]int64, len(ids))
	for _, id := range ids {
		data, file, err := o.where(ctx, id)
		if errors.Is(err, gitstore.ErrMissing) {
			continue
		} else if err != nil {
			return nil, err
		}
		if out[id] = int64(len(data)); file != "" {
			fi, err := os.Stat(file)
			if gone(err) {
				delete(out, id)
				continue
			} else if err != nil {
				return nil, err
			}
			out[id] = fi.Size()
		}
	}
	return out, nil
}

// Unsent are all files: no server has any of them.
func (o *Own) Unsent(ctx context.Context) ([]string, error) { return o.TrackedFiles(ctx, "") }

// Mark is another one after every change.
func (o *Own) Mark(ctx context.Context) (string, error) {
	mark, err := o.s.Mark(ctx) // what is being changed
	if err != nil {
		return "", err
	}
	head, err := o.FindCommit(ctx, "HEAD")
	return fmt.Sprintf("%x", sha256.Sum256([]byte(mark+" "+head))), err
}

// FileHistory follows a page through its moves, and to where it was before it was
// deleted and came back.
func (o *Own) FileHistory(ctx context.Context, h gitstore.HistoryQuery) (out []gitstore.Version, next *gitstore.Cursor, err error) {
	if cmp.Or(h.Start, "HEAD") == "HEAD" {
		h.Start = "HEAD"
	}
	err = o.ask(ctx, func(q asker) (err error) { out, next, err = o.s.fileHistory(ctx, q, h); return err })
	return out, next, err
}

// Predecessor finds nothing: what it looks for FileHistory has followed.
func (o *Own) Predecessor(context.Context, string, func(string) bool, func(string, []byte) bool) (parent, path string, err error) {
	return "", "", nil
}

// EarlierName finds nothing, as Predecessor.
func (o *Own) EarlierName(context.Context, string, func(string) bool, func(string, []byte) bool) (deleted, path string, err error) {
	return "", "", nil
}

// LastEdits names nobody: all of it is one person's, who has no name here.
func (o *Own) LastEdits(ctx context.Context, _ string, _ func(string) bool, _ func(int) bool) (map[string]gitstore.Edit, string, error) {
	head, err := o.FindCommit(ctx, "HEAD")
	return map[string]gitstore.Edit{}, head, err
}

// Recent is empty: a change of this store has no author, so a merged save has
// nobody to name.
func (o *Own) Recent(context.Context, int) ([]gitstore.RecentCommit, error) { return nil, nil }

// Removals are the attachments that were removed. The marker is not asked for: only
// the cleanup removes any, and that is known also when a stop came before its
// message.
//
// One whose content is not on this device any more is left out: it cannot be put
// back.
func (o *Own) Removals(ctx context.Context, dir, _ string) (out []gitstore.Removal, err error) {
	if err = o.ask(ctx, func(q asker) (err error) { out, err = removals(ctx, q, dir); return err }); err != nil || len(out) == 0 {
		return out, err
	}
	s := o.s
	kept := map[string]bool{}
	days, _ := os.ReadDir(filepath.Join(s.opt.Kept, removedDir))
	for _, d := range days {
		files, _ := os.ReadDir(filepath.Join(s.opt.Kept, removedDir, d.Name()))
		for _, f := range files {
			kept[f.Name()] = true
		}
	}
	err = s.use(ctx, func() error {
		all, err := s.view(ctx, dir) // the same picture can be there under another name
		for _, r := range all {
			kept[r.side.Blob] = true
		}
		return err
	})
	return slices.DeleteFunc(out, func(r gitstore.Removal) bool { return !kept[r.OldID] }), err
}

func (o *Own) AddedTimes(ctx context.Context, dir string) (out map[string]time.Time, err error) {
	err = o.ask(ctx, func(q asker) (err error) { out, err = addedTimes(ctx, q, dir); return err })
	return out, err
}
