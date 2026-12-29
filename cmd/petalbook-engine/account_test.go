package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/osfile"
)

// The tests run the command as a shell does: the secret on a pipe, lines on the
// other, and all else over HTTP.

// desk is a server with a space of bo's, and what the shell knows.
type desk struct {
	srv  *copiestest.Server
	sp   *copiestest.Space
	page string
	dir  string

	mu     sync.Mutex
	token  string
	asks   []bool // fresh, of every ask
	answer func(fresh bool) map[string]any
}

const deskSpace = "SPACE00001"

func newDesk(t *testing.T) *desk {
	t.Helper()
	d := &desk{srv: copiestest.New(t), dir: filepath.Join(t.TempDir(), "account")}
	d.sp = d.srv.AddSpace(deskSpace, "Mine", "bo", false)
	p, err := d.sp.Sp().Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Hello"}}, Body: "from the server\n"})
	if err != nil {
		t.Fatal(err)
	}
	d.sp.Tip()
	d.page, d.token = p.ID, d.srv.Token("bo")
	return d
}

// offline drops every request before the server does anything.
func (d *desk) offline(on bool) {
	f := copiestest.Fault{}
	if on {
		f.Drop = "before"
	}
	d.srv.Always("", f)
}

type shell struct {
	t    *testing.T
	d    *desk
	base string
	in   *io.PipeWriter
	done chan error
	errs *locked

	mu      sync.Mutex
	changed int
	other   []string
}

type locked struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *locked) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *locked) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

// launch starts the command, and returns the channel of its ready line.
func (d *desk) launch(t *testing.T, extra ...string) (*shell, <-chan string) {
	t.Helper()
	inR, inW := io.Pipe()
	outR, outW := io.Pipe()
	s := &shell{t: t, d: d, in: inW, done: make(chan error, 1), errs: &locked{}}
	root := newRoot()
	root.SetArgs(append([]string{"account", "--dir", d.dir, "--listen", "127.0.0.1:0", "--app-launch"}, extra...))
	root.SetIn(inR)
	root.SetOut(outW)
	root.SetErr(s.errs)
	ctx, cancel := context.WithCancel(context.Background())
	go func() {
		err := root.ExecuteContext(ctx)
		outW.Close()
		s.done <- err
	}()
	t.Cleanup(func() {
		inW.Close()
		select {
		case err := <-s.done:
			s.done <- err
		case <-time.After(30 * time.Second):
			t.Error("the engine does not stop")
		}
		cancel()
	})
	go io.WriteString(inW, testSecret+"\n")
	return s, s.listen(outR)
}

// listen reads the engine's stdout, and returns the channel of the ready line.
func (s *shell) listen(out io.Reader) <-chan string {
	ready := make(chan string, 1)
	go func() {
		br := bufio.NewReader(out)
		line, err := br.ReadString('\n')
		var r readyLine
		if err != nil || json.Unmarshal([]byte(line), &r) != nil || r.API != 1 {
			close(ready)
			io.Copy(io.Discard, br)
			return
		}
		s.base = "http://" + r.Ready
		ready <- r.Ready
		for {
			line, err := br.ReadString('\n')
			if err != nil {
				return
			}
			s.line(line)
		}
	}()
	return ready
}

func (d *desk) start(t *testing.T) *shell {
	t.Helper()
	s, ready := d.launch(t)
	select {
	case _, ok := <-ready:
		if !ok {
			t.Fatalf("no ready line: %v\n%s", <-s.done, s.errs)
		}
	case <-time.After(30 * time.Second):
		t.Fatalf("no ready line\n%s", s.errs)
	}
	return s
}

// line takes what the engine says after the ready line.
func (s *shell) line(line string) {
	var l struct {
		Type  string
		Ask   int64
		Fresh bool
	}
	err := json.Unmarshal([]byte(line), &l)
	switch {
	case err == nil && l.Type == "changed":
		s.mu.Lock()
		s.changed++
		s.mu.Unlock()
	case err == nil && l.Type == "token":
		s.d.mu.Lock()
		s.d.asks = append(s.d.asks, l.Fresh)
		answer := map[string]any{"token": s.d.token}
		if s.d.answer != nil {
			answer = s.d.answer(l.Fresh)
		}
		s.d.mu.Unlock()
		answer["ask"] = l.Ask
		go func() {
			b, _ := json.Marshal(answer)
			if r, err := s.send(testSecret, "POST", "/account/token", string(b)); err == nil {
				r.Body.Close()
			}
		}()
	default:
		s.mu.Lock()
		s.other = append(s.other, line)
		s.mu.Unlock()
	}
}

