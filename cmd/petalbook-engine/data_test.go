package main

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"image"
	"image/png"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// dataEngine is an engine serving a data directory, started in this process
// with the serve command's own function, and stopped by canceling its
// context (what a signal does, and what the shell's closed pipe does: no real
// signal, which Windows has none of for a child).
type dataEngine struct {
	t      *testing.T
	base   string
	cancel context.CancelFunc
	done   chan error
	opens  atomic.Int32
	once   sync.Once
	err    error
}

func needGit(t *testing.T) {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
}

func startData(t *testing.T, dir string, mod ...func(*serveConfig)) *dataEngine {
	t.Helper()
	needGit(t)
	e := &dataEngine{t: t, done: make(chan error, 1)}
	c := serveConfig{
		data: dir, listen: "127.0.0.1:0", committer: "Test <t@example.com>",
		commitIdle: time.Hour, commitMax: time.Hour, draftIdle: time.Hour, draftMax: 2 * time.Hour,
		maxOpen: 8, spaceIdle: 10 * time.Minute,
		openHook: func(string) { e.opens.Add(1) },
	}
	for _, m := range mod {
		m(&c)
	}
	ctx, cancel := context.WithCancel(context.Background())
	e.cancel = cancel
	ready := make(chan net.Addr, 1)
	c.onReady = func(a net.Addr) { ready <- a }
	go func() { e.done <- runServe(ctx, c) }()
	select {
	case a := <-ready:
		e.base = "http://" + a.String()
	case err := <-e.done:
		cancel()
		t.Fatalf("engine stopped: %v", err)
	case <-time.After(30 * time.Second):
		cancel()
		t.Fatal("engine did not start")
	}
	t.Cleanup(func() { e.stop() })
	return e
}

// stop shuts the engine down as a signal does and returns what it returned.
func (e *dataEngine) stop() error {
	e.once.Do(func() {
		e.cancel()
		select {
		case e.err = <-e.done:
		case <-time.After(30 * time.Second):
			e.t.Error("engine did not stop")
		}
	})
	return e.err
}

