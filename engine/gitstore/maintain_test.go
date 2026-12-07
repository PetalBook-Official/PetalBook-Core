package gitstore

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// looseObjects counts the objects stored one per file.
func looseObjects(t testing.TB, dir string) int {
	t.Helper()
	n := 0
	filepath.WalkDir(filepath.Join(dir, ".git", "objects"), func(p string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() && len(d.Name()) == 38 {
			n++
		}
		return nil
	})
	return n
}

func packFiles(t testing.TB, dir string) int {
	t.Helper()
	m, _ := filepath.Glob(filepath.Join(dir, ".git", "objects", "pack", "*.pack"))
	return len(m)
}

// Commits are built with plumbing, so Git never packs them by itself.
// Maintain packs the loose objects, removes the loose copies, writes a commit
// graph, and every commit and file stays readable. An object that no ref
// reaches (a commit still being built) is neither packed nor removed.
func TestMaintainPacksLooseObjectsAndKeepsHistory(t *testing.T) {
	needGit(t)
	ctx := context.Background()
	dir := t.TempDir()
	r := New(Options{Dir: dir})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	var heads []string
	for i := 0; i < 12; i++ {
		name := fmt.Sprintf("p%d.md", i%4)
		write(t, dir, name, fmt.Sprintf("version %d\n", i))
		if _, err := r.CommitPaths(ctx, []string{name}, msg, person, svc); err != nil {
			t.Fatal(err)
		}
		heads = append(heads, r.Head(ctx))
	}
	// An object nothing refers to yet, as a commit in flight leaves behind.
	orphanDir := t.TempDir()
	write(t, orphanDir, "o.txt", "unreferenced\n")
	orphan := sh(t, dir, "hash-object", "-w", filepath.Join(orphanDir, "o.txt"))
	if n := looseObjects(t, dir); n < 24 {
		t.Fatalf("expected loose objects after 12 commits, got %d", n)
	}
	if err := r.Maintain(ctx); err != nil {
		t.Fatal(err)
	}
	if n := packFiles(t, dir); n != 1 {
		t.Fatalf("%d packs after Maintain", n)
	}
	if n := looseObjects(t, dir); n > 1 {
		t.Fatalf("%d loose objects after Maintain", n)
	}
	// Packed or still loose, the unreferenced object is not dropped.
	if got := sh(t, dir, "cat-file", "-t", orphan); got != "blob" {
		t.Fatalf("the unreferenced object is gone: %q", got)
	}
	_, e1 := os.Stat(filepath.Join(dir, ".git", "objects", "info", "commit-graph"))
	m, _ := filepath.Glob(filepath.Join(dir, ".git", "objects", "info", "commit-graphs", "*"))
	if e1 != nil && len(m) == 0 {
		t.Fatal("no commit graph written")
	}
	sh(t, dir, "fsck", "--strict")
	for i, h := range heads {
		if got := sh(t, dir, "show", h+":"+fmt.Sprintf("p%d.md", i%4)); got != fmt.Sprintf("version %d", i) {
			t.Fatalf("commit %d: %q", i, got)
		}
	}
	if got := sh(t, dir, "rev-list", "--count", "HEAD"); got != "12" {
		t.Fatalf("%s commits", got)
	}
	// A second run with nothing new is harmless, and commits still work after.
	if err := r.Maintain(ctx); err != nil {
		t.Fatal(err)
	}
	write(t, dir, "after.md", "x\n")
	if _, err := r.CommitPaths(ctx, []string{"after.md"}, msg, person, svc); err != nil {
		t.Fatal(err)
	}
}

// The forms Maintain runs are allowed exactly; the variants that could remove
// something Git has not been told is garbage are refused.
func TestMaintainCommandFormsAreExact(t *testing.T) {
	for _, args := range [][]string{
		{"repack", "-d", "-q", "--geometric=2"},
		{"prune-packed", "-q"},
		{"commit-graph", "write", "--reachable", "--split"},
	} {
		if err := refuseDestructive(args); err != nil {
			t.Errorf("%v refused: %v", args, err)
		}
		if p := problems(Cmd{Args: args}); len(p) > 0 {
			t.Errorf("%v flagged by the test checker: %v", args, p)
		}
	}
	for _, args := range [][]string{
		{"gc"},
		{"gc", "--auto"},
		{"gc", "--prune=now"},
		{"prune"},
		{"prune", "--expire=now"},
		{"repack"},
		{"repack", "-a", "-d"},
		{"repack", "-A", "-d"},
		{"repack", "-a", "-d", "-q"},
		{"repack", "-d", "-q", "-a"},
		{"repack", "-ad"},
		{"repack", "-d", "-q", "-k"},
		{"repack", "-d", "-q", "--unpack-unreachable=now"},
		{"repack", "-d", "-q", "--cruft"},
		{"repack", "-d"},
		{"repack", "-d", "-q"},
		{"repack", "-d", "-q", "--geometric=1"},
		{"repack", "-d", "-q", "--geometric=2", "-a"},
		{"repack", "-d", "-q", "--geometric=2", "--write-midx", "-a"},
		{"repack", "-q", "-d", "--geometric=2"},
		{"prune-packed"},
		{"prune-packed", "-n"},
		{"prune-packed", "-q", "x"},
		{"commit-graph", "write"},
		{"commit-graph", "write", "--reachable"},
		{"commit-graph", "write", "--reachable", "--split", "--max-commits=1"},
		{"commit-graph", "write", "--stdin-commits"},
		{"commit-graph", "write", "--reachable", "--object-dir=/tmp/x"},
		{"commit-graph", "verify"},
		{"commit-graph", "write", "--reachable", "--split=replace"},
		{"maintenance", "run"},
		{"-c", "gc.auto=0", "repack", "-a", "-d"},
	} {
		if err := refuseDestructive(args); err == nil {
			t.Errorf("git %s was allowed", strings.Join(args, " "))
		}
	}
}

