package main

import (
	"bytes"
	"encoding/json"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"golang.org/x/crypto/ssh"

	"petalbook.app/core/internal/secretfile"
)

// The person's own repository, over HTTP: a space connected to a bare
// repository on this machine (the hidden --allow-local-remote flag lets a path
// stand for an address, which the engine otherwise refuses), by token.

const testToken = "tok-9f2c71-SECRET-value"

// lockedBuf is a log the engine writes while the test reads it.
type lockedBuf struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuf) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lockedBuf) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

func gitIn(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_NOSYSTEM=1",
		"GIT_AUTHOR_NAME=T", "GIT_AUTHOR_EMAIL=t@example.com", "GIT_COMMITTER_NAME=T", "GIT_COMMITTER_EMAIL=t@example.com")
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

func bareRepo(t *testing.T) string {
	t.Helper()
	needGit(t)
	dir := filepath.Join(t.TempDir(), "remote.git")
	gitIn(t, t.TempDir(), "init", "--bare", "--quiet", "-b", "main", dir)
	// A remote address has no backslashes: on Windows the path is given with
	// forward slashes (C:/…), which git takes as the same path.
	return filepath.ToSlash(dir)
}

// remoteEngine starts an engine that may be connected to a path.
func remoteEngine(t *testing.T, dir string, log *lockedBuf, mod ...func(*serveConfig)) *dataEngine {
	t.Helper()
	return startData(t, dir, append([]func(*serveConfig){func(c *serveConfig) {
		c.allowLocalRemote = true
		if log != nil {
			c.logger = slog.New(slog.NewTextHandler(log, nil))
		}
	}}, mod...)...)
}

func putBody(url string) string {
	return `{"url":` + quote(url) + `,"branch":"main","credential":{"type":"token","token":"` + testToken + `"}}`
}

func waitFor(t *testing.T, what string, ok func() bool) {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for !ok() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out waiting for %s", what)
		}
		time.Sleep(25 * time.Millisecond)
	}
}

// pageTitles lists the titles of a space's pages.
func (e *dataEngine) pageTitles(id string) []string {
	e.t.Helper()
	m := e.call("GET", "/api/spaces/"+id+"/pages", "", 200)
	var out []string
	items, _ := m["items"].([]any)
	for _, it := range items {
		if p, ok := it.(map[string]any); ok {
			if title, _ := p["title"].(string); title != "" {
				out = append(out, title)
			} else if meta, _ := p["meta"].(map[string]any); meta != nil {
				title, _ := meta["title"].(string)
				out = append(out, title)
			}
		}
	}
	return out
}

func hasTitle(titles []string, sub string) bool {
	for _, s := range titles {
		if strings.Contains(s, sub) {
			return true
		}
	}
	return false
}

// editBody changes the body of a page the way the web app saves it.
func (e *dataEngine) editBody(space, id, body string) {
	e.t.Helper()
	p := e.call("GET", "/api/spaces/"+space+"/pages/"+id, "", 200)
	req, _ := json.Marshal(map[string]any{"baseRev": p["rev"], "meta": p["meta"], "body": body})
	e.call("PUT", "/api/spaces/"+space+"/pages/"+id, string(req), 200)
}

func (e *dataEngine) syncState(id string) string {
	e.t.Helper()
	_, raw := e.do("GET", "/api/spaces", "")
	var out struct {
		Spaces []struct{ ID, Sync string } `json:"spaces"`
	}
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		e.t.Fatal(err)
	}
	for _, s := range out.Spaces {
		if s.ID == id {
			return s.Sync
		}
	}
	e.t.Fatalf("no space %s", id)
	return ""
}

