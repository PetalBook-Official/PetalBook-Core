package index

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io/fs"
	"path"
	"sort"
	"strings"
	"sync"
	"time"

	"modernc.org/sqlite"

	"petalbook.app/core/engine/page"
)

// FileInfo describes one page file as the file system reports it.
type FileInfo struct {
	Rel     string // slash-separated, relative to the space root
	Size    int64
	MtimeNs int64
}

// Source is the file tree the index mirrors.
type Source interface {
	// Walk calls file for every page file and dir for every folder (relative
	// path, "" for the root is not reported). Order does not matter.
	Walk(file func(FileInfo) error, dir func(rel string) error) error
	// Read returns the content of a page file.
	Read(rel string) ([]byte, error)
	// Stat describes a page file now (fs.ErrNotExist if it is gone). Sync uses
	// it to confirm what a walk saw, since the walk runs without the write lock.
	Stat(rel string) (FileInfo, error)
	// DirExists reports whether a folder exists now.
	DirExists(rel string) bool
}

// Stats is the outcome of a Sync.
type Stats struct {
	Pages    int // pages in the index afterwards
	Added    int
	Updated  int
	Removed  int
	Problems int // files that are not usable pages
	Elapsed  time.Duration
}

type known struct{ size, mtimeNs int64 }

// Sync makes the index match the source. With full false it compares each
// file's size and mtime with what the index recorded and reads only the files
// that differ, which is what keeps start-up on a large unchanged space cheap.
// With full true everything is read again.
//
// A write never waits for a whole sync, only for the slice under way: the sync
// gives the write lock back between short transactions (see slices). Each of
// them reads its files under the lock and leaves the index right for the files
// it has read, links and titles included, so
//
//   - what is written meanwhile is there at once and stays: a slice that reads
//     the file later reads what was written;
//   - reads see each page as it was before or as it is now, a full sync too;
//   - a sync that is cut off leaves nothing wrong behind: the next one finds the
//     files that are left by their size and mtime.
//
// A file that changed takes its row over in place, in path order. An id that
// another file has is a duplicate only when that file is really there and is not
// one this sync has still to read (pending): so two files that were swapped, or
// three that were rotated, never conflict with their own stale rows, and which
// of two files with one id is the page does not depend on what the index had.
// What is gone goes last, so that a page that moved is found all along.
//
// Files recorded as problems because of a conflict (duplicate_id) or because
// they could not be read are looked at again on every sync: their state
// depends on other files, so size and mtime say nothing about them.
//
// Cost: O(files) to walk and stat, plus O(changed files) to read. It runs at
// start-up, on a reindex, and when a lookup misses (throttled), never per
// request otherwise.
func (x *Index) Sync(src Source, full bool) (Stats, error) {
	slice := x.sliceTime
	if full && slice > 0 { // 0 is a test's
		slice = max(slice, rebuildSliceTime)
	}
	return x.sync(context.Background(), src, full, slice)
}

// SyncOpening is Sync for an index that nobody else has yet, when its space is
// opened: its slices are long, which is faster. Its wait for a slot of the
// server's for big syncs ends with ctx (with ctx's error, and nothing synced).
// Once it has its slot the sync runs to its end.
func (x *Index) SyncOpening(ctx context.Context, src Source) (Stats, error) {
	return x.sync(ctx, src, false, max(x.sliceTime, openSliceTime))
}

func (x *Index) sync(slotCtx context.Context, src Source, full bool, slice time.Duration) (Stats, error) {
	start := time.Now()
	ctx := context.Background()

	b := &build{x: x, src: src, full: full, editors: map[string]Editor{}}
	big := false // holds one of the server's slots for big syncs
	turn := false
	defer func() {
		if turn {
			x.syncing.Unlock()
		}
	}()
	for {
		if err := b.walk(); err != nil {
			return Stats{}, err
		}
		// One sync of an index at a time. What the walk saw may be old after a
		// wait, so the files are looked at again.
		if !turn {
			turn = x.syncing.TryLock()
			if !turn {
				x.syncing.Lock()
				turn = true
				continue
			}
		}
		x.wmu.Lock()
		if err := b.compare(ctx); err != nil {
			x.wmu.Unlock()
			return Stats{}, err
		}
		if big || !full && len(b.todo) <= x.bigFiles {
			break
		}
		// A big sync (a rebuild, or the first sync of a large space) waits for
		// a slot of the server's without holding the write lock, so writes and
		// small syncs of this index go on meanwhile; then the files are looked
		// at again, since they may have changed while it waited.
		x.wmu.Unlock()
		x.syncing.Unlock()
		turn = false
		if !x.slots.tryAcquire() {
			x.tell(PhaseWaiting)
			if err := x.slots.acquire(slotCtx); err != nil {
				return Stats{}, err
			}
		}
		defer x.slots.release()
		x.tell(PhaseRebuilding)
		big = true
	}
	// The write lock is held since the comparison: a write from here on takes
	// its paths out of pending, and goes to the new full-text table too.
	x.partial = true
	b.expect()
	if big {
		// The writer's cache is large only for as long as a big sync needs it.
		x.setWriteCache(ctx, x.limits.bulkCache())
	}
	err := x.newText(ctx, full)
	x.wmu.Unlock()
	defer func() {
		x.wmu.Lock()
		defer x.unlockWrite()
		x.pending = nil
		if x.textNew {
			x.dropNewText(ctx)
		}
		if big {
			x.setWriteCache(ctx, writeCacheKiB)
		}
	}()

	first := func(tx *sql.Tx) {
		if big && x.bigSyncHook != nil {
			x.bigSyncHook(tx)
		}
	}
	if err == nil {
		err = x.slices(slicing{time: slice, editors: b.editors, first: first}, b.step())
	}
	if err == nil && len(b.todo) > 1000 {
		if err = x.mergeText(slice); !full {
			err = nil // the index is right without it
		}
	}
	if err != nil && full && !x.isClosed() {
		x.log.Warn("the index could not be rebuilt a part at a time; it is rebuilt at once, and changes wait until it is done",
			"reason", reason(err), "pages", len(b.todo))
		err = b.whole(ctx, first)
	}
	if err != nil {
		return Stats{}, err
	}
	x.partial = false
	st := b.st
	x.wmu.Lock()
	defer x.unlockWrite()
	if len(b.todo) > 1000 {
		x.askCheckpoint() // shrink the WAL after a big load
	}
	x.wdb.QueryRowContext(ctx, `SELECT count(*) FROM pages`).Scan(&st.Pages)
	x.wdb.QueryRowContext(ctx, `SELECT count(*) FROM problems`).Scan(&st.Problems)
	x.pages.Store(int64(st.Pages))
	st.Elapsed = time.Since(start)
	return st, nil
}

