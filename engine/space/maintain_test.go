package space

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

// gitLog records the subcommands git runs for a space, and can hold the
// packing's first command until released.
type gitLog struct {
	mu      sync.Mutex
	seen    []string
	holding chan struct{} // when set, "repack" waits on it
	inside  chan struct{} // closed when "repack" has started
	once    sync.Once
}

func (l *gitLog) hook(args []string) {
	l.mu.Lock()
	l.seen = append(l.seen, args[0])
	hold := l.holding
	l.mu.Unlock()
	if args[0] == "repack" && hold != nil {
		l.once.Do(func() { close(l.inside) })
		<-hold
	}
}

func (l *gitLog) count(sub string) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	n := 0
	for _, a := range l.seen {
		if a == sub {
			n++
		}
	}
	return n
}

func (l *gitLog) snapshot() []string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return append([]string(nil), l.seen...)
}

func looseCount(t *testing.T, root string) int {
	t.Helper()
	out := git(t, root, "count-objects", "-v")
	for _, line := range strings.Split(out, "\n") {
		var n int
		if _, err := fmt.Sscanf(line, "count: %d", &n); err == nil {
			return n
		}
	}
	t.Fatalf("no count in %q", out)
	return 0
}

// After the threshold's worth of commits the loop starts the packing in the
// background, not the commit that reached it; and nothing waits for it: a
// commit asked for while it runs is made at once, and the packing, when it is
// let go, runs its three commands and leaves the repository sound.
func TestPackingStartsAtTheThresholdAndNeverHoldsACommitBack(t *testing.T) {
	needGit(t)
	root := t.TempDir()
	s := openTwoAuthors(t, root)
	if err := s.Flush(); err != nil { // the start-up files: one commit
		t.Fatal(err)
	}
	l := &gitLog{holding: make(chan struct{}), inside: make(chan struct{})}
	s.cm.git.setBefore(l.hook)
	s.cm.maintainEvery.Store(3)

	mustCreate(t, s, "", meta("title", "One"), "1\n")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if l.count("repack") != 0 {
		t.Fatal("packed before the threshold")
	}
	mustCreate(t, s, "", meta("title", "Two"), "2\n")
	// The commit that reaches the threshold returns without waiting for the packing.
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	select {
	case <-l.inside:
	case <-time.After(10 * time.Second):
		t.Fatal("the packing did not start")
	}
	// A commit asked for now does not wait for the packing to end.
	mustCreate(t, s, "", meta("title", "Three"), "3\n")
	done := make(chan error, 1)
	go func() { done <- s.Flush() }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(10 * time.Second):
		t.Fatal("a commit waited for the packing")
	}
	if l.count("commit-tree") < 3 {
		t.Fatal("the commit was not made while the packing was held")
	}
	close(l.holding)
	s.cm.mt.wait()
	var packing []string
	for _, a := range l.snapshot() {
		switch a {
		case "repack", "prune-packed", "commit-graph":
			packing = append(packing, a)
		}
	}
	if strings.Join(packing, ",") != "repack,prune-packed,commit-graph" {
		t.Fatalf("packing ran as %v (all: %v)", packing, l.snapshot())
	}
	// Everything still reads, and the objects are packed.
	if got := git(t, root, "rev-list", "--count", "HEAD"); got != "4" {
		t.Fatalf("%s commits", got)
	}
	git(t, root, "fsck", "--strict")
	if m, _ := filepath.Glob(filepath.Join(root, ".git", "objects", "pack", "*.pack")); len(m) == 0 {
		t.Fatal("no pack")
	}
}

