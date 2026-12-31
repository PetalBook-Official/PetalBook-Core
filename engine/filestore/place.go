package filestore

import (
	"context"
	"database/sql"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

// Placing the files of a set (receive.go), a batch at a time, so that a save
// never waits long. A batch is made in this order:
//
//  1. every new text in a file of its own beside its place, flushed: what fails
//     for want of room fails here, with nothing changed
//  2. in one transaction: the rows of these files become the new ones, and the
//     paths of the batch are noted (the table move)
//  3. the files take their names, those that are gone go, and the folders are
//     flushed
//  4. the note goes
//
// A stop after 2 is finished by PutRight, which looks at every noted path: the
// texts are in the database. Before the first batch the set is said to have
// begun, and nothing else is received until all of it is placed.
//
// A file is left alone, and the server's version put into the table theirs, when
// what is here of it is not sent, when the caller says so (a draft), or when its
// new place is taken. That is so for the page as a whole, by its id, with the
// second files that have it. It is tried
// again each time something is placed.

const (
	batchFiles = 40      // of the folder, in one batch: a save waits for one
	batchBytes = 1 << 20 // of their texts: they are all in memory at once, and indexing them takes long
	batchLines = 5000    // of files that are only listed, or are as they were
	// A first copy is large and its files are not flushed one by one. A batch of
	// it has more files, up to looseFiles, as long as one takes about looseTime
	// with what the space does with it: as many as the device can.
	looseFiles = 400
	looseTime  = 200 * time.Millisecond
	sweepTexts = 1000 // that are looked for among all files in one part
)

// looseLimit is how many files the next batch of a first copy has, after one
// with at most limit that took this long.
func looseLimit(limit int, took time.Duration) int {
	if limit == 0 || took <= 0 {
		return batchFiles
	}
	n := int(int64(limit) * int64(looseTime) / int64(took))
	return min(max(n, batchFiles), 2*limit, looseFiles)
}

// item is what a batch does with one file.
type item struct {
	key  key
	old  row // as the database has it
	has  bool
	next side // as the server has it; with gone its path is the old one
	gone bool
	here bool // to be in the folder
	from string
	// second is the id of the page this is a second file of.
	second string
	// known is where the server had it last, when that is another place again.
	known string
	// waits: it is left alone; blocked: for its name only.
	waits, blocked bool
	// aside is a file nobody knows that is at its new place, or where a folder on
	// the way to it has to be: it is moved away first.
	aside string
}

// touches says whether a file of the folder changes.
func (i *item) touches() bool { return i.has && i.old.here || !i.gone && i.here }

// unchanged says that only the commit is another one.
func (i *item) unchanged() bool {
	return i.has && !i.gone && i.old.side.same(i.next) && i.old.side.Mode == i.next.Mode && i.old.here == i.here
}

// placing is a set, or what waited, on its way into the folder.
type placing struct {
	set   comingSet // Commit is "" when only what waited is tried
	todo  [][]*item // what has to be in one batch together
	names *names    // of the files here, but for what before says
	// before are the records that changed since, as they were, nil for none.
	before map[key]*record
	loose  bool
	limit  int  // files of the last batch, at most
	idle   bool // nothing is to be done
	over   bool // all is placed, and texts nobody needs any more go (sweep)
	swept  string

	// Until it has begun (plan.go).
	ready  bool
	err    error
	tables int   // Store.tables, as the plan has it
	first  bool  // there was nothing here
	undo   []row // the deletions it takes back

	// The files of a first copy are put on the disk by path: flushed is the last
	// line of the database that was. again are the keys of those that are to follow
	// whatever their path is, since they have, or had, a record; nil before the
	// first part.
	flushed row
	listed  bool // there is no line after it
	again   map[key]bool
}

// Place is gitstore.Taker's.
func (s *Store) Place(ctx context.Context, leave func(page string) bool, took time.Duration) (p gitstore.Placed, err error) {
	if err := s.mayWrite(ctx); err != nil {
		return p, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return p, errClosed
	}
	if s.db == nil || s.Unsound() {
		return p, errUnsound
	}
	defer s.hold()()
	defer func() {
		if err != nil {
			s.placing = nil
		}
		if unusable(err) {
			s.unsound.Store(true)
		}
	}()
	if s.placing == nil {
		pl, err := s.planFor(ctx)
		if err != nil || pl == nil {
			return p, err
		}
		s.placing = pl
		if err := s.begin(ctx, pl); err != nil {
			return p, err
		}
	} else if s.placing.over {
		// Something newer may be there to place, for a caller that begins, or in
		// another set: what the texts were is seen to after that. A set of which
		// only a part is here cannot be placed, and would have this begin again
		// for as long as the rest does not come.
		set, err := getComing(ctx, s.db)
		if err != nil {
			return p, err
		}
		if took == 0 || set.Whole {
			s.placing = nil
			return p, nil
		}
	}
	return s.batch(ctx, leave, took)
}

// secondsLeft are the second files that are the page now: its own place has gone
// with the set, which has no word about them because they did not change. They
// are listed as if it had. One with an edit that is not sent stays what it is.
func secondsLeft(is unsent, files []File, had []row, waiting map[key]theirs, text func(blob string) ([]byte, bool, error)) (out []File, err error) {
	sides := make(map[key]side, len(had)) // as the server had them last
	for _, r := range had {
		sides[r.key] = r.side
	}
	for k, t := range waiting {
		if sides[k] = t.side; t.gone {
			delete(sides, k)
		}
	}
	pageAt := map[string]string{} // the page that was at a path
	for k, sd := range sides {
		if id := k.page(); id != "" {
			pageAt[sd.Path] = id
		}
	}
	named, gone := map[string]bool{}, map[string]bool{}
	for _, f := range files {
		named[f.Path] = true
		if id := pageAt[f.Path]; f.Deleted || id != f.Page {
			gone[id] = true
		}
	}
	for _, f := range files {
		if !f.Deleted || f.Path == "" {
			delete(gone, f.Page) // it is elsewhere, or nowhere
		}
	}
	delete(gone, "")
	for _, deleted := range []bool{false, true} { // rather one that is still here
		for _, k := range slices.Sorted(maps.Keys(sides)) {
			if len(gone) == 0 {
				return out, nil
			}
			sd, rec := sides[k], is.recs[k]
			if k.page() != "" || !isPage(sd.Path) || named[sd.Path] || is.held[k.fileName()] != nil ||
				(rec != nil) != deleted || deleted && !rec.To.none() {
				continue
			}
			data, ok, err := text(sd.Blob)
			if err != nil {
				return nil, err
			}
			if id := page.Parse(data).Meta().ID(); ok && gone[id] {
				delete(gone, id)
				out = append(out, File{Path: sd.Path, Page: id, Mode: sd.Mode, Blob: sd.Blob, Size: sd.Size})
			}
		}
	}
	return out, nil
}

// lastKnown is where the server had each file last, as far as is known here.
func lastKnown(had []row, waiting map[key]theirs) map[key]string {
	known := make(map[key]string, len(had))
	for _, r := range had {
		known[r.key] = r.side.Path
	}
	for k, t := range waiting {
		if t.gone {
			delete(known, k)
		} else {
			known[k] = t.side.Path
		}
	}
	return known
}

// items finds out which file each line is about. all says that what no line
// names is gone. Of the pages asked for by their ids every file is named, so one
// that no line has where it was is not there any more.
func (s *Store) items(is unsent, files []File, had []row, waiting map[key]theirs, seconds map[key]string, all bool, asked map[string]bool) (out []*item, undo []row) {
	was := make(map[key]row, len(had))
	for _, r := range had {
		was[r.key] = r
	}
	known := lastKnown(had, waiting)
	at := make(map[string]key, len(known))
	for _, k := range slices.Sorted(maps.Keys(known)) {
		at[known[k]] = k // of a page and a second file, the page, which comes later
	}
	listed, gone := map[string]string{}, map[string]bool{}
	for _, f := range files {
		if f.Deleted {
			gone[f.Path] = true
		} else {
			listed[f.Path] = f.Page
		}
	}
	items := map[key]*item{}
	put := func(k key, f File) {
		r, has := was[k]
		i := &item{key: k, old: r, has: has, from: f.Path, gone: f.Deleted, known: known[k]}
		if k.page() == "" {
			i.second = f.Page
		}
		if f.Path == "" {
			i.from = nowhere + f.Page
		}
		if f.Deleted {
			i.next.Path = known[k]
		} else {
			i.next = side{Path: f.Path, Blob: f.Blob, Mode: f.Mode, Size: f.Size}
			i.here = inFolder(f.Path, f.Mode) || has && r.here && r.side.same(i.next)
		}
		items[k] = i
	}
	// A page at the path it had is that page, whatever else has its id.
	var rest []File
	for _, f := range files {
		if f.Deleted {
			continue
		}
		k, ok := at[f.Path]
		if ok && (f.Page != "" && k == pageKey(f.Page) || f.Page == "" && k.page() == "") {
			put(k, f)
		} else {
			rest = append(rest, f)
		}
	}
	// left says that no page with this id is any more where the server had one.
	left := func(k key, path string) bool {
		p, ok := known[k]
		if !ok || p == path {
			return true
		}
		who, there := listed[p]
		return gone[p] || there && who != k.page() || (all || asked[k.page()]) && !there
	}
	var deleted []File // second files, here, and that is not sent; the database may have lost them
	for _, f := range rest {
		pk, fk := pageKey(f.Page), fileKey(f.Path)
		switch old, ok := at[f.Path]; {
		case f.Page == "" || !isPage(f.Path):
			pk = fk
		case (!ok || old == fk) && is.recs[fk] != nil && is.recs[fk].To.none() && !is.onItsWay(fk) && s.unused(is, f.Path, fk, had):
			deleted = append(deleted, f)
			continue
		case ok && old == fk && (is.recs[fk] != nil || is.held[fk.fileName()] != nil):
			pk = fk // it is known by its path, and not sent
		case items[pk] != nil:
			pk = fk // a second one with this id
		case !left(pk, f.Path):
			pk = fk
		}
		put(pk, f)
	}
	for _, f := range deleted {
		// A path holds one file: with the page there, the second one that was
		// there is no more, and its deletion would be of the page.
		pk, fk := pageKey(f.Page), fileKey(f.Path)
		if items[pk] != nil || !left(pk, f.Path) {
			pk = fk
		} else {
			r := was[fk]
			r.key = fk
			undo = append(undo, r)
		}
		put(pk, f)
	}
	for _, f := range files {
		if !f.Deleted {
			continue
		}
		k, ok := at[f.Path]
		if f.Path == "" {
			k = pageKey(f.Page)
			_, ok = known[k]
		}
		if ok && items[k] == nil {
			put(k, f)
		}
	}
	for k, p := range known {
		if items[k] != nil {
			continue
		}
		if _, other := listed[p]; other || gone[p] || all {
			// Another one is there now, or nothing. More than one can be known at a
			// path: a page may wait for that of a second file that is still here.
			put(k, File{Deleted: true})
			items[k].from = ""
		}
	}
	for k, t := range waiting {
		if items[k] == nil && is.recs[k] == nil && is.held[k.fileName()] == nil {
			r, has := was[k]
			i := &item{key: k, old: r, has: has, next: t.side, gone: t.gone, second: seconds[k]}
			i.here = !t.gone && inFolder(t.side.Path, t.side.Mode)
			items[k] = i
		}
	}
	out = make([]*item, 0, len(items))
	for _, i := range items {
		if i.gone && !i.has && waiting[i.key].side.Path == "" {
			continue
		}
		out = append(out, i)
	}
	slices.SortFunc(out, func(a, b *item) int {
		if c := strings.Compare(a.next.Path, b.next.Path); c != 0 {
			return c
		}
		return strings.Compare(string(a.key), string(b.key))
	})
	return out, undo
}

// unused says that nothing has taken the place of the file of k since it was
// deleted: another file there, in other capitals, or a folder.
func (s *Store) unused(is unsent, p string, k key, had []row) bool {
	p = s.fold(p)
	meets := func(o string) bool {
		o = s.fold(o)
		return o == p || strings.HasPrefix(o, p+"/") || strings.HasPrefix(p, o+"/")
	}
	for o := range is.at {
		if meets(o) {
			return false
		}
	}
	for _, r := range had {
		if r.here && r.key != k && is.recs[r.key] == nil && meets(r.side.Path) {
			return false
		}
	}
	// As stranger has it, but nothing is removed: the space's lock is not held.
	file := false
	switch fi, err := os.Lstat(s.abs(p)); {
	case gone(err):
		above(p, func(d string) {
			fi, err := os.Lstat(s.abs(d))
			file = file || err == nil && !fi.IsDir()
		})
	case err != nil:
		return false
	case fi.IsDir():
		es, err := os.ReadDir(s.abs(p))
		return err == nil && len(es) == 0
	default:
		file = true
	}
	return !file || len(is.held) == 0
}

// stranger is a file on the disk that is in the way of one at p, "" for none:
// there, or where a folder above it has to be. blocked says that p cannot be had,
// because of a folder with something in it, or of a file that may be of a page
// whose record cannot be read. Ask only where the space has nothing.
func (s *Store) stranger(p string) (file string, blocked bool) {
	switch fi, err := os.Lstat(s.abs(p)); {
	case gone(err):
		above(p, func(d string) {
			if fi, err := os.Lstat(s.abs(d)); err == nil && !fi.IsDir() {
				file = d
			}
		})
	case err != nil:
		return "", true
	case fi.IsDir():
		return "", os.Remove(s.abs(p)) != nil
	default:
		file = p
	}
	return file, file != "" && len(s.held) > 0
}

// undelete takes back deletions that are not sent: the record goes, and the
// file is there again as the server had it, which PutRight sees to after a stop
// in between. A file nobody knows that is there goes out of the way first: with
// the record gone, it would be taken for this one, damaged. Hold mu.
func (s *Store) undelete(ctx context.Context, rs []row) error {
	for _, r := range rs {
		was := s.halfway.Swap(true)
		if r.here {
			if p, _ := s.stranger(r.side.Path); p != "" {
				s.opt.Log("a file of the space that nobody made was moved aside", "path", p)
				if err := s.keepAside(s.abs(p), p); err != nil {
					return err
				}
			}
			if err := s.step("stranger moved"); err != nil {
				return err
			}
		}
		if err := os.Remove(s.recordPath(r.key)); err != nil && !gone(err) {
			return err
		}
		s.forget(r.key)
		if err := osfile.SyncDir(s.opt.Unsent); err != nil {
			return err
		}
		if err := s.step("deletion undone"); err != nil {
			return err
		}
		if r.here {
			if data, ok, err := getText(ctx, s.db, r.side.Blob); err != nil {
				return err
			} else if ok {
				if err := s.place(r.side, data); err != nil {
					return err
				}
				if err := s.settled([]string{r.side.Path}); err != nil {
					return err
				}
			}
		}
		if err := s.step("file back"); err != nil {
			return err
		}
		s.halfway.Store(was)
	}
	return nil
}

// needTexts makes sure that every text that is to be a file is in the database.
// lacks are those that are not.
func (s *Store) needTexts(ctx context.Context, items []*item, lacks map[string]bool, look looker) error {
	var need NeedTextError
	for _, i := range items {
		if i.gone || !i.here || !lacks[i.next.Blob] || i.unchanged() && !isPage(i.next.Path) {
			continue
		}
		var data []byte
		var ok bool
		if err := look(func() (err error) {
			s.lines.Add(1)
			if data, ok, err = s.byID(ctx, s.db, i.next.Blob); ok && err == nil {
				err = putText(ctx, s.db, i.next.Blob, data)
			}
			return err
		}); err != nil {
			return err
		}
		if ok {
			i.next.Size = int64(len(data))
		} else if id := i.key.page(); id != "" {
			need.Pages = append(need.Pages, id)
		} else {
			need.Paths = append(need.Paths, i.next.Path)
		}
	}
	if len(need.Pages)+len(need.Paths) > 0 {
		return &need
	}
	return nil
}

// together divides the items into what has to change in one batch: those that
// come where another one leaves, also where only the disk takes the names for
// the same.
func together(fold func(string) string, items []*item, had []row) [][]*item {
	files := map[string]bool{}
	dirs := map[string]map[string]bool{}
	saw := func(p string) {
		files[fold(p)] = true
		above(p, func(d string) {
			k := fold(d)
			if dirs[k] == nil {
				dirs[k] = map[string]bool{}
			}
			dirs[k][d] = true
		})
	}
	for _, r := range had {
		if r.here {
			saw(r.side.Path)
		}
	}
	for _, i := range items {
		if !i.gone && i.here {
			saw(i.next.Path)
		}
	}
	up := make([]int, len(items))
	for n := range up {
		up[n] = n
	}
	var top func(n int) int
	top = func(n int) int {
		for up[n] != n {
			up[n] = up[up[n]]
			n = up[n]
		}
		return n
	}
	first := map[string]int{}
	for n, i := range items {
		join := func(k string) {
			if o, ok := first[k]; ok {
				up[top(n)] = top(o)
			} else {
				first[k] = n
			}
		}
		about := func(p string) {
			k := fold(p)
			join(k)
			above(p, func(d string) {
				if k := fold(d); files[k] || len(dirs[k]) > 1 {
					join(k)
				}
			})
		}
		if i.has {
			about(i.old.side.Path)
		}
		if i.next.Path != "" {
			about(i.next.Path)
		}
		if i.known != "" {
			about(i.known) // who comes there says that this one left
		}
	}
	groups := map[int][]*item{}
	var order []int
	for n, i := range items {
		t := top(n)
		if groups[t] == nil {
			order = append(order, t)
		}
		groups[t] = append(groups[t], i)
	}
	out := make([][]*item, len(order))
	for n, t := range order {
		out[n] = groups[t]
	}
	return out
}

// batch does the next part of the plan. Hold mu.
func (s *Store) batch(ctx context.Context, leave func(string) bool, took time.Duration) (p gitstore.Placed, err error) {
	pl := s.placing
	if len(pl.todo) > 0 {
		if err := s.bringUp(ctx, pl); err != nil {
			return p, err
		}
	}
	switch {
	case s.opt.batch > 0:
		pl.limit = s.opt.batch
	case pl.loose:
		pl.limit = looseLimit(pl.limit, took)
	default:
		pl.limit = batchFiles
	}
	var items []*item
	size := int64(0)
	for files := 0; len(pl.todo) > 0; {
		n, bytes := 0, int64(0)
		for _, i := range pl.todo[0] {
			if i.touches() && !i.unchanged() {
				n++
				bytes += max(i.next.Size, 0)
			}
		}
		if len(items) > 0 && (files+n > pl.limit || size+bytes > batchBytes || len(items)+len(pl.todo[0]) > batchLines) {
			break
		}
		files += n
		size += bytes
		s.settle(pl.names, pl.todo[0], leave)
		items = append(items, pl.todo[0]...)
		pl.todo[0], pl.todo = nil, pl.todo[1:] // its memory is free after the batch
	}
	if len(items) > 0 {
		if p.Changed, err = s.makeBatch(ctx, pl, items); err != nil {
			return p, err
		}
	}
	if len(pl.todo) > 0 {
		return p, nil
	}
	pl.todo, pl.names, pl.before = nil, nil, nil
	if !pl.idle && !pl.over {
		if pl.loose {
			if done, err := s.flushSome(ctx, pl); err != nil || !done {
				return p, err
			}
		}
		if err := s.finishSet(ctx, pl); err != nil {
			return p, err
		}
		pl.over = true
	}
	if pl.over {
		if done, err := s.sweep(ctx, pl); err != nil || !done {
			return p, err
		}
	}
	s.placing = nil
	p.Done = true
	return p, nil
}

// settle decides which of the items are left alone, and has the names be as
// they are after the others. Hold mu.
func (s *Store) settle(ns *names, items []*item, leave func(string) bool) {
	for _, i := range items {
		alone := func(k key) bool {
			id := k.page()
			return s.recs[k] != nil || s.held[k.fileName()] != nil || id != "" && leave != nil && leave(id)
		}
		i.blocked = false
		// A second file does not come beside a page that is left alone: that page
		// may be this file at the server.
		i.waits = alone(i.key) || i.second != "" && !i.gone && alone(pageKey(i.second))
		i.aside = ""
		if !i.waits && !i.gone && i.here && !canBeHere(i.next.Path) {
			i.waits, i.blocked = true, true
		}
	}
	leaving := map[string]bool{}
	for _, i := range items {
		if i.has && i.old.here {
			leaving[s.fold(i.old.side.Path)] = true
		}
	}
	for _, i := range items {
		if i.waits || i.gone || !i.here || leaving[s.fold(i.next.Path)] {
			continue
		}
		if !s.takesName(i.next.Path) {
			i.waits, i.blocked = true, true
			continue
		}
		// Nothing of the server's is there. Whatever is, is not written over.
		switch fi, err := os.Lstat(s.abs(i.next.Path)); {
		case gone(err):
			above(i.next.Path, func(d string) {
				if fi, err := os.Lstat(s.abs(d)); err == nil && !fi.IsDir() && !leaving[s.fold(d)] {
					i.aside = d
				}
			})
			if i.aside != "" && len(s.held) > 0 {
				i.waits, i.blocked = true, true
			}
		case err != nil:
			i.waits, i.blocked = true, true
		case fi.IsDir():
			i.waits = os.Remove(s.abs(i.next.Path)) != nil && !s.onlyLeaving(i.next.Path, leaving)
			i.blocked = i.waits
		case len(s.held) > 0:
			i.waits, i.blocked = true, true // it may be of a page whose record cannot be read
		default:
			i.aside = i.next.Path
		}
	}
	// Whoever waits keeps its place, and may so take that of another one.
	for again := true; again; {
		again = false
		// What gives its place to another one goes when that one comes.
		stays := map[string]bool{}
		for _, i := range items {
			if i.waits && !i.gone && !i.has && s.recs[i.key] == nil {
				stays[i.next.Path] = true
			}
		}
		for _, i := range items {
			if i.gone && !i.waits && stays[i.old.side.Path] {
				i.waits = true
			}
		}
		var left, came []string
		for _, i := range items {
			if !i.waits && i.has && i.old.here {
				ns.remove(i.old.side.Path)
				left = append(left, i.old.side.Path)
			}
		}
		for _, i := range items {
			if i.waits || i.gone || !i.here {
				continue
			}
			if ns.clash(i.next.Path) {
				i.waits, i.blocked, again = true, true, true
				continue
			}
			ns.add(i.next.Path)
			came = append(came, i.next.Path)
		}
		if again {
			for _, p := range came {
				ns.remove(p)
			}
			for _, p := range left {
				ns.add(p)
			}
		}
	}
}

// makeBatch has the items be what the server has, but for those that wait. Hold
// mu.
func (s *Store) makeBatch(ctx context.Context, pl *placing, items []*item) (changed []gitstore.Change, err error) {
	var write []*item // whose content is to be written
	leaves := map[string]string{}
	comes := map[string]bool{}
	for _, i := range items {
		if i.waits || i.unchanged() || !i.touches() {
			continue
		}
		if i.has && i.old.here {
			leaves[i.old.side.Path] = i.old.side.Blob
		}
		if !i.gone && i.here {
			write = append(write, i)
			comes[i.next.Path] = true
		}
	}
	for _, i := range write {
		if _, ok := leaves[i.next.Path]; !ok {
			leaves[i.next.Path] = "" // noted as well: nothing was there
		}
	}
	for _, i := range write {
		if i.aside == "" {
			continue
		}
		if _, err := os.Lstat(s.abs(i.aside)); gone(err) {
			continue // for another one already
		}
		s.opt.Log("a file of the space that nobody made was moved aside", "path", i.aside)
		if err := s.keepAside(s.abs(i.aside), i.aside); err != nil {
			return nil, err
		}
	}
	if pl.set.Back {
		if err := s.keepLast(ctx, items); err != nil {
			return nil, err
		}
	}
	var leaving []string
	for p := range leaves {
		if !comes[p] {
			leaving = append(leaving, p)
		}
	}
	slices.Sort(leaving)
	// The new names first: a page that moves is not missing in between. But a name
	// the disk takes for one that goes, or a folder in the way, goes before.
	first := s.inTheWay(leaving, comes)
	var respelled []string
	spell := func() error {
		if !s.folds() {
			return nil
		}
		for p := range comes {
			was, err := s.spell(p)
			if err != nil {
				return err
			}
			respelled = append(respelled, was...)
		}
		return nil
	}
	if !first {
		if err := spell(); err != nil {
			return nil, err
		}
	}
	temps, err := s.writeTemps(ctx, write, first, !pl.loose)
	if err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			for _, t := range temps {
				os.Remove(t)
			}
		}
	}()
	if err := s.step("texts written"); err != nil {
		return nil, err
	}
	if len(leaves) > 0 {
		s.halfway.Store(true) // if the transaction is made: PutRight finds out
	}
	if err := inTx(ctx, s.db, func(tx *sql.Tx) error { return s.noteBatch(ctx, tx, pl, items, leaves) }); err != nil {
		return nil, err
	}
	if len(leaves) == 0 {
		return nil, s.step("batch over")
	}
	if err := s.step("batch noted"); err != nil {
		return nil, err
	}
	drop := func() error {
		for _, p := range leaving {
			if err := os.Remove(s.abs(p)); err != nil && !gone(err) {
				return err
			}
			s.dropEmpty(p)
			if err := s.step("file gone"); err != nil {
				return err
			}
		}
		return nil
	}
	if first {
		if err := drop(); err != nil {
			return nil, err
		}
		if err := spell(); err != nil {
			return nil, err
		}
	}
	for n, i := range write {
		file := s.abs(i.next.Path)
		if first {
			if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
				return nil, err
			}
		}
		if err := osfile.Rename(temps[n], file); err != nil {
			return nil, err
		}
		if err := s.step("file placed"); err != nil {
			return nil, err
		}
	}
	if !first {
		if err := drop(); err != nil {
			return nil, err
		}
	}
	touched := make([]string, 0, len(leaves))
	for p := range leaves {
		touched = append(touched, p)
		st := byte('M')
		if !comes[p] {
			st = 'D'
		} else if leaves[p] == "" {
			st = 'A'
		}
		changed = append(changed, gitstore.Change{Status: st, Old: p, New: p})
	}
	for _, p := range respelled {
		// The lists forget the folder as it was written.
		changed = append(changed, gitstore.Change{Status: 'D', Old: p, New: p})
	}
	slices.SortFunc(changed, func(a, b gitstore.Change) int { return strings.Compare(a.New, b.New) })
	if !pl.loose {
		if err := s.settled(touched); err != nil {
			return changed, err
		}
	}
	if err := s.step("names flushed"); err != nil {
		return changed, err
	}
	if _, err := s.db.ExecContext(ctx, `DELETE FROM move`); err != nil {
		return changed, err
	}
	s.halfway.Store(false)
	return changed, s.step("batch over")
}