func (s *shell) send(secret, method, path, body string, header ...string) (*http.Response, error) {
	r, err := http.NewRequest(method, s.base+path, strings.NewReader(body))
	if err != nil {
		return nil, err
	}
	if secret != "" {
		r.Header.Set("Authorization", "Bearer "+secret)
	}
	r.Header.Set("Content-Type", "application/json")
	for i := 0; i < len(header); i += 2 {
		if header[i] == "Host" {
			r.Host = header[i+1]
		} else {
			r.Header.Set(header[i], header[i+1])
		}
	}
	return (&http.Client{Timeout: time.Minute}).Do(r)
}

func (s *shell) do(method, path string, body any) (int, map[string]any, http.Header) {
	s.t.Helper()
	b := ""
	if body != nil {
		j, err := json.Marshal(body)
		if err != nil {
			s.t.Fatal(err)
		}
		b = string(j)
	}
	r, err := s.send(testSecret, method, path, b)
	if err != nil {
		s.t.Fatalf("%s %s: %v", method, path, err)
	}
	defer r.Body.Close()
	out := map[string]any{}
	got, err := io.ReadAll(r.Body)
	if err != nil {
		s.t.Fatalf("%s %s: %v", method, path, err)
	}
	if len(got) > 0 {
		if err := json.Unmarshal(got, &out); err != nil {
			s.t.Fatalf("%s %s: %d %s", method, path, r.StatusCode, got)
		}
	}
	return r.StatusCode, out, r.Header
}

// call is a control call that has to work.
func (s *shell) call(name string, body any) map[string]any {
	s.t.Helper()
	code, out, _ := s.do("POST", "/account/"+name, body)
	if code != 200 {
		s.t.Fatalf("%s: %d %v\n%s", name, code, out, s.errs)
	}
	return out
}

// refuses is a control call that is refused with this word.
func (s *shell) refuses(name string, body any, word string) {
	s.t.Helper()
	code, out, _ := s.do("POST", "/account/"+name, body)
	if code != 409 || out["code"] != word || out["message"] == "" {
		s.t.Errorf("%s: %d %v, not %q", name, code, out, word)
	}
}

func (s *shell) account() map[string]any {
	return map[string]any{"origin": s.d.srv.URL, "person": "bo", "name": "Bo", "device": "desk", "version": "0.1.0", "bridge": 1, "writes": true}
}

// open opens bo's account with the space kept and here.
func (s *shell) open() {
	s.t.Helper()
	s.call("open", s.account())
}

func (s *shell) keep() {
	s.t.Helper()
	if id := s.call("keep", map[string]any{"space": deskSpace})["id"]; id != deskSpace {
		s.t.Fatalf("id %v", id)
	}
	waitFor(s.t, "the copy", func() bool {
		_, out, _ := s.do("GET", "/account/state", nil)
		c, _ := out["copies"].([]any)
		return len(c) == 1 && c[0].(map[string]any)["state"] == "ok"
	})
}

func (s *shell) pagePath() string { return "/device/api/spaces/" + deskSpace + "/pages/" + s.d.page }

func (s *shell) read() (body, rev string) {
	s.t.Helper()
	code, out, h := s.do("GET", s.pagePath(), nil)
	if code != 200 || h.Get("PetalBook-API") != "1" {
		s.t.Fatalf("read: %d %v", code, out)
	}
	return out["body"].(string), out["rev"].(string)
}

// write saves a text, and says whether it was answered with 200.
func (s *shell) write(rev, body string) (string, bool) {
	b, _ := json.Marshal(map[string]any{"baseRev": rev, "meta": map[string]any{"title": "Hello"}, "body": body})
	r, err := s.send(testSecret, "PUT", s.pagePath(), string(b))
	if err != nil {
		return "", false
	}
	defer r.Body.Close()
	var out map[string]any
	if json.NewDecoder(r.Body).Decode(&out) != nil || r.StatusCode != 200 {
		return "", false
	}
	next, _ := out["rev"].(string)
	return next, next != ""
}