// Close never packs: it returns at once. The count of commits since the last
// packing is kept in the state directory, so a space that is evicted and
// opened again often is still packed: the open that finds the count at the
// threshold starts the packing in the background.
func TestCloseDoesNotPackAndTheCountSurvivesReopening(t *testing.T) {
	needGit(t)
	root := realTempDir(t)
	var mu sync.Mutex
	repacks := 0
	obs := func(dir string, args []string) {
		if dir == root && args[0] == "repack" {
			mu.Lock()
			repacks++
			mu.Unlock()
		}
	}
	gitObserver.Store(&obs)
	t.Cleanup(func() { gitObserver.Store(nil) })
	count := func() int { mu.Lock(); defer mu.Unlock(); return repacks }
	for session := 0; session < 4; session++ { // 44 commits in all, 11 in a session
		s := openTwoAuthors(t, root)
		s.cm.mt.wait()
		if count() != 0 {
			t.Fatalf("packed in session %d, before the threshold", session)
		}
		for i := 0; i < 11; i++ {
			mustCreate(t, s, "", meta("title", fmt.Sprintf("S%d-%d", session, i)), "x\n")
			if err := s.Flush(); err != nil {
				t.Fatal(err)
			}
		}
		if err := s.Close(); err != nil {
			t.Fatal(err)
		}
		if n := count(); n != 0 {
			t.Fatalf("%d packings by the end of session %d: Close must not pack", n, session)
		}
		// The count adds up across sessions.
		b, err := os.ReadFile(filepath.Join(root, ".git", "petalbook-state", maintainCountFile))
		if err != nil {
			m, _ := filepath.Glob(filepath.Join(root, ".git", "*", maintainCountFile))
			t.Fatalf("no stored count: %v %v", err, m)
		}
		if got, want := strings.TrimSpace(string(b)), fmt.Sprint(11*(session+1)); got != want {
			t.Fatalf("stored count %s after session %d, want %s", got, session, want)
		}
	}
	// A session that ended with the count at the threshold (its run was going,
	// or failed): the next open starts the packing.
	if err := os.WriteFile(filepath.Join(root, ".git", "petalbook-state", maintainCountFile), []byte("60\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	s := openTwoAuthors(t, root)
	if !s.cm.mt.running() && count() == 0 {
		t.Fatal("opening a space with the count over the threshold did not start the packing")
	}
	s.cm.mt.wait()
	if n := count(); n != 1 {
		t.Fatalf("%d packings after the reopen, want 1", n)
	}
	git(t, root, "fsck", "--strict")
	// The run reset the count: another open starts nothing.
	s.Close()
	s = openTwoAuthors(t, root)
	s.cm.mt.wait()
	if n := count(); n != 1 {
		t.Fatalf("%d packings after another reopen, want 1", n)
	}
}

// The same for a space that follows a remote: its count of pushed changes
// survives a close, and the open that finds it at the threshold packs.
func TestRemoteCountSurvivesReopening(t *testing.T) {
	f := newRemoteSpace(t)
	f.s.rem.Load().packEvery = 1_000_000
	for i := 0; i < 3; i++ {
		mustCreate(t, f.s, "", meta("title", fmt.Sprintf("R%d", i)), "x\n")
	}
	if err := f.s.Close(); err != nil {
		t.Fatal(err)
	}
	if n := f.net.count("repack"); n != 0 {
		t.Fatalf("%d packings at Close", n)
	}
	b, err := os.ReadFile(filepath.Join(f.s.StateDir(), maintainCountFile))
	if err != nil || strings.TrimSpace(string(b)) != "3" {
		t.Fatalf("persisted count %q, %v; want 3", b, err)
	}
}

// A run that is cancelled while it writes the commit graph leaves git's lock
// file behind (a killed git cannot remove it). The maintainer removes it, once
// the process is gone, so the next run writes the graph: no wait for a reopen.
func TestCancelledMaintenanceRemovesTheLockItsGitLeft(t *testing.T) {
	needGit(t)
	root := t.TempDir()
	s := openTwoAuthors(t, root)
	mustCreate(t, s, "", meta("title", "One"), "1\n")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	lock := filepath.Join(root, ".git", "objects", "info", "commit-graphs", "commit-graph-chain.lock")
	inside := make(chan struct{})
	var once sync.Once
	f := func(ctx context.Context, args []string) {
		if args[0] != "commit-graph" {
			return
		}
		fresh := false
		once.Do(func() { fresh = true })
		if !fresh {
			return
		}
		// What git has made when it is killed in the middle of the write.
		os.MkdirAll(filepath.Dir(lock), 0o755)
		os.WriteFile(lock, nil, 0o644)
		close(inside)
		<-ctx.Done()
	}
	s.cm.git.beforeCtx.Store(&f)
	s.cm.maintainEvery.Store(1)
	s.cm.sinceMaintain.Store(5)
	s.cm.maintain()
	select {
	case <-inside:
	case <-time.After(10 * time.Second):
		t.Fatal("the run did not reach the commit graph")
	}
	s.cm.mt.stop()
	if _, err := os.Stat(lock); !os.IsNotExist(err) {
		t.Fatalf("the lock of the cancelled run is still there (%v)", err)
	}
	s.cm.sinceMaintain.Store(5)
	s.cm.maintain()
	s.cm.mt.wait()
	chain := filepath.Join(root, ".git", "objects", "info", "commit-graphs", "commit-graph-chain")
	if _, err := os.Stat(chain); err != nil {
		t.Fatalf("the next run did not write the commit graph: %v", err)
	}
	git(t, root, "fsck", "--strict")
}

// A lock that was there before the run began is not the run's: it is left.
func TestCancelledMaintenanceLeavesALockThatWasThereBefore(t *testing.T) {
	needGit(t)
	root := t.TempDir()
	s := openTwoAuthors(t, root)
	lock := filepath.Join(root, ".git", "objects", "info", "commit-graphs", "commit-graph-chain.lock")
	os.MkdirAll(filepath.Dir(lock), 0o755)
	os.WriteFile(lock, nil, 0o644)
	inside := make(chan struct{})
	var once sync.Once
	f := func(ctx context.Context, args []string) {
		if args[0] == "repack" {
			once.Do(func() { close(inside) })
			<-ctx.Done()
		}
	}
	s.cm.git.beforeCtx.Store(&f)
	s.cm.maintainEvery.Store(1)
	s.cm.sinceMaintain.Store(5)
	s.cm.maintain()
	<-inside
	s.cm.mt.stop()
	if _, err := os.Stat(lock); err != nil {
		t.Fatalf("a lock the run did not make was removed: %v", err)
	}
}