// inTheWay says whether something that goes would be taken for something that
// comes.
func (s *Store) inTheWay(leaving []string, comes map[string]bool) bool {
	there := newNames(s.fold)
	for _, p := range leaving {
		there.add(p)
	}
	for p := range comes {
		if there.clash(p) {
			return true
		}
	}
	return false
}

// onlyLeaving says whether everything in the folder p is among what goes.
func (s *Store) onlyLeaving(p string, leaving map[string]bool) bool {
	only := true
	filepath.WalkDir(s.abs(p), func(file string, e os.DirEntry, err error) error {
		if err != nil || e.IsDir() {
			return err
		}
		rel, _ := filepath.Rel(s.opt.Root, file)
		only = only && leaving[s.fold(filepath.ToSlash(rel))]
		return nil
	})
	return only
}

// writeTemps writes the texts of the items beside their places, or in the top
// folder when the folders of these are to be made anew.
func (s *Store) writeTemps(ctx context.Context, items []*item, top, flush bool) (temps []string, err error) {
	temps = make([]string, len(items))
	todo := make(chan int)
	errs := make([]error, min(noteWorkers, len(items)))
	var wg sync.WaitGroup
	for w := range errs {
		wg.Go(func() {
			for n := range todo {
				if errs[w] == nil {
					temps[n], errs[w] = s.writeTemp(ctx, items[n].next, top, flush)
				}
			}
		})
	}
	for n := range items {
		todo <- n
	}
	close(todo)
	wg.Wait()
	if err = errors.Join(errs...); err != nil {
		for _, t := range temps {
			if t != "" {
				os.Remove(t)
			}
		}
		return nil, err
	}
	return temps, nil
}

