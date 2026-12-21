package gitstore

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"sync"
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
	// A ref that exists is not moved: a different commit restored onto it is
	// refused, and the ref keeps its value.
	tree := sh(t, dst.Dir(), "rev-parse", snap.HeadOID+"^{tree}")
	other := sh(t, dst.Dir(), "commit-tree", tree, "-m", "other")
	if err := dst.RestoreRefs(ctx, RefSnapshot{Refs: [][2]string{{"refs/heads/main", other}}}); err == nil {
		t.Fatal("a ref was made over a ref that exists")
	}
	if got := sh(t, dst.Dir(), "rev-parse", "refs/heads/main"); got != snap.HeadOID {
		t.Fatalf("refs/heads/main moved to %s, want %s", got, snap.HeadOID)
	}
}

// fakeGit answers some subcommands with canned output and runs the rest.
type fakeGit map[string]string

func (f fakeGit) Run(ctx context.Context, c Cmd) (string, string, error) {
	sub, _ := subcommand(c.Args)
	if out, ok := f[sub]; ok {
		return out, "", nil
	}
	return RunReal(ctx, c)
}

// headMover moves HEAD to a new branch right after the first for-each-ref, as
// a checkout that lands between the reads of a snapshot would.
type headMover struct {
	t     *testing.T
	dir   string
	mu    sync.Mutex
	moved bool
}

func (h *headMover) Run(ctx context.Context, c Cmd) (string, string, error) {
	out, errOut, err := RunReal(ctx, c)
	sub, _ := subcommand(c.Args)
	h.mu.Lock()
	defer h.mu.Unlock()
	if sub == "for-each-ref" && !h.moved {
		h.moved = true
		sh(h.t, h.dir, "checkout", "-q", "-b", "moved")
	}
	return out, errOut, err
}

func TestSnapshotRefsHeadMovedDuringRead(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	src := filepath.Join(t.TempDir(), "src")
	if err := New(Options{Dir: src}).Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	write(t, src, "a.md", "one")
	sh(t, src, "add", ".")
	sh(t, src, "commit", "-q", "-m", "one")
	snap, err := New(Options{Dir: src, Runner: &headMover{t: t, dir: src}}).SnapshotRefs(ctx)
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, ref := range snap.Refs {
		found = found || ref[0] == snap.HeadRef
	}
	if !found || snap.HeadOID == "" {
		t.Fatalf("HEAD names a ref the snapshot lacks: %+v", snap)
	}
}