// reason is err for a log. An error may quote what the pages say (a value that
// could not be read, the message of a constraint), so of one that is not known
// only the kind is given.
func reason(err error) string {
	var se *sqlite.Error
	var pe *fs.PathError
	var lacks lacksPages
	switch {
	case errors.As(err, &se):
		name := sqlite.ErrorCodeString[se.Code()]
		if name == "" {
			name = sqlite.ErrorCodeString[se.Code()&0xff]
		}
		return fmt.Sprintf("SQLite: %d %s", se.Code(), name)
	case errors.As(err, &pe):
		return fmt.Sprintf("%s: %v", pe.Op, pe.Err)
	case errors.As(err, &lacks):
		return lacks.Error()
	}
	return fmt.Sprintf("%T", err)
}

// lacksPages is how many pages a new full-text table does not have.
type lacksPages int

func (n lacksPages) Error() string {
	return fmt.Sprintf("the new full-text table lacks %d pages", int(n))
}

// build is one Sync: what the walk saw, and what is to be done about it.
type build struct {
	x    *Index
	src  Source
	full bool

	disk    map[string]FileInfo
	dirs    map[string]bool
	have    map[string]known
	removed []string   // paths the index has and the walk did not see
	todo    []FileInfo // files to read, in path order
	folded  map[string]string
	// editors are kept from one slice to the next (see writer.editors).
	editors map[string]Editor
	st      Stats
}

// expect notes the files that are to be read. Hold wmu.
func (b *build) expect() {
	b.x.respelled = map[string]string{}
	b.x.pending = make(map[string]bool, len(b.todo))
	for _, f := range b.todo {
		b.x.pending[f.Rel] = true
	}
}

// whole is a full sync in one transaction, for tables that are damaged and cannot
// be changed row by row: emptied and filled again they are whole. Writes wait for
// all of it. The files are looked at again under the lock: what was written since
// the first walk is told to the index no second time.
func (b *build) whole(ctx context.Context, first func(*sql.Tx)) error {
	b.x.wmu.Lock()
	defer b.x.unlockWrite()
	b.x.dropNewText(ctx)
	if err := b.walk(); err != nil {
		return err
	}
	if err := b.compare(ctx); err != nil {
		return err
	}
	b.expect()
	_, err := b.x.slice(slicing{whole: true, editors: b.editors, first: first}, b.step())
	return err
}

// walk lists and stats the source.
func (b *build) walk() error {
	b.disk, b.dirs, b.folded = map[string]FileInfo{}, map[string]bool{"": true}, nil
	return b.src.Walk(
		func(f FileInfo) error { b.disk[f.Rel] = f; return nil },
		func(rel string) error {
			for ; rel != "" && rel != "."; rel = path.Dir(rel) {
				b.dirs[rel] = true
			}
			return nil
		})
}

// compare works out what is to be done from what the index has. Hold wmu.
func (b *build) compare(ctx context.Context) error {
	b.have, b.removed, b.todo = map[string]known{}, nil, nil
	recheck, err := b.x.loadKnown(ctx, b.have)
	if err != nil && !b.full {
		return err // a full sync mends it
	}
	for p := range b.have {
		if _, ok := b.disk[p]; !ok {
			b.removed = append(b.removed, p)
		}
	}
	for _, p := range recheck {
		if _, ok := b.disk[p]; !ok {
			b.removed = append(b.removed, p)
		}
	}
	for p, f := range b.disk {
		if k, ok := b.have[p]; b.full || !ok || k.size != f.Size || k.mtimeNs != f.MtimeNs {
			b.todo = append(b.todo, f)
		}
	}
	// A fixed order makes the outcome independent of map order, e.g. which of
	// two files with the same id is kept.
	sort.Strings(b.removed)
	sort.Slice(b.todo, func(i, j int) bool { return b.todo[i].Rel < b.todo[j].Rel })
	return nil
}

// writtenSince reports whether a path the walk did not see has a file now. The
// walk ran without the lock, so it may have been written since.
// On a file system that ignores case (Windows, macOS) the old name of a
// file renamed by case only (note.md to Note.md, as a pull does) still
// finds the file: that is the walk's file under another name, not one
// written since, and its row goes.
func (b *build) writtenSince(p string) bool {
	fi, err := b.src.Stat(p)
	if err != nil {
		return false
	}
	if b.folded == nil {
		b.folded = make(map[string]string, len(b.disk))
		for q := range b.disk {
			b.folded[page.NameKey(q)] = q
		}
	}
	// Asked now under both names, a file system that ignores case
	// answers with the one file; one that does not, with two.
	q, alias := b.folded[page.NameKey(p)]
	if !alias || q == p {
		return true
	}
	qi, err := b.src.Stat(q)
	return err != nil || qi.Size != fi.Size || qi.MtimeNs != fi.MtimeNs
}

// respelled reports whether a write gave the file at p a new name that differs
// only in case, and p still finds it, as on a file system that ignores case.
func (b *build) respelled(p string) bool {
	now, ok := b.x.respelled[p]
	if !ok {
		return false
	}
	was, err := b.src.Stat(p)
	is, err2 := b.src.Stat(now)
	return err == nil && err2 == nil && was.Size == is.Size && was.MtimeNs == is.MtimeNs
}

// holds reports whether the file at p keeps the id the index has for it: it is
// there, and is not one that this sync has still to read.
func (b *build) holds(p string) bool {
	if b.x.pending[p] {
		return false
	}
	if _, ok := b.disk[p]; ok {
		_, err := b.src.Stat(p)
		return err == nil
	}
	return b.writtenSince(p)
}