func TestRemoteConnectSyncConflictJoinAndDisconnect(t *testing.T) {
	bare := bareRepo(t)
	var logA, logB lockedBuf
	a := remoteEngine(t, dataDir(t), &logA, func(c *serveConfig) { c.syncEvery = 0 })
	s := a.newSpace("Shared")
	if a.syncState(s.ID) != "local" {
		t.Fatalf("a new space is %q", a.syncState(s.ID))
	}
	if code, _ := a.do("GET", "/api/spaces/"+s.ID+"/remote", ""); code != 404 {
		t.Fatalf("a local space's remote: %d", code)
	}
	pid := a.call("POST", "/api/spaces/"+s.ID+"/pages", `{"meta":{"title":"Shared page"},"body":"one\ntwo\nthree\n"}`, 201)["id"].(string)

	// Connect: the first sync pushes what the space has.
	m := a.call("PUT", "/api/spaces/"+s.ID+"/remote", putBody(bare), 200)
	cred, _ := m["credential"].(map[string]any)
	if m["state"] != "ok" || m["provider"] != "git" || cred["type"] != "token" || cred["username"] != "x-access-token" || m["url"] != bare {
		t.Fatalf("%v", m)
	}
	if res, _ := m["result"].(map[string]any); res == nil || res["state"] != "pushed" {
		t.Fatalf("first sync: %v", m["result"])
	}
	if a.syncState(s.ID) != "ok" {
		t.Fatalf("the list says %q", a.syncState(s.ID))
	}
	if !strings.Contains(gitIn(t, bare, "show", "main:Shared page.md"), "three") {
		t.Fatal("the page is not in the repository")
	}
	got := a.call("GET", "/api/spaces/"+s.ID+"/remote", "", 200)
	if got["state"] != "ok" || got["lastSync"] == nil {
		t.Fatalf("%v", got)
	}
	if _, raw := a.do("GET", "/api/spaces/"+s.ID+"/remote", ""); strings.Contains(raw, testToken) {
		t.Fatal("the token is returned")
	}

	// A second engine joins the repository: it is cloned into a new space.
	b := remoteEngine(t, dataDir(t), &logB, func(c *serveConfig) { c.syncEvery = 0 })
	bsp := b.call("POST", "/api/spaces", `{"name":"Asked for","remote":`+putBody(bare)+`}`, 201)
	bid := bsp["id"].(string)
	// The repository is a space already (it has the space.yml of A's), so it
	// keeps its name, not the one asked for.
	if bsp["name"] != "Shared" || b.syncState(bid) != "ok" {
		t.Fatalf("%v %q", bsp, b.syncState(bid))
	}
	if !hasTitle(b.pageTitles(bid), "Shared page") {
		t.Fatalf("the clone has %v", b.pageTitles(bid))
	}
	bp := b.call("GET", "/api/spaces/"+bid+"/remote", "", 200)
	if bp["url"] != bare {
		t.Fatalf("%v", bp)
	}

	// Both change the same line. A reaches the repository first.
	a.editBody(s.ID, pid, "one\nfrom A\nthree\n")
	m = a.call("POST", "/api/spaces/"+s.ID+"/remote/sync", "", 200)
	if res, _ := m["result"].(map[string]any); res == nil || res["state"] != "pushed" {
		t.Fatalf("A: %v", m)
	}
	var bpid string
	for _, p := range b.call("GET", "/api/spaces/"+bid+"/pages", "", 200)["items"].([]any) {
		bpid = p.(map[string]any)["id"].(string)
	}
	b.editBody(bid, bpid, "one\nfrom B\nthree\n")
	m = b.call("POST", "/api/spaces/"+bid+"/remote/sync", "", 200)
	res, _ := m["result"].(map[string]any)
	if res == nil || res["state"] != "merged" || res["conflictPages"] != float64(1) || m["conflicts"] != float64(1) {
		t.Fatalf("B's sync: %v", m)
	}
	conf, _ := res["conflicts"].([]any)
	if len(conf) != 1 {
		t.Fatalf("%v", res)
	}
	c0 := conf[0].(map[string]any)
	if c0["kind"] != "body" || c0["id"] != bpid || c0["copyPath"] == "" || c0["copyId"] == "" {
		t.Fatalf("%v", c0)
	}
	if !hasTitle(b.pageTitles(bid), "conflict copy") {
		t.Fatalf("no conflict copy in %v", b.pageTitles(bid))
	}
	// B's own version is kept in the page; the notice stays in GET.
	if g := b.call("GET", "/api/spaces/"+bid+"/remote", "", 200); g["conflicts"] != float64(1) {
		t.Fatalf("%v", g)
	}
	// And B's merge reaches A.
	a.call("POST", "/api/spaces/"+s.ID+"/remote/sync", "", 200)
	if !hasTitle(a.pageTitles(s.ID), "conflict copy") {
		t.Fatalf("A has %v", a.pageTitles(s.ID))
	}

	// Disconnect: the space is local again, the credentials are gone, the
	// repository is as it was.
	credDir := filepath.Join(a.dataDirOf(), "state", s.ID, "remote")
	if _, err := os.Stat(filepath.Join(credDir, "token")); err != nil {
		t.Fatal(err)
	}
	head := gitIn(t, bare, "rev-parse", "main")
	a.call("DELETE", "/api/spaces/"+s.ID+"/remote", "", 204)
	if code, _ := a.do("GET", "/api/spaces/"+s.ID+"/remote", ""); code != 404 {
		t.Fatalf("after disconnect: %d", code)
	}
	if code, _ := a.do("DELETE", "/api/spaces/"+s.ID+"/remote", ""); code != 404 {
		t.Fatalf("a second disconnect: %d", code)
	}
	if code, _ := a.do("POST", "/api/spaces/"+s.ID+"/remote/sync", ""); code != 404 {
		t.Fatalf("sync of a local space: %d", code)
	}
	if a.syncState(s.ID) != "local" {
		t.Fatalf("the list says %q", a.syncState(s.ID))
	}
	if _, err := os.Stat(filepath.Join(credDir, "token")); !os.IsNotExist(err) {
		t.Fatalf("the token file stays: %v", err)
	}
	if gitIn(t, bare, "rev-parse", "main") != head {
		t.Fatal("disconnecting changed the repository")
	}
	if a.syncState(s.ID) != "local" || len(a.pageTitles(s.ID)) != 2 {
		t.Fatalf("the space keeps its pages: %v", a.pageTitles(s.ID))
	}

	// Removing a space that is connected closes it with a last sync, and takes
	// its credentials with its state.
	bcred := filepath.Join(b.dataDirOf(), "state", bid, "remote")
	b.call("DELETE", "/api/spaces/"+bid, "", 204)
	if _, err := os.Stat(bcred); !os.IsNotExist(err) {
		t.Fatalf("credentials stay after removing a connected space: %v", err)
	}

	// No secret in what the engines said.
	for _, l := range []*lockedBuf{&logA, &logB} {
		if strings.Contains(l.String(), testToken) {
			t.Fatalf("the token is in the log:\n%s", l.String())
		}
	}
}

