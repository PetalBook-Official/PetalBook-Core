package phone

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/page"
)

// app is the app around the engine: what it says when it is asked for a token.
type app struct {
	mu  sync.Mutex
	tok string
	err error
}

func (a *app) Token(context.Context, bool) (string, error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.tok, a.err
}

func (a *app) set(tok string, err error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.tok, a.err = tok, err
}

const (
	word    = "heliotrope" // in every page of bo's
	picture = "assets/2026/12/abcdefghjk-pic.png"
)

// world is a server with a space of bo's and one of kim's.
type world struct {
	srv        *copiestest.Server
	bo, kim    *copiestest.Space
	page       string // the first of bo's pages, which the second links to
	dir        string
	boApp      *app
	kimsApp    *app
	changed    func()
	freeDisk   func() (int64, error)
	sent       *sent
	writes     bool  // Options.Writes
	cacheLimit int64 // Options.CacheLimit
}

// sent counts the requests that leave the device. The server sees one that was
// cut off only later, or not at all.
type sent struct {
	n, open atomic.Int64
	off     atomic.Bool // there is no network, for this device
}

func (s *sent) RoundTrip(r *http.Request) (*http.Response, error) {
	if s.off.Load() {
		return nil, errors.New("there is no network")
	}
	s.n.Add(1)
	s.open.Add(1)
	defer s.open.Add(-1)
	return http.DefaultTransport.RoundTrip(r)
}

func newWorld(t *testing.T) *world {
	t.Helper()
	w := &world{srv: copiestest.New(t), dir: t.TempDir(), sent: &sent{}}
	w.bo = w.srv.AddSpace("SPACE00001", "Work", "bo", false)
	w.kim = w.srv.AddSpace("SPACE00002", "Hers", "kim", false)
	w.page = page.NewID(time.Now())
	commit(t, w.bo, map[string]string{
		"One.md":   "---\nid: " + w.page + "\ntitle: One\n---\nThe " + word + " grows.\n",
		"Two.md":   "---\nid: " + page.NewID(time.Now()) + "\ntitle: Two\n---\nSee [One](One.md), a " + word + ".\n",
		"Three.md": "---\nid: " + page.NewID(time.Now()) + "\ntitle: Three\n---\n" + strings.Repeat(word+"\n", 50),
		picture:    "a picture of ten thousand words",
	})
	commit(t, w.kim, map[string]string{"Kim.md": "---\nid: " + page.NewID(time.Now()) + "\ntitle: Kim\n---\nmarigold\n"})
	w.boApp, w.kimsApp = &app{tok: w.srv.Token("bo")}, &app{tok: w.srv.Token("kim")}
	return w
}

func commit(t *testing.T, sp *copiestest.Space, files map[string]string) {
	t.Helper()
	sp.Outside(func(root string) {
		for name, text := range files {
			p := filepath.Join(root, filepath.FromSlash(name))
			if err := errors.Join(os.MkdirAll(filepath.Dir(p), 0o755), os.WriteFile(p, []byte(text), 0o644)); err != nil {
				t.Fatal(err)
			}
		}
		for _, args := range [][]string{{"add", "-A"}, {"commit", "-qm", "outside"}} {
			gitIn(t, root, args...)
		}
	})
}

func (w *world) open(t *testing.T, person string) *Engine {
	t.Helper()
	e, err := w.tryOpen(w.dir, person)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { e.Close(context.Background()) })
	return e
}

func (w *world) tryOpen(dir, person string) (*Engine, error) {
	o := Options{Dir: dir, Origin: w.srv.URL, Person: person, Name: person, Host: w.boApp, Device: "phone", Changed: w.changed, FreeDisk: w.freeDisk, Transport: w.sent, Writes: w.writes, CacheLimit: w.cacheLimit,
		Client: copies.Client{Platform: "ios", Version: "0.1.0", OS: "26.1", Bridge: 1, Engine: "0.3.0"}}
	if person == "kim" {
		o.Host = w.kimsApp
	}
	return Open(context.Background(), o)
}

// until waits for something of the state.
func until(t *testing.T, e *Engine, what string, f func(State) bool) State {
	t.Helper()
	for end := time.Now().Add(time.Minute); ; time.Sleep(10 * time.Millisecond) {
		s := e.State()
		if f(s) {
			return s
		}
		if time.Now().After(end) {
			t.Fatalf("not %s: %+v", what, s)
		}
	}
}

