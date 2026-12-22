package gitstore

import (
	"bytes"
	"compress/gzip"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// pkt is a request of protocol version 2: a line for each string, "|" the
// delimiter, and a flush at the end.
func pkt(lines ...string) string {
	var b strings.Builder
	for _, l := range lines {
		if l == "|" {
			b.WriteString("0001")
			continue
		}
		fmt.Fprintf(&b, "%04x%s\n", len(l)+5, l)
	}
	return b.String() + "0000"
}

// serveHTTP serves r the way the server's routes do, for the stock git.
func serveHTTP(t testing.TB, r *Repo, tip func(context.Context) (ServedTip, error)) string {
	t.Helper()
	if tip == nil {
		tip = r.ServedTip
	}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		switch {
		case q.Method == "GET" && q.URL.Path == "/s/info/refs" && q.URL.RawQuery == "service=git-upload-pack":
			w.Header().Set("Content-Type", "application/x-git-upload-pack-advertisement")
			if err := r.ServeRefs(q.Context(), q.Header.Get("Git-Protocol"), w); err != nil {
				http.Error(w, err.Error(), 400)
			}
		case q.Method == "POST" && q.URL.Path == "/s/git-upload-pack":
			body := io.Reader(q.Body)
			if q.Header.Get("Content-Encoding") == "gzip" {
				z, err := gzip.NewReader(body)
				if err != nil {
					http.Error(w, err.Error(), 400)
					return
				}
				body = z
			}
			w.Header().Set("Content-Type", "application/x-git-upload-pack-result")
			req, err := ReadFetchRequest(body)
			if err == nil {
				err = r.ServeFetch(q.Context(), req, w, tip)
			}
			if errors.Is(err, ErrFetchRequest) {
				http.Error(w, err.Error(), 400)
			}
		default:
			http.Error(w, "no", 403)
		}
	}))
	t.Cleanup(srv.Close)
	return srv.URL + "/s"
}

// plainGit runs the stock git and returns what it printed, failure or not.
func plainGit(dir string, args ...string) (string, error) {
	cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull, "GIT_TERMINAL_PROMPT=0")
	out, err := cmd.CombinedOutput()
	return strings.TrimSpace(string(out)), err
}

// servedRepo has three commits, a tag, a remote's ref and a kept unpushed
// commit besides its branch.
func servedRepo(t testing.TB) *Repo {
	t.Helper()
	ctx := context.Background()
	r := New(Options{Dir: t.TempDir()})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	for i := 1; i <= 3; i++ {
		write(t, r.Dir(), "a.md", fmt.Sprintf("version %d\n", i))
		write(t, r.Dir(), fmt.Sprintf("d/p%d.md", i), "page\n")
		if _, err := r.CommitPaths(ctx, []string{"a.md", fmt.Sprintf("d/p%d.md", i)}, msg, person, svc); err != nil {
			t.Fatal(err)
		}
	}
	sh(t, r.Dir(), "tag", "v1", "HEAD~1")
	sh(t, r.Dir(), "update-ref", "refs/remotes/origin/main", "HEAD~1")
	sh(t, r.Dir(), "branch", "other", "HEAD~2")
	if _, err := r.KeepUnpushed(ctx, sh(t, r.Dir(), "rev-parse", "HEAD~1"), time.Now()); err != nil {
		t.Fatal(err)
	}
	return r
}

func TestServeShowsOnlyTheBranch(t *testing.T) {
	t.Parallel()
	needGit(t)
	r := servedRepo(t)
	head := r.Head(context.Background())
	url := serveHTTP(t, r, nil)
	want := "ref: refs/heads/main\tHEAD\n" + head + "\tHEAD\n" + head + "\trefs/heads/main"
	if out, err := plainGit(t.TempDir(), "ls-remote", "--symref", url); err != nil || out != want {
		t.Errorf("%q (%v), want %q", out, err, want)
	}
	// An older protocol is refused, not answered with something that the
	// client takes for an empty repository.
	for _, proto := range []string{"1", "0"} {
		if out, err := plainGit(t.TempDir(), "-c", "protocol.version="+proto, "ls-remote", url); err == nil {
			t.Errorf("protocol %s: %q", proto, out)
		}
	}
	// What git itself answers names no commit at all.
	var b bytes.Buffer
	if err := r.ServeRefs(context.Background(), "version=1", &b); !errors.Is(err, ErrFetchProtocol) || b.Len() > 0 {
		t.Errorf("version 1: %v %q", err, b.String())
	}
	if err := r.ServeRefs(context.Background(), "foo:version=2", &b); err != nil {
		t.Fatal(err)
	}
	if s := b.String(); !strings.HasPrefix(s, "000eversion 2\n") || strings.Contains(s, head) || strings.Contains(s, "refs/") || !strings.Contains(s, "filter") {
		t.Errorf("the advertisement: %q", s)
	}
}

