package copies_test

import (
	"context"
	"errors"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/client/localstate"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// device is one installation of the engine, put together as cmd/petalbook-
// engine does it. Its service is driven by the test.
type device struct {
	t     *testing.T
	dir   string
	state *localstate.State
	reg   *spaces.Registry
	mgr   *spaces.Manager
	svc   *copies.Service
	gone  bool

	mu    sync.Mutex
	free  int64
	clock time.Time
	ran   time.Duration // by the clock that nobody sets
	// live: the service runs by itself.
	live bool
	// phone: there is no Git; the copies are kept by engine/filestore.
	phone bool
	// writes: it may be written in all the same (Options.Writes).
	writes bool
	// metered is Options.Metered.
	metered bool
	// app, when set, is the app's sign-in: a token is in no file.
	app copies.Credential
	// final, when set, bounds the last sending of a close.
	final time.Duration
	// step, when set, is told of every step.
	step func(string)
	// tell is Options.Watch.
	tell copies.Watcher
	// inUse are the files that hold keeps open.
	inUse map[string]bool
}

func newDevice(t *testing.T) *device {
	t.Helper()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return openDevice(t, filepath.Join(dir, "data"))
}

func newGitless(t *testing.T) *device {
	t.Helper()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return openDevice(t, filepath.Join(dir, "data"), func(d *device) { d.phone = true })
}

// newWriting is newGitless with the switch on: what is written goes to the server.
func newWriting(t *testing.T) *device {
	t.Helper()
	d := newGitless(t)
	d.writes = true
	d.restart()
	return d
}

func openDevice(t *testing.T, dir string, more ...func(*device)) *device {
	t.Helper()
	d := &device{t: t, dir: dir, free: 1 << 40, clock: time.Now()}
	for _, f := range more {
		f(d)
	}
	d.open()
	t.Cleanup(d.close)
	return d
}

func (d *device) open() {
	d.t.Helper()
	d.gone = false
	ctx := context.Background()
	if err := os.MkdirAll(d.dir, 0o700); err != nil {
		d.t.Fatal(err)
	}
	var err error
	if d.state, err = localstate.Open(ctx, filepath.Join(d.dir, "local.db")); err != nil {
		d.t.Fatal(err)
	}
	if d.reg, err = spaces.Load(ctx, d.state); err != nil {
		d.t.Fatal(err)
	}
	lay := spaces.Layout{Dir: d.dir}
	var svc *copies.Service
	d.mgr = spaces.New(spaces.Options{Registry: d.reg, Tick: -1, Idle: time.Hour, Open: func(ctx context.Context, e spaces.Entry) (*space.Space, error) {
		o := space.Options{Root: lay.Root(e), Identity: &space.Identity{SpaceID: e.ID}, StateDir: lay.StateDir(e.ID), Committer: "Device <device@example.test>",
			Author: "Person <person@example.test>", CommitIdle: time.Hour, CommitMax: time.Hour, ClearStaleGitLocks: true}
		svc.OpenOptions(e, &o)
		sp, err := space.Open(o)
		if err != nil {
			return nil, err
		}
		svc.Attach(ctx, e, sp)
		return sp, nil
	}})
	opt := copies.Options{DB: d.state, Registry: d.reg, Manager: d.mgr, Layout: lay, Inbox: "Inbox", Device: "laptop", Client: copies.Client{Platform: "desktop", Version: "0.4.0", OS: "linux", Bridge: 1, Engine: "0.3.0"}, Jitter: -1, Unsafe: true, Final: d.final,
		FreeDisk:    func(string) (int64, error) { d.mu.Lock(); defer d.mu.Unlock(); return d.free, nil },
		CommitDelay: 100 * time.Millisecond,
		Now: func() time.Time {
			d.mu.Lock()
			defer d.mu.Unlock()
			if d.live {
				return time.Now()
			}
			return d.clock
		},
		Running: func() time.Duration { d.mu.Lock(); defer d.mu.Unlock(); return d.ran }}
	opt.Metered, opt.Watch = d.metered, d.tell
	if runtime.GOOS != "windows" {
		opt.SetInUse(func() []string { d.mu.Lock(); defer d.mu.Unlock(); return slices.Collect(maps.Keys(d.inUse)) })
	}
	if d.phone {
		beside := func(id string) []string {
			return []string{filepath.Join(d.dir, "unsent", id), filepath.Join(d.dir, "kept", id)}
		}
		opt.Beside, opt.Writes, opt.SameIDs = beside, d.writes, true
		opt.Stores = func(id, root, state string, look bool) gitstore.Store {
			return filestore.New(filestore.Options{Root: root, State: state, Unsent: beside(id)[0], Kept: beside(id)[1], Space: id, Look: look, Now: opt.Now})
		}
	}
	if d.app != nil {
		opt.Credentials = func(string, string) copies.Credential { return d.app }
	}
	if svc, err = copies.New(ctx, opt); err != nil {
		d.t.Fatal(err)
	}
	d.svc = svc
	if d.live {
		svc.Start()
		return
	}
	svc.Manual(func(name string) {
		d.mu.Lock()
		f := d.step
		d.mu.Unlock()
		if f != nil {
			f(name)
		}
	})
}

func (d *device) close() {
	if d.gone {
		return
	}
	d.gone = true
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	d.svc.Close(ctx)
	if err := d.mgr.CloseAll(ctx); err != nil {
		d.t.Errorf("closing: %v", err)
	}
	d.state.Close()
}

// restart closes the device and starts it again.
func (d *device) restart() {
	d.t.Helper()
	d.close()
	d.open()
}

func (d *device) pass(by time.Duration) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.clock = d.clock.Add(by)
	d.ran += by
}