// Each run packs the new loose objects into a pack of its own; a run that
// only did that would leave one pack per run. The geometric form merges the
// small ones, so the number of packs stays small, and no object is lost.
func TestMaintainKeepsThePackCountSmall(t *testing.T) {
	needGit(t)
	ctx := context.Background()
	dir := t.TempDir()
	r := New(Options{Dir: dir})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	const runs = 40
	for i := 0; i < runs; i++ {
		for j := 0; j < 3; j++ {
			name := fmt.Sprintf("p%d.md", j)
			write(t, dir, name, fmt.Sprintf("run %d file %d\n", i, j))
			if _, err := r.CommitPaths(ctx, []string{name}, msg, person, svc); err != nil {
				t.Fatal(err)
			}
		}
		if err := r.Maintain(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if n := packFiles(t, dir); n > 8 {
		t.Fatalf("%d packs after %d runs", n, runs)
	}
	sh(t, dir, "fsck", "--strict")
	if got := sh(t, dir, "rev-list", "--count", "HEAD"); got != fmt.Sprint(runs*3) {
		t.Fatalf("%s commits", got)
	}
}

// The commit graph is written in layers: a run after a few more commits adds a
// layer for them (it does not rewrite the whole graph), and every layer
// verifies. Git merges layers by its own size rule, so the chain stays short.
func TestMaintainWritesASplitCommitGraph(t *testing.T) {
	needGit(t)
	ctx := context.Background()
	dir := t.TempDir()
	r := New(Options{Dir: dir})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	commit := func(n int) {
		for i := 0; i < n; i++ {
			write(t, dir, "p.md", fmt.Sprintf("v%d %d\n", i, len(sh(t, dir, "rev-list", "--all"))))
			if _, err := r.CommitPaths(ctx, []string{"p.md"}, msg, person, svc); err != nil {
				t.Fatal(err)
			}
		}
	}
	layers := func() []string {
		b, err := os.ReadFile(filepath.Join(dir, ".git", "objects", "info", "commit-graphs", "commit-graph-chain"))
		if err != nil {
			t.Fatalf("no commit graph chain: %v", err)
		}
		return strings.Fields(string(b))
	}
	commit(20)
	if err := r.Maintain(ctx); err != nil {
		t.Fatal(err)
	}
	first := layers()
	if len(first) != 1 {
		t.Fatalf("%d layers after the first run, want 1", len(first))
	}
	commit(2)
	if err := r.Maintain(ctx); err != nil {
		t.Fatal(err)
	}
	second := layers()
	if len(second) != 2 || second[0] != first[0] {
		t.Fatalf("layers %v after the second run: the first layer %v should be kept below a new one", second, first)
	}
	sh(t, dir, "commit-graph", "verify")
	sh(t, dir, "fsck", "--strict")
	if got := sh(t, dir, "rev-list", "--count", "HEAD"); got != "22" {
		t.Fatalf("%s commits", got)
	}
}

// A Maintain that is cancelled at any moment leaves a repository that passes
// fsck, with every commit still there; once the lock a killed git may leave is
// gone, the next run goes through.
func TestMaintainCancelledAtAnyMomentLeavesASoundRepository(t *testing.T) {
	needGit(t)
	ctx := context.Background()
	dir := t.TempDir()
	r := New(Options{Dir: dir})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	const commits = 60
	for i := 0; i < commits; i++ {
		write(t, dir, fmt.Sprintf("p%d.md", i%7), strings.Repeat(fmt.Sprintf("version %d\n", i), 200))
		if _, err := r.CommitPaths(ctx, []string{fmt.Sprintf("p%d.md", i%7)}, msg, person, svc); err != nil {
			t.Fatal(err)
		}
	}
	for _, d := range []time.Duration{0, 2 * time.Millisecond, 6 * time.Millisecond, 12 * time.Millisecond, 25 * time.Millisecond, 50 * time.Millisecond} {
		cctx, cancel := context.WithTimeout(ctx, d)
		r.Maintain(cctx) // the result does not matter: it may have finished or been killed
		cancel()
		sh(t, dir, "fsck", "--strict")
		if got := sh(t, dir, "rev-list", "--count", "HEAD"); got != fmt.Sprint(commits) {
			t.Fatalf("after cancelling at %v: %s commits, want %d", d, got, commits)
		}
		for i := 0; i < 7; i++ {
			if got := sh(t, dir, "cat-file", "-t", fmt.Sprintf("HEAD:p%d.md", i)); got != "blob" {
				t.Fatalf("p%d.md unreadable after cancelling at %v", i, d)
			}
		}
		if _, err := RemoveStaleLocks(filepath.Join(dir, ".git"), 0, time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	if err := r.Maintain(ctx); err != nil {
		t.Fatalf("the run after the cancelled ones: %v", err)
	}
	sh(t, dir, "fsck", "--strict")
}