func TestRemoteRefusesWhatItShould(t *testing.T) {
	needGit(t)
	// Without the hidden flag a path or file:// address is not an address.
	e := startData(t, dataDir(t), func(c *serveConfig) { c.syncEvery = 0 })
	s := e.newSpace("S")
	for _, url := range []string{"/some/path.git", "file:///some/path.git", "http://example.com/x.git", "git://example.com/x.git",
		"https://user:pw@example.com/x.git", "ext::sh -c x", "-oProxyCommand=x", ""} {
		code, raw := e.do("PUT", "/api/spaces/"+s.ID+"/remote", putBody(url))
		if code != 400 || !strings.Contains(raw, `"invalid"`) {
			t.Errorf("%q: %d %s", url, code, raw)
		}
	}
	for _, body := range []string{
		`{"url":"https://example.com/x.git","credential":{"type":"connection"}}`,
		`{"url":"https://example.com/x.git","credential":{"type":"ssh"}}`,
		`{"url":"git@example.com:x.git","credential":{"type":"token","token":"abc"}}`,
		`{"url":"https://example.com/x.git","credential":{"type":"token"}}`,
		`{"url":"git@example.com:x.git","credential":{"type":"ssh"}}`, // no key made yet
		`{"url":"https://example.com/x.git","branch":"-x","credential":{"type":"token","token":"abc"}}`,
	} {
		if code, raw := e.do("PUT", "/api/spaces/"+s.ID+"/remote", body); code != 400 {
			t.Errorf("%s: %d %s", body, code, raw)
		}
	}
	if code, _ := e.do("GET", "/api/spaces/"+s.ID+"/remote", ""); code != 404 {
		t.Fatalf("still not connected: %d", code)
	}
	// A new space may not be both a folder and a repository.
	if code, _ := e.do("POST", "/api/spaces", `{"path":"/x","remote":`+putBody("https://example.com/x.git")+`}`); code != 400 {
		t.Fatalf("%d", code)
	}
	// Joining by key cannot work before the space exists.
	if code, _ := e.do("POST", "/api/spaces", `{"remote":{"url":"git@example.com:x.git","credential":{"type":"ssh"}}}`); code != 400 {
		t.Fatalf("%d", code)
	}
}