func (s *Store) writeTemp(ctx context.Context, sd side, top, flush bool) (string, error) {
	data, ok, err := getText(ctx, s.db, sd.Blob)
	if err != nil {
		return "", err
	} else if !ok {
		return "", errDamaged
	}
	dir := s.opt.Root
	if !top {
		dir = filepath.Dir(s.abs(sd.Path))
		if err := os.MkdirAll(dir, 0o755); err != nil {
			return "", err
		}
	}
	mode := os.FileMode(0o644)
	if sd.Mode == "100755" {
		mode = 0o755
	}
	return writeTempIn(dir, data, mode, flush)
}

// keepLast keeps the texts that a server which went back replaces or takes away:
// this may be the last device that has them. Of a page that waits it is done now,
// when that is known; one with an edit has the text in that.
func (s *Store) keepLast(ctx context.Context, items []*item) error {
	for _, i := range items {
		if !i.has || !i.old.here || !isPage(i.old.side.Path) || !i.gone && i.old.side.Blob == i.next.Blob {
			continue
		}
		if r := s.recs[i.key]; r != nil && r.ToText {
			continue
		}
		data, ok, err := getText(ctx, s.db, i.old.side.Blob)
		if err != nil {
			return err
		} else if !ok {
			continue // damaged on the disk, and said so (PutRight)
		}
		if err := s.keepText(i.old.side.Path, data); err != nil {
			return err
		}
	}
	return s.step("last texts kept")
}