// do sends a request and returns the status and the body.
func (e *dataEngine) do(method, path, body string) (int, string) {
	e.t.Helper()
	req, err := http.NewRequest(method, e.base+path, strings.NewReader(body))
	if err != nil {
		e.t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		e.t.Fatal(err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(raw)
}

// call is do with the status checked and a JSON object decoded.
func (e *dataEngine) call(method, path, body string, want int) map[string]any {
	e.t.Helper()
	code, raw := e.do(method, path, body)
	if code != want {
		e.t.Fatalf("%s %s: %d %s (want %d)", method, path, code, raw, want)
	}
	var m map[string]any
	json.Unmarshal([]byte(raw), &m)
	return m
}

type spaceInfo struct {
	ID, Name, Inbox, Path string
	Personal              bool
}

func (e *dataEngine) spaces() []spaceInfo {
	e.t.Helper()
	_, raw := e.do("GET", "/api/spaces", "")
	var out struct {
		Spaces []spaceInfo `json:"spaces"`
	}
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		e.t.Fatalf("%s: %v", raw, err)
	}
	return out.Spaces
}

func (e *dataEngine) find(name string) spaceInfo {
	e.t.Helper()
	for _, s := range e.spaces() {
		if s.Name == name {
			return s
		}
	}
	e.t.Fatalf("no space %q in %+v", name, e.spaces())
	return spaceInfo{}
}

func (e *dataEngine) newSpace(name string) spaceInfo {
	e.t.Helper()
	m := e.call("POST", "/api/spaces", `{"name":`+quote(name)+`}`, 201)
	if m["managed"] != true {
		e.t.Fatalf("a space the engine made is not managed: %v", m)
	}
	return spaceInfo{ID: m["id"].(string), Name: m["name"].(string), Path: m["path"].(string)}
}

func (e *dataEngine) writePage(id, title string) string {
	e.t.Helper()
	m := e.call("POST", "/api/spaces/"+id+"/pages", `{"meta":{"title":`+quote(title)+`},"body":"body of `+title+`\n"}`, 201)
	return m["id"].(string)
}

func quote(s string) string { b, _ := json.Marshal(s); return string(b) }

func gitShow(t *testing.T, dir, rev string) (string, error) {
	t.Helper()
	out, err := exec.Command("git", "-C", dir, "show", rev).Output()
	return string(out), err
}

func dataDir(t *testing.T) string {
	// Non-ASCII with a space, as a person's folder may be.
	return filepath.Join(t.TempDir(), "数据 dir")
}

func TestDataFirstStartSeedsOneSpaceAndNeverAgain(t *testing.T) {
	dir := dataDir(t)
	e := startData(t, dir)
	list := e.spaces()
	if len(list) != 1 || list[0].Name != "My notes" || !list[0].Personal || list[0].Inbox != "Inbox" {
		t.Fatalf("%+v", list)
	}
	want := filepath.Join(dir, "spaces", list[0].ID)
	if list[0].Path != want {
		t.Fatalf("path %q, want %q", list[0].Path, want)
	}
	if e.opens.Load() != 0 {
		t.Fatalf("listing opened %d spaces", e.opens.Load())
	}
	sess := e.call("GET", "/api/session", "", 200)
	// What this engine can do with a space is said, so that the interface does not ask what it runs on.
	if loc, _ := sess["local"].(map[string]any); loc["multiSpace"] != true || loc["folders"] != true || loc["sync"] != true || sess["mode"] != "single" {
		t.Fatalf("%v", sess)
	}
	// The language of the single-user session (docs/api.md, "Languages"): the default is en-US, and the built-in user
	// has no account to keep a language in.
	if user, _ := sess["user"].(map[string]any); sess["defaultLanguage"] != "en-US" || user["lang"] != "" {
		t.Fatalf("the session says %v", sess)
	}
	for _, p := range []string{".petalbook-lock", "local.db", filepath.Join("state", list[0].ID), filepath.Join("spaces", list[0].ID, ".git")} {
		if _, err := os.Stat(filepath.Join(dir, p)); err != nil {
			t.Errorf("%s: %v", p, err)
		}
	}
	if err := e.stop(); err != nil {
		t.Fatal(err)
	}
	// A second start finds it and makes no other.
	e = startData(t, dir)
	if l := e.spaces(); len(l) != 1 || l[0].ID != list[0].ID {
		t.Fatalf("%+v", l)
	}
	// Removing every space does not bring "My notes" back.
	e.call("DELETE", "/api/spaces/"+list[0].ID, "", 204)
	if err := e.stop(); err != nil {
		t.Fatal(err)
	}
	e = startData(t, dir)
	if l := e.spaces(); len(l) != 0 {
		t.Fatalf("re-seeded: %+v", l)
	}
	if code, raw := e.do("GET", "/api/prefs", ""); code != 200 {
		t.Fatalf("prefs with no space: %d %s", code, raw)
	}
}

func TestDataSessionOfASingleSpaceEngineHasNoLocalField(t *testing.T) {
	needGit(t)
	// The --space engine's session and routes are what they were.
	e := startFixed(t)
	sess := e.call("GET", "/api/session", "", 200)
	if _, ok := sess["local"]; ok {
		t.Fatalf("%v", sess)
	}
	if code, _ := e.do("POST", "/api/spaces", `{"name":"x"}`); code != 404 {
		t.Fatalf("POST /api/spaces: %d", code)
	}
	if code, _ := e.do("DELETE", "/api/spaces/default", ""); code != 404 && code != 405 {
		t.Fatalf("DELETE /api/spaces/default: %d", code)
	}
	if code, _ := e.do("PATCH", "/api/spaces/default", `{"name":"x"}`); code != 404 && code != 405 {
		t.Fatalf("PATCH /api/spaces/default: %d", code)
	}
	if sp := e.spaces(); len(sp) != 1 || sp[0].Path != "" {
		t.Fatalf("%+v", sp)
	}
}

func startFixed(t *testing.T) *dataEngine {
	t.Helper()
	return startData(t, "", func(c *serveConfig) {
		c.data = ""
		c.space = filepath.Join(t.TempDir(), "notes")
		c.stateDir = t.TempDir()
	})
}

func TestDataSpacesSurviveARestartAndListingOpensNothing(t *testing.T) {
	dir := dataDir(t)
	e := startData(t, dir)
	a, b := e.newSpace("笔记"), e.newSpace("Work")
	pa, pb := e.writePage(a.ID, "In A"), e.writePage(b.ID, "In B")
	if e.opens.Load() != 2 {
		t.Fatalf("two spaces used, %d opens", e.opens.Load())
	}
	// Stopping commits what both open spaces had pending.
	if err := e.stop(); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		sp   spaceInfo
		file string
	}{{a, "In A.md"}, {b, "In B.md"}} {
		out, err := gitShow(t, c.sp.Path, "HEAD:"+c.file)
		if err != nil || !strings.Contains(out, "body of") {
			t.Fatalf("%s not committed at shutdown: %q %v", c.file, out, err)
		}
	}

	e = startData(t, dir)
	names := map[string]bool{}
	for _, s := range e.spaces() {
		names[s.Name] = true
	}
	e.do("GET", "/api/meta", "")
	e.do("GET", "/api/session", "")
	if !names["My notes"] || !names["笔记"] || !names["Work"] || len(names) != 3 {
		t.Fatalf("%v", names)
	}
	if e.opens.Load() != 0 {
		t.Fatalf("listing opened %d spaces", e.opens.Load())
	}
	// A space is opened by the first request that needs it, and has its data.
	if m := e.call("GET", "/api/spaces/"+a.ID+"/pages/"+pa, "", 200); !strings.Contains(m["body"].(string), "In A") {
		t.Fatalf("%v", m)
	}
	if e.opens.Load() != 1 {
		t.Fatalf("%d opens", e.opens.Load())
	}
	if m := e.call("GET", "/api/spaces/"+b.ID+"/pages/"+pb, "", 200); !strings.Contains(m["body"].(string), "In B") {
		t.Fatalf("%v", m)
	}
}