// step returns what does the sync a small part at a time (see slices).
func (b *build) step() func(w *writer) (done bool, err error) {
	const start, files, gone, end = 0, 1, 2, 3
	x, phase, next := b.x, start, 0
	rules := x.rules.Load()
	b.st = Stats{}
	return func(w *writer) (bool, error) {
		switch phase {
		case start:
			phase = files
			if w.whole {
				if err := w.clearAll(); err != nil {
					return false, err
				}
			} else if b.full {
				// Who last edited the pages is read again as well.
				if _, err := w.exec(`DELETE FROM meta WHERE key IN ('editors_commit', 'editors_log')`); err != nil {
					return false, err
				}
			}
			return false, w.addFolders(b.dirs, b.src.DirExists)
		case files:
			hi := min(next+4*x.limits.readers(), len(b.todo))
			read := make([]FileInfo, 0, hi-next)
			for _, f := range b.todo[next:hi] {
				if x.pending[f.Rel] && !b.respelled(f.Rel) {
					read = append(read, f)
				} else {
					b.count(f.Rel) // a write said since what is there
				}
			}
			for i, r := range x.loadBatch(b.src, read, x.limits.readers(), x.rules.Load()) {
				if err := b.put(w, read[i].Rel, r); err != nil {
					return false, err
				}
			}
			if next = hi; next == len(b.todo) {
				phase, next = gone, 0
			}
			return false, nil
		case gone:
			hi := min(next+16, len(b.removed))
			for _, p := range b.removed[next:hi] {
				if b.writtenSince(p) {
					continue
				}
				if err := w.removePath(p); err != nil {
					return false, err
				}
				b.st.Removed++
			}
			if next = hi; next == len(b.removed) {
				phase = end
			}
			return false, nil
		}
		if err := w.dropFolders(b.dirs, b.src.DirExists); err != nil {
			return false, err
		}
		if !b.full {
			return true, nil
		}
		if err := w.dropStray(); err != nil {
			return false, err
		}
		if err := w.useNewText(); err != nil {
			return false, err
		}
		// Every page was checked against these rules just now, unless there are
		// others by now: then ApplyTypes says so.
		if rules != nil && x.rules.Load() == rules {
			if _, err := w.exec(`INSERT OR REPLACE INTO meta(key, value) VALUES ('types_fp', ?)`, rules.Fingerprint); err != nil {
				return false, err
			}
		}
		return true, nil
	}
}

// put stores what was read of the file at rel.
func (b *build) put(w *writer, rel string, r loaded) error {
	if r.gone {
		return w.removePath(rel) // deleted since the walk
	}
	if r.entry != nil {
		conflict, err := w.upsert(r.entry, b.holds)
		if err != nil {
			return err
		}
		if conflict != "" {
			r.prob = &page.Problem{Code: "duplicate_id", Message: fmt.Sprintf("id %s is already used by %s", r.entry.ID, conflict)}
			r.dupID, r.rev = r.entry.ID, r.entry.Rev
			r.entry = nil
		}
	}
	if r.entry == nil {
		if err := w.setProblem(r.info, r.prob, r.dupID, r.rev); err != nil {
			return err
		}
	}
	b.count(rel)
	return nil
}

func (b *build) count(rel string) {
	if _, existed := b.have[rel]; existed && !b.full {
		b.st.Updated++
	} else {
		b.st.Added++
	}
}

// sliceTime is about how long a sync holds the write lock at a time while nobody
// waits for it; a write that comes ends the slice after the files being read. It
// waits for the commit too, which is long after a long slice that took texts out of
// the full-text table and put others in. A rebuild fills a new table, so its slices
// can be longer: fewer commits, and saves wait no longer.
const (
	sliceTime        = 50 * time.Millisecond
	rebuildSliceTime = 500 * time.Millisecond
)

var errClosed = errors.New("the index is closed")

// openSliceTime is the same for SyncOpening. It is what is lost of it when the
// process ends meanwhile.
const openSliceTime = 5 * time.Second

// slicing is how the parts of a sync are put into transactions.
type slicing struct {
	time    time.Duration
	whole   bool // one transaction, however long
	editors map[string]Editor
	first   func(*sql.Tx) // called in the first one
}

// slices calls step, in one short transaction after another, until it is done.
// Each transaction is a write like any other.
func (x *Index) slices(o slicing, step func(*writer) (done bool, err error)) error {
	for {
		x.wmu.Lock()
		done, err := x.slice(o, step)
		x.unlockWrite()
		if done || err != nil {
			return err
		}
		o.first = nil
		if x.sliceHook != nil {
			x.sliceHook()
		}
	}
}

// slice is one of those transactions. Hold wmu.
func (x *Index) slice(o slicing, step func(*writer) (done bool, err error)) (done bool, err error) {
	if x.isClosed() {
		return false, errClosed
	}
	ctx := context.Background()
	tx, err := x.wdb.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	w := x.newWriter(ctx, tx)
	defer w.close()
	w.editors, w.whole, w.syncs = o.editors, o.whole, true
	if o.first != nil {
		o.first(tx)
	}
	for start := time.Now(); !done; {
		if done, err = step(w); err != nil {
			return false, err
		}
		if !o.whole && (time.Since(start) >= o.time || x.wmu.wanted()) {
			break
		}
	}
	if err := w.finish(); err != nil {
		return false, err
	}
	if err := x.commit(tx); err != nil {
		return false, err
	}
	if w.newTextUsed {
		x.textNew = false
	}
	return done, nil
}

// A full sync makes the full-text table anew, beside the one that is searched
// meanwhile, and puts it in its place at the end: a table without content cannot
// be checked against the pages, and taking each text out of it to put the same in
// again is slower. Until then every write goes to both (textNew).

const newTextTable = `CREATE VIRTUAL TABLE fts_new USING fts5(` + ftsColumns + `, content='', contentless_delete=1, ` + ftsTokenize + `)`

// newText begins the new table, for a full sync, and removes what a process that
// ended left of one. Hold wmu.
func (x *Index) newText(ctx context.Context, full bool) error {
	x.dropNewText(ctx)
	if !full {
		return nil
	}
	_, err := x.wdb.ExecContext(ctx, newTextTable)
	x.textNew = err == nil
	return err
}

func (x *Index) dropNewText(ctx context.Context) {
	x.textNew = false
	x.wdb.ExecContext(ctx, `DROP TABLE IF EXISTS fts_new`)
}

// useNewText puts the new full-text table in the place of the old one.
func (w *writer) useNewText() error {
	if !w.x.textNew {
		return nil
	}
	var missing int
	if err := w.queryRow(`SELECT count(*) FROM pages WHERE rowid NOT IN (SELECT id FROM fts_new_docsize)`).Scan(&missing); err != nil {
		return err
	}
	if missing > 0 {
		return lacksPages(missing)
	}
	for _, q := range []string{`DROP TABLE fts`, `ALTER TABLE fts_new RENAME TO fts`} {
		if _, err := w.tx.ExecContext(w.ctx, q); err != nil {
			return err
		}
	}
	w.newTextUsed = true
	return nil
}

// dropText takes the text of a page out of the full-text table.
func (w *writer) dropText(rowid int64) error {
	if w.x.textNew {
		if _, err := w.exec(`DELETE FROM fts_new WHERE rowid = ?`, rowid); err != nil {
			return err
		}
	}
	_, err := w.exec(`DELETE FROM fts WHERE rowid = ?`, rowid)
	return err
}

