// Package filestore keeps a space on a device without Git: a copy of a space
// that a server has the history of.
//
// The pages are files, as in every space. Beside them are
//
//	copy.db   what the server has, and nothing else: for each file its path,
//	          its content and the commit it is from (db.go)
//	records   what is not sent, one for each page, in a folder of their own
//	          (record.go)
//
// A change writes the record before the file (note.go), so that a file which is
// neither what its record says nor, without one, what copy.db says is damaged,
// and never somebody's edit: it is written again from there. Nobody else writes
// in the folder. Nothing here starts a program.
//
// A Store is a gitstore.Keeper, for space.Options.Store. An Own (own.go) is one
// for a space that no server has: it keeps the older versions itself.
package filestore

import (
	"bytes"
	"cmp"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

// Options say where a space is kept.
type Options struct {
	// Root is the folder of the pages, and State the one of copy.db. Neither is
	// in the other.
	Root, State string
	// Unsent is the folder of the records of this space, and Kept the one for
	// files that are taken out of the space and not deleted. No rebuild touches
	// either.
	Unsent, Kept string
	// Space and Owner are written into each record: whose text it is.
	Space, Owner string
	// Tip is the commit the copy was last complete at, as noted elsewhere: a
	// copy.db that has to be built anew begins with it.
	Tip string
	// Look opens the store only to look at what there is, beside the open space
	// or without one: nothing is written, put right or built. Such a store
	// answers as things were at its first question.
	Look bool
	Now  func() time.Time
	// Log is told what was found wrong and put right (nil for nobody).
	Log func(msg string, args ...any)

	// step, a test's, is told each step a stop could come after. An error of it
	// stops there.
	step func(name string) error
	// fold, a test's, is how the disk compares names (foldOf).
	fold func(string) string
	// batch, a test's, is how many files are placed at a time (batchFiles).
	batch int
	// held, a test's, is told of each hold of the lock while a set is planned and
	// placed, how many lines of the database it went through; and planned is called
	// between two of them while it is planned.
	held    func(lines int)
	planned func()
}

// Store keeps one space. It is safe for concurrent use; what changes the files
// is called under the space's lock.
type Store struct {
	opt Options

	mu    sync.RWMutex
	db    *sql.DB
	begun bool
	// open are the files of Begin, until PutRight has made them what they are to
	// be.
	open   []gitstore.Noted
	closed bool
	// noDB is why a look has no database: what is not sent is known without.
	noDB error
	// unsound: the database was found damaged. PutRight builds it anew.
	unsound atomic.Bool
	// recs are the records without their texts, and at the keys of those that
	// have a file, by its path.
	recs map[key]*record
	at   map[string]key
	// held are the names of records that cannot be read, with the reason: their
	// pages are left as they are.
	held map[string]error
	// sent are the changes on their way (way.go); wayBad says that one of them
	// cannot be read.
	sent   map[string]map[key]bool
	wayBad bool
	// notings are the changes that are being made: noted, and not done.
	notings map[*noting]bool
	// tables is another number when what the server has was changed by something
	// other than Place.
	tables int
	// lines are counted for a test (Options.held).
	lines atomic.Int64

	fold      func(string) string // what the disk takes for one name is equal
	receiving atomic.Bool
	placing   *placing // what Place is carrying out, nil when it has to begin
	// plans is held while a plan is made, and planned is that plan, for the next
	// Place; outdated counts the times that Place had none it could use.
	plans    sync.Mutex
	planned  *placing
	outdated int
	// halfway: a batch may be placed in part.
	halfway atomic.Bool
	// righted: PutRight has been through the folder once.
	righted bool
	// own is set for a store that owns its space (own.go).
	own *owned
}

// New is the store of a space. Nothing is opened yet: Begin does that, or the
// first question of a look. There is one that writes for a space, the open
// space's own.
func New(o Options) *Store {
	if o.Now == nil {
		o.Now = time.Now
	}
	if o.Log == nil {
		o.Log = func(string, ...any) {}
	}
	return &Store{opt: o, notings: map[*noting]bool{}}
}

// PhoneIndex are the limits for space.Options.Index on a phone. With 10,000
// pages they take the peak of a rebuild from 105 MB to 45, and it from 1.8 s to
// 2.8 (a Mac).
var PhoneIndex = index.Limits{BulkCacheKiB: 16 << 10, Readers: 2}

func (s *Store) step(name string) error {
	if s.opt.step == nil {
		return nil
	}
	return s.opt.step(name)
}

// dbFile is the name of the database in Options.State.
const dbFile = "copy.db"

func (s *Store) dbPath() string { return filepath.Join(s.opt.State, dbFile) }

var (
	errClosed   = errors.New("the store of the space is closed")
	errNotBegun = errors.New("the store of the space is not opened yet")
	errLook     = errors.New("the store was opened to look at only")
	errOwnLook  = errors.New("a space that is on this device only is not opened to look at")
)

// ready says whether the store can be asked; a look is opened by the first
// question.
func (s *Store) ready(ctx context.Context) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	switch {
	case s.closed:
		return errClosed
	case s.begun:
		return nil
	case !s.opt.Look:
		return errNotBegun
	case s.own != nil:
		return errOwnLook
	}
	if err := s.lookAtRecords(); err != nil {
		return err
	}
	if s.db, s.noDB = lookDB(ctx, s.dbPath()); s.noDB != nil {
		s.noDB = fmt.Errorf("the database of the copy cannot be looked at: %w", s.noDB)
	}
	s.begun = true
	return nil
}