func TestDataRenameKeepsSpaceYmlAndRegistryInAgreement(t *testing.T) {
	dir := dataDir(t)
	e := startData(t, dir)
	s := e.newSpace("Before")
	m := e.call("PATCH", "/api/spaces/"+s.ID, `{"name":"  After 改名 "}`, 200)
	if m["name"] != "After 改名" || m["inbox"] != "Inbox" {
		t.Fatalf("%v", m)
	}
	yml, err := os.ReadFile(filepath.Join(s.Path, ".petalbook", "space.yml"))
	if err != nil || !strings.Contains(string(yml), "After 改名") || strings.Contains(string(yml), "Before") {
		t.Fatalf("space.yml: %q %v", yml, err)
	}
	if got := e.find("After 改名"); got.ID != s.ID {
		t.Fatalf("%+v", got)
	}
	// Inbox alone is the registry's, and needs no open space.
	opens := e.opens.Load()
	e.call("PATCH", "/api/spaces/"+s.ID, `{"inbox":"Quick"}`, 200)
	if e.opens.Load() != opens {
		t.Fatal("changing the inbox opened a space")
	}
	for _, bad := range []string{`{}`, `{"name":""}`, `{"name":"a\nb"}`, `{"inbox":"../x"}`, `{"name":"` + strings.Repeat("x", 81) + `"}`} {
		if code, raw := e.do("PATCH", "/api/spaces/"+s.ID, bad); code != 400 || !strings.Contains(raw, `"invalid"`) {
			t.Errorf("%s: %d %s", bad, code, raw)
		}
	}
	if code, _ := e.do("PATCH", "/api/spaces/NOSUCHSPACE", `{"name":"x"}`); code != 404 {
		t.Fatalf("%d", code)
	}
	if err := e.stop(); err != nil {
		t.Fatal(err)
	}
	// The registry kept both across the restart.
	e = startData(t, dir)
	got := e.find("After 改名")
	if got.ID != s.ID || got.Inbox != "Quick" {
		t.Fatalf("%+v", got)
	}
}