// putText puts the text of a page in. With kept the table has it already, as
// it is: only a new table needs it.
func (w *writer) putText(rowid int64, e *Entry, kept bool) error {
	if w.x.textNew {
		if kept {
			if _, err := w.exec(`DELETE FROM fts_new WHERE rowid = ?`, rowid); err != nil {
				return err
			}
		}
		if _, err := w.exec(`INSERT INTO fts_new(rowid, title, subtitle, source, body) VALUES (?,?,?,?,?)`, rowid, e.ftsTitle, e.ftsSubtitle, e.ftsSource, e.ftsBody); err != nil {
			return err
		}
	}
	if kept {
		return nil
	}
	_, err := w.exec(`INSERT INTO fts(rowid, title, subtitle, source, body) VALUES (?,?,?,?,?)`, rowid, e.ftsTitle, e.ftsSubtitle, e.ftsSource, e.ftsBody)
	return err
}

// HoldSyncs keeps every sync of the index from going on until release is called,
// for a caller that takes what the index does not have for what is not there: in
// the middle of a sync a file may be neither a page nor a problem. ok is false,
// and nothing is held, while one is under way or when the last did not end well.
func (x *Index) HoldSyncs() (release func(), ok bool) {
	if !x.syncing.TryLock() {
		return nil, false
	}
	if x.partial {
		x.syncing.Unlock()
		return nil, false
	}
	return x.syncing.Unlock, true
}

// Syncing reports whether a sync is under way.
func (x *Index) Syncing() bool {
	if !x.syncing.TryLock() {
		return true
	}
	x.syncing.Unlock()
	return false
}

// WaitSync returns when the sync under way, if there is one, has ended.
func (x *Index) WaitSync() {
	x.syncing.Lock()
	x.syncing.Unlock()
}

// mergeText makes the full-text index one segment again after a big load, as
// its command optimize does, a part at a time.
func (x *Index) mergeText(slice time.Duration) error {
	pages := -mergePages // negative: begin to merge everything; then go on
	return x.slices(slicing{time: slice}, func(w *writer) (bool, error) {
		var before, after int64
		if err := w.queryRow(`SELECT total_changes()`).Scan(&before); err != nil {
			return false, err
		}
		if _, err := w.exec(`INSERT INTO fts(fts, rank) VALUES ('merge', ?)`, pages); err != nil {
			return false, err
		}
		if err := w.queryRow(`SELECT total_changes()`).Scan(&after); err != nil {
			return false, err
		}
		begun := pages < 0
		pages = mergePages
		return !begun && after-before < 2, nil // SQLite's sign that nothing is left
	})
}

// mergePages is how many pages of the full-text index are merged at a time.
const mergePages = 64

// loadKnown fills into with what the index knows about each file. Problem
// rows that depend on other files (duplicate ids) or on a transient failure
// are returned in recheck instead, so they are evaluated again every time.
// knownQuery is what loadKnown reads of the pages: the index pages_known holds
// every column of it, so the rows of pages are not read.
const knownQuery = `SELECT path, size, mtime_ns FROM pages`

func (x *Index) loadKnown(ctx context.Context, into map[string]known) (recheck []string, err error) {
	for _, q := range []string{
		knownQuery,
		`SELECT path, size, mtime_ns FROM problems WHERE code NOT IN ('duplicate_id', 'unreadable')`,
	} {
		rows, err := x.wdb.QueryContext(ctx, q)
		if err != nil {
			return nil, err
		}
		for rows.Next() {
			var p string
			var k known
			if err := rows.Scan(&p, &k.size, &k.mtimeNs); err != nil {
				rows.Close()
				return nil, err
			}
			into[p] = k
		}
		if err := rows.Err(); err != nil {
			rows.Close()
			return nil, err
		}
		rows.Close()
	}
	rows, err := x.wdb.QueryContext(ctx, `SELECT path FROM problems WHERE code IN ('duplicate_id', 'unreadable')`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, err
		}
		recheck = append(recheck, p)
	}
	return recheck, rows.Err()
}

type loaded struct {
	entry *Entry
	prob  *page.Problem
	info  FileInfo // the file as it is now
	gone  bool
	// dupID is the id a file that is a duplicate shares.
	dupID string
	// rev is the rev of a file that is not a page (or not served: a duplicate).
	rev string
}

// loadBatch reads and parses files in parallel; the results keep the order of
// files so they can be applied deterministically.
func (x *Index) loadBatch(src Source, files []FileInfo, workers int, rules *TypeRules) []loaded {
	out := make([]loaded, len(files))
	var wg sync.WaitGroup
	sem := make(chan struct{}, workers)
	for i := range files {
		wg.Add(1)
		sem <- struct{}{}
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			// Stat before reading: if the file changes in between, the recorded
			// mtime is the older one and the next sync reads it again.
			info, err := src.Stat(files[i].Rel)
			if errors.Is(err, fs.ErrNotExist) {
				out[i].gone = true
				return
			}
			if err != nil {
				out[i].info = files[i]
				out[i].prob = &page.Problem{Code: "unreadable", Message: err.Error()}
				return
			}
			out[i].info = info
			data, err := src.Read(info.Rel)
			if errors.Is(err, fs.ErrNotExist) {
				out[i].gone = true
				return
			}
			if err != nil {
				out[i].prob = &page.Problem{Code: "unreadable", Message: err.Error()}
				return
			}
			out[i].entry, out[i].prob = BuildEntry(info.Rel, data, info.MtimeNs)
			if out[i].entry == nil {
				out[i].rev = page.Rev(data)
			}
			if out[i].entry != nil {
				// The size we recorded must be the size we parsed, in case the
				// file changed between the walk and the read.
				out[i].entry.Size = int64(len(data))
				x.annotate(out[i].entry, rules)
			}
		}()
	}
	wg.Wait()
	return out
}

// Put indexes one page file after the server wrote it. It returns false when
// the file is not a usable page (and records why).
func (x *Index) Put(rel string, data []byte, mtimeNs int64) (bool, error) {
	ok, _, err := x.Write(rel, data, mtimeNs)
	return ok, err
}

// Write is Put that also says where the index had the page before, when that is
// another path ("" when not). Unless the caller moved it from there, that file has
// the same id and is to be looked at again (Refresh).
func (x *Index) Write(rel string, data []byte, mtimeNs int64) (ok bool, from string, err error) {
	x.wmu.Lock()
	defer x.unlockWrite()
	ctx := context.Background()
	tx, err := x.wdb.BeginTx(ctx, nil)
	if err != nil {
		return false, "", err
	}
	defer tx.Rollback()
	w := x.newWriter(ctx, tx)
	defer w.close()

	e, prob := BuildEntry(rel, data, mtimeNs)
	if ok = e != nil; ok {
		if err := tx.QueryRowContext(ctx, `SELECT path FROM pages WHERE id = ?`, e.ID).Scan(&from); err != nil && !errors.Is(err, sql.ErrNoRows) {
			return false, "", err
		}
		if from == rel {
			from = ""
		}
		x.annotate(e, x.rules.Load())
		if conflict, err := w.upsert(e, nil); err != nil {
			return false, "", err
		} else if conflict != "" {
			return false, "", fmt.Errorf("id %s is already used by %s", e.ID, conflict)
		}
	} else if err := w.setProblem(FileInfo{Rel: rel, Size: int64(len(data)), MtimeNs: mtimeNs}, prob, "", page.Rev(data)); err != nil {
		return false, "", err
	}
	if err := w.finish(); err != nil {
		return false, "", err
	}
	return ok, from, x.commit(tx)
}

