package index

import (
	"fmt"
	"log/slog"
	"math/rand"
	"os"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"testing"
	"time"
)

// A sync gives the write lock back between slices, and other writes come in
// there. In these tests a slice reads four files, and the writes are made from
// sliceHook: at a known point, with the sync held.

func slicedIndex(t *testing.T) *Index {
	t.Helper()
	x, err := OpenWith(filepath.Join(t.TempDir(), "index.db"), "/space", Limits{Readers: 1})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { x.Close() })
	x.sliceTime = 0
	x.bigFiles = 10
	return x
}

// contents is every table of the index but the full-text one, with the paths of
// the pages for their rowids, sorted (the number of a missing attachment in its
// page is left out: it counts those that were missing once); and what a search for some words finds.
func contents(t *testing.T, x *Index) map[string][]string {
	t.Helper()
	out := map[string][]string{}
	for name, q := range map[string]string{
		"pages":      `SELECT id, path, folder, title, tags, mtime_ns, size, rev, props, cover FROM pages`,
		"excerpts":   `SELECT p.path, e.text FROM excerpts e LEFT JOIN pages p ON p.rowid = e.rowid`,
		"tags":       `SELECT p.path, r.tag FROM tags r LEFT JOIN pages p ON p.rowid = r.page`,
		"props":      `SELECT p.path, r.key, r.pos, r.val FROM props r LEFT JOIN pages p ON p.rowid = r.page`,
		"links":      `SELECT p.path, r.pos, r.dst_id, r.dst_path, r.anchor FROM links r LEFT JOIN pages p ON p.rowid = r.src`,
		"anchors":    `SELECT p.path, r.anchor FROM anchors r LEFT JOIN pages p ON p.rowid = r.page`,
		"asset_refs": `SELECT p.path, r.path FROM asset_refs r LEFT JOIN pages p ON p.rowid = r.page`,
		"folders":    `SELECT path FROM folders`,
		"problems":   `SELECT path, code, id, size, mtime_ns FROM problems`,
		"checks":     `SELECT kind, path, iif(kind = 'missing_asset', 0, seq), id, detail, target FROM checks`,
	} {
		rows, err := x.db.Query(q)
		if err != nil {
			t.Fatal(err)
		}
		cols, _ := rows.Columns()
		for rows.Next() {
			vals, ptrs := make([]any, len(cols)), make([]any, len(cols))
			for i := range vals {
				ptrs[i] = &vals[i]
			}
			if err := rows.Scan(ptrs...); err != nil {
				t.Fatal(err)
			}
			out[name] = append(out[name], fmt.Sprintf("%q", vals))
		}
		rows.Close()
		sort.Strings(out[name])
	}
	for i := range 6 {
		out["search"] = append(out["search"], fmt.Sprint(i, sorted(search(t, x, fmt.Sprintf("word%d", i)))))
	}
	return out
}

func sorted(s []string) []string { sort.Strings(s); return s }

// sameAsFresh fails unless x is what an index built from nothing would be.
func sameAsFresh(t *testing.T, when string, x *Index, src Source, setup func(*Index)) {
	t.Helper()
	fresh := openIndex(t)
	setup(fresh)
	syncAll(t, fresh, src, false)
	got, want := contents(t, x), contents(t, fresh)
	for k := range want {
		for _, r := range got[k] {
			if !slices.Contains(want[k], r) {
				t.Errorf("%s: %s: too much: %s", when, k, r)
			}
		}
		for _, r := range want[k] {
			if !slices.Contains(got[k], r) {
				t.Errorf("%s: %s: missing: %s", when, k, r)
			}
		}
		if len(got[k]) != len(want[k]) {
			t.Errorf("%s: %s: %d rows, not %d", when, k, len(got[k]), len(want[k]))
		}
	}
}