// putWas keeps the text of a page that another one takes the place of (keepReplaced).
func putWas(ctx context.Context, q asker, r row, now time.Time) error {
	_, err := q.ExecContext(ctx, `INSERT OR REPLACE INTO was (blob, key, at) VALUES (?, ?, ?)`, r.side.Blob, r.key, now.Unix())
	return err
}

// noteBatch is the transaction of a batch.
func (s *Store) noteBatch(ctx context.Context, tx *sql.Tx, pl *placing, items []*item, leaves map[string]string) error {
	now := s.opt.Now()
	for _, i := range items {
		waited := i.from == ""
		if !waited || i.gone {
			if _, err := tx.ExecContext(ctx, `DELETE FROM coming WHERE name = ?`, i.from); err != nil {
				return err
			}
		}
		next := i.next
		if !waited || next.Commit == "" {
			next.Commit = pl.set.Commit
		}
		if i.waits {
			from, has := i.old.side, i.has
			if r := s.recs[i.key]; r != nil {
				from, has = r.From, !r.From.none()
			}
			if !i.gone && has && from.same(next) {
				// As the change here began from: nothing newer waits any more.
				if err := dropTheirs(ctx, tx, i.key); err != nil {
					return err
				}
				if !i.has || !i.old.side.same(next) {
					// The record knows more than the database, whose last lines a power
					// cut took.
					if err := putRow(ctx, tx, row{key: i.key, side: next, here: i.here}); err != nil {
						return err
					}
				}
			} else if err := putTheirs(ctx, tx, i.key, theirs{next, i.gone, i.blocked}); err != nil {
				return err
			}
			continue
		}
		if err := dropTheirs(ctx, tx, i.key); err != nil {
			return err
		}
		if i.has && i.old.here && isPage(i.old.side.Path) && (i.gone || i.old.side.Blob != next.Blob) {
			if err := putWas(ctx, tx, i.old, now); err != nil {
				return err
			}
		}
		if i.gone {
			if _, err := tx.ExecContext(ctx, `DELETE FROM file WHERE key = ?`, i.key); err != nil {
				return err
			}
			continue
		}
		if err := putRow(ctx, tx, row{key: i.key, side: next, here: i.here}); err != nil {
			return err
		}
	}
	for p, blob := range leaves {
		if _, err := tx.ExecContext(ctx, `INSERT OR REPLACE INTO move (path, blob) VALUES (?, ?)`, p, blob); err != nil {
			return err
		}
	}
	return nil
}