func TestRemoteFailuresChangeNothing(t *testing.T) {
	var log lockedBuf
	e := remoteEngine(t, dataDir(t), &log, func(c *serveConfig) { c.syncEvery = 0 })
	s := e.newSpace("S")
	e.call("POST", "/api/spaces/"+s.ID+"/pages", `{"meta":{"title":"Mine"},"body":"mine\n"}`, 201)

	// A repository that is not there: nothing is connected, no token is left.
	missing := filepath.Join(t.TempDir(), "nowhere.git")
	code, raw := e.do("PUT", "/api/spaces/"+s.ID+"/remote", putBody(missing))
	if code < 400 || strings.Contains(raw, testToken) {
		t.Fatalf("%d %s", code, raw)
	}
	if code, _ := e.do("GET", "/api/spaces/"+s.ID+"/remote", ""); code != 404 {
		t.Fatalf("connected after a failure: %d", code)
	}
	if _, err := os.Stat(filepath.Join(e.dataDirOf(), "state", s.ID, "remote", "token")); !os.IsNotExist(err) {
		t.Fatalf("a token is left: %v", err)
	}
	if e.syncState(s.ID) != "local" {
		t.Fatalf("the list says %q", e.syncState(s.ID))
	}

	// A repository with a history of its own: unrelated, nothing merged.
	bare := bareRepo(t)
	other := t.TempDir()
	gitIn(t, other, "init", "--quiet", "-b", "main")
	os.WriteFile(filepath.Join(other, "x.md"), []byte("---\nid: 0123456789\ntitle: X\n---\nx\n"), 0o644)
	gitIn(t, other, "add", "-A")
	gitIn(t, other, "commit", "--quiet", "-m", "other")
	gitIn(t, other, "push", "--quiet", bare, "main")
	code, raw = e.do("PUT", "/api/spaces/"+s.ID+"/remote", putBody(bare))
	if code != 409 || !strings.Contains(raw, `"sync_unrelated"`) || strings.Contains(raw, testToken) {
		t.Fatalf("%d %s", code, raw)
	}
	if code, _ := e.do("GET", "/api/spaces/"+s.ID+"/remote", ""); code != 404 {
		t.Fatalf("connected after unrelated histories: %d", code)
	}
	if !hasTitle(e.pageTitles(s.ID), "Mine") {
		t.Fatal("the space lost its page")
	}

	// Joining a repository that is not there leaves no space behind.
	before := len(e.spaces())
	if code, raw := e.do("POST", "/api/spaces", `{"name":"Gone","remote":`+putBody(missing)+`}`); code < 400 || strings.Contains(raw, testToken) {
		t.Fatalf("%d %s", code, raw)
	}
	if len(e.spaces()) != before {
		t.Fatalf("%+v", e.spaces())
	}
	left, _ := os.ReadDir(filepath.Join(e.dataDirOf(), "spaces"))
	if len(left) != before {
		t.Fatalf("%d folders for %d spaces", len(left), before)
	}
	if strings.Contains(log.String(), testToken) {
		t.Fatalf("the token is in the log:\n%s", log.String())
	}
}

func TestRemoteOfflineIsShownInTheList(t *testing.T) {
	bare := bareRepo(t)
	e := remoteEngine(t, dataDir(t), nil, func(c *serveConfig) { c.syncEvery = 0 })
	s := e.newSpace("S")
	e.call("PUT", "/api/spaces/"+s.ID+"/remote", putBody(bare), 200)
	moved := bare + ".moved"
	if err := os.Rename(bare, moved); err != nil {
		t.Fatal(err)
	}
	code, raw := e.do("POST", "/api/spaces/"+s.ID+"/remote/sync", "")
	if code < 400 {
		t.Fatalf("%d %s", code, raw)
	}
	if st := e.syncState(s.ID); st != "offline" && st != "error" {
		t.Fatalf("the list says %q", st)
	}
	g := e.call("GET", "/api/spaces/"+s.ID+"/remote", "", 200)
	if g["state"] == "ok" || g["error"] == "" {
		t.Fatalf("%v", g)
	}
	// Back again: the next sync is fine.
	if err := os.Rename(moved, bare); err != nil {
		t.Fatal(err)
	}
	e.call("POST", "/api/spaces/"+s.ID+"/remote/sync", "", 200)
	if e.syncState(s.ID) != "ok" {
		t.Fatalf("the list says %q", e.syncState(s.ID))
	}
}