func TestDataRemoveKeepsTheFolderAndFilesDeleteDeletesIt(t *testing.T) {
	dir := dataDir(t)
	e := startData(t, dir)
	keep, gone := e.newSpace("Keep"), e.newSpace("Gone")
	e.writePage(keep.ID, "Page")
	e.writePage(gone.ID, "Page")
	// A read-only file in a read-only folder, as Git's objects are: deleting
	// the files has to get past that on every system.
	locked := filepath.Join(gone.Path, "locked")
	if err := os.MkdirAll(locked, 0o755); err != nil {
		t.Fatal(err)
	}
	f := filepath.Join(locked, "ro.txt")
	if err := os.WriteFile(f, []byte("x"), 0o400); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(locked, 0o500); err != nil {
		t.Fatal(err)
	}

	e.call("DELETE", "/api/spaces/"+keep.ID, "", 204)
	if _, err := os.Stat(filepath.Join(keep.Path, "Page.md")); err != nil {
		t.Fatalf("the folder was not kept: %v", err)
	}
	if _, err := os.Stat(filepath.Join(keep.Path, ".git")); err != nil {
		t.Fatalf("the repository was not kept: %v", err)
	}
	// Closing committed what was pending before the space was forgotten.
	if out, err := gitShow(t, keep.Path, "HEAD:Page.md"); err != nil || !strings.Contains(out, "body of Page") {
		t.Fatalf("pending write lost: %q %v", out, err)
	}
	if _, err := os.Stat(filepath.Join(dir, "state", keep.ID)); !os.IsNotExist(err) {
		t.Fatalf("state folder: %v", err)
	}
	if code, _ := e.do("GET", "/api/spaces/"+keep.ID+"/pages", ""); code != 404 {
		t.Fatalf("a removed space answers %d", code)
	}
	if code, _ := e.do("DELETE", "/api/spaces/"+keep.ID, ""); code != 404 {
		t.Fatalf("removing twice: %d", code)
	}
	if code, raw := e.do("DELETE", "/api/spaces/"+gone.ID+"?files=yes", ""); code != 400 {
		t.Fatalf("%d %s", code, raw)
	}
	e.call("DELETE", "/api/spaces/"+gone.ID+"?files=delete", "", 204)
	if _, err := os.Stat(gone.Path); !os.IsNotExist(err) {
		t.Fatalf("files=delete left the folder: %v", err)
	}
	// The one that was personal goes too: another takes its place.
	personal := e.spaces()[0]
	if !personal.Personal || personal.Name != "My notes" {
		t.Fatalf("%+v", e.spaces())
	}
	other := e.newSpace("Other")
	e.call("DELETE", "/api/spaces/"+personal.ID, "", 204)
	if l := e.spaces(); len(l) != 1 || l[0].ID != other.ID || !l[0].Personal {
		t.Fatalf("%+v", l)
	}
	if _, err := os.Stat(personal.Path); err != nil {
		t.Fatalf("kept folder: %v", err)
	}
}