// finishSet ends a set whose files are all placed: the copy is complete at its
// commit. Hold mu.
func (s *Store) finishSet(ctx context.Context, pl *placing) error {
	err := inTx(ctx, s.db, func(tx *sql.Tx) error {
		if pl.set.Commit != "" {
			if err := setState(ctx, tx, stateTip, pl.set.Commit); err != nil {
				return err
			}
			names := []string{stateComing, stateLoose, stateAnswers}
			if pl.set.Since == "" {
				names = append(names, stateUnsure)
			}
			for _, n := range names {
				if _, err := tx.ExecContext(ctx, `DELETE FROM state WHERE name = ?`, n); err != nil {
					return err
				}
			}
			if _, err := tx.ExecContext(ctx, `DELETE FROM coming`); err != nil {
				return err
			}
			// The set was asked for with these: one that an answer brings gives up
			// the set.
			if _, err := tx.ExecContext(ctx, `DELETE FROM ahead`); err != nil {
				return err
			}
		}
		_, err := tx.ExecContext(ctx, `DELETE FROM was WHERE at < ?`, s.opt.Now().Add(-keepReplaced).Unix())
		return err
	})
	if err != nil {
		return err
	}
	return s.step("set over")
}

// sweep removes the next texts that nothing refers to any more. They are looked
// through in parts, by their ids; what is left after a stop goes the next time. done
// says that there are no more. Hold mu.
func (s *Store) sweep(ctx context.Context, pl *placing) (done bool, err error) {
	last := ""
	err = s.db.QueryRowContext(ctx, `SELECT blob FROM text WHERE blob > ? ORDER BY blob LIMIT 1 OFFSET ?`, pl.swept, sweepTexts-1).Scan(&last)
	if errors.Is(err, sql.ErrNoRows) {
		last, done = "g", true // after every id
	} else if err != nil {
		return false, scanned(err)
	}
	s.lines.Add(sweepTexts)
	_, err = s.db.ExecContext(ctx, `DELETE FROM text WHERE blob > ?1 AND blob <= ?2 AND blob NOT IN (
		SELECT blob FROM file WHERE blob > ?1 AND blob <= ?2 UNION ALL SELECT blob FROM was WHERE blob > ?1 AND blob <= ?2
		UNION ALL SELECT blob FROM theirs UNION ALL SELECT blob FROM coming)`, pl.swept, last)
	pl.swept = last
	return done, err
}