// busy is a space that changes: through the server (server), whose changes the
// index is told of, or with other programs (outside).
type busy struct {
	t      *testing.T
	r      *rand.Rand
	m      *memSource
	assets map[string]bool
	dirs   map[string]bool // the folders that are there, empty ones too
	twins  bool            // files are copied, ids and all
	n      int
}

// asDisk is the files with the folders.
type asDisk struct {
	*memSource
	dirs map[string]bool
}

func (d asDisk) DirExists(rel string) bool { return d.dirs[rel] }

func (d asDisk) Walk(file func(FileInfo) error, dir func(string) error) error {
	for rel := range d.dirs {
		if err := dir(rel); err != nil {
			return err
		}
	}
	return d.memSource.Walk(file, dir)
}

func (b *busy) src() asDisk { return asDisk{b.m, b.dirs} }

func (b *busy) text(id string) string {
	links := ""
	for range 2 {
		// To a page by its id or its path, that is there or is not; to a heading.
		links += fmt.Sprintf("[l](p%d.md#h%d) ![](/assets/a%d.png)\n", b.r.Intn(40), b.r.Intn(3), b.r.Intn(6))
	}
	return pageFile(id, fmt.Sprintf("T%d", b.r.Intn(30)), "", []string{fmt.Sprintf("t%d", b.r.Intn(4))}, "",
		fmt.Sprintf("word%d\n\n# h%d\n\n%s", b.r.Intn(6), b.r.Intn(3), links))
}

func (b *busy) some() string {
	all := make([]string, 0, len(b.m.files))
	for p := range b.m.files {
		all = append(all, p)
	}
	sort.Strings(all)
	return all[b.r.Intn(len(all))]
}

func (b *busy) idAt(p string) string {
	e, _ := BuildEntry(p, b.m.files[p].data, 0)
	return e.ID
}

func (b *busy) free() string {
	for {
		b.n++
		p := fmt.Sprintf("p%d.md", b.r.Intn(200))
		if b.r.Intn(2) == 0 {
			p = fmt.Sprintf("d%d/%s", b.r.Intn(4), p)
		}
		if _, ok := b.m.files[p]; !ok {
			if d := path.Dir(p); d != "." {
				b.dirs[d] = true
			}
			return p
		}
	}
}

func (b *busy) outside() {
	n := 4
	if b.twins {
		n = 6
	}
	switch p := b.some(); b.r.Intn(n) {
	case 4, 5: // a copy, with the same id
		b.m.put(b.free(), string(b.m.files[p].data))
	case 0:
		b.m.put(p, b.text(b.idAt(p)))
	case 1:
		b.m.files[b.free()] = b.m.files[p]
		delete(b.m.files, p)
	case 2:
		q := b.some()
		b.m.files[p], b.m.files[q] = b.m.files[q], b.m.files[p]
	case 3:
		delete(b.m.files, p)
	}
}

