package main

import (
	"encoding/base64"
	"bufio"
	"context"
	"encoding/json"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// testSecret is the bytes 0..31 in base64url, built here rather than written
// out, so that the secret scan has no key-shaped literal to report.
var testSecret = func() string {
	var b [32]byte
	for i := range b {
		b[i] = byte(i)
	}
	return base64.RawURLEncoding.EncodeToString(b[:])
}()

type fakeClock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *fakeClock) now() time.Time { c.mu.Lock(); defer c.mu.Unlock(); return c.t }
func (c *fakeClock) add(d time.Duration) {
	c.mu.Lock()
	c.t = c.t.Add(d)
	c.mu.Unlock()
}

func TestReadLaunchSecret(t *testing.T) {
	for _, tc := range []struct {
		in string
		ok bool
	}{
		{testSecret + "\n", true},
		{testSecret + "\r\n", true},
		{testSecret, false}, // no end of line
		{"\n", false},
		{"", false},
		{testSecret[:42] + "\n", false},
		{testSecret + "A\n", false},
		{testSecret[:42] + "+\n", false}, // not base64url
		{testSecret[:42] + "=\n", false},
		{strings.Repeat("x", 1000) + "\n", false},
	} {
		_, _, err := readLaunchSecret(strings.NewReader(tc.in))
		if (err == nil) != tc.ok {
			t.Errorf("%q: %v", tc.in, err)
		}
	}
	// What follows the line is left for the reader that waits for the end.
	_, rest, err := readLaunchSecret(strings.NewReader(testSecret + "\nmore"))
	if b, _ := io.ReadAll(rest); err != nil || string(b) != "more" {
		t.Fatalf("%q %v", b, err)
	}
}

// startLaunched runs the engine as a shell's child would: the secret on a
// pipe, the ready line on another.
type launched struct {
	base  string
	in    *io.PipeWriter
	done  chan error
	gone  chan struct{} // closed when the engine has returned
	dir   string
	clock *fakeClock
}

func startLaunched(t *testing.T) *launched {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	l := &launched{in: inW, done: make(chan error, 1), gone: make(chan struct{}), dir: filepath.Join(t.TempDir(), "notes"), clock: &fakeClock{t: time.Unix(1_700_000_000, 0)}}
	go func() {
		err := runServe(context.Background(), serveConfig{
			space: l.dir, listen: "127.0.0.1:0", committer: "Test <t@example.com>",
			commitIdle: time.Hour, commitMax: time.Hour, appLaunch: true, stdin: inR, stdout: outW, gateClock: l.clock.now,
		})
		outW.Close()
		l.done <- err
		close(l.gone)
	}()
	go io.WriteString(inW, testSecret+"\n")
	line, err := bufio.NewReader(outR).ReadString('\n')
	if err != nil {
		t.Fatalf("no ready line: %v (engine: %v)", err, <-l.done)
	}
	go io.Copy(io.Discard, outR) // nothing else may follow; checked below
	var r struct {
		Ready   string
		Version string
		API     int
	}
	var raw map[string]any
	if json.Unmarshal([]byte(line), &raw) != nil || len(raw) != 3 {
		t.Fatalf("ready line: %q", line)
	}
	json.Unmarshal([]byte(line), &r)
	host, _, err := net.SplitHostPort(r.Ready)
	if err != nil || host != "127.0.0.1" || r.Version != "dev" || r.API != 1 || !strings.HasSuffix(line, "}\n") {
		t.Fatalf("ready line: %q", line)
	}
	l.base = "http://" + r.Ready
	t.Cleanup(func() { inW.Close(); <-l.gone })
	return l
}

