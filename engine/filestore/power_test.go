package filestore

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"maps"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"

	"petalbook.app/core/internal/osfile"
)

// A disk knows what of a device's folder a power cut cannot take: the content
// each file had when it was last flushed, and the names each folder had. A file
// is known by what it is, not by its name, so what was flushed under a temporary
// name is on the disk, and its new name is not before its folder is flushed.
//
// SQLite's own flushes are not seen. Its files are always taken as they are,
// and what a cut may do to them is imitated apart (cuts).
type disk struct {
	dir  string
	real string // dir without links: what a space flushes has its name there
	mu   sync.Mutex
	all  []*node
	top  *node
	// handed are the flushes that promise nothing before the next that does
	// (osfile.HandOver): the disk may write what comes later first.
	handed []func()
	// told is called after each flush, without the lock.
	told func(name string)
}

type node struct {
	fi    os.FileInfo
	open  *os.File         // keeps the file's number from being given to another
	names map[string]*node // of a folder, as last flushed
	data  []byte           // of a file, as last flushed; nil when never
	// cached: no flush that is full came since. A cut may take what was flushed,
	// with all that came later, so nobody is to be answered yet.
	cached bool
}

var disks = struct {
	sync.Mutex
	of map[*disk]bool
}{of: map[*disk]bool{}}

// watch has everything that is in dir now on the disk, and follows what is
// flushed from then on. Windows does not remove a file that is open here.
func watch(t testing.TB, dir string, told func(name string)) *disk {
	real, err := filepath.EvalSymlinks(dir)
	if err != nil {
		t.Fatal(err)
	}
	d := &disk{dir: dir, real: real}
	d.top = d.node(dir)
	d.settle(d.top, dir)
	d.told = told
	disks.Lock()
	defer disks.Unlock()
	disks.of[d] = true
	osfile.Watch(func(name string, how osfile.Flush) {
		disks.Lock()
		var to *disk
		for d := range disks.of {
			for _, dir := range []string{d.dir, d.real} {
				if rel, err := filepath.Rel(dir, name); err == nil && filepath.IsLocal(rel) {
					to, name = d, filepath.Join(d.dir, rel)
					break
				}
			}
			if to != nil {
				break
			}
		}
		disks.Unlock()
		if to != nil {
			to.flushed(name, how)
		}
	})
	t.Cleanup(d.end)
	return d
}

func (d *disk) end() {
	disks.Lock()
	delete(disks.of, d)
	disks.Unlock()
	d.mu.Lock()
	defer d.mu.Unlock()
	for _, n := range d.all {
		n.open.Close()
	}
	d.all = nil
}

// node is that of the file that has this name now, nil when there is none. Hold
// mu.
func (d *disk) node(name string) *node {
	f, err := os.Open(name)
	if err != nil {
		return nil
	}
	fi, err := f.Stat()
	if err != nil {
		f.Close()
		return nil
	}
	for _, n := range d.all {
		if os.SameFile(n.fi, fi) {
			f.Close()
			return n
		}
	}
	n := &node{fi: fi, open: f}
	d.all = append(d.all, n)
	return n
}

func (d *disk) settle(n *node, name string) {
	if !n.fi.IsDir() {
		n.data = n.now()
		return
	}
	d.list(n, name)
	for e, c := range n.names {
		d.settle(c, filepath.Join(name, e))
	}
}

func (d *disk) list(n *node, name string) { n.names = d.entries(name) }

func (d *disk) entries(name string) map[string]*node {
	names := map[string]*node{}
	es, _ := os.ReadDir(name)
	for _, e := range es {
		if c := d.node(filepath.Join(name, e.Name())); c != nil {
			names[e.Name()] = c
		}
	}
	return names
}

func (n *node) now() []byte {
	data, _ := io.ReadAll(io.NewSectionReader(n.open, 0, 1<<40))
	if data == nil {
		data = []byte{}
	}
	return data
}

func (d *disk) flushed(name string, how osfile.Flush) {
	d.mu.Lock()
	n := d.node(name)
	switch {
	case n == nil:
	case n.fi.IsDir():
		names := d.entries(name)
		d.handed = append(d.handed, func() { n.names, n.cached = names, true })
	default:
		data := n.now()
		d.handed = append(d.handed, func() { n.data, n.cached = data, true })
	}
	if how >= osfile.Ordered {
		for _, there := range d.handed {
			there()
		}
		d.handed = nil
	}
	if how == osfile.Full {
		for _, n := range d.all {
			n.cached = false
		}
	}
	d.mu.Unlock()
	if n != nil {
		d.told(name)
	}
}

