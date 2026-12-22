package gitstore

import (
	"context"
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