func TestDataFilesDeleteIsRefusedForAnAdoptedFolder(t *testing.T) {
	e := startData(t, dataDir(t))
	folder := filepath.Join(t.TempDir(), "我的 folder")
	if err := os.MkdirAll(folder, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(folder, "Note.md"), []byte("# Note\n\nhello\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	m := e.call("POST", "/api/spaces", `{"path":`+quote(folder)+`,"name":"Mine"}`, 201)
	id := m["id"].(string)
	real, _ := filepath.EvalSymlinks(folder)
	if _, ok := m["managed"]; ok {
		t.Fatalf("an adopted folder is managed: %v", m)
	}
	if m["path"] != real || m["name"] != "Mine" {
		t.Fatalf("%v", m)
	}
	if _, err := os.Stat(filepath.Join(folder, ".git")); err != nil {
		t.Fatalf("the folder was not made a repository: %v", err)
	}
	if code, raw := e.do("DELETE", "/api/spaces/"+id+"?files=delete", ""); code != 409 || !strings.Contains(raw, `"external_path"`) {
		t.Fatalf("%d %s", code, raw)
	}
	if e.find("Mine").ID != id {
		t.Fatal("the refused removal forgot the space")
	}
	e.call("DELETE", "/api/spaces/"+id, "", 204)
	if _, err := os.Stat(filepath.Join(folder, "Note.md")); err != nil {
		t.Fatalf("forgetting deleted the person's file: %v", err)
	}
	// Forgotten, the same folder may be adopted again.
	e.call("POST", "/api/spaces", `{"path":`+quote(folder)+`}`, 201)
}

func TestDataAdoptRefusals(t *testing.T) {
	e := startData(t, dataDir(t))
	tmp := t.TempDir()
	mk := func(parts ...string) string {
		p := filepath.Join(append([]string{tmp}, parts...)...)
		if err := os.MkdirAll(p, 0o755); err != nil {
			t.Fatal(err)
		}
		return p
	}
	root := tmp
	for filepath.Dir(root) != root {
		root = filepath.Dir(root)
	}
	home := mk("home", "me")
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	file := filepath.Join(mk("files"), "a.txt")
	os.WriteFile(file, []byte("x"), 0o644)

	adopted := mk("adopted", "inner")
	e.call("POST", "/api/spaces", `{"path":`+quote(adopted)+`}`, 201)
	own := e.find("My notes")
	nested := filepath.Join(own.Path, "sub")
	os.MkdirAll(nested, 0o755)

	refuse := func(what, path string, want int, code string) {
		t.Helper()
		c, raw := e.do("POST", "/api/spaces", `{"path":`+quote(path)+`}`)
		if c != want || !strings.Contains(raw, `"`+code+`"`) {
			t.Errorf("%s: %d %s (want %d %s)", what, c, raw, want, code)
		}
	}
	refuse("nonexistent", filepath.Join(tmp, "nope"), 400, "invalid")
	refuse("relative", "relative/dir", 400, "invalid")
	refuse("a file", file, 400, "invalid")
	refuse("the file system root", root, 400, "invalid")
	refuse("the home directory", home, 400, "invalid")
	refuse("a folder holding the home directory", filepath.Dir(home), 400, "invalid")
	refuse("inside an engine-made space", nested, 400, "invalid")
	refuse("inside an adopted space", mk("adopted", "inner", "deeper"), 400, "invalid")
	refuse("holding an adopted space", mk("adopted"), 400, "invalid")
	refuse("the data directory", e.dataDirOf(), 400, "invalid")
	refuse("holding the data directory", filepath.Dir(e.dataDirOf()), 400, "invalid")
	refuse("the same folder again", adopted, 409, "exists")
	// The same folder spelled another way is the same folder.
	refuse("the same folder through a dot segment", filepath.Join(adopted, "..", "inner"), 409, "exists")
	if runtime.GOOS != "windows" {
		link := filepath.Join(tmp, "link")
		if err := os.Symlink(adopted, link); err == nil {
			refuse("the same folder through a link", link, 409, "exists")
		}
	}
	if n := len(e.spaces()); n != 2 {
		t.Fatalf("%d spaces after the refusals", n)
	}
}

func (e *dataEngine) dataDirOf() string { return filepath.Dir(filepath.Dir(e.find("My notes").Path)) }

func TestDataSecondEngineOnTheSameDirectoryFails(t *testing.T) {
	needGit(t)
	dir := dataDir(t)
	first := startData(t, dir)
	err := runServe(context.Background(), serveConfig{data: dir, listen: "127.0.0.1:0", maxOpen: 8, spaceIdle: time.Minute})
	if err == nil || !strings.Contains(err.Error(), "another PetalBook process is using the directory") {
		t.Fatalf("%v", err)
	}
	// The first is unharmed, and the lock is let go when it stops.
	if len(first.spaces()) != 1 {
		t.Fatal("the first engine was harmed")
	}
	first.stop()
	startData(t, dir)
}

func TestDataShutdownCommitsPendingWritesInTwoOpenSpaces(t *testing.T) {
	dir := dataDir(t)
	e := startData(t, dir)
	a, b := e.newSpace("One"), e.newSpace("Two")
	e.writePage(a.ID, "Alpha")
	id := e.writePage(b.ID, "Beta")
	// A draft that is not yet due is kept, not written.
	e.call("PUT", "/api/spaces/"+b.ID+"/pages/"+id+"/draft", `{"baseRev":"`+e.call("GET", "/api/spaces/"+b.ID+"/pages/"+id, "", 200)["rev"].(string)+`","meta":{"title":"Beta"},"body":"typed\n"}`, 200)
	if err := e.stop(); err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct{ dir, file string }{{a.Path, "Alpha.md"}, {b.Path, "Beta.md"}} {
		if out, err := gitShow(t, c.dir, "HEAD:"+c.file); err != nil || !strings.Contains(out, "body of") {
			t.Fatalf("%s: %q %v", c.file, out, err)
		}
	}
	if b, _ := os.ReadFile(filepath.Join(b.Path, "Beta.md")); strings.Contains(string(b), "typed") {
		t.Fatal("the draft was forced into the file")
	}
	// The draft waits in the state for the next run.
	e = startData(t, dir)
	if m := e.call("GET", "/api/spaces/"+b.ID+"/pages/"+id, "", 200); m["draft"] == nil {
		t.Fatalf("the draft was lost: %v", m)
	}
}

func TestDataIdleSpaceClosesAndReopensWithItsData(t *testing.T) {
	e := startData(t, dataDir(t), func(c *serveConfig) {
		c.spaceIdle, c.spaceTick = 150*time.Millisecond, 20*time.Millisecond
	})
	s := e.newSpace("Idle")
	pid := e.writePage(s.ID, "Kept")
	if e.opens.Load() != 1 {
		t.Fatalf("%d opens", e.opens.Load())
	}
	// With nobody using it, the space is closed after --space-idle, and
	// closing commits.
	deadline := time.Now().Add(20 * time.Second)
	for {
		if _, err := gitShow(t, s.Path, "HEAD:Kept.md"); err == nil {
			break
		}
		if time.Now().After(deadline) {
			t.Fatal("the idle space was not closed")
		}
		time.Sleep(50 * time.Millisecond)
	}
	m := e.call("GET", "/api/spaces/"+s.ID+"/pages/"+pid, "", 200)
	if !strings.Contains(m["body"].(string), "body of Kept") {
		t.Fatalf("%v", m)
	}
	if e.opens.Load() != 2 {
		t.Fatalf("a closed space is opened again by the next request: %d opens", e.opens.Load())
	}
}

func TestDataOrphanStateIsCleanedAndOrphanSpacesAreNot(t *testing.T) {
	dir := dataDir(t)
	e := startData(t, dir)
	e.stop()
	orphanState := filepath.Join(dir, "state", "ORPHAN0000")
	orphanSpace := filepath.Join(dir, "spaces", "ORPHAN0000")
	for _, d := range []string{orphanState, orphanSpace} {
		if err := os.MkdirAll(d, 0o755); err != nil {
			t.Fatal(err)
		}
	}
	os.WriteFile(filepath.Join(orphanSpace, "keep.md"), []byte("mine"), 0o644)
	e = startData(t, dir)
	if _, err := os.Stat(orphanState); !os.IsNotExist(err) {
		t.Fatalf("orphan state kept: %v", err)
	}
	if _, err := os.Stat(filepath.Join(orphanSpace, "keep.md")); err != nil {
		t.Fatalf("orphan space touched: %v", err)
	}
	if len(e.spaces()) != 1 {
		t.Fatalf("%+v", e.spaces())
	}
}

func TestDataAppLaunchWorksWithData(t *testing.T) {
	needGit(t)
	secret := base64.RawURLEncoding.EncodeToString(make([]byte, 32))
	pr, pw := io.Pipe()
	var out strings.Builder
	var mu sync.Mutex
	ready := make(chan net.Addr, 1)
	done := make(chan error, 1)
	go func() {
		done <- runServe(context.Background(), serveConfig{
			data: dataDir(t), listen: "127.0.0.1:0", committer: "Test <t@example.com>", maxOpen: 8, spaceIdle: time.Minute,
			appLaunch: true, stdin: pr, stdout: writerFunc(func(b []byte) (int, error) { mu.Lock(); defer mu.Unlock(); return out.Write(b) }),
			onReady: func(a net.Addr) { ready <- a },
		})
	}()
	io.WriteString(pw, secret+"\n")
	select {
	case <-ready:
	case err := <-done:
		t.Fatalf("%v", err)
	case <-time.After(30 * time.Second):
		t.Fatal("no start")
	}
	pw.Close() // the shell's end of file: the normal stop
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("did not stop at the end of file")
	}
	mu.Lock()
	defer mu.Unlock()
	if !strings.Contains(out.String(), `"ready"`) {
		t.Fatalf("%q", out.String())
	}
}

type writerFunc func([]byte) (int, error)

func (f writerFunc) Write(b []byte) (int, error) { return f(b) }

func TestDataFlagsAreChecked(t *testing.T) {
	d := dataDir(t)
	for _, tc := range []struct {
		args []string
		want string
	}{
		{[]string{"--data", d, "--space", d}, "--data serves several spaces"},
		{[]string{"--data", d, "--state-dir", d}, "--data serves several spaces"},
		{[]string{"--data", d, "--name", "x"}, "--data serves several spaces"},
		{[]string{"--data", d, "--max-open", "0"}, "--max-open"},
		{[]string{"--data", d, "--space-idle", "0s"}, "--space-idle"},
	} {
		args := append([]string{"serve", "--listen", "127.0.0.1:0"}, tc.args...)
		if _, err := run(t, args...); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%v: %v", tc.args, err)
		}
	}
	// The environment reaches the new flags as it reaches the others.
	t.Setenv("PETALBOOK_MAX_OPEN", "0")
	if _, err := run(t, "serve", "--data", d, "--listen", "127.0.0.1:0"); err == nil || !strings.Contains(err.Error(), "--max-open") {
		t.Errorf("PETALBOOK_MAX_OPEN: %v", err)
	}
}