func TestRemoteKeyMakeRotateAndFileMode(t *testing.T) {
	bare := bareRepo(t)
	e := remoteEngine(t, dataDir(t), nil, func(c *serveConfig) { c.syncEvery = 0 })
	s := e.newSpace("S")
	k1 := e.call("POST", "/api/spaces/"+s.ID+"/remote/key", "", 200)
	pub1, _ := k1["publicKey"].(string)
	pk, _, _, _, err := ssh.ParseAuthorizedKey([]byte(pub1))
	if err != nil || pk.Type() != "ssh-ed25519" || !strings.HasPrefix(k1["fingerprint"].(string), "SHA256:") {
		t.Fatalf("%v %v", k1, err)
	}
	if k := e.call("POST", "/api/spaces/"+s.ID+"/remote/key", "", 200); k["publicKey"] != pub1 {
		t.Fatal("asking again made a new key")
	}
	dir := filepath.Join(e.dataDirOf(), "state", s.ID, "remote")
	priv := filepath.Join(dir, "ssh_key")
	if runtime.GOOS != "windows" {
		for _, p := range []string{priv, filepath.Join(dir, "ssh_key.pub")} {
			if fi, err := os.Stat(p); err != nil || fi.Mode().Perm() != 0o600 {
				t.Fatalf("%s: %v %v", p, fi, err)
			}
		}
		if fi, err := os.Stat(dir); err != nil || fi.Mode().Perm() != 0o700 {
			t.Fatalf("%v %v", fi, err)
		}
	}
	for _, p := range []string{dir, priv} {
		if ok, err := secretfile.Protected(p); err != nil || !ok {
			t.Fatalf("%s is not protected: %v %v", p, ok, err)
		}
	}
	raw, _ := os.ReadFile(priv)
	if _, err := ssh.ParsePrivateKey(raw); err != nil {
		t.Fatal(err)
	}
	k2 := e.call("POST", "/api/spaces/"+s.ID+"/remote/key", `{"rotate":true}`, 200)
	if k2["publicKey"] == pub1 {
		t.Fatal("rotating kept the key")
	}
	// Connect with the key; the key in use is not rotated away.
	m := e.call("PUT", "/api/spaces/"+s.ID+"/remote", `{"url":`+quote(bare)+`,"credential":{"type":"ssh"}}`, 200)
	cred, _ := m["credential"].(map[string]any)
	if cred["type"] != "ssh" || cred["publicKey"] != k2["publicKey"] || cred["fingerprint"] != k2["fingerprint"] {
		t.Fatalf("%v", m)
	}
	if _, raw := e.do("GET", "/api/spaces/"+s.ID+"/remote", ""); strings.Contains(raw, "PRIVATE KEY") {
		t.Fatal("the private key is returned")
	}
	if code, _ := e.do("POST", "/api/spaces/"+s.ID+"/remote/key", `{"rotate":true}`); code != 409 {
		t.Fatalf("rotating a key in use: %d", code)
	}
	e.call("DELETE", "/api/spaces/"+s.ID+"/remote", "", 204)
	if _, err := os.Stat(priv); !os.IsNotExist(err) {
		t.Fatalf("the key stays after disconnecting: %v", err)
	}
	// Removing a space deletes the credentials with its state.
	k := e.call("POST", "/api/spaces/"+s.ID+"/remote/key", "", 200)
	if k["publicKey"] == k2["publicKey"] {
		t.Fatal("a new key was expected after disconnecting")
	}
	e.call("DELETE", "/api/spaces/"+s.ID, "", 204)
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Fatalf("credentials stay after removing the space: %v", err)
	}
}