func done(s State) bool {
	for _, c := range s.Spaces {
		if c.State != copies.StateOK {
			return false
		}
	}
	return len(s.Spaces) > 0
}

func (w *world) keep(t *testing.T, e *Engine, space string) string {
	t.Helper()
	id, err := e.Keep(t.Context(), space)
	if err != nil {
		t.Fatal(err)
	}
	until(t, e, "a whole copy", done)
	return id
}

// get asks a route of the engine as the web app does.
func get(t *testing.T, e *Engine, path string) (int, string) {
	t.Helper()
	r, err := e.Handle(t.Context(), Request{Method: "GET", Path: "/device" + path, Header: map[string]string{"Accept": "*/*"}})
	if err != nil {
		t.Fatalf("%s: %v", path, err)
	}
	defer r.Body.Close()
	b, err := io.ReadAll(r.Body)
	if err != nil {
		t.Fatalf("%s: %v", path, err)
	}
	return r.Status, string(b)
}

// holding are the files below a folder with one of the words in them.
func holding(t *testing.T, dir string, words ...string) (out []string) {
	t.Helper()
	if err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		// (SQLite's index of its log: no contents, and Windows lets nobody read it while the database is open.)
		if strings.HasSuffix(p, "-shm") {
			return nil
		}
		b, err := os.ReadFile(p)
		for _, w := range words {
			if strings.Contains(string(b), w) {
				out = append(out, p)
			}
		}
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return out
}

// What the web app reads of a space is there without a network, also after a
// start without one; and nothing else is answered.
func TestASpaceIsReadWithoutANetwork(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	e := w.open(t, "bo")
	offers, err := e.Spaces(t.Context())
	if err != nil || len(offers) != 1 || offers[0].Space != w.bo.ID || offers[0].Size == 0 || offers[0].Kept != "" {
		t.Fatalf("%+v %v", offers, err)
	}
	id := w.keep(t, e, w.bo.ID)
	if code, b := get(t, e, "/api/spaces/"+id+"/files/"+picture); code != 200 || b != "a picture of ten thousand words" {
		t.Fatalf("the picture: %d %s", code, b)
	}
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	w.srv.CloseClientConnections()
	w.srv.Close()

	e = w.open(t, "bo")
	for path, want := range map[string]string{
		"/api/meta":                                             id,
		"/api/session":                                          `"user"`,
		"/api/prefs":                                            `{`,
		"/api/spaces":                                           id,
		"/api/notifications/unread":                             `{`,
		"/api/spaces/" + id + "/tree":                           `"pages":3`,
		"/api/spaces/" + id + "/pages":                          w.page,
		"/api/spaces/" + id + "/favorites":                      `{`,
		"/api/spaces/" + id + "/tags":                           ``,
		"/api/spaces/" + id + "/appearance":                     `{`,
		"/api/spaces/" + id + "/pages/" + w.page:                word,
		"/api/spaces/" + id + "/pages/" + w.page + "/backlinks": "Two",
		"/api/spaces/" + id + "/files/" + picture:               "ten thousand words",
		"/api/search?q=" + word:                                 w.page,
	} {
		if code, b := get(t, e, path); code != 200 || !strings.Contains(b, want) {
			t.Errorf("%s: %d %.300s", path, code, b)
		}
	}
	if code, b := get(t, e, "/api/spaces/"+id+"/pages/"+w.page+"/history"); code != 503 || !strings.Contains(b, `"not_cached"`) {
		t.Errorf("history: %d %s", code, b)
	}
	for _, r := range []struct {
		method, path string
		status       int
	}{
		{"PUT", "/device/api/spaces/" + id + "/pages/" + w.page, 403},
		{"POST", "/device/api/spaces/" + id + "/pages", 403},
		{"DELETE", "/device/api/spaces/" + id + "/pages/" + w.page, 403},
		{"OPTIONS", "/device/api/spaces", 403},
		{"GET", "/api/spaces", 404},
		{"GET", "/device/apix", 404},
		{"GET", "/device/api/../../etc", 404},
		{"GET", "/device/api/%2e%2e/%2e%2e/etc", 404},
		{"GET", "//elsewhere.test/device/api/spaces", 404},
		{"GET", "https://elsewhere.test/device/api/spaces", 404},
		{"GET", "", 404},
		{"HEAD", "/device/api/spaces", 200},
	} {
		a, err := e.Handle(t.Context(), Request{Method: r.method, Path: r.path, Header: map[string]string{"Cookie": "a=b", "Authorization": "Bearer x", "If-None-Match": "*"}})
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(a.Body)
		a.Body.Close()
		if a.Status != r.status || r.method == "HEAD" && len(b) != 0 {
			t.Errorf("%s %s: %d %s", r.method, r.path, a.Status, b)
		}
		if r.status == 403 && !strings.Contains(string(b), `"no_permission"`) {
			t.Errorf("%s %s: %s", r.method, r.path, b)
		}
		for name := range a.Header {
			if name == "Set-Cookie" {
				t.Errorf("%s %s sets a cookie", r.method, r.path)
			}
		}
	}
	r, err := e.Handle(t.Context(), Request{Method: "GET", Path: "/device/api/spaces/" + id + "/files/" + picture, Header: map[string]string{"range": "bytes=2-8"}})
	if err != nil {
		t.Fatal(err)
	}
	if b, _ := io.ReadAll(r.Body); r.Status != 206 || string(b) != "picture" {
		t.Errorf("a part: %d %s", r.Status, b)
	}
	r.Body.Close()
	// A body that is not read holds nothing up.
	if _, err := e.Handle(t.Context(), Request{Method: "GET", Path: "/device/api/spaces/" + id + "/tree"}); err != nil {
		t.Fatal(err)
	}
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, err := e.Handle(t.Context(), Request{Method: "GET", Path: "/device/api/spaces"}); !errors.Is(err, ErrClosed) {
		t.Errorf("closed: %v", err)
	}
}