// A clone, a clone without contents that asks for them later, a shallow one
// made deeper, and a fetch of what is new, all with the stock git.
func TestStockGitClonesAndFetches(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	r := servedRepo(t)
	url := serveHTTP(t, r, nil)
	dir := t.TempDir()
	for _, args := range [][]string{
		{"clone", "-q", url, "full"},
		{"clone", "-q", "--filter=blob:none", url, "partial"},
		{"clone", "-q", "--depth=1", url, "shallow"},
	} {
		if out, err := plainGit(dir, args...); err != nil {
			t.Fatalf("%v: %v\n%s", args, err, out)
		}
	}
	full, partial, shallow := filepath.Join(dir, "full"), filepath.Join(dir, "partial"), filepath.Join(dir, "shallow")
	if got := sh(t, full, "for-each-ref", "--format=%(refname)"); got != "refs/heads/main\nrefs/remotes/origin/HEAD\nrefs/remotes/origin/main" {
		t.Errorf("the clone has the refs %q", got)
	}
	sh(t, full, "fsck", "--strict")
	if got := sh(t, shallow, "rev-list", "--count", "HEAD"); got != "1" {
		t.Errorf("a shallow clone of %s commits", got)
	}
	if out, err := plainGit(shallow, "fetch", "-q", "--deepen=1"); err != nil || sh(t, shallow, "rev-list", "--count", "HEAD") != "2" {
		t.Errorf("deepen: %v %s", err, out)
	}

	// An old version is not in the partial clone, and comes by its id.
	old := sh(t, r.Dir(), "rev-parse", "HEAD~2:a.md")
	if out := sh(t, partial, "rev-list", "--objects", "--all", "--missing=print"); !strings.Contains(out, "?"+old) {
		t.Fatalf("the clone is not partial: %s", out)
	}
	if out, err := plainGit(partial, "cat-file", "blob", old); err != nil || out != "version 1" {
		t.Errorf("an old version by its id: %q (%v)", out, err)
	}

	write(t, r.Dir(), "a.md", "version 4\n")
	if _, err := r.CommitPaths(ctx, []string{"a.md"}, msg, person, svc); err != nil {
		t.Fatal(err)
	}
	for _, c := range []string{full, partial} {
		if out, err := plainGit(c, "pull", "-q", "--ff-only"); err != nil || sh(t, c, "rev-parse", "HEAD") != r.Head(ctx) {
			t.Errorf("fetch of a new commit: %v %s", err, out)
		}
	}
	// Nothing goes the other way.
	write(t, full, "a.md", "mine\n")
	sh(t, full, "commit", "-qam", "mine")
	if out, err := plainGit(full, "push", "-q", "origin", "main"); err == nil {
		t.Errorf("a push went through: %s", out)
	}
	if got := sh(t, r.Dir(), "rev-parse", "main"); got != sh(t, full, "rev-parse", "origin/main") {
		t.Error("the branch moved")
	}
}

// Many ids in one request: git first posts an empty request to see whether it
// may, then the long one in chunks.
func TestServeFetchOfManyObjectsByID(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	r := New(Options{Dir: t.TempDir()})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	const n = 1500
	var paths []string
	for i := range n {
		p := fmt.Sprintf("d%d/p%d.md", i%10, i)
		write(t, r.Dir(), p, fmt.Sprintf("page %d\n", i))
		paths = append(paths, p)
	}
	if _, err := r.CommitPaths(ctx, paths, msg, person, svc); err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if out, err := plainGit(dir, "-c", "http.postBuffer=65536", "clone", "-q", "--filter=blob:none", serveHTTP(t, r, nil), "c"); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	if b, err := os.ReadFile(filepath.Join(dir, "c", "d9", "p1499.md")); err != nil || string(b) != "page 1499\n" {
		t.Errorf("checkout: %q %v", b, err)
	}
}