// mayWrite is ready for what changes something.
func (s *Store) mayWrite(ctx context.Context) error {
	if s.opt.Look {
		return errLook
	}
	return s.ready(ctx)
}

// Begin is gitstore.Keeper's.
func (s *Store) Begin(ctx context.Context, open []gitstore.Noted) error {
	if s.opt.Look {
		return errLook
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return errClosed
	}
	if s.begun {
		return nil
	}
	if s.opt.Root == "" || s.opt.State == "" || s.opt.Unsent == "" || s.opt.Kept == "" {
		return errors.New("filestore: a folder is not given")
	}
	for _, d := range []string{s.opt.Root, s.opt.State, s.opt.Unsent} {
		if err := makeDir(d); err != nil {
			return err
		}
	}
	if err := s.loadRecords(); err != nil {
		return err
	}
	s.open = open
	if s.own != nil {
		if err := s.beginOwn(ctx); err != nil {
			return err
		}
	} else if err := s.openOrRebuild(ctx); err != nil {
		return err
	}
	s.begun = true
	return nil
}

// Unsound is gitstore.Keeper's.
func (s *Store) Unsound() bool {
	return s.unsound.Load() || s.halfway.Load() || s.own != nil && (s.own.damaged.Load() || s.own.behind.Load())
}

// makeDir makes a folder, with those above it, and has their names on the disk.
func makeDir(dir string) error {
	var made []string
	for d := filepath.Clean(dir); ; d = filepath.Dir(d) {
		if fi, err := os.Stat(d); err == nil && fi.IsDir() {
			break
		} else if err != nil && !gone(err) {
			return err
		}
		if made = append(made, d); d == filepath.Dir(d) {
			break
		}
	}
	if len(made) == 0 {
		return nil
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	for _, d := range slices.Backward(made) {
		if err := osfile.SyncDir(filepath.Dir(d)); err != nil {
			return err
		}
	}
	return nil
}

// Close closes the database. Nothing is waiting to be written.
func (s *Store) Close() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.closed = true
	s.closeVersions()
	if s.db == nil {
		return nil
	}
	err := s.db.Close()
	s.db = nil
	return err
}