// flushSome puts the next files of a first copy on the disk, with their folders,
// at most as many as a batch has. done says that all of them are there, also those
// that came or moved since the first of them was. Hold mu.
func (s *Store) flushSome(ctx context.Context, pl *placing) (done bool, err error) {
	if pl.again == nil {
		pl.again = make(map[key]bool, len(s.recs))
		for k := range s.recs {
			pl.again[k] = true
		}
	}
	var ps []string
	if !pl.listed {
		rs, err := rows(ctx, s.db, `WHERE (path, key) > (?, ?) ORDER BY path, key LIMIT ?`, pl.flushed.side.Path, pl.flushed.key, pl.limit)
		if err != nil {
			return false, err
		}
		s.lines.Add(int64(len(rs)))
		for _, r := range rs {
			if r.here && s.recs[r.key] == nil { // else it is, or was, among again
				ps = append(ps, r.side.Path)
			}
			pl.flushed = r
		}
		pl.listed = len(rs) < pl.limit
	}
	for k := range pl.again {
		if len(ps) >= pl.limit {
			break
		}
		delete(pl.again, k)
		if rec := s.recs[k]; rec != nil {
			if !rec.To.none() {
				ps = append(ps, rec.To.Path)
			}
			continue
		}
		s.lines.Add(1)
		if r, ok, err := oneRow(ctx, s.db, `key = ?`, k); err != nil {
			return false, err
		} else if ok && r.here {
			ps = append(ps, r.side.Path)
		}
	}
	todo := make(chan string)
	errs := make([]error, min(noteWorkers, len(ps)))
	var wg sync.WaitGroup
	for w := range errs {
		wg.Go(func() {
			for p := range todo {
				if errs[w] == nil {
					if err := osfile.WriteOut(s.abs(p)); !gone(err) {
						errs[w] = err
					}
				}
			}
		})
	}
	for _, p := range ps {
		todo <- p
	}
	close(todo)
	wg.Wait()
	if err := errors.Join(errs...); err != nil {
		return false, err
	}
	if err := s.settled(ps); err != nil {
		return false, err
	}
	return pl.listed && len(pl.again) == 0, s.step("copy flushed")
}