// Two people on one device have nothing of each other, and a token that is of
// the other brings nothing in.
func TestTwoAccounts(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	bo, kim := w.open(t, "bo"), w.open(t, "kim")
	w.keep(t, bo, w.bo.ID)
	hers := w.keep(t, kim, w.kim.ID)
	if _, err := w.tryOpen(w.dir, "bo"); !errors.Is(err, ErrOpen) {
		t.Errorf("opened twice: %v", err)
	}
	if code, b := get(t, kim, "/api/search?q="+word); code != 200 || strings.Contains(b, w.page) {
		t.Errorf("found with the other: %d %s", code, b)
	}
	if got := holding(t, kim.root, word); len(got) != 0 {
		t.Errorf("text of the one with the other: %q", got)
	}
	if got := holding(t, w.dir, w.boApp.tok, w.kimsApp.tok); len(got) != 0 {
		t.Errorf("a token is in %q", got)
	}

	w.kimsApp.set(w.boApp.tok, nil)
	w.srv.Reset()
	if err := kim.SyncNow(t.Context()); err == nil {
		t.Error("in step with the sign-in of another")
	}
	if _, err := kim.Spaces(t.Context()); !errors.Is(err, ErrOtherPerson) {
		t.Errorf("%v", err)
	}
	if n, asked := w.srv.Count(""), w.srv.Count(copiestest.Session); n != asked && kim.State().Reason != ReasonOtherPerson {
		t.Errorf("%d requests, %d about the sign-in", n, asked)
	}
	until(t, kim, "refused", func(s State) bool { return s.Reason == ReasonOtherPerson })
	if code, _ := get(t, kim, "/api/spaces/"+hers+"/tree"); code != 200 {
		t.Errorf("what is here cannot be read: %d", code)
	}
	w.kimsApp.set(w.srv.Token("kim"), nil)
	if err := kim.SyncNow(t.Context()); err != nil {
		t.Errorf("her own again: %v", err)
	}
	until(t, kim, "going on", func(s State) bool { return s.Reason == "" && done(s) })
}