// The commit shown is the one the caller names, not the branch's.
func TestServeShowsTheTipItIsGiven(t *testing.T) {
	t.Parallel()
	needGit(t)
	r := servedRepo(t)
	accepted := sh(t, r.Dir(), "rev-parse", "HEAD~1")
	url := serveHTTP(t, r, func(context.Context) (ServedTip, error) { return ServedTip{"main", accepted}, nil })
	dir := t.TempDir()
	if out, err := plainGit(dir, "clone", "-q", url, "c"); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	c := filepath.Join(dir, "c")
	if got := sh(t, c, "rev-parse", "HEAD"); got != accepted {
		t.Errorf("cloned %s, want %s", got, accepted)
	}
	if out, err := plainGit(c, "cat-file", "-e", r.Head(context.Background())); err == nil {
		t.Errorf("the clone got the later commit: %s", out)
	}
}

func TestServedTip(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	for _, sha256 := range []bool{false, true} {
		r := New(Options{Dir: t.TempDir()})
		init := r.Init
		if sha256 {
			init = r.InitSHA256
		}
		if err := init(ctx, "notes/v1"); err != nil {
			t.Fatal(err)
		}
		if tip, err := r.ServedTip(ctx); err != nil || tip != (ServedTip{Branch: "notes/v1"}) {
			t.Errorf("no commit yet: %+v %v", tip, err)
		}
		url, dir := serveHTTP(t, r, nil), t.TempDir()
		if out, err := plainGit(dir, "clone", "-q", url, "empty"); err != nil {
			t.Errorf("clone of an empty space: %v %s", err, out)
		} else if got := sh(t, filepath.Join(dir, "empty"), "symbolic-ref", "HEAD"); got != "refs/heads/notes/v1" {
			t.Errorf("an empty clone is on %s", got)
		}
		write(t, r.Dir(), "a.md", "x\n")
		sh(t, r.Dir(), "add", "a.md")
		sh(t, r.Dir(), "commit", "-qm", "1")
		head := r.Head(ctx)
		if tip, err := r.ServedTip(ctx); err != nil || tip != (ServedTip{"notes/v1", head}) {
			t.Errorf("%+v %v", tip, err)
		}
		if out, err := plainGit(dir, "clone", "-q", url, "c"); err != nil || sh(t, filepath.Join(dir, "c"), "rev-parse", "HEAD") != head {
			t.Errorf("clone: %v %s", err, out)
		}
		sh(t, r.Dir(), "checkout", "-q", "--detach")
		if tip, err := r.ServedTip(ctx); err != nil || tip != (ServedTip{Commit: head}) {
			t.Errorf("detached: %+v %v", tip, err)
		}
		// A failure is not an empty space.
		canceled, cancel := context.WithCancel(ctx)
		cancel()
		if tip, err := r.ServedTip(canceled); err == nil {
			t.Errorf("canceled: %+v", tip)
		}
	}
}