func (b *busy) server(x *Index) {
	b.t.Helper()
	check := func(err error) {
		b.t.Helper()
		if err != nil {
			b.t.Fatal(err)
		}
	}
	put := func(p, moved string) { // as space.afterWrite
		_, from, err := x.Write(p, b.m.files[p].data, b.m.files[p].mtime)
		check(err)
		if from != "" && from != moved {
			_, err = x.Refresh(b.src(), []string{from}, nil)
			check(err)
		}
		if moved != "" {
			check(x.RetryDuplicates(b.src()))
		}
	}
	p := b.some()
	id := b.idAt(p)
	if at, ok := x.PathByID(id); b.twins && (!ok || at != p) {
		return // the space changes a page where the index has it only
	}
	switch b.r.Intn(6) {
	case 0: // a save
		b.m.put(p, b.text(id))
		put(p, "")
	case 1: // a new page
		b.n++
		q := b.free()
		b.m.put(q, b.text(fmt.Sprintf("BBB%07d", b.n)))
		put(q, "")
	case 2: // a page is moved
		q := b.free()
		b.m.files[q] = b.m.files[p]
		delete(b.m.files, p)
		put(q, p)
		if got, ok := x.PathByID(id); !ok || got != q {
			b.t.Fatalf("%s is at %q, not %s", id, got, q)
		}
	case 3:
		delete(b.m.files, p)
		check(x.RemoveAt(id, p))
		check(x.RetryDuplicates(b.src()))
	case 4: // a folder is moved
		from, to := fmt.Sprintf("d%d", b.r.Intn(4)), fmt.Sprintf("d%d", 4+b.r.Intn(4))
		var old, now []string
		for p := range b.m.files {
			if rest, ok := strings.CutPrefix(p, from+"/"); ok {
				if _, taken := b.m.files[to+"/"+rest]; !taken {
					old, now = append(old, p), append(now, to+"/"+rest)
				}
			}
		}
		for i := range old {
			b.m.files[now[i]] = b.m.files[old[i]]
			delete(b.m.files, old[i])
		}
		if !b.m.DirExists(from) {
			delete(b.dirs, from)
		}
		b.dirs[to] = true
		_, err := x.Move(b.src(), old, []string{from}, now, []string{from, to})
		check(err)
		check(x.RetryDuplicates(b.src()))
	case 5:
		a := fmt.Sprintf("assets/a%d.png", b.r.Intn(6))
		b.assets[a] = true
		check(x.AssetAppeared(a))
	}
}

// allListed fails unless every file is in the index once, as a page or as a
// problem, nothing else is, and every id has its page.
func (b *busy) allListed(when string, x *Index) {
	b.t.Helper()
	at := map[string]int{}
	rows, err := x.db.Query(`SELECT path FROM pages UNION ALL SELECT path FROM problems`)
	if err != nil {
		b.t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var p string
		rows.Scan(&p)
		at[p]++
		if _, ok := b.m.files[p]; !ok {
			b.t.Errorf("%s: %s is listed and not there", when, p)
		}
	}
	for p := range b.m.files {
		if at[p] != 1 {
			b.t.Errorf("%s: %s is listed %d times", when, p, at[p])
		}
		if !x.HasID(b.idAt(p)) {
			b.t.Errorf("%s: no page has the id of %s", when, p)
		}
	}
}

func newBusy(t *testing.T, seed int64) *busy {
	b := &busy{t: t, r: rand.New(rand.NewSource(seed)), m: newMem(), assets: map[string]bool{}, dirs: map[string]bool{}}
	for i := range 60 {
		b.m.put(b.free(), b.text(fmt.Sprintf("AAA%07d", i)))
	}
	return b
}

func (b *busy) setup(x *Index) { x.SetAssetExists(func(rel string) bool { return b.assets[rel] }) }