// Signing out leaves no word of the account, without a network, and wherever it
// is cut off; the other account stays whole.
func TestSignOut(t *testing.T) {
	w := newWorld(t)
	kim := w.open(t, "kim")
	hers := w.keep(t, kim, w.kim.ID)
	defer func() { step = func(string) {} }()
	for _, offline := range []bool{false, true} {
		bo := w.open(t, "bo")
		w.keep(t, bo, w.bo.ID)
		if len(holding(t, w.dir, word)) == 0 {
			t.Fatal("the text is not where the test looks")
		}
		if offline {
			w.srv.Always(copiestest.Unregister, copiestest.Fault{Drop: "before"})
		}
		// What is on the disk when the app is killed at each step.
		killed := map[string]string{}
		step = func(name string) {
			dir := filepath.Join(t.TempDir(), "killed")
			if err := os.CopyFS(dir, os.DirFS(w.dir)); err != nil {
				t.Error(err)
			}
			killed[name] = dir
		}
		begun := time.Now()
		if err := bo.SignOut(t.Context(), copies.NotAsked, ""); err != nil {
			t.Fatal(err)
		}
		if d := time.Since(begun); d > 20*time.Second {
			t.Errorf("it took %s", d)
		}
		step = func(string) {}
		if got := holding(t, w.dir, word, w.bo.ID); len(got) != 0 {
			t.Errorf("left: %q", got)
		}
		if _, err := os.Stat(bo.root); !errors.Is(err, fs.ErrNotExist) {
			t.Errorf("the folder is there: %v", err)
		}
		if got := w.srv.Registered(w.bo.ID); (got == "") == offline {
			t.Errorf("offline %v: registered %q", offline, got)
		}
		if err := bo.SignOut(t.Context(), copies.NotAsked, ""); !errors.Is(err, ErrClosed) {
			t.Errorf("twice: %v", err)
		}
		if len(killed) != 5 {
			t.Fatalf("%d steps", len(killed))
		}
		// Before the mark nothing is decided: the account is there still.
		if e, err := w.tryOpen(killed["settled"], "bo"); err != nil || len(e.State().Spaces) != 1 {
			t.Errorf("cut off before it began: %v", err)
		} else if err := e.Close(t.Context()); err != nil {
			t.Error(err)
		}
		delete(killed, "settled")
		for name, dir := range killed {
			// The next start is of either account, or none: Forget.
			var err error
			if offline {
				err = Forget(t.Context(), dir, w.srv.URL, "bo", copies.NotAsked, "")
			} else {
				var e *Engine
				if e, err = w.tryOpen(dir, "bo"); err == nil {
					if n := len(e.State().Spaces); n != 0 {
						t.Errorf("%s: %d spaces are back", name, n)
					}
					err = e.Close(t.Context())
				}
			}
			if err != nil {
				t.Errorf("%s: %v", name, err)
			}
			if got := holding(t, dir, word); len(got) != 0 {
				t.Errorf("%s: left %q", name, got)
			}
			if got := holding(t, dir, "marigold"); len(got) == 0 {
				t.Errorf("%s: the other account's text is gone", name)
			}
		}
		if code, b := get(t, kim, "/api/spaces/"+hers+"/pages"); code != 200 || !strings.Contains(b, "Kim") {
			t.Errorf("the other: %d %s", code, b)
		}
	}
	if err := Forget(t.Context(), w.dir, w.srv.URL, "kim", copies.NotAsked, ""); !errors.Is(err, ErrOpen) {
		t.Errorf("forgotten while it is open: %v", err)
	}
	if err := kim.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	for range 2 {
		if err := Forget(t.Context(), w.dir, w.srv.URL, "kim", copies.NotAsked, ""); err != nil {
			t.Fatal(err)
		}
	}
	if got := holding(t, w.dir, ""); len(got) != 0 {
		t.Errorf("left: %q", got)
	}
}

// Before the first unlock nothing is concluded, and after it the engine goes on.
func TestBeforeTheFirstUnlock(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	e := w.open(t, "bo")
	id := w.keep(t, e, w.bo.ID)
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	tok := w.boApp.tok
	w.boApp.set("", ErrNotNow)
	e = w.open(t, "bo")
	s := until(t, e, "locked", func(s State) bool { return s.Reason == ReasonLocked })
	if len(s.Spaces) != 1 || s.Spaces[0].Reason != ReasonLocked {
		t.Errorf("%+v", s)
	}
	if code, _ := get(t, e, "/api/spaces/"+id+"/pages/"+w.page); code != 200 {
		t.Errorf("%d", code)
	}
	commit(t, w.bo, map[string]string{"New.md": "---\nid: " + page.NewID(time.Now()) + "\ntitle: New\n---\nperiwinkle\n"})
	w.boApp.set(tok, nil)
	e.Event(Unlocked)
	until(t, e, "going on", func(s State) bool {
		_, b := get(t, e, "/api/search?q=periwinkle")
		return s.Reason == "" && done(s) && strings.Contains(b, "New")
	})
}

// A sign-in that the server ended stops the sync and takes nothing away that it
// was not told to.
func TestAnEndedSignIn(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	e := w.open(t, "bo")
	id := w.keep(t, e, w.bo.ID)
	w.boApp.set("", &Ended{})
	if err := e.SyncNow(t.Context()); err == nil {
		t.Error("in step without a sign-in")
	}
	until(t, e, "signed out", func(s State) bool { return len(s.Spaces) == 1 && s.Spaces[0].Reason == copies.ReasonSignedOut })
	if code, _ := get(t, e, "/api/spaces/"+id+"/tree"); code != 200 {
		t.Errorf("%d", code)
	}
}