// jump sets the date and nothing else.
func (d *device) jump(by time.Duration) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.clock = d.clock.Add(by)
}

func (d *device) setFree(n int64) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.free = n
}

func (d *device) onStep(f func(string)) {
	d.mu.Lock()
	defer d.mu.Unlock()
	d.step = f
}

// killAt runs f and stops the process, as far as the disk can tell, when the
// step is reached the nth time (from 1): what goes on is a device on a copy of
// the disk as it was then. It returns nil when f ended before.
func (d *device) killAt(step string, nth int, f func()) (next *device) {
	d.t.Helper()
	n := 0
	to := filepath.Join(d.t.TempDir(), "data")
	dead, done, end := make(chan struct{}), make(chan struct{}), make(chan struct{})
	d.onStep(func(name string) {
		if name == step {
			if n++; n == nth {
				d.onStep(nil)
				copyTree(d.t, d.dir, to)
				close(dead)
				<-end // it goes on no more, with whatever lock it holds
			}
		}
	})
	defer d.onStep(nil)
	go func() { defer close(done); f() }()
	select {
	case <-done:
		return nil
	case <-dead:
	}
	d.gone = true
	next = openDevice(d.t, to, func(n *device) { n.phone, n.writes, n.metered = d.phone, d.writes, d.metered })
	// When all is over it goes on after all, on a disk nobody looks at any more,
	// so that it can be closed: the test's folder is deleted next, and Windows
	// deletes no open file.
	d.t.Cleanup(func() {
		close(end)
		<-done
		d.gone = false
		d.close()
	})
	d.mu.Lock()
	next.clock, next.free = d.clock, d.free
	d.mu.Unlock()
	return next
}

// hold has another program open a file until letGo, as Windows lets most open
// one: nobody deletes it meanwhile, or moves a folder it is in. Elsewhere the
// device is told to go by that.
func (d *device) hold(file string) (letGo func()) {
	d.t.Helper()
	if runtime.GOOS == "windows" {
		f, err := os.Open(file)
		if err != nil {
			d.t.Fatal(err)
		}
		d.t.Cleanup(func() { f.Close() })
		return func() { f.Close() }
	}
	if _, err := os.Lstat(file); err != nil {
		d.t.Fatal(err)
	}
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.inUse == nil {
		d.inUse = map[string]bool{}
	}
	d.inUse[file] = true
	return func() { d.mu.Lock(); defer d.mu.Unlock(); delete(d.inUse, file) }
}

func copyTree(t *testing.T, from, to string) {
	t.Helper()
	if err := filepath.WalkDir(from, func(p string, e fs.DirEntry, err error) error {
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		} else if err != nil {
			return err
		}
		rel, _ := filepath.Rel(from, p)
		q := filepath.Join(to, rel)
		fi, err := e.Info()
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		} else if err != nil {
			return err
		}
		switch {
		case e.IsDir():
			return os.MkdirAll(q, 0o755)
		case fi.Mode()&fs.ModeSymlink != 0:
			l, err := os.Readlink(p)
			if err != nil {
				return err
			}
			return os.Symlink(l, q)
		case !fi.Mode().IsRegular():
			return nil
		}
		b, err := os.ReadFile(p)
		if err != nil && runtime.GOOS == "windows" && strings.HasSuffix(p, "-shm") {
			return nil // locked, and not of the disk: SQLite makes it again
		} else if err != nil {
			return err
		}
		if err := os.WriteFile(q, b, fi.Mode().Perm()|0o200); err != nil {
			return err
		}
		return os.Chtimes(q, fi.ModTime(), fi.ModTime())
	}); err != nil {
		t.Fatal(err)
	}
}

// What a person does ----------------------------------------------------------

func (d *device) connect(srv *copiestest.Server, tok string) string {
	d.t.Helper()
	a, err := d.svc.Connect(d.t.Context(), srv.URL, tok)
	if err != nil {
		d.t.Fatal(err)
	}
	return a.ID
}