// file is a file at the moment of a stop: what it held, and what of that was
// flushed (nil: nothing).
type file struct {
	now, safe []byte
	is        *node
	cached    bool
}

// stopped is a device's folder at the moment of a stop, by the names the files
// have and by those that were flushed. A folder ends in a slash.
type stopped struct {
	names, safe map[string]file
}

func (d *disk) stop() stopped {
	d.mu.Lock()
	defer d.mu.Unlock()
	st := stopped{map[string]file{}, map[string]file{}}
	var now func(n *node, name, rel string)
	now = func(n *node, name, rel string) {
		if !n.fi.IsDir() {
			st.names[rel] = file{n.now(), n.data, n, n.cached}
			return
		}
		if rel != "" {
			st.names[rel+"/"] = file{cached: n.cached}
		}
		es, _ := os.ReadDir(name)
		for _, e := range es {
			if c := d.node(filepath.Join(name, e.Name())); c != nil {
				now(c, filepath.Join(name, e.Name()), strings.TrimPrefix(rel+"/"+e.Name(), "/"))
			}
		}
	}
	var safe func(n *node, rel string)
	safe = func(n *node, rel string) {
		if !n.fi.IsDir() {
			st.safe[rel] = file{n.now(), n.data, n, n.cached}
			return
		}
		if rel != "" {
			st.safe[rel+"/"] = file{}
		}
		for e, c := range n.names {
			safe(c, strings.TrimPrefix(rel+"/"+e, "/"))
		}
	}
	now(d.top, d.dir, "")
	safe(d.top, "")
	return st
}

// ofSQLite: a file whose flushes are not seen.
func ofSQLite(rel string) bool { return strings.Contains(filepath.Base(rel), ".db") }

// synced: a file whose content is flushed with File.Sync, which is not seen,
// before it has its name (engine/space, stageBlob and the uploads).
func synced(rel string) bool {
	return strings.HasPrefix(rel, "pages/assets/") && !strings.HasSuffix(rel, "/")
}

// groups are the folders of a device that lose their names each for itself.
var groups = []string{"pages", "unsent", "state"}

// left is what a power cut leaves: of the folders in lost only the names that
// were flushed, and of every file only the content that was, when whole is not
// "whole". What was written after is "empty" or "torn" then.
func (st stopped) left(lost []string, content string) map[string][]byte {
	out := map[string][]byte{}
	take := func(rel string, f file) {
		switch {
		case strings.HasSuffix(rel, "/"):
			out[rel] = nil
		case strings.HasSuffix(rel, "-shm"):
		case ofSQLite(rel) || synced(rel) || content == "whole":
			out[rel] = f.now
		case content == "torn" && len(f.now) > len(f.safe):
			out[rel] = append(slices.Clone(f.safe), make([]byte, len(f.now)-len(f.safe))...)
		default:
			out[rel] = f.safe
		}
	}
	isLost := func(rel string) bool {
		top, _, _ := strings.Cut(rel, "/")
		return slices.Contains(lost, top) && !ofSQLite(rel)
	}
	for rel, f := range st.names {
		if !isLost(rel) {
			take(rel, f)
		}
	}
	for rel, f := range st.safe {
		if isLost(rel) {
			take(rel, f)
		}
	}
	return out
}

// unflushed is what a power cut would change.
func (st stopped) unflushed() (out []string) {
	for rel, f := range st.names {
		if ofSQLite(rel) {
			continue
		}
		if was, ok := st.safe[rel]; !ok {
			out = append(out, rel+" (its name)")
		} else if !strings.HasSuffix(rel, "/") && !synced(rel) && (was.safe == nil || string(was.safe) != string(f.now)) {
			out = append(out, rel)
		} else if f.cached {
			out = append(out, rel+" (only written out)")
		}
	}
	for rel := range st.safe {
		if _, ok := st.names[rel]; !ok && !ofSQLite(rel) && !strings.Contains(rel, tempMark) { // one of those is nobody's
			out = append(out, rel+" (that it is gone)")
		}
	}
	slices.Sort(out)
	return out
}