// In the background nothing is asked, what is here can be read, and the app is
// told of what changes, not too often.
func TestInTheBackground(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	var mu sync.Mutex
	var told []time.Time
	w.changed = func() { mu.Lock(); told = append(told, time.Now()); mu.Unlock() }
	e := w.open(t, "bo")
	id := w.keep(t, e, w.bo.ID)
	if err := e.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	if n := w.sent.open.Load(); n != 0 {
		t.Errorf("%d requests are open", n)
	}
	before := w.sent.n.Load()
	if s := e.State(); s.Reason != ReasonPaused || s.Spaces[0].State != copies.StateOK {
		t.Errorf("%+v", s)
	}
	if err := e.SyncNow(t.Context()); !errors.Is(err, copies.ErrPaused) {
		t.Errorf("%v", err)
	}
	if code, _ := get(t, e, "/api/spaces/"+id+"/tree"); code != 200 {
		t.Errorf("%d", code)
	}
	if n := w.sent.n.Load() - before; n != 0 {
		t.Errorf("%d requests", n)
	}
	w.srv.Reset()
	e.Event(InFront)
	until(t, e, "asking", func(s State) bool { return s.Reason == "" && w.srv.Count(copiestest.Heads) > 0 })
	e.Event(InBackground)
	if s := e.State(); s.Reason != ReasonPaused {
		t.Errorf("%+v", s)
	}
	e.Event(InFront)
	if err := e.Drop(t.Context(), id, false); err != nil {
		t.Fatal(err)
	}
	if got := holding(t, w.dir, word); len(got) != 0 {
		t.Errorf("left of a space that is not kept: %q", got)
	}
	time.Sleep(1200 * time.Millisecond) // for the last of them
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	mu.Lock()
	defer mu.Unlock()
	if len(told) < 2 {
		t.Errorf("told %d times", len(told))
	}
	for i := 1; i < len(told); i++ {
		if d := told[i].Sub(told[i-1]); d < 400*time.Millisecond {
			t.Errorf("told again after %s", d)
		}
	}
}

// Without the room for it a space is not begun.
func TestNoRoomOnThePhone(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	w.freeDisk = func() (int64, error) { return 1 << 30, nil }
	e := w.open(t, "bo")
	if _, err := e.Keep(t.Context(), w.bo.ID); err == nil || len(e.State().Spaces) != 0 {
		t.Errorf("%v, %+v", err, e.State())
	}
}

// How long a large space takes, for the notes: set PHONE_PAGES.
func TestALargeSpace(t *testing.T) {
	n := 0
	if fmt.Sscan(os.Getenv("PHONE_PAGES"), &n); n == 0 {
		t.Skip("PHONE_PAGES is not set")
	}
	w := newWorld(t)
	files := map[string]string{}
	for i := range n {
		files[fmt.Sprintf("Folder %02d/Page %05d.md", i%50, i)] = fmt.Sprintf("---\nid: %s\ntitle: Page %05d\n---\n", page.NewID(time.Now()), i) + strings.Repeat("Some words of a page that is not short.\n", 75)
	}
	commit(t, w.bo, files)
	e := w.open(t, "bo")
	begun := time.Now()
	id, err := e.Keep(t.Context(), w.bo.ID)
	if err != nil {
		t.Fatal(err)
	}
	for !done(e.State()) {
		if time.Since(begun) > 10*time.Minute {
			t.Fatalf("%+v", e.State())
		}
		time.Sleep(50 * time.Millisecond)
	}
	t.Logf("the first copy of %d pages: %s", n, time.Since(begun))
	begun = time.Now()
	if err := e.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Logf("a pause: %s", time.Since(begun))
	for _, what := range []string{"the first tree, which makes the index", "the tree after a start", "and another"} {
		if err := e.Close(t.Context()); err != nil {
			t.Fatal(err)
		}
		begun = time.Now()
		e = w.open(t, "bo")
		t.Logf("open: %s", time.Since(begun))
		if code, b := get(t, e, "/api/spaces/"+id+"/tree"); code != 200 {
			t.Fatalf("%d %s", code, b)
		}
		t.Logf("%s: %s", what, time.Since(begun))
	}
}
