package gitstore

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// A commit made beside the branch: only what was asked differs from its base,
// folders left empty go, and every object it needs was flushed.
func TestCommitOn(t *testing.T) {
	needGit(t)
	ctx := context.Background()
	dir := filepath.Join(t.TempDir(), "repo")
	r := New(Options{Dir: dir})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	write(t, dir, "a.md", "a\n")
	write(t, dir, "d/e/b.md", "b\n")
	write(t, dir, "g/c.md", "c\n")
	sh(t, dir, "add", "-A")
	sh(t, dir, "commit", "-qm", "base")
	base := r.Head(ctx)
	before := len(rec.all())
	c, err := r.CommitOn(ctx, base, map[string]MergePut{"d/e/b.md": {Data: []byte("b2\n")}, "new/x.md": {Data: []byte("x\n")}},
		[]string{"g/c.md"}, "cut", person, svc)
	if err != nil {
		t.Fatal(err)
	}
	if r.Head(ctx) != base || sh(t, dir, "status", "--porcelain") != "" {
		t.Error("the repository moved")
	}
	if got := sh(t, dir, "ls-tree", "-r", "--name-only", c); got != "a.md\nd/e/b.md\nnew/x.md" {
		t.Errorf("files %q", got)
	}
	if got := sh(t, dir, "show", c+":d/e/b.md"); got != "b2" {
		t.Errorf("content %q", got)
	}
	for _, cmd := range rec.all()[before:] {
		line := strings.Join(cmd.Args, " ")
		for _, sub := range []string{"hash-object", "mktree", "commit-tree"} {
			if cmd.Dir == dir && strings.Contains(line, sub) && !strings.HasPrefix(line, "-c core.fsync=") {
				t.Errorf("not flushed: git %s", line)
			}
		}
	}
	for _, bad := range []string{"", "HEAD", strings.Repeat("a", 40)} {
		if _, err := r.CommitOn(ctx, bad, nil, nil, "x", person, svc); err == nil {
			t.Errorf("base %q was taken", bad)
		}
	}
	if _, err := r.CommitOn(ctx, base, nil, []string{"a.md", "d/e/b.md", "g/c.md"}, "x", person, svc); err == nil {
		t.Error("a commit of nothing at all was made")
	}
}

// With NoRedirects a token never leaves the address it is for: not even the
// first request follows a redirect.
func TestTokenWithoutRedirects(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	asked := make(chan string, 16)
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked <- r.URL.Path
		w.WriteHeader(http.StatusNotFound)
	}))
	t.Cleanup(other.Close)
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, other.URL+r.URL.RequestURI(), http.StatusFound)
	}))
	t.Cleanup(srv.Close)
	for _, no := range []bool{true, false} {
		r := New(Options{Dir: filepath.Join(t.TempDir(), "clone"), AllowUnsafe: true,
			Cred: Token{Get: func() (string, error) { return "secret-token", nil }, URL: srv.URL, NoRedirects: no}})
		if err := r.Init(ctx, "main"); err != nil {
			t.Fatal(err)
		}
		if err := r.SetRemote(ctx, srv.URL+"/x.git"); err != nil {
			t.Fatal(err)
		}
		if err := r.Fetch(ctx, "main", false); err == nil {
			t.Fatal("fetched from nowhere")
		}
		if followed := len(asked) > 0; followed == no {
			t.Errorf("NoRedirects %v: followed %v", no, followed)
		}
	}
}

func TestStaleGitLocks(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	r := New(Options{Dir: filepath.Join(t.TempDir(), "repo")})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	lock := filepath.Join(r.Dir(), ".git", "index.lock")
	if err := os.WriteFile(lock, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	now := time.Now()
	if left, err := r.StaleGitLocks(ctx, now); err != nil || len(left) != 1 {
		t.Errorf("a young lock: %v %v", left, err)
	}
	if left, err := r.StaleGitLocks(ctx, now.Add(2*StaleLockAge)); err != nil || len(left) != 0 {
		t.Errorf("an old lock: %v %v", left, err)
	}
}

// killedGit is a git that takes the lock of the index, does not end in its time
// and is killed: the lock stays.
type killedGit struct {
	Runner
	verb string
	runs int
}

func (k *killedGit) Run(ctx context.Context, c Cmd) (string, string, error) {
	sub, args := subcommand(c.Args)
	if !strings.HasPrefix(strings.Join(append([]string{sub}, args...), " "), k.verb) {
		return k.Runner.Run(ctx, c)
	}
	k.runs++
	f, err := os.OpenFile(filepath.Join(c.Dir, ".git", "index.lock"), os.O_CREATE|os.O_EXCL, 0o644)
	if err != nil {
		return "", "fatal: Unable to create '" + filepath.Join(c.Dir, ".git", "index.lock") + "': File exists.", errors.New("exit status 128")
	}
	f.Close()
	<-ctx.Done()
	return "", "", ctx.Err()
}

// The lock of a git that its time ended is ours and goes; one that was there
// before is not touched, and is told apart.
func TestTheLockOfAMoveThatItsTimeEnded(t *testing.T) {
	t.Parallel()
	needGit(t)
	r := newClone(t, bareRemote(t), nil)
	for i := range 4 {
		write(t, r.Dir(), fmt.Sprintf("f%d.md", i), "x\n")
	}
	paths := []string{"f0.md", "f1.md", "f2.md", "f3.md"}
	commit(t, r, paths...)
	head := r.Head(context.Background())
	lock := filepath.Join(r.Dir(), ".git", "index.lock")
	for verb, run := range map[string]func(ctx context.Context, r *Repo) error{
		"reset --quiet --hard": func(ctx context.Context, r *Repo) error { return r.ResetHard(ctx, head) },
		"checkout":             func(ctx context.Context, r *Repo) error { return r.Discard(ctx, head, paths) },
	} {
		k := &killedGit{Runner: r.runner(), verb: verb}
		o := r.opt
		o.Runner = k
		ctx, cancel := context.WithTimeout(context.Background(), time.Second)
		err := run(ctx, New(o))
		cancel()
		if !errors.Is(err, context.DeadlineExceeded) || IndexLocked(err) || k.runs != 1 {
			t.Errorf("%s: %v, run %d times", verb, err, k.runs)
		}
		if _, err := os.Lstat(lock); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("%s: the lock is left: %v", verb, err)
		}
	}
	if err := os.WriteFile(lock, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := r.ResetHard(context.Background(), head); !IndexLocked(err) {
		t.Errorf("beside another git: %v", err)
	}
	if _, err := os.Lstat(lock); err != nil {
		t.Errorf("another git's lock: %v", err)
	}
}

// A move is not stopped by its caller, and has at least MoveLimit.
func TestMoveContext(t *testing.T) {
	t.Parallel()
	for _, within := range []time.Duration{0, time.Second, 3 * MoveLimit} {
		parent, cancel := context.WithCancel(context.Background())
		if within > 0 {
			parent, cancel = context.WithTimeout(context.Background(), within)
		}
		cancel()
		c, end := MoveContext(parent)
		d, ok := c.Deadline()
		if left, want := time.Until(d), max(within, MoveLimit); c.Err() != nil || !ok || left > want || left < want-time.Minute {
			t.Errorf("%v: %v left, %v", within, left, c.Err())
		}
		end()
	}
}