// Remove drops a page from the index by id.
func (x *Index) Remove(id string) error { return x.RemoveAt(id, "") }

// RemoveAt is Remove for the page as it is at rel ("" for anywhere): when a file
// at another path has its id by now, that one stays.
func (x *Index) RemoveAt(id, at string) error {
	x.wmu.Lock()
	defer x.unlockWrite()
	ctx := context.Background()
	tx, err := x.wdb.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	w := x.newWriter(ctx, tx)
	defer w.close()
	var rel string
	if err := tx.QueryRowContext(ctx, `SELECT path FROM pages WHERE id = ?`, id).Scan(&rel); errors.Is(err, sql.ErrNoRows) {
		return nil
	} else if err != nil {
		return err
	}
	if at != "" && rel != at {
		return nil
	}
	if err := w.removePath(rel); err != nil {
		return err
	}
	if err := w.finish(); err != nil {
		return err
	}
	return x.commit(tx)
}

// AddFolder records a folder and its ancestors.
func (x *Index) AddFolder(rel string) error {
	x.wmu.Lock()
	defer x.unlockWrite()
	ctx := context.Background()
	tx, err := x.wdb.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	w := x.newWriter(ctx, tx)
	defer w.close()
	for ; rel != "" && rel != "."; rel = path.Dir(rel) {
		if err := w.addFolder(rel); err != nil {
			return err
		}
	}
	return x.commit(tx)
}

// Forget drops the rows of these file paths and these folders, whatever is on
// disk. It is for paths that were just renamed away: on a file system that
// ignores case, the old spelling of a renamed folder still "exists", and
// looking would keep both spellings.
func (x *Index) Forget(paths, dirs []string) error {
	ctx := context.Background()
	x.wmu.Lock()
	defer x.unlockWrite()
	tx, err := x.wdb.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	w := x.newWriter(ctx, tx)
	defer w.close()
	for _, p := range paths {
		if err := w.removePath(p); err != nil {
			return err
		}
	}
	for _, d := range dirs {
		if err := w.dropFolder(d); err != nil {
			return err
		}
	}
	if err := w.finish(); err != nil {
		return err
	}
	return x.commit(tx)
}

// PathByID returns the file path of a page.
func (x *Index) PathByID(id string) (string, bool) {
	var p string
	err := x.one(func(db querier) error { // one query, read like the others (read.go)
		return db.QueryRow(`SELECT path FROM pages WHERE id = ?`, id).Scan(&p)
	})
	return p, err == nil
}

// HasID reports whether a page with this id is indexed.
func (x *Index) HasID(id string) bool {
	_, ok := x.PathByID(id)
	return ok
}

// Problem is a file the index could not use as a page.
type Problem struct {
	Path, Code, Message string
}