// stop closes the engine's stdin, and waits for its end.
func (s *shell) stop() {
	s.t.Helper()
	s.in.Close()
	select {
	case err := <-s.done:
		s.done <- err
		if err != nil {
			s.t.Fatalf("stopped with %v\n%s", err, s.errs)
		}
	case <-time.After(30 * time.Second):
		s.t.Fatal("the engine does not stop")
	}
}

func (d *desk) onServer(t *testing.T) string {
	t.Helper()
	// On Windows the file cannot be read in the moment in which it is being written.
	b, err := osfile.ReadFile(filepath.Join(d.sp.Root, "Hello.md"))
	for end := time.Now().Add(5 * time.Second); osfile.InUse(err) && time.Now().Before(end); {
		time.Sleep(10 * time.Millisecond)
		b, err = osfile.ReadFile(filepath.Join(d.sp.Root, "Hello.md"))
	}
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func TestAccountWantsTheSecretEverywhere(t *testing.T) {
	d := newDesk(t)
	s := d.start(t)
	s.open()
	for _, p := range []struct{ method, path string }{
		{"GET", "/device/api/session"}, {"PUT", s.pagePath()}, {"GET", "/account/state"}, {"POST", "/account/token"},
		{"POST", "/account/forget"}, {"POST", "/account/signOut"}, {"GET", "/"}, {"GET", "/app/ticket"}, {"GET", "/api/session"}, {"GET", "/device/../account/state"},
	} {
		for _, secret := range []string{"", testSecret[:42] + "A"} {
			r, err := s.send(secret, p.method, p.path, `{}`, "Cookie", launchCookie+"="+testSecret)
			if err != nil {
				t.Fatal(err)
			}
			r.Body.Close()
			if r.StatusCode != 403 || r.Header.Get("PetalBook-API") != "" {
				t.Errorf("%s %s with %q: %d", p.method, p.path, secret, r.StatusCode)
			}
		}
	}
	r, err := s.send(testSecret, "GET", "/account/state", "", "Host", "evil.example")
	if err != nil {
		t.Fatal(err)
	}
	r.Body.Close()
	if r.StatusCode != 403 {
		t.Errorf("another host: %d", r.StatusCode)
	}
}

func TestAccountRefusesAStartWithoutAShell(t *testing.T) {
	for _, args := range [][]string{
		{"account", "--dir", t.TempDir()},
		{"account", "--app-launch"},
		{"account", "--app-launch", "--dir", t.TempDir(), "--listen", "0.0.0.0:0"},
	} {
		root := newRoot()
		root.SetArgs(args)
		root.SetIn(strings.NewReader(testSecret + "\n"))
		root.SetOut(io.Discard)
		root.SetErr(io.Discard)
		if err := root.Execute(); err == nil || strings.Contains(err.Error(), "unknown") {
			t.Errorf("%v: %v", args, err)
		}
	}
}

// No account is open at the start: the page is answered, without the engine's
// mark, and calls that need one say so.
func TestAccountWithNothingOpen(t *testing.T) {
	d := newDesk(t)
	s := d.start(t)
	code, out, h := s.do("GET", "/device/api/session", nil)
	if code != 503 || out["error"] != "closed" || h.Get("PetalBook-API") != "" {
		t.Errorf("%d %v %v", code, out, h)
	}
	for name, body := range map[string]any{"keep": map[string]any{"space": deskSpace}, "drop": map[string]any{"space": deskSpace},
		"export": map[string]any{"space": deskSpace, "dir": filepath.Join(t.TempDir(), "x")}, "signOut": map[string]any{}, "event": map[string]any{"event": "networkBack"}} {
		s.refuses(name, body, "closed")
	}
	if code, out, _ := s.do("GET", "/account/state", nil); code != 409 || out["code"] != "closed" {
		t.Errorf("state: %d %v", code, out)
	}
	s.call("close", nil)
	s.open()
	s.refuses("open", s.account(), "open")
	s.call("close", nil)
	s.open()
}

// A copy is kept, written in without the server, and sent: at the latest when the
// engine stops, which still asks for a token.
func TestAccountKeepsAndSends(t *testing.T) {
	d := newDesk(t)
	s := d.start(t)
	s.open()
	s.keep()
	body, rev := s.read()
	if body != "from the server\n" {
		t.Fatalf("%q", body)
	}
	d.offline(true)
	if _, ok := s.write(rev, "without a network\n"); !ok {
		t.Fatal("not written")
	}
	s.stop()
	if strings.Contains(d.onServer(t), "without a network") {
		t.Fatal("sent without a server")
	}
	// A start without the server has it.
	s = d.start(t)
	s.open()
	body, rev = s.read()
	if body != "without a network\n" {
		t.Fatalf("%q", body)
	}
	d.offline(false)
	s.call("event", map[string]any{"event": "networkBack"})
	waitFor(t, "the text on the server", func() bool { return strings.Contains(d.onServer(t), "without a network") })
	s.mu.Lock()
	changed, other := s.changed, s.other
	s.mu.Unlock()
	if changed == 0 || len(other) > 0 {
		t.Errorf("%d times changed, and %q", changed, other)
	}
	// Written just before the end: the last sending of the engine.
	if _, ok := s.write(rev, "the last words\n"); !ok {
		t.Fatal("not written")
	}
	s.stop()
	if got := d.onServer(t); !strings.Contains(got, "the last words") {
		t.Errorf("on the server: %q", got)
	}
	if strings.Contains(s.errs.String(), d.token) || strings.Contains(s.errs.String(), testSecret) {
		t.Error("a secret is in the log")
	}
}

// Stdin ends while the page saves: what was answered is there at the next start.
func TestAccountStopsDuringSaves(t *testing.T) {
	d := newDesk(t)
	s := d.start(t)
	s.open()
	s.keep()
	_, rev := s.read()
	d.offline(true)
	saved := make(chan int, 1000)
	go func() {
		defer close(saved)
		for n := 1; n < 1000; n++ {
			next, ok := s.write(rev, fmt.Sprintf("version %d\n", n))
			if !ok {
				return
			}
			rev = next
			saved <- n
		}
	}()
	last := 0
	for range 5 {
		last = <-saved
	}
	s.stop()
	for n := range saved {
		last = n
	}
	s = d.start(t)
	s.open()
	body, _ := s.read()
	var got int
	if _, err := fmt.Sscanf(body, "version %d", &got); err != nil || got < last {
		t.Errorf("%q, though %d was answered", body, last)
	}
}

// Only one process has the folder: the next one waits for it.
func TestASecondAccountProcessWaits(t *testing.T) {
	d := newDesk(t)
	first := d.start(t)
	first.open()
	late, ready := d.launch(t, "--lock-wait", "0s")
	select {
	case _, ok := <-ready:
		if ok {
			t.Fatal("two engines have the folder")
		}
		if err := <-late.done; err == nil || !strings.Contains(err.Error(), "another PetalBook process") {
			t.Errorf("%v", err)
		} else {
			late.done <- err
		}
	case <-time.After(30 * time.Second):
		t.Fatal("it does not give up")
	}
	second, ready := d.launch(t)
	select {
	case <-ready:
		t.Fatalf("it did not wait\n%s", second.errs)
	case <-time.After(time.Second):
	}
	first.stop()
	select {
	case _, ok := <-ready:
		if !ok {
			t.Fatalf("no ready line: %s", second.errs)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("it does not start")
	}
	second.open()
}

// A token is asked for, refused by the server, and asked for afresh.
func TestAccountAsksForATokenAfresh(t *testing.T) {
	d := newDesk(t)
	s := d.start(t)
	s.open()
	s.keep()
	_, rev := s.read()
	old, next := d.token, d.srv.Token("bo")
	d.mu.Lock()
	d.asks = nil
	d.answer = func(fresh bool) map[string]any {
		if fresh {
			return map[string]any{"token": next}
		}
		return map[string]any{"token": old}
	}
	d.mu.Unlock()
	d.srv.Forget(old)
	if _, ok := s.write(rev, "with the new one\n"); !ok {
		t.Fatal("not written")
	}
	waitFor(t, "the text on the server", func() bool { return strings.Contains(d.onServer(t), "with the new one") })
	d.mu.Lock()
	defer d.mu.Unlock()
	if !slices.Contains(d.asks, true) || d.asks[0] {
		t.Errorf("asked %v", d.asks)
	}
}

// Signing out with something unsent: refused without a choice, and then saved as
// files. Forget works without an open account.
func TestAccountSignOutAndForget(t *testing.T) {
	d := newDesk(t)
	s := d.start(t)
	s.open()
	s.keep()
	_, rev := s.read()
	d.offline(true)
	if _, ok := s.write(rev, "only here\n"); !ok {
		t.Fatal("not written")
	}
	s.refuses("signOut", map[string]any{}, "unsent")
	s.refuses("drop", map[string]any{"space": deskSpace}, "unsent")
	s.read() // all is as it was
	one := filepath.Join(t.TempDir(), "one")
	s.call("export", map[string]any{"space": deskSpace, "dir": one})
	if !holdsFile(one, "Hello") {
		t.Error("nothing was exported")
	}
	s.refuses("forget", map[string]any{"origin": d.srv.URL, "person": "bo", "how": "discard"}, "open")
	s.call("close", nil)
	s.refuses("forget", map[string]any{"origin": d.srv.URL, "person": "bo"}, "unsent")
	s.refuses("forget", map[string]any{"origin": d.srv.URL, "person": "bo", "how": "discard"}, "unsent")
	s.open()
	_, unsent, _ := s.do("GET", "/device/api/copies/"+deskSpace+"/unsent", nil)
	if code, out, _ := s.do("POST", "/device/api/copies/"+deskSpace+"/unsent/seen", map[string]any{"seen": unsent["seen"]}); code != 200 {
		t.Fatalf("%d %v", code, out)
	}
	s.call("close", nil)
	s.call("forget", map[string]any{"origin": d.srv.URL, "person": "bo", "how": "discard"})
	if left := accountsIn(t, d.dir); len(left) > 0 {
		t.Errorf("left: %v", left)
	}

	d.offline(false)
	s.open()
	s.keep()
	_, rev = s.read()
	d.offline(true)
	if _, ok := s.write(rev, "to files\n"); !ok {
		t.Fatal("not written")
	}
	all := filepath.Join(t.TempDir(), "all")
	s.call("signOut", map[string]any{"how": "export", "exportTo": all})
	if !holdsFile(all, "Hello") {
		t.Error("nothing was exported")
	}
	if left := accountsIn(t, d.dir); len(left) > 0 {
		t.Errorf("left: %v", left)
	}
	s.refuses("signOut", map[string]any{}, "closed")
}

// accountsIn are the folders of accounts in dir.
func accountsIn(t *testing.T, dir string) (out []string) {
	t.Helper()
	list, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	for _, f := range list {
		if f.IsDir() {
			out = append(out, f.Name())
		}
	}
	return out
}

// The server ends the sign-in and wants the copies gone: the shell passes on its
// words, and the engine acts on them.
func TestAccountOfAnEndedSignIn(t *testing.T) {
	d := newDesk(t)
	s := d.start(t)
	s.open()
	s.keep()
	d.mu.Lock()
	d.answer = func(bool) map[string]any {
		return map[string]any{"ended": map[string]any{"code": "account_disabled", "message": "Disabled.", "copies": "remove"}}
	}
	d.mu.Unlock()
	s.call("event", map[string]any{"event": "inFront"})
	waitFor(t, "the copy to go", func() bool {
		_, out, _ := s.do("GET", "/account/state", nil)
		c, ok := out["copies"].([]any)
		return ok && len(c) == 0
	})
}

// holdsFile says whether a file below dir has name in its name.
func holdsFile(dir, name string) (found bool) {
	filepath.WalkDir(dir, func(p string, d os.DirEntry, err error) error {
		found = found || err == nil && !d.IsDir() && strings.Contains(d.Name(), name)
		return nil
	})
	return found
}

// Stdin ends while a sign-out is sending: nothing is deleted.
func TestAccountStopsDuringASignOut(t *testing.T) {
	d := newDesk(t)
	s := d.start(t)
	s.open()
	s.keep()
	_, rev := s.read()
	reached, release := make(chan struct{}, 100), make(chan struct{})
	d.srv.Always(copiestest.Apply, copiestest.Fault{Before: func() {
		reached <- struct{}{}
		<-release
	}})
	defer sync.OnceFunc(func() { close(release) })()
	if _, ok := s.write(rev, "not yet sent\n"); !ok {
		t.Fatal("not written")
	}
	code := make(chan int, 1)
	go func() {
		r, err := s.send(testSecret, "POST", "/account/signOut", `{"how":"send"}`)
		if err != nil {
			code <- 0
			return
		}
		r.Body.Close()
		code <- r.StatusCode
	}()
	<-reached
	s.stop()
	if got := <-code; got == 200 {
		t.Error("signed out without sending")
	}
	s = d.start(t)
	s.open()
	if body, _ := s.read(); body != "not yet sent\n" {
		t.Errorf("%q", body)
	}
}

// holdApply lets no change be answered until release. reached has one for each
// that arrived.
func (d *desk) holdApply(t *testing.T) (reached chan struct{}, release func()) {
	reached, gate := make(chan struct{}, 100), make(chan struct{})
	d.srv.Always(copiestest.Apply, copiestest.Fault{Before: func() {
		reached <- struct{}{}
		<-gate
	}})
	release = sync.OnceFunc(func() { close(gate) })
	t.Cleanup(release)
	return reached, release
}

// begin is a control call that the shell may give up on. The answer is nil then.
func (s *shell) begin(ctx context.Context, name, body string) <-chan map[string]any {
	out := make(chan map[string]any, 1)
	go func() {
		var got map[string]any
		defer func() { out <- got }()
		r, err := http.NewRequestWithContext(ctx, "POST", s.base+"/account/"+name, strings.NewReader(body))
		if err != nil {
			return
		}
		r.Header.Set("Authorization", "Bearer "+testSecret)
		if a, err := http.DefaultClient.Do(r); err == nil {
			json.NewDecoder(a.Body).Decode(&got)
			a.Body.Close()
		}
	}()
	return out
}

func within[T any](t *testing.T, what string, c <-chan T) (v T) {
	t.Helper()
	select {
	case v = <-c:
	case <-time.After(10 * time.Second):
		t.Fatalf("%s takes too long", what)
	}
	return v
}

// A sign-out that sends over a connection that stands still ends when the shell
// says so, or gives up on it, and deletes nothing. A second one meanwhile does
// nothing, then or later: its caller may be gone by then.
func TestAccountASignOutIsGivenUp(t *testing.T) {
	for _, way := range []string{"cancel", "the caller is gone"} {
		t.Run(way, func(t *testing.T) {
			d := newDesk(t)
			s := d.start(t)
			s.open()
			s.keep()
			_, rev := s.read()
			reached, _ := d.holdApply(t)
			rev, ok := s.write(rev, "only here\n")
			if !ok {
				t.Fatal("not written")
			}
			ctx, giveUp := context.WithCancel(t.Context())
			defer giveUp()
			sending := s.begin(ctx, "signOut", `{"how":"send"}`)
			within(t, "sending", reached)
			waitFor(t, "the sign-out", func() bool { _, ok := s.write(rev, "only here\n"); return !ok })
			for _, name := range []string{"signOut", "forget"} { // neither is kept for later
				if got := within(t, name, s.begin(t.Context(), name, `{"how":"discard"}`)); got["code"] != "canceled" {
					t.Fatalf("%s: %v", name, got)
				}
			}
			if way == "cancel" {
				s.call("cancel", nil)
				if got := within(t, "the end of the sign-out", sending); got["code"] != "canceled" {
					t.Errorf("%v", got)
				}
			} else {
				giveUp()
			}
			// The next call has its turn soon, and all is as it was.
			if got := within(t, "open", s.begin(t.Context(), "open", `{}`)); got["code"] != "open" {
				t.Fatalf("%v", got)
			}
			if _, ok := s.write(rev, "and more\n"); !ok {
				t.Error("nothing can be written any more")
			}
			if body, _ := s.read(); body != "and more\n" {
				t.Errorf("%q", body)
			}
		})
	}
}

// A proxy that the engine cannot use takes away the network, and never what is on
// the device. The server is not asked past it either.
func TestAccountWithAnUnknownProxy(t *testing.T) {
	d := newDesk(t)
	s := d.start(t)
	for _, proxy := range []string{"socks4://127.0.0.1:1080", "PROXY a:1", "http://"} {
		o := s.account()
		o["proxy"] = proxy
		s.call("open", o)
		s.call("event", map[string]any{"event": "proxy", "proxy": proxy})
		s.call("close", nil)
	}
	far, err := http.NewRequest("GET", "https://pages.example/", nil)
	if err != nil {
		t.Fatal(err)
	}
	near, err := http.NewRequest("GET", d.srv.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	log := &locked{}
	a := newAccountServer(t.Context(), accountConfig{logger: slog.New(slog.NewTextHandler(log, nil))}, testSecret)
	for proxy, want := range map[string]string{"direct": "", "http://a:1": "http://a:1", "https://a:1": "https://a:1", "socks5://a:1": "socks5://a:1", "socks5h://a:1": "socks5h://a:1",
		"socks4://bo:hidden@a:1": "refused", "PROXY a:1": "refused"} {
		a.setProxy(proxy)
		u, err := a.transport.Proxy(far)
		got := ""
		if err != nil {
			got = "refused"
		} else if u != nil {
			got = u.String()
		}
		if got != want {
			t.Errorf("%s: %q", proxy, got)
		}
		if u, err := a.transport.Proxy(near); u != nil || err != nil {
			t.Errorf("%s: this computer through %v %v", proxy, u, err)
		}
	}
	if got := log.String(); !strings.Contains(got, "proxy") || strings.Contains(got, "hidden") {
		t.Errorf("the log: %s", got)
	}
}

// asEngine in the environment makes this program the command.
const asEngine = "PETALBOOK_TEST_ENGINE"

func TestMain(m *testing.M) {
	if os.Getenv(asEngine) != "" {
		main()
		return
	}
	os.Exit(m.Run())
}

// A shell that was killed leaves nobody at the other end of any pipe. The engine
// closes in order all the same.
func TestTheShellIsKilled(t *testing.T) {
	d := newDesk(t)
	for name, args := range map[string][]string{
		"account": {"account", "--dir", d.dir},
		"serve":   {"serve", "--space", filepath.Join(t.TempDir(), "space"), "--state-dir", filepath.Join(t.TempDir(), "state")},
	} {
		t.Run(name, func(t *testing.T) {
			cmd := exec.Command(os.Args[0], append(args, "--listen", "127.0.0.1:0", "--app-launch")...)
			cmd.Env = append(os.Environ(), asEngine+"=1")
			in, err1 := cmd.StdinPipe()
			out, outW, err2 := os.Pipe()
			errs, errsW, err3 := os.Pipe()
			if err := errors.Join(err1, err2, err3); err != nil {
				t.Fatal(err)
			}
			cmd.Stdout, cmd.Stderr = outW, errsW
			if err := cmd.Start(); err != nil {
				t.Fatal(err)
			}
			outW.Close()
			errsW.Close()
			ended := make(chan error, 1)
			go func() { ended <- cmd.Wait() }()
			t.Cleanup(func() { cmd.Process.Kill() })
			s := &shell{t: t, d: d, errs: &locked{}}
			go io.Copy(s.errs, errs)
			io.WriteString(in, testSecret+"\n")
			if within(t, "the start", s.listen(out)) == "" {
				t.Fatalf("no ready line\n%s", s.errs)
			}
			if name == "account" {
				s.open()
				s.keep()
				_, rev := s.read()
				reached, _ := d.holdApply(t)
				if _, ok := s.write(rev, "saved\n"); !ok {
					t.Fatal("not written")
				}
				s.begin(t.Context(), "signOut", `{"how":"send"}`)
				within(t, "sending", reached)
			}
			for _, c := range []io.Closer{out, errs, in} {
				c.Close()
			}
			select {
			case err := <-ended:
				if err != nil {
					t.Errorf("it ended with %v", err)
				}
			case <-time.After(30 * time.Second):
				t.Error("it does not end")
			}
		})
	}
}