func sum(files map[string][]byte) [32]byte {
	h := sha256.New()
	for _, name := range slices.Sorted(maps.Keys(files)) {
		fmt.Fprintf(h, "%q %d\n", name, len(files[name]))
		h.Write(files[name])
	}
	return [32]byte(h.Sum(nil))
}

// cut is what one stop may leave.
type cut struct {
	what  string
	files map[string][]byte
	noDB  bool // copy.db cannot be used, or is not there
	// noVersions: versions.db cannot be used, or not all of it is there.
	noVersions bool
	of         stopped
}

// cuts are what the stop may leave: everything, as a killed process does, and
// what a power cut makes of it. alone says that the change is in its records, so
// that it does not take the journal.
func (st stopped) cuts(alone bool) []cut {
	seen := map[[32]byte]bool{}
	var out []cut
	add := func(what string, files map[string][]byte) {
		if k := sum(files); !seen[k] {
			seen[k] = true
			out = append(out, cut{what: what, files: files, noDB: strings.Contains(what, "copy.db"), noVersions: strings.Contains(what, "versions.db"), of: st})
		}
	}
	add("killed", st.left(nil, "whole"))
	groups, dbs := groups, []string{"copy/copy.db"}
	for rel := range st.names {
		if strings.HasPrefix(rel, "kept/") && !strings.HasSuffix(rel, "/") {
			if !ofSQLite(rel) && !slices.Contains(groups, "kept") {
				groups = append(slices.Clone(groups), "kept")
			} else if rel == "kept/versions.db" {
				dbs = append(dbs, rel)
			}
		}
	}
	for _, content := range []string{"whole", "empty", "torn"} {
		for some := range 1 << len(groups) {
			var lost []string
			for i, g := range groups {
				if some>>i&1 == 1 {
					lost = append(lost, g)
				}
			}
			add(fmt.Sprintf("names lost in %v, contents %s", lost, content), st.left(lost, content))
		}
	}
	for _, lost := range [][]string{nil, groups} {
		content := "whole"
		if lost != nil {
			content = "empty"
		}
		for _, db := range dbs {
			for _, harm := range []string{"without its log", "with half its log", "gone"} {
				files := st.left(lost, content)
				for rel, data := range files {
					if !strings.HasPrefix(rel, db) {
						continue
					}
					switch log := strings.HasSuffix(rel, "-wal"); {
					case harm == "gone" || harm == "without its log" && log:
						delete(files, rel)
					case log:
						files[rel] = append(slices.Clone(data[:len(data)/2]), make([]byte, len(data)-len(data)/2)...)
					}
				}
				add(fmt.Sprintf("names lost in %v, contents %s, %s %s", lost, content, filepath.Base(db), harm), files)
			}
		}
		if alone {
			files := st.left(lost, content)
			for rel := range files {
				if strings.HasPrefix(rel, "state/") {
					delete(files, rel)
				}
			}
			add(fmt.Sprintf("names lost in %v, contents %s, no journal", lost, content), files)
		}
	}
	return out
}

// put makes the folder dir that a cut left.
func (c cut) put(t testing.TB, dir string) *device {
	t.Helper()
	names := map[*node]string{}
	for rel, data := range c.files {
		name := filepath.Join(dir, filepath.FromSlash(rel))
		if strings.HasSuffix(rel, "/") {
			if err := os.MkdirAll(name, 0o755); err != nil {
				t.Fatal(err)
			}
			continue
		}
		if err := os.MkdirAll(filepath.Dir(name), 0o755); err != nil {
			t.Fatal(err)
		}
		// A second name of a file is one again.
		is := c.of.names[rel].is
		if is == nil {
			is = c.of.safe[rel].is
		}
		if other := names[is]; is != nil && other != "" && string(c.files[other]) == string(data) {
			if err := os.Link(filepath.Join(dir, filepath.FromSlash(other)), name); err != nil {
				t.Fatal(err)
			}
			continue
		}
		names[is] = rel
		if err := os.WriteFile(name, data, 0o644); err != nil {
			t.Fatal(err)
		}
	}
	_, own := c.files["kept/versions.db"]
	return &device{t: t, dir: dir, own: own || c.noVersions}
}

// recorder keeps every stop there is while a device works: at each step of the
// store, and after each flush.
type recorder struct {
	d     *device
	disk  *disk
	stops []stop
}