// Whatever is changed while a sync is under way, the index is in the end what one
// built from nothing would be. So it is after a sync that was cut off at any
// slice, as by the end of the process, and the sync of the next start.
func TestChangesDuringASyncAreNotLost(t *testing.T) {
	t.Parallel()
	seeds := int64(60)
	if raceDetector {
		seeds = 21
	}
	for seed := range seeds {
		b := newBusy(t, seed)
		x := slicedIndex(t)
		b.setup(x)
		full := seed%3 == 0
		b.twins = seed%2 == 1
		harmAt := -1
		if seed%12 >= 6 && full {
			harmAt = b.r.Intn(10) // the slices fail from here on
		}
		if seed%3 != 1 { // else the first build
			syncAll(t, x, b.src(), false)
			for range 30 {
				b.outside()
			}
		}
		cutAt, n := b.r.Intn(12), 0
		copied := filepath.Join(t.TempDir(), "index.db")
		cut := func() {
			// The files as a process that is killed here leaves them.
			x.wmu.Lock()
			defer x.wmu.Unlock()
			for _, s := range []string{"", "-wal"} {
				data, err := os.ReadFile(x.path + s)
				if err != nil {
					t.Fatal(err)
				}
				if err := os.WriteFile(copied+s, data, 0o644); err != nil {
					t.Fatal(err)
				}
			}
		}
		harm := func(q string) {
			if _, err := x.wdb.Exec(q); err != nil {
				t.Fatal(err)
			}
		}
		x.sliceHook = func() {
			harm(`DROP TRIGGER IF EXISTS damaged`)
			if n == cutAt {
				cut()
			}
			b.server(x)
			if n == harmAt {
				harm(`CREATE TRIGGER damaged BEFORE UPDATE ON pages BEGIN SELECT RAISE(ABORT, 'damaged'); END`)
			}
			n++
		}
		syncAll(t, x, b.src(), full)
		harm(`DROP TRIGGER IF EXISTS damaged`)
		if n < 5 && harmAt < 0 {
			t.Fatalf("seed %d: %d slices", seed, n)
		}
		same := func(when string, x *Index) {
			t.Helper()
			if b.twins {
				// Which of two files is the page may depend on what came first;
				// that both are listed does not, nor what a rebuild decides.
				b.allListed(when, x)
				x.sliceHook = nil
				syncAll(t, x, b.src(), true)
			}
			sameAsFresh(t, when, x, b.src(), b.setup)
		}
		same(fmt.Sprintf("seed %d", seed), x)

		if cutAt < n {
			y, err := Open(copied, "/space")
			if err != nil {
				t.Fatal(err)
			}
			b.setup(y)
			if c, _ := y.Count(); c == 0 && cutAt > 1 {
				t.Errorf("seed %d: nothing is left of the sync that was cut off", seed)
			}
			// The index was not told of the attachments that came since the cut;
			// a page is only looked at again when its file changed.
			for a := range b.assets {
				if err := y.AssetAppeared(a); err != nil {
					t.Fatal(err)
				}
			}
			syncAll(t, y, b.src(), false)
			same(fmt.Sprintf("seed %d, cut off at slice %d", seed, cutAt), y)
			y.Close()
		}
		if t.Failed() {
			return
		}
	}
}

// Every page is found by its id at any moment of a rebuild, and of a sync after
// a folder was renamed with another program; a search finds them all as well.
func TestPagesAreFoundWhileASyncIsUnderWay(t *testing.T) {
	t.Parallel()
	x := slicedIndex(t)
	src := bigSource(40)
	syncAll(t, x, src, false)
	n := 0
	x.sliceHook = func() {
		n++
		for i := range 40 {
			if !x.HasID(fmt.Sprintf("%010X", 0x700000000+i)) {
				t.Fatalf("slice %d: page %d is not found", n, i)
			}
		}
		if got := search(t, x, "body"); len(got) != 40 {
			t.Fatalf("slice %d: a search finds %d of 40", n, len(got))
		}
	}
	syncAll(t, x, src, true)
	for i := range 40 {
		p := fmt.Sprintf("f/p%d.md", i)
		src.files["a"+p], src.files[p] = src.files[p], memFile{}
		delete(src.files, p)
	}
	syncAll(t, x, src, false)
	if n < 20 {
		t.Fatalf("%d slices", n)
	}
	sameAsFresh(t, "in the end", x, src, func(*Index) {})
}

// Which of two files with one id is the page is after a rebuild what a first
// build decides, whatever the index had.
func TestARebuildDecidesDuplicatesAsAFirstBuild(t *testing.T) {
	t.Parallel()
	x := slicedIndex(t)
	src := bigSource(20)
	src.put("z.md", pageFile("TWXNTWXN01", "Z", "", nil, "", "z\n"))
	syncAll(t, x, src, false)
	src.put("a.md", pageFile("TWXNTWXN01", "A", "", nil, "", "a\n"))
	syncAll(t, x, src, false)
	if p := pathOf(t, x, "TWXNTWXN01"); p != "z.md" {
		t.Fatalf("the page is %s", p)
	}
	syncAll(t, x, src, true)
	if p := pathOf(t, x, "TWXNTWXN01"); p != "a.md" {
		t.Fatalf("after a rebuild the page is %s", p)
	}
	sameAsFresh(t, "after a rebuild", x, src, func(*Index) {})
}