// What the server's own partial clone lacks is an error for the client that
// asks for it, and nobody is asked for it.
func TestServeAMissingObjectFailsWithoutTheNetwork(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	remote := filterRemote(t)
	o := seedHistory(t, remote)
	r := newClone(t, fileURL(remote), nil)
	if err := r.FetchFiltered(ctx, "main", true); err != nil {
		t.Fatal(err)
	}
	tip := r.RemoteTip(ctx, "main")
	if err := r.PrefetchMove(ctx, "", tip); err != nil {
		t.Fatal(err)
	}
	if err := r.ResetHard(ctx, tip); err != nil {
		t.Fatal(err)
	}
	old := sh(t, o, "rev-parse", "HEAD~4:d/a.md")
	var asked atomic.Int64
	origin := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { asked.Add(1); http.Error(w, "no", 500) }))
	defer origin.Close()
	if err := r.SetRemote(ctx, origin.URL+"/x.git"); err != nil {
		t.Fatal(err)
	}

	url, dir := serveHTTP(t, r, nil), t.TempDir()
	if out, err := plainGit(dir, "clone", "-q", "--filter=blob:none", url, "c"); err != nil {
		t.Fatalf("a partial clone of a partial clone: %v\n%s", err, out)
	}
	c := filepath.Join(dir, "c")
	if out, err := plainGit(c, "cat-file", "blob", old); err == nil || !strings.Contains(out, "not our ref "+old) {
		t.Errorf("an old version that is not here: %v %q", err, out)
	}
	if out, err := plainGit(c, "status", "--porcelain"); err != nil || out != "" {
		t.Errorf("the clone after it: %v %q", err, out)
	}
	if out, err := plainGit(dir, "clone", "-q", url, "all"); err == nil {
		t.Errorf("a full clone of a partial clone went through: %s", out)
	}
	var b bytes.Buffer
	err := r.ServeFetch(ctx, []byte(pkt("command=fetch", "|", "want "+old, "done")), &b, r.ServedTip)
	var ge *GitError
	if !errors.As(err, &ge) || ge.Sub != "upload-pack" || !strings.Contains(b.String(), "ERR upload-pack: not our ref") {
		t.Errorf("%v, answer %q", err, b.String())
	}
	if n := asked.Load(); n != 0 {
		t.Errorf("the remote was asked %d times", n)
	}
}

func TestServeRefusesWhatIsNotAFetch(t *testing.T) {
	t.Parallel()
	needGit(t)
	r := servedRepo(t)
	ctx := context.Background()
	want := "want " + r.Head(ctx)
	noTip := func(context.Context) (ServedTip, error) { t.Error("the tip was asked for"); return ServedTip{}, nil }
	for name, req := range map[string]string{
		"nothing":              "",
		"version 0":            pkt(want, "|", "done"),
		"no flush":             strings.TrimSuffix(pkt("command=fetch", "|", want, "done"), "0000"),
		"two requests":         pkt("command=fetch", "|", want, "done") + pkt("command=ls-refs"),
		"flush, then a list":   "0000" + pkt("command=ls-refs"),
		"two commands":         pkt("command=fetch", "command=ls-refs", "|", want),
		"an empty command":     pkt("command="),
		"another command":      pkt("command=object-info", "|", "size"),
		"a push":               pkt("command=receive-pack"),
		"two delimiters":       pkt("command=fetch", "|", want, "|", "done"),
		"response end":         "0012command=fetch\n0002",
		"length 3":             "0003" + pkt("command=fetch"),
		"length past the end":  "00ffcommand=fetch\n0000",
		"no length":            "command=fetch",
		"a sign in the length": "+012command=fetch\n0000",
	} {
		var b bytes.Buffer
		if err := r.ServeFetch(ctx, []byte(req), &b, noTip); !errors.Is(err, ErrFetchRequest) || b.Len() > 0 {
			t.Errorf("%s: %v, %q", name, err, b.String())
		}
	}
	var b bytes.Buffer
	if err := r.ServeFetch(ctx, []byte("0000"), &b, noTip); err != nil || b.Len() > 0 {
		t.Errorf("the empty request: %v, %q", err, b.String())
	}
	endless := io.MultiReader(strings.NewReader("0012command=fetch\n0001"), &repeat{s: "0032" + want + "\n"})
	if _, err := ReadFetchRequest(endless); !errors.Is(err, ErrFetchRequestTooLarge) {
		t.Errorf("a request without end: %v", err)
	}
	// A ref cannot be named in place of an id: its commit may not be shown.
	if err := r.ServeFetch(ctx, []byte(pkt("command=fetch", "|", "want-ref refs/heads/other", "done")), &b, noTip); err == nil || strings.Contains(b.String(), "packfile") {
		t.Errorf("want-ref: %v, %q", err, b.String())
	}
	// An error of the tip is the answer, not an empty list.
	b.Reset()
	boom := errors.New("boom")
	if err := r.ServeFetch(ctx, []byte(pkt("command=ls-refs")), &b, func(context.Context) (ServedTip, error) { return ServedTip{}, boom }); err != boom || b.Len() > 0 {
		t.Errorf("%v, %q", err, b.String())
	}
}