type stop struct {
	name  string
	files stopped
}

func (d *device) record() *recorder {
	r := &recorder{d: d}
	var mu sync.Mutex
	add := func(name string) {
		mu.Lock()
		defer mu.Unlock()
		r.stops = append(r.stops, stop{name, r.disk.stop()})
	}
	r.disk = watch(d.t, d.dir, func(name string) {
		rel, _ := filepath.Rel(d.dir, name)
		add("flushed " + filepath.ToSlash(rel))
	})
	d.step = add
	return r
}

func (r *recorder) end() []stop {
	r.d.step = nil
	r.disk.end()
	return r.stops
}

// The folders a store makes for itself, and those of a file it moves aside, are
// on the disk with every folder above them.
func TestTheFoldersOfAStoreAreOnTheDisk(t *testing.T) {
	t.Parallel()
	skipWithoutADisk(t)
	d := newDevice(t)
	r := d.record()
	at := filepath.Join(d.dir, "of ann", "copies", "one")
	o := d.options()
	o.Root, o.State, o.Unsent, o.Kept = filepath.Join(at, "pages"), filepath.Join(at, "own", "copy"), filepath.Join(at, "own", "unsent"), filepath.Join(at, "own", "kept")
	st := New(o)
	if err := st.Begin(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	d.step("begun")
	stray := filepath.Join(o.Root, "Wood", "Stray.md")
	if err := errors.Join(os.Mkdir(filepath.Dir(stray), 0o755), os.WriteFile(stray, []byte("of nobody"), 0o644), osfile.WriteOut(stray), osfile.SyncDir(filepath.Dir(stray)), osfile.SyncDir(o.Root)); err != nil {
		t.Fatal(err)
	}
	if moved, err := st.PutRight(context.Background()); err != nil || len(moved) != 1 {
		t.Fatal(moved, err)
	}
	d.step("put right")
	for _, s := range r.end() {
		if s.name == "begun" || s.name == "put right" {
			for _, p := range s.files.unflushed() {
				t.Errorf("%s, and not on the disk: %s", s.name, p)
			}
		}
	}
}

// What a space flushes is seen where the way to its folder leads over a link, as
// that to every temporary folder of macOS does: a space resolves it.
func TestADiskBehindALink(t *testing.T) {
	t.Parallel()
	skipWithoutADisk(t)
	d := newDevice(t)
	link := filepath.Join(t.TempDir(), "link")
	if err := os.Symlink(d.dir, link); err != nil {
		t.Fatal(err)
	}
	d.dir = link
	d.open()
	r := d.record()
	if err := made("", "Mine")(d); err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, s := range r.end() {
		names = append(names, s.name)
	}
	if want := "flushed state/pending.journal"; !slices.Contains(names, want) {
		t.Errorf("%q is not in %q", want, names)
	}
}

// A file that was only written out is not on the disk for good before a full
// flush, of whatever.
func TestADiskKnowsWhatIsOnlyWrittenOut(t *testing.T) {
	t.Parallel()
	skipWithoutADisk(t)
	dir := t.TempDir()
	d := watch(t, dir, func(string) {})
	file := filepath.Join(dir, "a")
	if err := errors.Join(os.WriteFile(file, []byte("a"), 0o644), osfile.HandOver(file)); err != nil {
		t.Fatal(err)
	}
	if got := d.stop().unflushed(); !slices.Equal(got, []string{"a (its name)"}) {
		t.Errorf("after HandOver: %q", got)
	}
	if got := d.stop().left(nil, "empty")["a"]; len(got) > 0 {
		t.Errorf("a cut after HandOver leaves %q", got)
	}
	if err := osfile.WriteOut(dir); err != nil {
		t.Fatal(err)
	}
	if got := d.stop().left(nil, "empty")["a"]; string(got) != "a" {
		t.Errorf("a cut after WriteOut leaves %q", got)
	}
	if got := d.stop().unflushed(); !slices.Equal(got, []string{"a (only written out)"}) {
		t.Errorf("after WriteOut: %q", got)
	}
	if err := osfile.SyncDir(dir); err != nil {
		t.Fatal(err)
	}
	if got := d.stop().unflushed(); len(got) > 0 {
		t.Errorf("after SyncDir: %q", got)
	}
}

func skipWithoutADisk(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("a file that is open is not removed here")
	}
}