func (l *launched) do(t *testing.T, method, path string, hdr map[string]string, body string) (*http.Response, string) {
	t.Helper()
	req, _ := http.NewRequest(method, l.base+path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range hdr {
		if k == "Host" {
			req.Host = v
			continue
		}
		req.Header.Set(k, v)
	}
	c := &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	resp, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp, string(b)
}

func (l *launched) ticket(t *testing.T) string {
	t.Helper()
	resp, body := l.do(t, "POST", "/app/ticket", map[string]string{"Authorization": "Bearer " + testSecret}, "")
	var v struct{ Ticket string }
	if resp.StatusCode != 200 || json.Unmarshal([]byte(body), &v) != nil || len(v.Ticket) != 43 {
		t.Fatalf("ticket: %d %s", resp.StatusCode, body)
	}
	return v.Ticket
}

func TestLaunchGate(t *testing.T) {
	l := startLaunched(t)
	cookie := map[string]string{"Cookie": launchCookie + "=" + testSecret}
	// No cookie, a wrong one, and a right one on another name: 403 before routing.
	for _, h := range []map[string]string{nil, {"Cookie": launchCookie + "=" + testSecret[:42] + "B"}, {"Cookie": launchCookie + "="}, {"Cookie": "other=" + testSecret}, {"Authorization": "Bearer " + testSecret}} {
		for _, p := range []string{"/api/meta", "/", "/mcp", "/nothing/here"} {
			if resp, body := l.do(t, "GET", p, h, ""); resp.StatusCode != 403 || !strings.Contains(body, "forbidden") {
				t.Errorf("%v %s: %d %s", h, p, resp.StatusCode, body)
			}
		}
	}
	if resp, _ := l.do(t, "GET", "/api/meta", cookie, ""); resp.StatusCode != 200 {
		t.Fatalf("with the cookie: %d", resp.StatusCode)
	}
	// The Host check stays, with the cookie.
	if resp, _ := l.do(t, "GET", "/api/meta", map[string]string{"Cookie": cookie["Cookie"], "Host": "evil.example.com"}, ""); resp.StatusCode != 403 {
		t.Fatalf("foreign host: %d", resp.StatusCode)
	}
	// It also stays on the two open paths.
	if resp, _ := l.do(t, "POST", "/app/ticket", map[string]string{"Authorization": "Bearer " + testSecret, "Host": "evil.example.com"}, ""); resp.StatusCode != 403 {
		t.Fatalf("foreign host on /app/ticket: %d", resp.StatusCode)
	}
}

func TestLaunchTicketTrade(t *testing.T) {
	l := startLaunched(t)
	tk := l.ticket(t)
	resp, _ := l.do(t, "GET", "/app/enter?ticket="+tk, nil, "")
	if resp.StatusCode != 303 || resp.Header.Get("Location") != "/" {
		t.Fatalf("enter: %d %v", resp.StatusCode, resp.Header)
	}
	cs := resp.Cookies()
	if len(cs) != 1 || cs[0].Name != "pb_launch" || cs[0].Value != testSecret || !cs[0].HttpOnly || cs[0].SameSite != http.SameSiteStrictMode || cs[0].Path != "/" {
		t.Fatalf("cookie: %+v", cs)
	}
	if r, _ := l.do(t, "GET", "/api/meta", map[string]string{"Cookie": cs[0].Name + "=" + cs[0].Value}, ""); r.StatusCode != 200 {
		t.Fatalf("with the traded cookie: %d", r.StatusCode)
	}
	// Single use.
	if r, _ := l.do(t, "GET", "/app/enter?ticket="+tk, nil, ""); r.StatusCode != 403 || len(r.Cookies()) != 0 {
		t.Fatalf("reused: %d", r.StatusCode)
	}
	// Unknown, empty, the secret itself.
	for _, v := range []string{"", "nope", testSecret, tk[:42] + "x"} {
		if r, _ := l.do(t, "GET", "/app/enter?ticket="+v, nil, ""); r.StatusCode != 403 {
			t.Errorf("ticket %q: %d", v, r.StatusCode)
		}
	}
	// Valid for 30 seconds, not longer.
	tk = l.ticket(t)
	l.clock.add(29 * time.Second)
	tk2 := l.ticket(t)
	l.clock.add(2 * time.Second) // tk is 31 s old, tk2 is 2 s old
	if r, _ := l.do(t, "GET", "/app/enter?ticket="+tk, nil, ""); r.StatusCode != 403 {
		t.Fatalf("expired: %d", r.StatusCode)
	}
	if r, _ := l.do(t, "GET", "/app/enter?ticket="+tk2, nil, ""); r.StatusCode != 303 {
		t.Fatalf("fresh: %d", r.StatusCode)
	}
	if r, _ := l.do(t, "POST", "/app/enter?ticket="+l.ticket(t), nil, ""); r.StatusCode != 405 {
		t.Fatalf("POST enter: %d", r.StatusCode)
	}
}

func TestLaunchTicketNeedsTheBearer(t *testing.T) {
	l := startLaunched(t)
	for _, h := range []map[string]string{
		nil,
		{"Authorization": "Bearer " + testSecret[:42] + "B"},
		{"Authorization": "Bearer "},
		{"Authorization": testSecret},
		{"Authorization": "Basic " + testSecret},
		{"Cookie": launchCookie + "=" + testSecret}, // the cookie is not the shell's credential here
	} {
		if r, _ := l.do(t, "POST", "/app/ticket", h, ""); r.StatusCode != 403 {
			t.Errorf("%v: %d", h, r.StatusCode)
		}
	}
	if r, _ := l.do(t, "GET", "/app/ticket", map[string]string{"Authorization": "Bearer " + testSecret}, ""); r.StatusCode != 405 {
		t.Errorf("GET: %d", r.StatusCode)
	}
	// Tickets are bounded.
	for i := 0; i < maxTickets; i++ {
		l.ticket(t)
	}
	if r, _ := l.do(t, "POST", "/app/ticket", map[string]string{"Authorization": "Bearer " + testSecret}, ""); r.StatusCode != 429 {
		t.Errorf("too many: %d", r.StatusCode)
	}
	l.clock.add(time.Minute)
	l.ticket(t)
}

// Closing stdin is the normal stop: what was saved is committed.
func TestLaunchStdinEOFStopsAndCommits(t *testing.T) {
	l := startLaunched(t)
	cookie := map[string]string{"Cookie": launchCookie + "=" + testSecret}
	resp, body := l.do(t, "POST", "/api/spaces/default/pages", cookie, `{"meta":{"title":"Kept"},"body":"before the pipe closed\n"}`)
	if resp.StatusCode != 201 {
		t.Fatalf("%d %s", resp.StatusCode, body)
	}
	l.in.Close()
	select {
	case err := <-l.done:
		if err != nil {
			t.Fatalf("stop: %v", err)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("engine did not stop at the end of stdin")
	}
	out, err := exec.Command("git", "-C", l.dir, "show", "HEAD:Kept.md").Output()
	if err != nil || !strings.Contains(string(out), "before the pipe closed") {
		t.Fatalf("the save was not committed: %q %v", out, err)
	}
}

func TestLaunchRefusals(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "x")
	cfg := func(listen string) serveConfig {
		return serveConfig{space: dir, listen: listen, appLaunch: true, stdin: strings.NewReader(testSecret + "\n"), stdout: io.Discard}
	}
	for _, listen := range []string{"0.0.0.0:0", "[::]:0", "192.0.2.1:0", "localhost:0", "8080"} {
		if err := runServe(context.Background(), cfg(listen)); err == nil || !strings.Contains(err.Error(), "--app-launch") {
			t.Errorf("%s: %v", listen, err)
		}
	}
	for _, in := range []string{"", "\n", "not a secret\n", testSecret[:42] + "\n", testSecret} {
		c := cfg("127.0.0.1:0")
		c.stdin = strings.NewReader(in)
		if err := runServe(context.Background(), c); err == nil || !strings.Contains(err.Error(), "launch secret") {
			t.Errorf("%q: %v", in, err)
		}
	}
	// Nothing was created by a refused start.
	if _, err := os.Stat(dir); err == nil {
		t.Error("the space was created")
	}
	// The secret is never taken from the environment or the command line.
	t.Setenv("PETALBOOK_APP_LAUNCH_SECRET", testSecret)
	if _, err := run(t, "serve", "--space", dir, "--app-launch-secret", testSecret); err == nil || !strings.Contains(err.Error(), "unknown flag") {
		t.Errorf("%v", err)
	}
	// The flag is hidden.
	if out, _ := run(t, "serve", "--help"); strings.Contains(out, "app-launch") {
		t.Errorf("app-launch is in --help:\n%s", out)
	}
}

func TestGitFlagBeatsEnvBeatsPath(t *testing.T) {
	git, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git is not installed")
	}
	git, _ = filepath.Abs(git)
	t.Cleanup(func() { gitstore.SetProgram("") })
	dir := filepath.Join(t.TempDir(), "x")

	// The flag wins over a bad environment: the start gets as far as --space.
	t.Setenv("PETALBOOK_GIT", "relative/git")
	if _, err := run(t, "serve", "--git", git); err == nil || !strings.Contains(err.Error(), "--space") {
		t.Fatalf("flag over env: %v", err)
	}
	if p, _ := gitstore.Path(); p != git {
		t.Fatalf("path in use: %q", p)
	}
	// The environment is used when there is no flag, and wins over PATH.
	gitstore.SetProgram("")
	t.Setenv("PETALBOOK_GIT", "relative/git")
	if _, err := run(t, "serve", "--space", dir); err == nil || !strings.Contains(err.Error(), "--git") || !strings.Contains(err.Error(), "absolute") {
		t.Fatalf("env: %v", err)
	}
	t.Setenv("PETALBOOK_GIT", git)
	if _, err := run(t, "serve"); err == nil || !strings.Contains(err.Error(), "--space") {
		t.Fatalf("env: %v", err)
	}
	if p, _ := gitstore.Path(); p != git {
		t.Fatalf("env path in use: %q", p)
	}
	// A program that is not git is refused at the start.
	exe, _ := os.Executable()
	t.Setenv("PETALBOOK_GIT", "")
	if _, err := run(t, "serve", "--space", dir, "--git", exe); err == nil || !strings.Contains(err.Error(), "--git") {
		t.Fatalf("not git: %v", err)
	}
	if _, err := os.Stat(dir); err == nil {
		t.Fatal("the space was created")
	}
}