// Problems lists the files that are not usable pages, by path.
func (x *Index) Problems() ([]Problem, error) {
	var out []Problem
	err := x.one(func(db querier) error { // one query, read like the others (read.go)
		rows, err := db.Query(`SELECT path, code, message FROM problems ORDER BY path`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p Problem
			if err := rows.Scan(&p.Path, &p.Code, &p.Message); err != nil {
				return err
			}
			out = append(out, p)
		}
		return rows.Err()
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// writer holds the prepared statements of one write transaction.
type writer struct {
	x     *Index
	ctx   context.Context
	tx    *sql.Tx
	stmts map[string]*sql.Stmt
	// dirty are the groups of pages with one title in one folder whose
	// duplicate_title problems are to be looked at again; allTitles says all
	// of them are (see finishTitles).
	dirty     map[titleGroup]bool
	allTitles bool
	// linkSrcs are the pages whose broken_link problems are to be looked at
	// again, linkIDs and linkPaths the targets whose links are (see
	// finishLinks); allLinks says all of them are.
	linkSrcs           map[int64]bool
	linkIDs, linkPaths map[string]bool
	allLinks           bool
	// fresh says the tables were emptied in this transaction (a full
	// rebuild): there is nothing to replace.
	fresh bool
	// whole says this transaction is a whole sync, not a slice of one.
	whole bool
	// syncs says this is a write of a Sync, not one that comes in between.
	syncs bool
	// newTextUsed: the new full-text table is in its place with this transaction.
	newTextUsed bool
	// editors are the editors of the rows this transaction deleted, by page id:
	// a page whose file changed is deleted and inserted again by a sync, and
	// so is one that moved to another path, and what Git said of it stays
	// (see Index.SetEditors).
	editors map[string]Editor
}

func (x *Index) newWriter(ctx context.Context, tx *sql.Tx) *writer {
	return &writer{x: x, ctx: ctx, tx: tx, stmts: map[string]*sql.Stmt{}}
}

func (w *writer) close() {
	for _, s := range w.stmts {
		s.Close()
	}
}

func (w *writer) exec(q string, args ...any) (sql.Result, error) {
	s, ok := w.stmts[q]
	if !ok {
		var err error
		if s, err = w.tx.PrepareContext(w.ctx, q); err != nil {
			return nil, err
		}
		w.stmts[q] = s
	}
	return s.ExecContext(w.ctx, args...)
}

// queryRow runs a query that is asked many times in one transaction on a
// statement prepared once.
func (w *writer) queryRow(q string, args ...any) *sql.Row {
	s, ok := w.stmts[q]
	if !ok {
		var err error
		if s, err = w.tx.PrepareContext(w.ctx, q); err != nil {
			return w.tx.QueryRowContext(w.ctx, q, args...)
		}
		w.stmts[q] = s
	}
	return s.QueryRowContext(w.ctx, args...)
}

func (w *writer) clearAll() error {
	for _, q := range []string{`DELETE FROM pages`, `DELETE FROM excerpts`, `DELETE FROM tags`, `DELETE FROM props`, `DELETE FROM asset_refs`, `DELETE FROM links`, `DELETE FROM anchors`, `DELETE FROM problems`, `DELETE FROM checks`, `DELETE FROM meta WHERE key IN ('editors_commit', 'editors_log')`, `INSERT INTO fts(fts) VALUES ('delete-all')`} {
		if _, err := w.tx.ExecContext(w.ctx, q); err != nil {
			return err
		}
	}
	w.allTitles, w.allLinks, w.fresh = true, true, true
	return nil
}

// removePath deletes whatever the index holds for a file path.
func (w *writer) removePath(rel string) error {
	if err := w.removeIfPage(rel); err != nil {
		return err
	}
	if _, err := w.exec(`DELETE FROM checks WHERE path = ?`, rel); err != nil {
		return err
	}
	_, err := w.exec(`DELETE FROM problems WHERE path = ?`, rel)
	return err
}

func (w *writer) deleteRow(rowid int64) error {
	var id, p, editor string
	var editedAt int64
	if err := w.queryRow(`SELECT id, path, editor, edited_at FROM pages WHERE rowid = ?`, rowid).Scan(&id, &p, &editor, &editedAt); err == nil {
		if editedAt != 0 {
			if w.editors == nil {
				w.editors = map[string]Editor{}
			}
			w.editors[id] = Editor{Name: editor, At: time.Unix(editedAt, 0).UTC()}
		}
		if !w.allLinks {
			// The links to the page are broken now.
			w.markLinkTarget(id, p)
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return err
	}
	if err := w.dropText(rowid); err != nil {
		return err
	}
	for _, q := range []string{`DELETE FROM tags WHERE page = ?`, `DELETE FROM props WHERE page = ?`, `DELETE FROM asset_refs WHERE page = ?`, `DELETE FROM links WHERE src = ?`, `DELETE FROM anchors WHERE page = ?`, `DELETE FROM excerpts WHERE rowid = ?`, `DELETE FROM pages WHERE rowid = ?`} {
		if _, err := w.exec(q, rowid); err != nil {
			return err
		}
	}
	return nil
}

func (w *writer) setProblem(f FileInfo, p *page.Problem, id, rev string) error {
	delete(w.x.pending, f.Rel)
	if err := w.removeIfPage(f.Rel); err != nil {
		return err
	}
	if _, err := w.exec(`DELETE FROM checks WHERE path = ?`, f.Rel); err != nil {
		return err
	}
	_, err := w.exec(`INSERT OR REPLACE INTO problems(path, code, message, size, mtime_ns, kind, id, line, rev) VALUES (?,?,?,?,?,?,?,?,?)`,
		f.Rel, p.Code, p.Message, f.Size, f.MtimeNs, kindOfCode(p.Code), id, headerLine(p), rev)
	return err
}

// removeIfPage drops a page row at this path, for a file that stopped being a page.
func (w *writer) removeIfPage(rel string) error {
	var rowid int64
	var folder, key string
	var untitled bool
	err := w.queryRow(`SELECT rowid, folder, title_key, untitled FROM pages WHERE path = ?`, rel).Scan(&rowid, &folder, &key, &untitled)
	if errors.Is(err, sql.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	w.markTitle(folder, key, untitled)
	return w.deleteRow(rowid)
}

// upsert stores a page. The id is the identity: a known id at a new path is a
// move and keeps its row. If the id is held by a file at another path that
// onDisk says still exists, nothing is stored and that path is returned; the
// caller reports the new file as a duplicate.
func (w *writer) upsert(e *Entry, onDisk func(string) bool) (conflict string, err error) {
	delete(w.x.pending, e.Path)
	var rowid int64
	var oldPath, oldFolder, oldKey, oldRev string
	var oldUntitled bool
	found := true
	if err := w.queryRow(`SELECT rowid, path, folder, title_key, untitled, rev FROM pages WHERE id = ?`, e.ID).Scan(&rowid, &oldPath, &oldFolder, &oldKey, &oldUntitled, &oldRev); errors.Is(err, sql.ErrNoRows) {
		found = false
	} else if err != nil {
		return "", err
	}
	if found && oldPath != e.Path && onDisk != nil && onDisk(oldPath) {
		return oldPath, nil
	}
	if found && !w.syncs && w.x.pending[oldPath] && oldPath != e.Path && page.NameKey(oldPath) == page.NameKey(e.Path) {
		w.x.respelled[oldPath] = e.Path
	}
	// Another page at this path whose id was edited away: that row is stale.
	if !w.fresh {
		var other int64
		var otherFolder, otherKey string
		var otherUntitled bool
		switch err := w.queryRow(`SELECT rowid, folder, title_key, untitled FROM pages WHERE path = ? AND id <> ?`, e.Path, e.ID).Scan(&other, &otherFolder, &otherKey, &otherUntitled); {
		case err == nil:
			w.markTitle(otherFolder, otherKey, otherUntitled)
			if err := w.deleteRow(other); err != nil {
				return "", err
			}
		case !errors.Is(err, sql.ErrNoRows):
			return "", err
		}
	}
	args := []any{e.ID, e.Path, e.Folder, e.Title, e.Subtitle, sourcesJSON(e.Sources), b2i(e.Untitled), strings.ToLower(e.Title), e.Label, e.Type,
		tagsJSON(e.Tags), e.Created, e.CreatedKey, e.MtimeNs, e.Size, e.Rev, e.PropsJSON, e.PartialJSON, e.Icon, e.Color, e.Cover}
	titleKey := strings.ToLower(e.Title)
	var oldAnchors []string
	sameText := found && w.syncs && w.x.textNew && oldRev == e.Rev
	if found {
		w.markTitle(oldFolder, oldKey, oldUntitled)
		// What was recorded of the page, and of the path it had, is replaced.
		if _, err := w.exec(`DELETE FROM checks WHERE path = ?`, oldPath); err != nil {
			return "", err
		}
		if oldAnchors, err = w.anchorsOf(rowid); err != nil {
			return "", err
		}
		if err := w.deleteRowKeepPage(rowid); err != nil {
			return "", err
		}
		if !sameText {
			if err := w.dropText(rowid); err != nil {
				return "", err
			}
		}
		_, err = w.exec(`UPDATE pages SET id=?, path=?, folder=?, title=?, subtitle=?, source=?, untitled=?, title_key=?, label=?, type=?,
			tags=?, created=?, created_key=?, mtime_ns=?, size=?, rev=?, props=?, partial=?, icon=?, color=?, cover=? WHERE rowid = ?`, append(args, rowid)...)
	} else {
		var res sql.Result
		res, err = w.exec(`INSERT INTO pages(id, path, folder, title, subtitle, source, untitled, title_key, label, type,
			tags, created, created_key, mtime_ns, size, rev, props, partial, icon, color, cover) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, args...)
		if err == nil {
			rowid, err = res.LastInsertId()
		}
		if ed, ok := w.editors[e.ID]; err == nil && ok {
			_, err = w.exec(`UPDATE pages SET editor = ?, edited_at = ? WHERE rowid = ?`, ed.Name, ed.At.Unix(), rowid)
		}
	}
	if err != nil {
		return "", err
	}
	for _, t := range e.Tags {
		if _, err := w.exec(`INSERT OR IGNORE INTO tags(tag, page) VALUES (?, ?)`, t, rowid); err != nil {
			return "", err
		}
	}
	for _, r := range e.props {
		if _, err := w.exec(`INSERT INTO props(page, key, pos, val, skey) VALUES (?,?,?,?,?)`, rowid, r.key, r.pos, r.val, r.skey); err != nil {
			return "", err
		}
	}
	for _, rel := range e.allRefs {
		// One row per file: two spellings of one address are one reference.
		if _, err := w.exec(`INSERT OR IGNORE INTO asset_refs(path, page) VALUES (?,?)`, RefKey(rel), rowid); err != nil {
			return "", err
		}
	}
	for _, a := range e.anchors {
		if _, err := w.exec(`INSERT OR IGNORE INTO anchors(page, anchor) VALUES (?,?)`, rowid, a); err != nil {
			return "", err
		}
	}
	for i, l := range e.links {
		line := 0
		if i < len(e.linkLines) {
			line = e.linkLines[i]
		}
		if _, err := w.exec(`INSERT INTO links(src, dst_id, dst_path, anchor, text, pos, line) VALUES (?,?,?,?,?,?,?)`, rowid, l.ID, l.Path, anchorKey(l.Anchor), l.Text, i, line); err != nil {
			return "", err
		}
	}
	// Its own links are looked at again, and the links that a new page, or a
	// page at a new path, may now resolve or have stopped resolving.
	// (What was recorded of its old ones went with its path.)
	if len(e.links) > 0 {
		w.markLinkSrc(rowid)
	}
	if !found {
		w.markLinkTarget(e.ID, e.Path)
	} else if oldPath != e.Path {
		w.markLinkTarget("", oldPath)
		w.markLinkTarget("", e.Path)
	} else if !sameAnchors(oldAnchors, e.anchors) {
		// The links to a heading it no longer has, or now has, change.
		w.markLinkTarget(e.ID, e.Path)
	}
	if _, err := w.exec(`INSERT INTO excerpts(rowid, text) VALUES (?,?)`, rowid, e.Excerpt); err != nil {
		return "", err
	}
	if err := w.putText(rowid, e, sameText); err != nil {
		return "", err
	}
	// The file is a page now, whatever it was before.
	if !w.fresh {
		if _, err := w.exec(`DELETE FROM problems WHERE path = ?`, e.Path); err != nil {
			return "", err
		}
		if _, err := w.exec(`DELETE FROM checks WHERE path = ?`, e.Path); err != nil {
			return "", err
		}
	}
	for i, c := range e.checks {
		if err := w.insertCheck(e.Path, i, e.ID, c); err != nil {
			return "", err
		}
	}
	w.markTitle(e.Folder, titleKey, e.Untitled)
	// The page row may sit in a folder the index has not seen yet.
	for d := e.Folder; d != ""; d = path.Dir(d) {
		if d == "." {
			break
		}
		if err := w.addFolder(d); err != nil {
			return "", err
		}
	}
	return "", nil
}

// deleteRowKeepPage clears the dependent rows of a page that is about to be rewritten.
func (w *writer) deleteRowKeepPage(rowid int64) error {
	for _, q := range []string{`DELETE FROM tags WHERE page = ?`, `DELETE FROM props WHERE page = ?`, `DELETE FROM asset_refs WHERE page = ?`, `DELETE FROM links WHERE src = ?`, `DELETE FROM anchors WHERE page = ?`, `DELETE FROM excerpts WHERE rowid = ?`} {
		if _, err := w.exec(q, rowid); err != nil {
			return err
		}
	}
	return nil
}

// addFolders records the folders a walk saw. The walk ran without the write
// lock, so one the index does not have is added only if it is still there.
func (w *writer) addFolders(dirs map[string]bool, exists func(string) bool) error {
	have, err := w.folders()
	if err != nil {
		return err
	}
	known := make(map[string]bool, len(have))
	for _, d := range have {
		known[d] = true
	}
	for d := range dirs {
		if known[d] || d != "" && !exists(d) {
			continue
		}
		if err := w.addFolder(d); err != nil {
			return err
		}
	}
	return nil
}

// dropFolders forgets the folders the walk did not see, unless they are there
// now.
func (w *writer) dropFolders(dirs map[string]bool, exists func(string) bool) error {
	have, err := w.folders()
	if err != nil {
		return err
	}
	for _, d := range have {
		if dirs[d] || exists(d) {
			continue
		}
		if err := w.dropFolder(d); err != nil {
			return err
		}
	}
	// Folders of indexed pages exist even if the walk skipped them.
	_, err = w.exec(`INSERT OR IGNORE INTO folders(path) SELECT DISTINCT folder FROM pages`)
	return err
}

func (w *writer) folders() (all []string, err error) {
	rows, err := w.tx.QueryContext(w.ctx, `SELECT path FROM folders`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, err
		}
		all = append(all, p)
	}
	return all, rows.Err()
}

// dropStray removes the rows that belong to no page: none, unless the index was
// damaged. A full sync leaves nothing but what the files say.
func (w *writer) dropStray() error {
	for _, q := range []string{
		`DELETE FROM tags WHERE page NOT IN (SELECT rowid FROM pages)`,
		`DELETE FROM props WHERE page NOT IN (SELECT rowid FROM pages)`,
		`DELETE FROM asset_refs WHERE page NOT IN (SELECT rowid FROM pages)`,
		`DELETE FROM links WHERE src NOT IN (SELECT rowid FROM pages)`,
		`DELETE FROM anchors WHERE page NOT IN (SELECT rowid FROM pages)`,
		`DELETE FROM excerpts WHERE rowid NOT IN (SELECT rowid FROM pages)`,
		`DELETE FROM checks WHERE path NOT IN (SELECT path FROM pages)`,
	} {
		if _, err := w.exec(q); err != nil {
			return err
		}
	}
	return nil
}

// addFolder records a folder.
func (w *writer) addFolder(rel string) error {
	_, err := w.exec(`INSERT OR IGNORE INTO folders(path) VALUES (?)`, rel)
	return err
}

// dropFolder forgets a folder.
func (w *writer) dropFolder(rel string) error {
	_, err := w.exec(`DELETE FROM folders WHERE path = ?`, rel)
	return err
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

// ErrNotExist can be returned by a Source's Read or Stat for a vanished file.
var ErrNotExist = fs.ErrNotExist

// RetryDuplicates looks again at the files recorded as duplicates, for use
// after a page is deleted or moved: the twin that blocked them may be gone. It
// reads only those files, which are few.
func (x *Index) RetryDuplicates(src Source) error {
	x.wmu.Lock()
	defer x.unlockWrite()
	ctx := context.Background()
	rows, err := x.wdb.QueryContext(ctx, `SELECT path FROM problems WHERE code = 'duplicate_id' ORDER BY path`)
	if err != nil {
		return err
	}
	var paths []string
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			rows.Close()
			return err
		}
		paths = append(paths, p)
	}
	rows.Close()
	if len(paths) == 0 {
		return nil
	}
	tx, err := x.wdb.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	w := x.newWriter(ctx, tx)
	defer w.close()
	for _, p := range paths {
		info, err := src.Stat(p)
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				if err := w.removePath(p); err != nil {
					return err
				}
			}
			continue
		}
		data, err := src.Read(p)
		if err != nil {
			continue
		}
		e, prob := BuildEntry(p, data, info.MtimeNs)
		if e == nil {
			if err := w.setProblem(info, prob, "", page.Rev(data)); err != nil {
				return err
			}
			continue
		}
		x.annotate(e, x.rules.Load())
		// Every indexed page counts as present: only a twin that is really
		// gone from the index frees the id.
		conflict, err := w.upsert(e, func(string) bool { return true })
		if err != nil {
			return err
		}
		if conflict != "" {
			if err := w.setProblem(info, &page.Problem{Code: "duplicate_id", Message: fmt.Sprintf("id %s is already used by %s", e.ID, conflict)}, e.ID, e.Rev); err != nil {
				return err
			}
		}
	}
	if err := w.finish(); err != nil {
		return err
	}
	return x.commit(tx)
}

// Refresh brings the index in line with the source for exactly these page
// files, and the folder rows of exactly these directories (and their
// ancestors): what a pull or the undoing of a change touched. It reads only
// the files that exist; a path that is gone is removed. Cost: O(len(paths)),
// never a walk of the tree.
//
// Removals come first and insertions after, in path order, so a page that
// moved, two pages that swapped paths and a file whose id changed cannot
// conflict with their own stale rows. An id that a file outside paths still
// holds makes the new file a duplicate, as in Sync.
func (x *Index) Refresh(src Source, paths, dirs []string) (Stats, error) {
	return x.refresh(src, nil, nil, paths, dirs)
}

// Move is Forget(oldPaths, oldDirs) and then Refresh(src, paths, dirs) in one
// write: what moved (a folder and the pages in it) is never seen gone from its
// old place and not yet at its new one, by a read.
func (x *Index) Move(src Source, oldPaths, oldDirs, paths, dirs []string) (Stats, error) {
	return x.refresh(src, oldPaths, oldDirs, paths, dirs)
}

func (x *Index) refresh(src Source, forget, forgetDirs, paths, dirs []string) (Stats, error) {
	start := time.Now()
	ctx := context.Background()
	sort.Strings(paths)
	var todo []FileInfo
	var gone []string
	for i, p := range paths {
		if i > 0 && p == paths[i-1] {
			continue
		}
		info, err := src.Stat(p)
		switch {
		case err == nil:
			todo = append(todo, info)
		case errors.Is(err, fs.ErrNotExist):
			gone = append(gone, p)
		default:
			return Stats{}, err
		}
	}

	x.wmu.Lock()
	defer x.unlockWrite()
	tx, err := x.wdb.BeginTx(ctx, nil)
	if err != nil {
		return Stats{}, err
	}
	defer tx.Rollback()
	w := x.newWriter(ctx, tx)
	defer w.close()

	// The old names are forgotten outright rather than looked up (see Forget).
	for _, p := range forget {
		delete(x.pending, p)
		if err := w.removePath(p); err != nil {
			return Stats{}, err
		}
	}
	for _, d := range forgetDirs {
		if err := w.dropFolder(d); err != nil {
			return Stats{}, err
		}
	}
	st := Stats{}
	for _, p := range gone {
		if err := w.removePath(p); err != nil {
			return Stats{}, err
		}
		st.Removed++
	}
	for _, f := range todo {
		if err := w.removePath(f.Rel); err != nil {
			return Stats{}, err
		}
	}
	onDisk := func(p string) bool {
		if x.pending[p] {
			return false // what the index says of it is from before the sync under way
		}
		_, err := src.Stat(p)
		return err == nil
	}
	for _, r := range x.loadBatch(src, todo, x.limits.readers(), x.rules.Load()) {
		if r.gone {
			continue
		}
		f := r.info
		if r.entry != nil {
			conflict, err := w.upsert(r.entry, onDisk)
			if err != nil {
				return Stats{}, err
			}
			if conflict != "" {
				r.prob = &page.Problem{Code: "duplicate_id", Message: fmt.Sprintf("id %s is already used by %s", r.entry.ID, conflict)}
				r.dupID, r.rev = r.entry.ID, r.entry.Rev
				r.entry = nil
			}
		}
		if r.entry == nil {
			if err := w.setProblem(f, r.prob, r.dupID, r.rev); err != nil {
				return Stats{}, err
			}
		}
		st.Updated++
	}
	seen := map[string]bool{}
	for _, d := range dirs {
		for ; d != "" && d != "."; d = path.Dir(d) {
			if seen[d] {
				break
			}
			seen[d] = true
			if src.DirExists(d) {
				err = w.addFolder(d)
			} else {
				// A folder that is gone takes its (page-less) descendants with it.
				err = w.dropFolder(d)
			}
			if err != nil {
				return Stats{}, err
			}
		}
	}
	if err := w.finish(); err != nil {
		return Stats{}, err
	}
	if err := x.commit(tx); err != nil {
		return Stats{}, err
	}
	x.wdb.QueryRowContext(ctx, `SELECT count(*) FROM pages`).Scan(&st.Pages)
	x.wdb.QueryRowContext(ctx, `SELECT count(*) FROM problems`).Scan(&st.Problems)
	x.pages.Store(int64(st.Pages))
	st.Elapsed = time.Since(start)
	return st, nil
}

// PageRevs maps the blob id of each page's text to the page's id: which page a
// text is can be told without reading it.
func (x *Index) PageRevs() (map[string]string, error) {
	out := map[string]string{}
	err := x.one(func(db querier) error {
		rows, err := db.Query(`SELECT rev, id FROM pages`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var rev, id string
			if err := rows.Scan(&rev, &id); err != nil {
				return err
			}
			out[rev] = id
		}
		return rows.Err()
	})
	return out, err
}