func TestSnapshotRefsRefusesHeadMissingFromRefs(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	dir := filepath.Join(t.TempDir(), "x")
	if err := New(Options{Dir: dir}).Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	run := fakeGit{
		"for-each-ref": strings.Repeat("a", 40) + " refs/heads/main\n",
		"symbolic-ref": "refs/heads/gone\n",
	}
	if snap, err := New(Options{Dir: dir, Runner: run}).SnapshotRefs(ctx); err == nil {
		t.Fatalf("a snapshot whose HEAD names no ref of it: %+v", snap)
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
	// HEAD's commit is main's: HEAD is detached from main, and no ref is added.
	if got, err := dst.SnapshotRefs(ctx); err != nil || got.HeadRef != "" || got.HeadOID != snap.HeadOID || len(got.Refs) != len(snap.Refs) {
		t.Fatalf("restored: %+v %v, want %+v", got, err, snap)
	}
}

// restoreDetached restores snap, whose HEAD is detached, from src's objects and
// returns the restored repository's snapshot.
func restoreDetached(t *testing.T, src string, snap RefSnapshot) (*Repo, RefSnapshot) {
	t.Helper()
	ctx := context.Background()
	dst := restoreInto(t, snap, nil)
	os.RemoveAll(filepath.Join(dst.Dir(), ".git", "objects"))
	if err := os.CopyFS(filepath.Join(dst.Dir(), ".git", "objects"), os.DirFS(filepath.Join(src, ".git", "objects"))); err != nil {
		t.Fatal(err)
	}
	if err := dst.RestoreRefs(ctx, snap); err != nil {
		t.Fatal(err)
	}
	if err := dst.CheckConnectivity(ctx); err != nil {
		t.Fatal(err)
	}
	got, err := dst.SnapshotRefs(ctx)
	if err != nil || got.HeadRef != "" || got.HeadOID != snap.HeadOID {
		t.Fatalf("restored: %+v %v, want HEAD detached at %s", got, err, snap.HeadOID)
	}
	return dst, got
}

// A detached HEAD that no ref points at is restored through a ref of its own,
// refs/petalbook/restored-head, which keeps its commit reachable.
func TestRestoreDetachedHeadNoRefPointsAt(t *testing.T) {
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
	sh(t, src, "checkout", "-q", "--detach")
	sh(t, src, "commit", "-q", "--allow-empty", "-m", "two")

	// Refs, none at HEAD; then one of them is the name the restore would use.
	snap, err := r.SnapshotRefs(ctx)
	if err != nil || len(snap.Refs) != 1 {
		t.Fatalf("%+v %v", snap, err)
	}
	dst, got := restoreDetached(t, src, snap)
	if v := sh(t, dst.Dir(), "rev-parse", "refs/petalbook/restored-head"); v != snap.HeadOID || len(got.Refs) != 2 {
		t.Fatalf("restored-head %s, refs %v", v, got.Refs)
	}
	taken := snap
	taken.Refs = append([][2]string{{"refs/petalbook/restored-head", snap.Refs[0][1]}}, snap.Refs...)
	_, got = restoreDetached(t, src, taken)
	if len(got.Refs) != 3 {
		t.Fatalf("refs %v", got.Refs)
	}

	// No ref at all.
	sh(t, src, "update-ref", "-d", "refs/heads/main")
	snap, err = r.SnapshotRefs(ctx)
	if err != nil || len(snap.Refs) != 0 || snap.HeadOID == "" {
		t.Fatalf("%+v %v", snap, err)
	}
	dst, got = restoreDetached(t, src, snap)
	if len(got.Refs) != 1 || got.Refs[0] != [2]string{"refs/petalbook/restored-head", snap.HeadOID} {
		t.Fatalf("refs %v", got.Refs)
	}
	sh(t, dst.Dir(), "cat-file", "-e", snap.HeadOID)
}

func TestRestoreSHA256(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	src := filepath.Join(t.TempDir(), "src")
	r := New(Options{Dir: src})
	if err := r.InitSHA256(ctx, "main"); err != nil {
		t.Skipf("this git has no sha256 repositories: %v", err)
	}
	if got := sh(t, src, "rev-parse", "--show-object-format"); got != "sha256" {
		t.Fatalf("object format %q", got)
	}
	write(t, src, "a.md", "one")
	sh(t, src, "add", ".")
	sh(t, src, "commit", "-q", "-m", "one")
	sh(t, src, "tag", "v1")
	branch, err := r.SnapshotRefs(ctx)
	if err != nil || len(branch.HeadOID) != 64 || len(branch.Refs) != 2 {
		t.Fatalf("snapshot: %+v %v", branch, err)
	}
	sh(t, src, "checkout", "-q", "--detach")
	detached, err := r.SnapshotRefs(ctx)
	if err != nil || detached.HeadRef != "" || detached.HeadOID != branch.HeadOID {
		t.Fatalf("detached snapshot: %+v %v", detached, err)
	}
	for _, snap := range []RefSnapshot{branch, detached} {
		dst := New(Options{Dir: filepath.Join(t.TempDir(), "restored")})
		if err := dst.InitSHA256(ctx, "main"); err != nil {
			t.Fatal(err)
		}
		os.RemoveAll(filepath.Join(dst.Dir(), ".git", "objects"))
		if err := os.CopyFS(filepath.Join(dst.Dir(), ".git", "objects"), os.DirFS(filepath.Join(src, ".git", "objects"))); err != nil {
			t.Fatal(err)
		}
		if err := dst.RestoreRefs(ctx, snap); err != nil {
			t.Fatalf("%+v: %v", snap, err)
		}
		if err := dst.CheckConnectivity(ctx); err != nil {
			t.Fatal(err)
		}
		got, err := dst.SnapshotRefs(ctx)
		if err != nil || got.HeadRef != snap.HeadRef || got.HeadOID != snap.HeadOID || len(got.Refs) != len(snap.Refs) {
			t.Fatalf("restored %+v %v, want %+v", got, err, snap)
		}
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
		{"update-ref", "--no-deref", "HEAD", sha},
		{"update-ref", "--no-deref", "HEAD", sha, strings.Repeat("b", 40)},
		{"update-ref", "--no-deref", "HEAD", sha, strings.Repeat("0", 40)},
		{"update-ref", "--no-deref", "HEAD", sha, ""},
		{"update-ref", "--no-deref", "HEAD", sha, sha, sha},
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
		{"update-ref", "--no-deref", "HEAD", sha, sha},
		{"update-ref", "--no-deref", "HEAD", strings.Repeat("a", 64), strings.Repeat("a", 64)},
		{"fsck", "--connectivity-only", "--no-dangling"},
		// An absolute path on every system: "/x/..." is not one on Windows.
		{"config", "--file", filepath.Join(t.TempDir(), ".git", "config.copied"), "--no-includes", "--list", "-z"},
		{"config", "--local", "--add", "remote.origin.url", "https://x/y.git"},
		{"config", "--local", "--replace-all", "core.repositoryformatversion", "1"},
		{"init", "--quiet", "--initial-branch=main", "--object-format=sha256"},
	} {
		if err := refuseDestructive(args); err != nil {
			t.Errorf("git %v refused: %v", args, err)
		}
	}
}