// A space's icon is in its repository: the list shows it after a restart
// without opening the space, and the image is served from the space's folder.
func TestDataSpaceIconsAreListedWithoutOpeningSpaces(t *testing.T) {
	dir := dataDir(t)
	e := startData(t, dir)
	a, b := e.newSpace("Flowers"), e.newSpace("Pictures")
	e.call("PUT", "/api/spaces/"+a.ID+"/icon", `{"emoji":"🌸"}`, 200)
	var pic bytes.Buffer
	m := image.NewNRGBA(image.Rect(0, 0, 32, 32))
	for i := range m.Pix {
		m.Pix[i] = 0xff
	}
	png.Encode(&pic, m)
	req, _ := http.NewRequest("PUT", e.base+"/api/spaces/"+b.ID+"/icon", &pic)
	req.Header.Set("Content-Type", "image/png")
	resp, err := http.DefaultClient.Do(req)
	if err != nil || resp.StatusCode != 200 {
		t.Fatalf("PUT image: %v %v", resp, err)
	}
	resp.Body.Close()
	if err := e.stop(); err != nil {
		t.Fatal(err)
	}

	e = startData(t, dir)
	_, raw := e.do("GET", "/api/spaces", "")
	var out struct {
		Spaces []struct {
			ID   string
			Name string
			Icon map[string]string
		}
	}
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		t.Fatal(err)
	}
	icons := map[string]map[string]string{}
	for _, s := range out.Spaces {
		icons[s.Name] = s.Icon
	}
	if icons["Flowers"]["emoji"] != "🌸" || !strings.HasPrefix(icons["Pictures"]["url"], "/api/avatars/spaces/"+b.ID+"?v=") || icons["My notes"] != nil {
		t.Fatalf("icons %v\n%s", icons, raw)
	}
	if e.opens.Load() != 0 {
		t.Fatalf("listing opened %d spaces", e.opens.Load())
	}
	r, err := http.Get(e.base + icons["Pictures"]["url"])
	if err != nil || r.StatusCode != 200 || r.Header.Get("Content-Type") != "image/png" {
		t.Fatalf("image: %v %v", r, err)
	}
	r.Body.Close()
}