// A rebuild mends tables that are damaged, and drops rows of no page.
func TestARebuildMendsADamagedIndex(t *testing.T) {
	t.Parallel()
	for name, harm := range map[string]string{
		"the full-text index": `UPDATE fts_data SET block = x'00' WHERE id > 10`,
		"its structure":       `DELETE FROM fts_data WHERE id = 10`,
		"lost sizes":          `DELETE FROM fts_docsize WHERE id % 2 = 0`,
		"wrong sizes":         `UPDATE fts_docsize SET origin = origin + 5`,
		"old words":           `INSERT INTO fts(rowid, title, subtitle, source, body) SELECT rowid, 'word1', '', '', 'word1' FROM pages; DELETE FROM fts_docsize WHERE id % 2 = 0`,
		"stray rows":          `INSERT INTO tags(tag, page) VALUES ('ghost', 9999); INSERT INTO fts(rowid, title, subtitle, source, body) VALUES (9999, 'word1', '', '', '')`,
		"a row":               `UPDATE pages SET title = 'wrong', folder = 'wrong'`,
	} {
		x := slicedIndex(t)
		b := newBusy(t, 1)
		b.setup(x)
		syncAll(t, x, b.src(), false)
		if _, err := x.wdb.Exec(harm); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if _, err := x.Sync(b.src(), true); err != nil {
			t.Errorf("%s: %v", name, err)
			continue
		}
		sameAsFresh(t, name, x, b.src(), b.setup)
		if _, err := x.wdb.Exec(`INSERT INTO fts(fts) VALUES ('optimize')`); err != nil {
			t.Errorf("%s: %v", name, err)
		}
		var stray int
		if err := x.wdb.QueryRow(`SELECT count(*) FROM fts_docsize WHERE id NOT IN (SELECT rowid FROM pages)`).Scan(&stray); err != nil || stray > 0 {
			t.Errorf("%s: %d stray rows of the full-text index: %v", name, stray, err)
		}
	}
}

// A rebuild that cannot go on in slices fills the tables anew in one
// transaction: what was written since it began is in there too.
func TestWritesBeforeTheFallbackAreNotLost(t *testing.T) {
	t.Parallel()
	x := slicedIndex(t)
	src := bigSource(40)
	syncAll(t, x, src, false)
	// The row of one page cannot be changed, only be made anew.
	if _, err := x.wdb.Exec(`CREATE TRIGGER damaged BEFORE UPDATE ON pages WHEN NEW.path = 'f/p30.md' BEGIN SELECT RAISE(ABORT, 'damaged'); END`); err != nil {
		t.Fatal(err)
	}
	var log strings.Builder
	x.SetLog(slog.New(slog.NewTextHandler(&log, nil)))
	n := 0
	put := func(p string) {
		if _, err := x.Put(p, src.files[p].data, src.files[p].mtime); err != nil {
			t.Fatal(err)
		}
	}
	x.sliceHook = func() {
		if n++; n != 2 {
			return
		}
		src.put("late.md", pageFile("RATERATE01", "Late", "", nil, "", "word1\n"))
		put("late.md")
		src.files["g/p3.md"] = src.files["f/p3.md"]
		delete(src.files, "f/p3.md")
		put("g/p3.md")
		id := fmt.Sprintf("%010X", 0x700000000+5)
		delete(src.files, "f/p5.md")
		if err := x.Remove(id); err != nil {
			t.Fatal(err)
		}
	}
	syncAll(t, x, src, true)
	if n < 2 {
		t.Fatalf("%d slices", n)
	}
	sameAsFresh(t, "after the fallback", x, src, func(*Index) {})
	// The log has one line with the reason, and not the words of the error, which
	// may be of a page.
	if got := log.String(); strings.Count(got, "\n") != 1 || !strings.Contains(got, "SQLITE_CONSTRAINT") || strings.Contains(got, "damaged") {
		t.Errorf("the log: %q", got)
	}
}