type repeat struct {
	s string
	i int
}

func (r *repeat) Read(p []byte) (int, error) {
	n := copy(p, r.s[r.i:])
	r.i = (r.i + n) % len(r.s)
	return n, nil
}

func TestLsRefsHonorsWhatIsAsked(t *testing.T) {
	t.Parallel()
	id := strings.Repeat("a", 40)
	at := ServedTip{"main", id}
	for _, c := range []struct {
		tip  ServedTip
		args []string
		want string
	}{
		{at, nil, pkt(id+" HEAD", id+" refs/heads/main")},
		{at, []string{"peel", "symrefs"}, pkt(id+" HEAD symref-target:refs/heads/main", id+" refs/heads/main")},
		{at, []string{"ref-prefix refs/heads/"}, pkt(id + " refs/heads/main")},
		{at, []string{"ref-prefix refs/tags/", "ref-prefix HEAD"}, pkt(id + " HEAD")},
		{at, []string{"ref-prefix refs/petalbook/"}, "0000"},
		{ServedTip{"", id}, []string{"symrefs"}, pkt(id + " HEAD")},
		{ServedTip{"main", ""}, []string{"symrefs"}, "0000"},
		{ServedTip{"main", ""}, []string{"symrefs", "unborn"}, pkt("unborn HEAD symref-target:refs/heads/main")},
	} {
		if got := string(lsRefs(c.tip, c.args)); got != c.want {
			t.Errorf("%+v %q: %q, want %q", c.tip, c.args, got, c.want)
		}
	}
}

// A folder of a larger repository would give the rest of it away.
func TestServeRefusesAFolderOfARepository(t *testing.T) {
	t.Parallel()
	needGit(t)
	outer := servedRepo(t)
	r := New(Options{Dir: filepath.Join(outer.Dir(), "d")})
	var b bytes.Buffer
	if err := r.ServeRefs(context.Background(), "version=2", &b); !errors.Is(err, ErrNotServable) {
		t.Errorf("refs: %v", err)
	}
	if err := r.ServeFetch(context.Background(), []byte(pkt("command=ls-refs")), &b, r.ServedTip); !errors.Is(err, ErrNotServable) || b.Len() > 0 {
		t.Errorf("fetch: %v %q", err, b.String())
	}
}

// A client that goes away ends git, and so does the caller's context.
func TestServeFetchEndsWithItsClient(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	r := New(Options{Dir: t.TempDir()})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	// More than a pipe holds, and not to be compressed away.
	noise := make([]byte, 4<<20)
	x := uint32(1)
	for i := range noise {
		x = x*1664525 + 1013904223
		noise[i] = byte(x >> 24)
	}
	write(t, r.Dir(), "big.bin", string(noise))
	if _, err := r.CommitPaths(ctx, []string{"big.bin"}, msg, person, svc); err != nil {
		t.Fatal(err)
	}
	req := pkt("command=fetch", "|", "want "+r.Head(ctx), "done")

	gone := errors.New("the client went away")
	if err := r.ServeFetch(ctx, []byte(req), writerFunc(func([]byte) (int, error) { return 0, gone }), nil); err == nil {
		t.Error("a client that went away: no error")
	}

	held, release := make(chan struct{}, 1), make(chan struct{})
	cctx, cancel := context.WithCancel(ctx)
	done := make(chan error, 1)
	go func() {
		done <- r.ServeFetch(cctx, []byte(req), writerFunc(func(p []byte) (int, error) {
			select {
			case held <- struct{}{}:
			default:
			}
			<-release
			return len(p), nil
		}), nil)
	}()
	select {
	case <-held: // git is in the middle of its answer
	case err := <-done:
		t.Fatalf("the fetch ended by itself: %v", err)
	}
	cancel()
	time.Sleep(200 * time.Millisecond) // the pipe is full, so git cannot end by itself
	close(release)
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Errorf("canceled: %v", err)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("the fetch goes on after its context ended")
	}
}