func TestRemoteTimerSyncsOpenSpacesAndNotClosedOnes(t *testing.T) {
	bare1, bare2 := bareRepo(t), bareRepo(t)
	closed := make(chan string, 16)
	const idle = time.Minute
	var clock atomic.Int64
	clock.Store(time.Now().UnixNano())
	e := remoteEngine(t, dataDir(t), nil, func(c *serveConfig) {
		c.closeHook = func(id string) { closed <- id }
		c.syncEvery, c.syncTick = 150*time.Millisecond, 20*time.Millisecond
		// The idle time passes only when the test says so. By the real clock
		// the first space went unused for as long as a slow runner (Windows)
		// took to connect the second, and was closed, as it should be.
		c.spaceIdle, c.spaceTick = idle, 20*time.Millisecond
		c.now = func() time.Time { return time.Unix(0, clock.Load()) }
	})
	open, shut := e.newSpace("Open"), e.newSpace("Shut")
	e.call("PUT", "/api/spaces/"+open.ID+"/remote", putBody(bare1), 200)
	e.call("PUT", "/api/spaces/"+shut.ID+"/remote", putBody(bare2), 200)
	// A page that is written and not committed shows when the space closes:
	// closing syncs one last time.
	e.writePage(shut.ID, "Shut page")
	// The first space is read every half of the idle time, the second not at all.
	waitFor(t, "the idle space to close", func() bool {
		e.call("GET", "/api/spaces/"+open.ID+"/pages", "", 200)
		clock.Add(int64(idle / 2))
		select {
		case id := <-closed:
			if id == open.ID {
				t.Fatal("the space in use was closed")
			}
			return id == shut.ID
		default:
			return false
		}
	})

	// Someone else's changes arrive in both repositories.
	for _, b := range []string{bare1, bare2} {
		w := t.TempDir()
		gitIn(t, w, "clone", "--quiet", b, "w")
		w = filepath.Join(w, "w")
		gitIn(t, w, "checkout", "--quiet", "-B", "main")
		os.WriteFile(filepath.Join(w, "Elsewhere.md"), []byte("---\nid: 01ABCDEFGH\ntitle: Elsewhere\n---\nfrom elsewhere\n"), 0o644)
		gitIn(t, w, "add", "-A")
		gitIn(t, w, "commit", "--quiet", "-m", "elsewhere")
		gitIn(t, w, "push", "--quiet", "origin", "main")
	}
	// The space in use takes them on its own, within a few intervals.
	waitFor(t, "the open space to take the page", func() bool { return hasTitle(e.pageTitles(open.ID), "Elsewhere") })
	// The closed one is not woken for it.
	time.Sleep(600 * time.Millisecond) // four intervals
	if strings.Contains(gitIn(t, shut.Path, "log", "--format=%s", "main"), "elsewhere") {
		t.Fatal("a closed space was synced by the timer")
	}
	opens := e.opens.Load()
	// Opening it syncs it, in the background, without holding up the request.
	e.call("GET", "/api/spaces/"+shut.ID+"/pages", "", 200)
	if e.opens.Load() != opens+1 {
		t.Fatalf("%d opens, was %d", e.opens.Load(), opens)
	}
	waitFor(t, "the space to sync at open", func() bool { return hasTitle(e.pageTitles(shut.ID), "Elsewhere") })
}

func TestRemoteClosingDoesALastPush(t *testing.T) {
	for _, how := range []string{"idle", "shutdown"} {
		t.Run(how, func(t *testing.T) {
			bare := bareRepo(t)
			const idle = time.Minute
			var clock atomic.Int64 // the idle time passes only when the test says so
			clock.Store(time.Now().UnixNano())
			e := remoteEngine(t, dataDir(t), nil, func(c *serveConfig) {
				c.syncEvery = 0 // the timer would do it, so it is off
				// What is asked is that it pushes, not how fast: with the usual five
				// seconds a slow runner leaves the push to the next open, as it should.
				c.syncFinal = time.Minute
				if how == "idle" {
					c.spaceIdle, c.spaceTick = idle, 20*time.Millisecond
					c.now = func() time.Time { return time.Unix(0, clock.Load()) }
				}
			})
			s := e.newSpace("S")
			e.call("PUT", "/api/spaces/"+s.ID+"/remote", putBody(bare), 200)
			// Written but not yet committed (the committer waits an hour).
			e.writePage(s.ID, "Last words")
			if strings.Contains(gitIn(t, bare, "ls-tree", "--name-only", "main"), "Last words") {
				t.Fatal("it was pushed already")
			}
			if how == "shutdown" {
				if err := e.stop(); err != nil {
					t.Fatal(err)
				}
			}
			waitFor(t, "the page to reach the repository", func() bool {
				// Each time, as the last request may let go of the space only
				// after its answer has arrived.
				clock.Add(int64(2 * idle))
				out, err := exec.Command("git", "-C", bare, "ls-tree", "--name-only", "main").Output()
				return err == nil && strings.Contains(string(out), "Last words")
			})
		})
	}
}