// A rebuild needs no folder for temporary files, which an app on Android does not
// have (TestMain): SQLite puts more aside when the old full-text table goes than
// it keeps in memory by itself.
func TestARebuildNeedsNoTemporaryFolder(t *testing.T) {
	t.Parallel()
	x := slicedIndex(t)
	x.sliceTime = sliceTime
	var log strings.Builder
	x.SetLog(slog.New(slog.NewTextHandler(&log, nil)))
	src := bigSource(1200)
	syncAll(t, x, src, false)
	syncAll(t, x, src, true)
	if log.Len() > 0 {
		t.Errorf("the rebuild was not made a part at a time: %s", &log)
	}
}

// A page is deleted whose id a copy got meanwhile: the copy stays the page.
func TestADeletionLeavesACopyThatHasTheIDByNow(t *testing.T) {
	t.Parallel()
	x := slicedIndex(t)
	src := bigSource(3)
	src.put("z.md", pageFile("TWXNTWXN01", "Z", "", nil, "", "z\n"))
	syncAll(t, x, src, false)
	src.put("a.md", pageFile("TWXNTWXN01", "A", "", nil, "", "a\n"))
	syncAll(t, x, src, true)
	delete(src.files, "z.md")
	if err := x.RemoveAt("TWXNTWXN01", "z.md"); err != nil {
		t.Fatal(err)
	}
	if err := x.RetryDuplicates(src); err != nil {
		t.Fatal(err)
	}
	sameAsFresh(t, "after the deletion", x, src, func(*Index) {})
}

// Types that change during a rebuild count for every page in the end.
func TestTypesThatChangeDuringARebuild(t *testing.T) {
	t.Parallel()
	rules := func(kind string) *TypeRules {
		r := &TypeRule{Fields: map[string]FieldRule{"size": {Kind: kind}}}
		return &TypeRules{Fingerprint: kind, For: func(string, string) *TypeRule { return r }}
	}
	src := newMem()
	for i := range 40 {
		src.put(fmt.Sprintf("p%d.md", i), fmt.Sprintf("---\nid: %010X\nsize: large\n---\nx\n", 0x700000000+i))
	}
	x := slicedIndex(t)
	if err := x.ApplyTypes(rules(FieldText)); err != nil {
		t.Fatal(err)
	}
	syncAll(t, x, src, false)
	n := 0
	x.sliceHook = func() {
		if n++; n == 5 {
			if err := x.ApplyTypes(rules(FieldNumber)); err != nil {
				t.Fatal(err)
			}
		}
	}
	syncAll(t, x, src, true)
	var fp string
	x.db.QueryRow(`SELECT value FROM meta WHERE key = 'types_fp'`).Scan(&fp)
	if c, err := x.CheckCounts(); err != nil || c[KindTypeMismatch] != 40 || fp != FieldNumber {
		t.Fatalf("%v, checked against %q: %v", c, fp, err)
	}
}

// Two syncs of one index take turns, and the second sees what changed before it
// was asked for.
func TestSyncsOfOneIndexTakeTurns(t *testing.T) {
	t.Parallel()
	x := slicedIndex(t)
	src := bigSource(40)
	second := make(chan error, 1)
	started := false
	x.sliceHook = func() {
		if started {
			return
		}
		started = true
		other := newMem()
		for p, f := range src.files {
			other.files[p] = f
		}
		other.put("late.md", pageFile("RATERATE01", "Late", "", nil, "", "y"))
		go func() { _, err := x.Sync(other, false); second <- err }()
		time.Sleep(20 * time.Millisecond)
		if x.HasID("RATERATE01") {
			t.Error("the second sync came in between")
		}
	}
	syncAll(t, x, src, true)
	if err := <-second; err != nil {
		t.Fatal(err)
	}
	if n, _ := x.Count(); n != 41 {
		t.Fatalf("%d pages", n)
	}
}