// use has f read with the database and the records as they are together. A
// database found damaged is built anew before the next change, not here: a change
// may be in the middle of moving the files it is built from.
func (s *Store) use(ctx context.Context, f func() error) error {
	if err := s.ready(ctx); err != nil {
		return err
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.closed {
		return errClosed
	}
	if s.noDB != nil {
		return s.noDB
	}
	if s.db == nil {
		return errDamaged // and it could not be built anew yet
	}
	err := f()
	if unusable(err) && !s.opt.Look {
		s.unsound.Store(true)
	}
	return err
}

// abs is where a file of the space is.
func (s *Store) abs(p string) string { return filepath.Join(s.opt.Root, filepath.FromSlash(p)) }

// --- what the space holds now ------------------------------------------------

// lookup is the file at a path as it is here: its record's, or the server's when
// it has none. Hold mu.
func (s *Store) lookup(ctx context.Context, p string) (row, bool, error) {
	if k, ok := s.at[p]; ok {
		return row{key: k, side: s.recs[k].To, here: true}, true, nil
	}
	rs, err := rows(ctx, s.db, `WHERE path = ?`, p)
	if err != nil {
		return row{}, false, err
	}
	for _, r := range rs {
		if s.recs[r.key] == nil {
			return r, true, nil
		}
	}
	return row{}, false, nil
}

// view is every file as it is here, at or below dir ("" for all), by path. Hold
// mu.
func (s *Store) view(ctx context.Context, dir string) ([]row, error) {
	where, args := ``, []any(nil)
	if dir != "" {
		// Between "dir/" and "dir0": '0' comes after '/'.
		where, args = `WHERE path = ? OR path > ? AND path < ?`, []any{dir, dir + "/", dir + "0"}
	}
	rs, err := rows(ctx, s.db, where, args...)
	if err != nil {
		return nil, err
	}
	s.lines.Add(int64(len(rs)))
	out := rs[:0]
	for _, r := range rs {
		if s.recs[r.key] == nil {
			out = append(out, r)
		}
	}
	for p, k := range s.at {
		if dir == "" || p == dir || strings.HasPrefix(p, dir+"/") {
			out = append(out, row{key: k, side: s.recs[k].To, here: true})
		}
	}
	slices.SortFunc(out, func(a, b row) int { return strings.Compare(a.side.Path, b.side.Path) })
	return out, nil
}

// text is the content of a file as it is here, from what is kept of it and not
// from the file. ok is false when only the file has it. Hold mu.
func (s *Store) text(ctx context.Context, r row) (data []byte, ok bool, err error) {
	if rec := s.recs[r.key]; rec != nil && rec.ToText {
		full, err := s.withTexts(r.key)
		if err != nil {
			return nil, false, err
		}
		return full.to, true, nil
	}
	return s.content(ctx, s.db, r.side.Blob)
}

// content is a text that is kept in a database: in the one of the older versions
// when the store owns the space. Hold mu.
func (s *Store) content(ctx context.Context, q asker, id string) (data []byte, ok bool, err error) {
	if s.own == nil {
		return getText(ctx, q, id)
	}
	err = s.askVersions(func(q asker) (err error) { data, ok, err = s.versionText(ctx, q, id); return err })
	if damagedVersions(err) {
		return nil, false, nil // noted: the versions are put aside by PutRight
	} else if err != nil {
		return nil, false, &versionsError{err}
	}
	return data, ok, nil
}

// byID is a content by its id, from wherever this device has it. Hold mu.
func (s *Store) byID(ctx context.Context, q asker, id string) (data []byte, ok bool, err error) {
	if data, ok, err = s.content(ctx, q, id); ok || err != nil {
		return data, ok, err
	}
	if data, ok, err = s.noted(id); ok || err != nil {
		return data, ok, err
	}
	// What is in the folder only: a file kept beside the pages.
	where := []string{}
	rs, err := rows(ctx, q, `WHERE blob = ? AND here = 1`, id)
	if err != nil {
		return nil, false, err
	}
	for _, r := range rs {
		where = append(where, r.side.Path)
	}
	for _, p := range where {
		if data, err := osfile.ReadFile(s.abs(p)); err == nil && gitstore.BlobID(data) == id {
			return data, true, nil
		}
	}
	if s.own != nil {
		if file := s.removedFile(id); file != "" {
			if data, err := osfile.ReadFile(file); err == nil && gitstore.BlobID(data) == id {
				return data, true, nil
			}
		}
	}
	return nil, false, nil
}

// noted is a content that a record has, or the file of one: what can be had without
// any database. Hold mu.
func (s *Store) noted(id string) (data []byte, ok bool, err error) {
	for k, r := range s.recs {
		if r.ToText && r.To.Blob == id || r.FromText && r.From.Blob == id {
			full, err := s.withTexts(k)
			if err != nil {
				return nil, false, err
			}
			if r.ToText && r.To.Blob == id {
				return full.to, true, nil
			}
			return full.from, true, nil
		}
	}
	for p, k := range s.at {
		if s.recs[k].To.Blob == id {
			if data, err := osfile.ReadFile(s.abs(p)); err == nil && gitstore.BlobID(data) == id {
				return data, true, nil
			}
		}
	}
	return nil, false, nil
}

// allNoted fills out with the contents of ids, and says whether all of them could be
// had that way.
func (s *Store) allNoted(out map[string][]byte, ids []string) bool {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if s.closed {
		return false
	}
	for _, id := range ids {
		data, ok, err := s.noted(id)
		if !ok || err != nil {
			return false
		}
		out[id] = data
	}
	return len(ids) > 0
}

// --- gitstore.Store -----------------------------------------------------------

// Init makes the store when there is none.
func (s *Store) Init(ctx context.Context, _ string) error { return s.Begin(ctx, nil) }

// Layout names the folder of the database: where a repository has its own things.
func (s *Store) Layout(context.Context) (gitstore.Layout, error) {
	dir, err := filepath.Abs(s.opt.State)
	if err == nil && !s.opt.Look {
		err = makeDir(dir)
	}
	return gitstore.Layout{GitDir: dir}, err
}

// Head is the server's commit that the copy is complete at, "" before there is
// one.
func (s *Store) Head(ctx context.Context) (tip string) {
	s.use(ctx, func() (err error) { tip, err = getState(ctx, s.db, stateTip); return err })
	return tip
}

// FindCommit knows one commit: Head.
func (s *Store) FindCommit(ctx context.Context, ref string) (string, error) {
	var tip string
	if err := s.use(ctx, func() (err error) { tip, err = getState(ctx, s.db, stateTip); return err }); err != nil {
		return "", err
	}
	if ref == "HEAD" || ref == tip {
		return tip, nil
	}
	return "", nil
}

// CommitOf is FindCommit without the reason.
func (s *Store) CommitOf(ctx context.Context, ref string) string {
	c, _ := s.FindCommit(ctx, ref)
	return c
}

// here refuses a commit other than the one there is: what is asked of it is
// answered with the files as they are here.
func (s *Store) here(ctx context.Context, commit string) error {
	if commit == "" || commit == "HEAD" {
		return nil
	}
	if at, err := s.FindCommit(ctx, commit); err != nil {
		return err
	} else if at == "" {
		return gitstore.ErrNoVersions
	}
	return nil
}

func (s *Store) list(ctx context.Context, commit, dir string) (out []row, err error) {
	if err := s.here(ctx, commit); err != nil {
		return nil, err
	}
	err = s.use(ctx, func() (err error) { out, err = s.view(ctx, dir); return err })
	return out, err
}

func paths(rs []row) []string {
	out := make([]string, len(rs))
	for i, r := range rs {
		out[i] = r.side.Path
	}
	return out
}

func entries(rs []row) []gitstore.TreeEntry {
	out := make([]gitstore.TreeEntry, len(rs))
	for i, r := range rs {
		typ := "blob"
		if r.side.Mode == modeLink {
			typ = "commit"
		}
		out[i] = gitstore.TreeEntry{Mode: r.side.Mode, Type: typ, ID: r.side.Blob, Path: r.side.Path}
	}
	return out
}

func (s *Store) TrackedFiles(ctx context.Context, commit string) ([]string, error) {
	rs, err := s.list(ctx, commit, "")
	return paths(rs), err
}

func (s *Store) TrackedUnder(ctx context.Context, dir string) ([]string, error) {
	rs, err := s.list(ctx, "", dir)
	return paths(rs), err
}

func (s *Store) ListTree(ctx context.Context, commit string) ([]gitstore.TreeEntry, error) {
	rs, err := s.list(ctx, commit, "")
	return entries(rs), err
}

func (s *Store) ListTreeUnder(ctx context.Context, commit, dir string) ([]gitstore.TreeEntry, error) {
	rs, err := s.list(ctx, commit, dir)
	return entries(rs), err
}

func (s *Store) IndexBlobs(ctx context.Context, ps []string) (map[string]string, error) {
	out := map[string]string{}
	err := s.use(ctx, func() error {
		for _, p := range ps {
			r, ok, err := s.lookup(ctx, p)
			if err != nil {
				return err
			}
			if ok {
				out[p] = r.side.Blob
			}
		}
		return nil
	})
	return out, err
}

func (s *Store) BlobIDAt(ctx context.Context, commit, p string) (string, error) {
	if err := s.here(ctx, commit); err != nil {
		return "", err
	}
	ids, err := s.IndexBlobs(ctx, []string{p})
	if err == nil && ids[p] == "" {
		err = gitstore.ErrNoSuchFile
	}
	return ids[p], err
}

func (s *Store) ReadBlob(ctx context.Context, commit, p string) (data []byte, id string, err error) {
	if id, err = s.BlobIDAt(ctx, commit, p); err != nil {
		return nil, "", err
	}
	got, err := s.ReadBlobsByID(ctx, []string{id})
	return got[id], id, err
}

func (s *Store) ReadBlobsByID(ctx context.Context, ids []string) (map[string][]byte, error) {
	out := make(map[string][]byte, len(ids))
	err := s.use(ctx, func() error {
		for _, id := range ids {
			data, ok, err := s.byID(ctx, s.db, id)
			if err != nil {
				return err
			}
			if !ok {
				return fmt.Errorf("%w: %s", gitstore.ErrMissing, id)
			}
			out[id] = data
		}
		return nil
	})
	// What is not sent is read also where the database cannot be.
	if err != nil && ctx.Err() == nil && s.allNoted(out, ids) {
		return out, nil
	}
	return out, err
}

func (s *Store) CatBlob(ctx context.Context, id string, w io.Writer) error {
	got, err := s.ReadBlobsByID(ctx, []string{id})
	if err != nil {
		return err
	}
	_, err = io.Copy(w, bytes.NewReader(got[id]))
	return err
}

func (s *Store) BlobSizes(ctx context.Context, ids []string) (map[string]int64, error) {
	out := map[string]int64{}
	err := s.use(ctx, func() error {
		for _, id := range ids {
			data, ok, err := s.byID(ctx, s.db, id)
			if err != nil {
				return err
			}
			if ok {
				out[id] = int64(len(data))
			}
		}
		return nil
	})
	return out, err
}

// CommitPathsAs has nothing to do: a change was noted before its files were
// written (Note). It says that no commit was made.
func (s *Store) CommitPathsAs(ctx context.Context, _ []string, _ map[string]gitstore.Blob, _ func([]gitstore.Change) string, _, _ gitstore.Identity) (bool, error) {
	return false, s.mayWrite(ctx)
}

// ModifiedTracked are none: a file that is not as it is noted is damaged, and is
// put right.
func (s *Store) ModifiedTracked(context.Context) ([]string, error) { return nil, nil }

// Maintain has nothing to do.
func (s *Store) Maintain(context.Context) error { return nil }

// FlushFiles puts files, and the names of all of these paths, on the disk.
func (s *Store) FlushFiles(_ context.Context, ps []string, _ bool) error {
	if s.opt.Look {
		return errLook
	}
	for _, p := range ps {
		if err := osfile.HandOver(s.abs(p)); err != nil && !gone(err) {
			return &gitstore.FlushError{Err: err}
		}
	}
	return s.settled(ps)
}

// --- gitstore.Unsent ----------------------------------------------------------

// Unsent are the paths of what the server does not have, with what cannot be
// read.
func (s *Store) Unsent(ctx context.Context) (out []string, err error) {
	files, err := s.UnsentFiles(ctx)
	if err != nil {
		return nil, err
	}
	for _, f := range files {
		out = append(out, cmp.Or(f.Record, f.Path, f.From))
	}
	slices.Sort(out)
	return out, nil
}

// UnsentFile is a page, or another file, of which the server does not have what
// is here. It is one, whatever became of it.
type UnsentFile struct {
	Page string // the id, "" for what is no page
	// Path is where it is, "" for one that is deleted, and From where the server
	// has it, "" for one that is new. Both are "" for one that was made and
	// deleted while a change on its way names it.
	Path, From string
	// Record is the name of a record that cannot be read, "" for every other. Of
	// such a file nothing is known but, for most pages, the id.
	Record string
	// Newer: a later version of the app wrote that record. It is whole.
	Newer bool
	// Blob and Size are the content here, and FromBlob and FromSize the one it
	// began from; "" and 0 where there is none.
	Blob, FromBlob string
	Size, FromSize int64
	// Commit is the server's commit that From is of, "" when that is not
	// confirmed, and Change set when no commit has it (OnItsWay.BaseChange).
	Commit, Change string
	// Listed: the content is another one than at From, and is not on this device.
	Listed bool
	// InFolder: only the file at Path has the content.
	InFolder bool
}

// UnsentFiles are what Unsent names, with what became of each, in the order of
// their paths. It reads no file and asks no database.
func (s *Store) UnsentFiles(ctx context.Context) (out []UnsentFile, err error) {
	if err := s.ready(ctx); err != nil {
		return nil, err
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	for k, r := range s.recs {
		if !s.ended(k, r) {
			out = append(out, UnsentFile{Page: r.Page, Path: r.To.Path, From: r.From.Path, Blob: r.To.Blob, FromBlob: r.From.Blob, Size: r.To.Size, FromSize: r.From.Size,
				Commit: r.From.Commit, Change: r.From.Change, Listed: !r.To.none() && !r.ToText && !r.InFolder && r.To.Blob != r.From.Blob, InFolder: r.InFolder})
		}
	}
	for name, why := range s.held {
		f := UnsentFile{Record: name, Newer: errors.Is(why, errNewerRecord)}
		if id := strings.TrimSuffix(name, recordExt); page.ValidID(id) {
			f.Page = id
		}
		out = append(out, f)
	}
	slices.SortFunc(out, func(a, b UnsentFile) int {
		return cmp.Or(strings.Compare(cmp.Or(a.Path, a.From), cmp.Or(b.Path, b.From)), strings.Compare(a.Page, b.Page), strings.Compare(a.Record, b.Record))
	})
	return out, nil
}

// FileOf is the file of the page with this id: as it is here when nothing of it is
// unsent, and as the server had it when its record cannot be read. ok is false
// when there is none. Its content is what ReadBlobsByID has by blob.
func (s *Store) FileOf(ctx context.Context, id string) (path, blob string, size int64, ok bool, err error) {
	err = s.use(ctx, func() error {
		k := pageKey(id)
		if r := s.recs[k]; r != nil {
			path, blob, size, ok = r.To.Path, r.To.Blob, r.To.Size, !r.To.none()
			return nil
		}
		r, found, err := oneRow(ctx, s.db, `key = ?`, k)
		path, blob, size, ok = r.side.Path, r.side.Blob, r.side.Size, found
		return err
	})
	return path, blob, size, ok, err
}

// Left says, by the names of files alone and also of a store that is not opened,
// whether there are records of what is not sent, and a change that is on its way.
// One that says nothing any more counts.
func (s *Store) Left() (unsent, onItsWay bool, err error) {
	es, err := os.ReadDir(s.opt.Unsent)
	if gone(err) {
		return false, false, nil
	}
	for _, e := range es {
		name := strings.TrimSuffix(e.Name(), prevExt)
		unsent = unsent || strings.HasSuffix(name, recordExt)
		onItsWay = onItsWay || strings.HasSuffix(name, wayExt)
	}
	return unsent, onItsWay, err
}

// Mark changes with everything that is here.
func (s *Store) Mark(ctx context.Context) (string, error) {
	h := sha256.New()
	err := s.use(ctx, func() error {
		tip, err := getState(ctx, s.db, stateTip)
		fmt.Fprintln(h, tip)
		for _, k := range slices.Sorted(maps.Keys(s.recs)) {
			fmt.Fprintf(h, "%q %q %q\n", k, s.recs[k].To.Path, s.recs[k].To.Blob)
		}
		for _, name := range slices.Sorted(maps.Keys(s.held)) {
			fmt.Fprintf(h, "%q\n", name)
		}
		return err
	})
	return hex.EncodeToString(h.Sum(nil)), err
}

// --- small things -------------------------------------------------------------

// The names in the table state.
const (
	stateTip = "tip" // the commit the copy is complete at
	// stateUnsure: the database was built from the folder, so that what the
	// server has is to be compared with it before anything newer is asked for.
	stateUnsure = "unsure"
	// stateAnswers are the commits of the answers since the tip, the newest last.
	stateAnswers = "answers"
)

const (
	modeFile = "100644"
	modeLink = "160000" // a repository in the repository
)

// isPage says whether a path is that of a page, as engine/space has it.
func isPage(p string) bool {
	if !strings.EqualFold(path.Ext(p), ".md") || strings.HasPrefix(p, "assets/") {
		return false
	}
	for seg := range strings.SplitSeq(p, "/") {
		if strings.HasPrefix(seg, ".") {
			return false
		}
	}
	return true
}

// gone reports whether err says that nothing is there; a file where a folder
// was says so too.
func gone(err error) bool {
	return errors.Is(err, fs.ErrNotExist) || notDir(err)
}

// flushNames puts the names of these files on the disk: every folder on the way
// to them, up to the space's.
func (s *Store) flushNames(ps []string) error {
	if len(ps) == 0 {
		return nil
	}
	seen := map[string]bool{".": true}
	for _, p := range ps {
		for d := path.Dir(p); !seen[d]; d = path.Dir(d) {
			seen[d] = true
			if err := osfile.HandOver(s.abs(d)); err != nil && !gone(err) {
				return &gitstore.FlushError{Err: err}
			}
		}
	}
	// The last, which has them all on the disk before what follows.
	if err := osfile.WriteOut(s.opt.Root); err != nil && !gone(err) {
		return &gitstore.FlushError{Err: err}
	}
	return nil
}