// hasFile says whether the repository has a file with the text in its name.
func hasFile(bare, name string) bool {
	out, err := exec.Command("git", "-C", bare, "ls-tree", "--name-only", "main").Output()
	return err == nil && strings.Contains(string(out), name)
}

// holdGit has git stop in root when it writes the file, until goOn is called.
func holdGit(t *testing.T, root, file string) (reached func() bool, goOn func()) {
	t.Helper()
	dir := filepath.Join(root, ".git")
	gitIn(t, root, "config", "filter.hold.smudge", "touch .git/held; while [ ! -e .git/go-on ]; do sleep 0.05; done; cat")
	if err := os.MkdirAll(filepath.Join(dir, "info"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "info", "attributes"), []byte(file+" filter=hold\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	goOn = func() { os.WriteFile(filepath.Join(dir, "go-on"), nil, 0o644) }
	t.Cleanup(goOn) // whatever fails, that git ends
	return func() bool { _, err := os.Stat(filepath.Join(dir, "held")); return err == nil }, goOn
}

// Git is moving the files of one space when the engine is told to stop: it is
// let end, and the other spaces are closed meanwhile, with their last sync.
func TestStoppingWhileFilesAreMoved(t *testing.T) {
	for _, by := range []string{"the last sync", "the timer"} {
		t.Run(by, func(t *testing.T) {
			bare1, bare2 := bareRepo(t), bareRepo(t)
			dir := dataDir(t)
			e := remoteEngine(t, dir, nil, func(c *serveConfig) {
				c.syncEvery = 0
				c.syncFinal = time.Minute // as in TestRemoteClosingDoesALastPush
				if by == "the timer" {
					c.syncEvery, c.syncTick = 150*time.Millisecond, 20*time.Millisecond
				}
			})
			long, other := e.newSpace("Long"), e.newSpace("Other")
			reached, goOn := holdGit(t, long.Path, "Elsewhere.md")
			e.call("PUT", "/api/spaces/"+long.ID+"/remote", putBody(bare1), 200)
			e.call("PUT", "/api/spaces/"+other.ID+"/remote", putBody(bare2), 200)
			w := filepath.Join(t.TempDir(), "w")
			gitIn(t, filepath.Dir(w), "clone", "--quiet", bare1, "w")
			gitIn(t, w, "checkout", "--quiet", "-B", "main")
			os.WriteFile(filepath.Join(w, "Elsewhere.md"), []byte("---\nid: 01ABCDEFGH\ntitle: Elsewhere\n---\nfrom elsewhere\n"), 0o644)
			gitIn(t, w, "add", "-A")
			gitIn(t, w, "commit", "--quiet", "-m", "elsewhere")
			gitIn(t, w, "push", "--quiet", "origin", "main")
			if by == "the timer" {
				waitFor(t, "git to move the files", reached)
			}
			e.writePage(other.ID, "Last words")
			stopped := make(chan error, 1)
			go func() { stopped <- e.stop() }()
			waitFor(t, "git to move the files", reached)
			waitFor(t, "the other space to close", func() bool { return hasFile(bare2, "Last words") })
			select {
			case err := <-stopped:
				t.Fatalf("stopped (%v) while files were moved", err)
			default:
			}
			goOn()
			if err := <-stopped; err != nil {
				t.Fatal(err)
			}
			if out := gitIn(t, long.Path, "status", "--porcelain"); out != "" {
				t.Errorf("the files are half moved:\n%s", out)
			}
			e = remoteEngine(t, dir, nil)
			if !hasTitle(e.pageTitles(long.ID), "Elsewhere") {
				t.Error("the page is not there")
			}
		})
	}
}