// A client may be slow, up to the caller's deadline: what git left in the pipe
// when it ended still arrives, however long that takes.
func TestServeFetchWaitsForASlowClient(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	r := New(Options{Dir: t.TempDir()})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	// More than one read of the copy, and less than a pipe holds: git ends
	// while the client is at its first piece.
	noise := make([]byte, 48<<10)
	x := uint32(1)
	for i := range noise {
		x = x*1664525 + 1013904223
		noise[i] = byte(x >> 24)
	}
	write(t, r.Dir(), "big.bin", string(noise))
	if _, err := r.CommitPaths(ctx, []string{"big.bin"}, msg, person, svc); err != nil {
		t.Fatal(err)
	}
	req := pkt("command=fetch", "|", "want "+r.Head(ctx), "no-progress", "done")
	var got bytes.Buffer
	paused := false
	err := r.ServeFetch(ctx, []byte(req), writerFunc(func(p []byte) (int, error) {
		if !paused {
			paused = true
			time.Sleep(4 * time.Second)
		}
		return got.Write(p)
	}), nil)
	// The flush at the end of the answer is the last thing git writes.
	if err != nil || got.Len() < len(noise) || !strings.HasSuffix(got.String(), "0000") {
		t.Errorf("a slow client got %d bytes, not the whole answer: %v", got.Len(), err)
	}
}

// Every argument of a fetch is one that names objects by their ids only: git
// takes a revision in some, which would tell what a hidden branch has.
func TestServeFetchTakesNoRevisions(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	r := servedRepo(t)
	shown := sh(t, r.Dir(), "rev-parse", "HEAD~1")
	write(t, r.Dir(), "secret.md", "a.md\n")
	if _, err := r.CommitPaths(ctx, []string{"secret.md"}, msg, person, svc); err != nil {
		t.Fatal(err)
	}
	for _, arg := range []string{
		"filter sparse:oid=HEAD:secret.md",
		"filter sparse:oid=HEAD:nope.md",
		"filter sparse:oid=" + sh(t, r.Dir(), "rev-parse", "HEAD:secret.md"),
		"filter combine:blob:none+sparse:oid=HEAD:secret.md",
		"filter combine:blob:none+sparse%3aoid=HEAD:secret.md",
		"filter blob:none\nfilter sparse:oid=HEAD:secret.md",
		"filter blob:limit=1x",
		"filter blob:limit=",
		"filter",
		"deepen-not main",
		"deepen-not refs/heads/other",
		"deepen -1",
		"want-ref refs/heads/other",
		"want HEAD",
		"want " + shown[:12],
		"want " + shown + " x",
		"have main",
		"shallow main",
		"packfile-uris https",
		"sideband-all",
		"anything",
		"",
	} {
		req := pkt("command=fetch", "|", "want "+shown, arg, "done")
		var b bytes.Buffer
		if err := r.ServeFetch(ctx, []byte(req), &b, nil); !errors.Is(err, ErrFetchRequest) || b.Len() > 0 {
			t.Errorf("%q: %v, %d bytes", arg, err, b.Len())
		}
		if err := refuseStdin(uploadPackArgs(false), []byte(req)); !errors.Is(err, errDestructive) {
			t.Errorf("%q as git's input: %v", arg, err)
		}
	}
	for _, arg := range []string{
		"filter blob:none", "filter blob:limit=1024", "filter blob:limit=1k", "have " + shown, "have " + strings.Repeat("a", 40),
		"deepen 1", "deepen 2147483647", "deepen-since 1000000000",
		"thin-pack", "no-progress", "include-tag", "ofs-delta",
	} {
		var b bytes.Buffer
		if err := r.ServeFetch(ctx, []byte(pkt("command=fetch", "|", "want "+shown, arg, "done")), &b, nil); err != nil || !strings.Contains(b.String(), "PACK") {
			t.Errorf("%q: %v, %.80q", arg, err, b.String())
		}
	}
}