// keep makes a whole copy of a space.
func (d *device) keep(srv *copiestest.Server, tok, spaceID string) string {
	d.t.Helper()
	id, err := d.svc.Keep(d.t.Context(), d.connect(srv, tok), spaceID)
	if err != nil {
		d.t.Fatal(err)
	}
	d.sync(id)
	return id
}

func (d *device) sync(id string) {
	d.t.Helper()
	if err := d.svc.SyncNow(d.t.Context(), id); err != nil {
		d.t.Fatalf("sync: %v", err)
	}
}

func (d *device) status(id string) copies.Status {
	d.t.Helper()
	for _, s := range d.svc.List() {
		if s.ID == id {
			return s
		}
	}
	return copies.Status{}
}

// in runs f with the space open.
func (d *device) in(id string, f func(sp *space.Space)) {
	d.t.Helper()
	sp, release, err := d.mgr.Acquire(d.t.Context(), id)
	if err != nil {
		d.t.Fatal(err)
	}
	defer release()
	f(sp)
}

func (d *device) create(id, title, body string) (pageID string) {
	d.t.Helper()
	d.in(id, func(sp *space.Space) { pageID = create(d.t, sp, title, body) })
	return pageID
}

func (d *device) edit(id, pageID string, f func(string) string) {
	d.t.Helper()
	d.in(id, func(sp *space.Space) { edit(d.t, sp, pageID, f) })
}

func (d *device) body(id, pageID string) (body string) {
	d.t.Helper()
	d.in(id, func(sp *space.Space) { body = bodyOf(d.t, sp, pageID) })
	return body
}

func create(t *testing.T, sp *space.Space, title, body string) string {
	t.Helper()
	p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: title}}, Body: body})
	if err != nil {
		t.Fatal(err)
	}
	return p.ID
}

func edit(t *testing.T, sp *space.Space, id string, f func(string) string) {
	t.Helper()
	p, err := sp.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := sp.Save(space.Author{}, id, p.Rev, p.Meta, f(p.Body)); err != nil {
		t.Fatal(err)
	}
}

func bodyOf(t *testing.T, sp *space.Space, id string) string {
	t.Helper()
	p, err := sp.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	return p.Body
}

func add(line string) func(string) string { return func(b string) string { return b + line } }

// files are the files of a folder but Git's, with their contents.
func files(t *testing.T, root string) map[string]string {
	t.Helper()
	out := map[string]string{}
	if err := filepath.WalkDir(root, func(p string, e fs.DirEntry, err error) error {
		if errors.Is(err, fs.ErrNotExist) && p != root {
			return nil // a file being written took its name meanwhile
		} else if err != nil {
			return err
		}
		if e.IsDir() {
			if e.Name() == ".git" {
				return fs.SkipDir
			}
			return nil
		}
		b, err := os.ReadFile(p)
		if errors.Is(err, fs.ErrNotExist) {
			return nil
		}
		rel, _ := filepath.Rel(root, p)
		out[filepath.ToSlash(rel)] = string(b)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return out
}

// same fails unless the copy has exactly the files of the server's space.
func (d *device) same(id string, srv *copiestest.Space) {
	d.t.Helper()
	srv.Tip()
	want, got := files(d.t, srv.Root), files(d.t, d.svc.Root(id))
	for p := range want {
		if _, ok := got[p]; !ok && d.phone && strings.HasPrefix(p, space.AssetsDir+"/") {
			// Without Git the attachments of the server are in the cache.
			d.in(id, func(sp *space.Space) { got[p], _ = read(d.t, sp, p) })
		}
	}
	var paths []string
	for p := range want {
		paths = append(paths, p)
	}
	for p := range got {
		if _, ok := want[p]; !ok {
			paths = append(paths, p)
		}
	}
	slices.Sort(paths)
	for _, p := range paths {
		if want[p] != got[p] {
			d.t.Errorf("%s:\nserver %q\ndevice %q", p, want[p], got[p])
		}
	}
}

// has fails unless some file under root has the line.
func has(t *testing.T, root, line string) {
	t.Helper()
	for _, b := range files(t, root) {
		if strings.Contains(b, line) {
			return
		}
	}
	t.Errorf("%q is in no file of %s", line, root)
}

func write(t *testing.T, file, content string) {
	t.Helper()
	if err := os.WriteFile(file, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func remove(t *testing.T, file string) {
	t.Helper()
	if err := os.Remove(file); err != nil {
		t.Fatal(err)
	}
}

func removeAll(t *testing.T, dir string) {
	t.Helper()
	if err := os.RemoveAll(dir); err != nil {
		t.Fatal(err)
	}
}

func (d *device) now() time.Time {
	d.mu.Lock()
	defer d.mu.Unlock()
	return d.clock
}