func TestSecondEngineOnTheSameSpaceFailsAndALaterOneWaits(t *testing.T) {
	needGit(t)
	dir := t.TempDir()
	// A repository already exists, so the lock is in its .git.
	startSpace := func() (stop func() error) {
		ctx, cancel := context.WithCancel(context.Background())
		done := make(chan error, 1)
		ready := make(chan struct{})
		go func() {
			done <- runServe(ctx, serveConfig{space: dir, listen: "127.0.0.1:0", committer: "Test <t@example.com>", onReady: func(net.Addr) { close(ready) }})
		}()
		select {
		case <-ready:
		case err := <-done:
			t.Fatalf("serve: %v", err)
		case <-time.After(30 * time.Second):
			t.Fatal("serve did not start")
		}
		return func() error { cancel(); return <-done }
	}
	stop := startSpace()
	err := runServe(context.Background(), serveConfig{space: dir, listen: "127.0.0.1:0"})
	if err == nil || !strings.Contains(err.Error(), "another PetalBook process is using the directory") {
		t.Fatalf("%v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, ".git", ".petalbook-lock")); err != nil {
		t.Fatal(err)
	}
	// The work tree holds none of it.
	if _, err := os.Stat(filepath.Join(dir, ".petalbook-lock")); err == nil {
		t.Fatal("lock file in the work tree")
	}
	// One that waits gets in once the first has stopped.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	ready := make(chan struct{})
	done := make(chan error, 1)
	go func() {
		done <- runServe(ctx, serveConfig{space: dir, listen: "127.0.0.1:0", committer: "Test <t@example.com>", lockWait: 30 * time.Second, onReady: func(net.Addr) { close(ready) }})
	}()
	time.Sleep(500 * time.Millisecond)
	if err := stop(); err != nil {
		t.Fatal(err)
	}
	select {
	case <-ready:
	case err := <-done:
		t.Fatalf("the waiting engine: %v", err)
	case <-time.After(30 * time.Second):
		t.Fatal("the waiting engine did not start")
	}
	cancel()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}
