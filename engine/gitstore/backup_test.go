package gitstore

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// restoreInto makes a repository in a new folder from snap, as a restore does.
func restoreInto(t *testing.T, snap RefSnapshot, cfg []byte) *Repo {
	t.Helper()
	r := New(Options{Dir: filepath.Join(t.TempDir(), "restored")})
	ctx := context.Background()
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	if cfg != nil {
		if err := r.RestoreConfig(ctx, cfg); err != nil {
			t.Fatal(err)
		}
	}
	return r
}

func TestSnapshotAndRestoreRefs(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	src := filepath.Join(t.TempDir(), "src")
	r := New(Options{Dir: src})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	write(t, src, "a.md", "one")
	sh(t, src, "add", ".")
	sh(t, src, "commit", "-q", "-m", "one")
	sh(t, src, "branch", "side")
	sh(t, src, "tag", "v1")
	sh(t, src, "update-ref", "refs/petalbook/unpushed/x", sh(t, src, "rev-parse", "HEAD"))

	// From the work tree and from its git directory alike.
	for _, dir := range []string{src, filepath.Join(src, ".git")} {
		snap, err := New(Options{Dir: dir}).SnapshotRefs(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if snap.HeadRef != "refs/heads/main" || snap.HeadOID != sh(t, src, "rev-parse", "HEAD") || len(snap.Refs) != 4 {
			t.Fatalf("%s: %+v", dir, snap)
		}
		if snap.Refs[0][0] != "refs/heads/main" || snap.Refs[3][0] != "refs/tags/v1" {
			t.Fatalf("refs are not sorted: %v", snap.Refs)
		}
	}
	snap, _ := r.SnapshotRefs(ctx)

	// Restore: the objects are copied by file here, as the backup does.
	dst := restoreInto(t, snap, nil)
	if err := os.RemoveAll(filepath.Join(dst.Dir(), ".git", "objects")); err != nil {
		t.Fatal(err)
	}
	if err := os.CopyFS(filepath.Join(dst.Dir(), ".git", "objects"), os.DirFS(filepath.Join(src, ".git", "objects"))); err != nil {
		t.Fatal(err)
	}
	if err := dst.RestoreRefs(ctx, snap); err != nil {
		t.Fatal(err)
	}
	if err := dst.ResetHard(ctx, snap.HeadOID); err != nil {
		t.Fatal(err)
	}
	if err := dst.CheckConnectivity(ctx); err != nil {
		t.Fatal(err)
	}
	got, err := dst.SnapshotRefs(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if got.HeadRef != snap.HeadRef || got.HeadOID != snap.HeadOID || len(got.Refs) != len(snap.Refs) {
		t.Fatalf("restored %+v, want %+v", got, snap)
	}
	if b, _ := os.ReadFile(filepath.Join(dst.Dir(), "a.md")); string(b) != "one" {
		t.Fatalf("work tree: %q", b)
	}
	// A ref that exists is not moved.
	if err := dst.RestoreRefs(ctx, snap); err == nil {
		t.Fatal("refs made over refs that exist")
	}
}

func TestRestoreDetachedAndUnbornHead(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	src := filepath.Join(t.TempDir(), "src")
	r := New(Options{Dir: src})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	snap, err := r.SnapshotRefs(ctx)
	if err != nil || snap.HeadRef != "refs/heads/main" || snap.HeadOID != "" || len(snap.Refs) != 0 {
		t.Fatalf("unborn: %+v %v", snap, err)
	}
	write(t, src, "a.md", "one")
	sh(t, src, "add", ".")
	sh(t, src, "commit", "-q", "-m", "one")
	sh(t, src, "checkout", "-q", "--detach")
	snap, err = r.SnapshotRefs(ctx)
	if err != nil || snap.HeadRef != "" || snap.HeadOID == "" {
		t.Fatalf("detached: %+v %v", snap, err)
	}
	dst := restoreInto(t, snap, nil)
	os.RemoveAll(filepath.Join(dst.Dir(), ".git", "objects"))
	if err := os.CopyFS(filepath.Join(dst.Dir(), ".git", "objects"), os.DirFS(filepath.Join(src, ".git", "objects"))); err != nil {
		t.Fatal(err)
	}
	if err := dst.RestoreRefs(ctx, snap); err != nil {
		t.Fatal(err)
	}
	if got, err := dst.SnapshotRefs(ctx); err != nil || got.HeadRef != "" || got.HeadOID != snap.HeadOID {
		t.Fatalf("restored: %+v %v", got, err)
	}
}

func TestRestoreSHA256(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	r := New(Options{Dir: filepath.Join(t.TempDir(), "x")})
	if err := r.InitSHA256(ctx, "main"); err != nil {
		t.Skipf("this git has no sha256 repositories: %v", err)
	}
	if got := sh(t, r.Dir(), "rev-parse", "--show-object-format"); got != "sha256" {
		t.Fatalf("object format %q", got)
	}
}

func TestRestoreConfigKeepsOnlySafeKeys(t *testing.T) {
	t.Parallel()
	needGit(t)
	cfg := `[core]
	repositoryformatversion = 1
	hooksPath = /tmp/evil
	fsmonitor = /tmp/evil
	worktree = /elsewhere
[extensions]
	partialclone = origin
[remote "origin"]
	url = https://example.test/a/b.git
	fetch = +refs/heads/*:refs/remotes/origin/*
	promisor = true
	partialclonefilter = blob:none
	uploadpack = evil
[remote "bad"]
	url = ext::sh -c evil
[branch "main"]
	remote = origin
	merge = refs/heads/main
[alias]
	x = !evil
[include]
	path = /etc/passwd
`
	r := restoreInto(t, RefSnapshot{}, []byte(cfg))
	conf, err := os.ReadFile(filepath.Join(r.Dir(), ".git", "config"))
	if err != nil {
		t.Fatal(err)
	}
	text := string(conf)
	for _, want := range []string{"https://example.test/a/b.git", "promisor = true", "partialclonefilter = blob:none", "merge = refs/heads/main", "partialclone = origin"} {
		if !strings.Contains(text, want) {
			t.Errorf("config lacks %q:\n%s", want, text)
		}
	}
	for _, bad := range []string{"hooksPath", "fsmonitor", "worktree", "uploadpack", "ext::", "alias", "include", "evil"} {
		if strings.Contains(text, bad) {
			t.Errorf("config keeps %q:\n%s", bad, text)
		}
	}
	if _, err := os.Stat(filepath.Join(r.Dir(), ".git", copiedConfigName)); err == nil {
		t.Error("the copied config was left behind")
	}
}

func TestRestoreRefusesUnsafeInput(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	sha := strings.Repeat("a", 40)
	r := restoreInto(t, RefSnapshot{}, nil)
	for _, snap := range []RefSnapshot{
		{Refs: [][2]string{{"refs/heads/../x", sha}}},
		{Refs: [][2]string{{"HEAD", sha}}},
		{Refs: [][2]string{{"refs/heads/a b", sha}}},
		{Refs: [][2]string{{"refs/heads/x", "main"}}},
		{Refs: [][2]string{{"refs/heads/x", strings.Repeat("0", 40)}}},
		{HeadRef: "main"},
		{HeadOID: "HEAD"},
	} {
		if err := r.RestoreRefs(ctx, snap); err == nil {
			t.Errorf("accepted %+v", snap)
		}
	}
	// The runner itself looks at what update-ref is told on its input.
	for _, in := range []string{
		"delete refs/heads/main\n",
		"update refs/heads/main " + sha + "\n",
		"create refs/heads/main " + sha + "\ndelete refs/heads/main\n",
		"create refs/heads/main\n",
		"verify refs/heads/main\n",
		"",
	} {
		_, _, err := (execRunner{}).Run(ctx, Cmd{Dir: r.Dir(), Args: []string{"update-ref", "--stdin"}, Stdin: []byte(in)})
		if err == nil || !strings.Contains(err.Error(), "refusing") {
			t.Errorf("input %q: %v", in, err)
		}
	}
	for _, args := range [][]string{
		{"symbolic-ref", "HEAD", "main"},
		{"symbolic-ref", "--delete", "HEAD"},
		{"symbolic-ref", "refs/heads/main", "refs/heads/x"},
		{"update-ref", "--no-deref", "HEAD", strings.Repeat("0", 40)},
		{"update-ref", "--no-deref", "refs/heads/main", sha},
		{"update-ref", "--stdin", "-z"},
		{"fsck"},
		{"fsck", "--full"},
		{"config", "--file", "/etc/passwd", "--no-includes", "--list", "-z"},
		{"config", "--file", "/x/config.copied", "--list", "-z"},
		{"config", "--local", "--add", "core.hooksPath", "/x"},
		{"config", "--local", "--add", "remote.origin.url", "ext::sh"},
		{"config", "--local", "--add", "core.repositoryformatversion", "1"},
		{"init", "--object-format=sha1"},
	} {
		if err := refuseDestructive(args); err == nil {
			t.Errorf("git %v not refused", args)
		}
	}
	for _, args := range [][]string{
		{"symbolic-ref", "-q", "HEAD"},
		{"symbolic-ref", "HEAD", "refs/heads/main"},
		{"update-ref", "--stdin"},
		{"update-ref", "--no-deref", "HEAD", sha},
		{"fsck", "--connectivity-only", "--no-dangling"},
		{"config", "--file", "/x/.git/config.copied", "--no-includes", "--list", "-z"},
		{"config", "--local", "--add", "remote.origin.url", "https://x/y.git"},
		{"config", "--local", "--replace-all", "core.repositoryformatversion", "1"},
		{"init", "--quiet", "--initial-branch=main", "--object-format=sha256"},
	} {
		if err := refuseDestructive(args); err != nil {
			t.Errorf("git %v refused: %v", args, err)
		}
	}
}