// A tag is not shown, so it is not sent either: git asks for the tags of what it
// fetches (include-tag), and would be given the hidden ones.
func TestServeSendsNoHiddenTag(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	r := servedRepo(t)
	shown := r.Head(ctx)
	objects := func(args ...string) int {
		t.Helper()
		var b bytes.Buffer
		req := pkt(append([]string{"command=fetch", "|", "want " + shown, "no-progress"}, args...)...)
		if err := r.ServeFetch(ctx, []byte(req), &b, nil); err != nil {
			t.Fatal(err)
		}
		i := bytes.Index(b.Bytes(), []byte("PACK"))
		if i < 0 || b.Len() < i+12 {
			t.Fatalf("no pack: %.80q", b.String())
		}
		return int(b.Bytes()[i+11])
	}
	sh(t, r.Dir(), "tag", "-a", "-m", "PRIVATE", "hidden", "HEAD")
	if without, with := objects("done"), objects("include-tag", "done"); with != without {
		t.Errorf("include-tag sends %d objects more: the tag of a hidden ref", with-without)
	}
	req := pkt("command=fetch", "|", "want "+shown, "include-tag", "done")
	if err := refuseStdin(uploadPackArgs(false), []byte(req)); !errors.Is(err, errDestructive) {
		t.Errorf("include-tag as git's input: %v", err)
	}

	url, dir := serveHTTP(t, r, nil), t.TempDir()
	if out, err := plainGit(dir, "clone", "-q", url, "c"); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	write(t, r.Dir(), "a.md", "new\n")
	if _, err := r.CommitPaths(ctx, []string{"a.md"}, msg, person, svc); err != nil {
		t.Fatal(err)
	}
	sh(t, r.Dir(), "tag", "-a", "-m", "PRIVATE2", "hidden2", "HEAD")
	id := sh(t, r.Dir(), "rev-parse", "refs/tags/hidden2")
	c := filepath.Join(dir, "c")
	if out, err := plainGit(c, "fetch", "-q"); err != nil {
		t.Fatalf("%v %s", err, out)
	}
	if got, want := sh(t, c, "rev-parse", "origin/HEAD"), r.Head(ctx); got != want {
		t.Errorf("fetched %s, not %s", got, want)
	}
	if out, err := plainGit(c, "cat-file", "-p", id); err == nil {
		t.Errorf("a fetch brought the hidden tag:\n%s", out)
	}
}

type writerFunc func([]byte) (int, error)

func (f writerFunc) Write(p []byte) (int, error) { return f(p) }

func TestUploadPackFormsAreExact(t *testing.T) {
	t.Parallel()
	const filter, any, hide = "uploadpack.allowFilter=true", "uploadpack.allowAnySHA1InWant=true", "uploadpack.hideRefs=refs"
	good := []string{"-c", filter, "-c", any, "-c", hide, "upload-pack", "--stateless-rpc", "."}
	adv := []string{"-c", filter, "-c", any, "-c", hide, "upload-pack", "--stateless-rpc", "--advertise-refs", "."}
	for _, args := range [][]string{good, adv} {
		if err := refuseDestructive(args); err != nil {
			t.Errorf("%v refused: %v", args, err)
		}
		if sub, _ := Subcommand(args); sub != "upload-pack" {
			t.Errorf("%v is taken for %q", args, sub)
		}
	}
	with := func(i int, more ...string) []string {
		return append(append(append([]string{}, good[:i]...), more...), good[i:]...)
	}
	for _, args := range [][]string{
		{"upload-pack", "."},
		{"upload-pack", "--stateless-rpc", "."},
		{"-c", filter, "-c", any, "upload-pack", "--stateless-rpc", "."},
		{"-c", any, "-c", filter, "-c", hide, "upload-pack", "--stateless-rpc", "."},
		{"-c", filter, "-c", any, "-c", "uploadpack.hideRefs=refs/petalbook", "upload-pack", "--stateless-rpc", "."},
		with(0, "-c", "uploadpack.packObjectsHook=/tmp/x"),
		with(6, "-c", "uploadpack.packObjectsHook=/tmp/x"),
		with(6, "-c", "uploadpack.hideRefs=!refs/petalbook"),
		with(6, "-c", "uploadpack.allowRefInWant=true"),
		with(6, "-c", "core.quotepath=off"),
		with(0, "-C", "/tmp"),
		with(0, "--no-pager"),
		with(8, "--strict"),
		with(8, "--timeout=5"),
		with(8, "--advertise-refs", "--advertise-refs"),
		append(append([]string{}, good...), "x"),
		append(append([]string{}, good[:8]...), "/etc"),
		append(append([]string{}, good[:8]...), ".."),
		good[:8],
		{"-c", filter, "-c", any, "-c", hide, "receive-pack", "--stateless-rpc", "."},
		{"receive-pack", "--stateless-rpc", "."},
		{"receive-pack", "."},
		{"upload-archive", "."},
		{"http-backend"},
		{"daemon"},
		// The settings belong to upload-pack alone.
		{"-c", filter, "status"},
		{"-c", hide, "for-each-ref"},
		{"-c", "uploadpack.packObjectsHook=/tmp/x", "status"},
	} {
		if err := refuseDestructive(args); !errors.Is(err, errDestructive) {
			t.Errorf("git %v was allowed (%v)", args, err)
		}
	}
	// The input is one fetch: git itself is never asked for the refs.
	id := strings.Repeat("a", 40)
	fetch := pkt("command=fetch", "|", "want "+id, "done")
	if err := refuseStdin(good, []byte(fetch)); err != nil {
		t.Error(err)
	}
	if err := refuseStdin(adv, nil); err != nil {
		t.Error(err)
	}
	for _, c := range []struct {
		args []string
		in   string
	}{{good, ""}, {good, "0000"}, {good, pkt("command=ls-refs")}, {good, fetch + fetch}, {good, pkt("want " + id)}, {adv, fetch}} {
		if err := refuseStdin(c.args, []byte(c.in)); !errors.Is(err, errDestructive) {
			t.Errorf("input %q was allowed", c.in)
		}
	}
}

// The repack with a bitmap keeps every object, writes the bitmap, and the
// plain one works after it.
func TestMaintainWithBitmap(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	if err := refuseDestructive(bitmapRepackArgs()); err != nil {
		t.Fatal(err)
	}
	r := servedRepo(t)
	bitmaps := func() int {
		m, _ := filepath.Glob(filepath.Join(r.Dir(), ".git", "objects", "pack", "multi-pack-index-*.bitmap"))
		return len(m)
	}
	commit := func(n int) {
		for i := range n {
			write(t, r.Dir(), "a.md", fmt.Sprintf("commit %d of %d\n", i, n))
			if _, err := r.CommitPaths(ctx, []string{"a.md"}, msg, person, svc); err != nil {
				t.Fatal(err)
			}
		}
	}
	orphanFile := filepath.Join(t.TempDir(), "o")
	os.WriteFile(orphanFile, []byte("a commit in flight\n"), 0o644)
	orphan := sh(t, r.Dir(), "hash-object", "-w", orphanFile)
	url, dir := serveHTTP(t, r, nil), t.TempDir()
	check := func(name string) {
		t.Helper()
		sh(t, r.Dir(), "fsck", "--strict")
		if got := sh(t, r.Dir(), "cat-file", "-t", orphan); got != "blob" {
			t.Errorf("%s: the object no commit has yet is gone", name)
		}
		if out, err := plainGit(dir, "clone", "-q", "--filter=blob:none", url, name); err != nil || sh(t, filepath.Join(dir, name), "rev-parse", "HEAD") != r.Head(ctx) {
			t.Errorf("%s: clone: %v %s", name, err, out)
		}
	}
	if err := r.MaintainWithBitmap(ctx); err != nil {
		t.Fatal(err)
	}
	if n := bitmaps(); n != 1 {
		t.Fatalf("%d bitmaps", n)
	}
	check("first")
	for i, run := range []func(context.Context) error{r.Maintain, r.MaintainWithBitmap, r.MaintainWithBitmap, r.Maintain} {
		commit(4 * (i + 1))
		if err := run(ctx); err != nil {
			t.Fatal(err)
		}
		check(fmt.Sprint("after", i))
	}

	// A partial clone has no bitmap, and is packed all the same.
	remote := filterRemote(t)
	seedHistory(t, remote)
	p := newClone(t, fileURL(remote), nil)
	if err := p.FetchFiltered(ctx, "main", true); err != nil {
		t.Fatal(err)
	}
	if err := p.MaintainWithBitmap(ctx); err != nil {
		t.Errorf("a partial clone: %v", err)
	}
	if m, _ := filepath.Glob(filepath.Join(p.Dir(), ".git", "objects", "pack", "multi-pack-index*")); len(m) != 0 {
		t.Errorf("a partial clone got %v", m)
	}
}
