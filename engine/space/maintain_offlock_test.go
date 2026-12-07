package space

import (
	"context"
	"strings"
	"sync"
	"testing"
	"time"
)

// holdRepack makes the remote's repack wait until release is closed or its
// command is cancelled; inside is closed when it has started.
func holdRepack(n *netRunner) (inside, release chan struct{}) {
	inside, release = make(chan struct{}), make(chan struct{})
	var once sync.Once
	n.mu.Lock()
	n.onRepack = func(ctx context.Context) {
		once.Do(func() { close(inside) })
		select {
		case <-release:
		case <-ctx.Done():
		}
	}
	n.mu.Unlock()
	return inside, release
}

// A change on a remote space is answered while a slow repack of an earlier
// one is still running: maintenance holds neither the space lock nor fetchMu.
func TestRemoteWritesDoNotWaitForARunningRepack(t *testing.T) {
	f := newRemoteSpace(t)
	f.s.rem.Load().packEvery = 1
	inside, release := holdRepack(f.net)
	released := false
	defer func() {
		if !released {
			close(release)
		}
	}()
	done := make(chan struct{})
	go func() {
		defer close(done)
		mustCreate(t, f.s, "", meta("title", "One"), "1\n") // triggers the repack, which is held
		select {
		case <-inside:
		case <-time.After(10 * time.Second):
			t.Error("the repack did not start")
			return
		}
		mustCreate(t, f.s, "", meta("title", "Two"), "2\n")
		mustCreate(t, f.s, "", meta("title", "Three"), "3\n")
	}()
	select {
	case <-done:
	case <-time.After(20 * time.Second):
		t.Fatal("changes waited for the running repack")
	}
	if n := f.net.count("repack"); n != 1 {
		t.Fatalf("%d repacks started while one was running, want 1", n)
	}
	if got := len(f.remoteLog()); got < 4 {
		t.Fatalf("remote log has %d commits, want at least 4", got)
	}
	released = true
	close(release)
	f.s.cm.mt.wait()
	git(t, f.root, "fsck", "--strict")
	consistent(t, f.s)
}

// Triggers that come while a run is going start nothing: one run at a time,
// and a trigger never blocks.
func TestTwoTriggersDuringOneRunStartOneRun(t *testing.T) {
	needGit(t)
	s := openTwoAuthors(t, t.TempDir())
	l := &gitLog{holding: make(chan struct{}), inside: make(chan struct{})}
	s.cm.git.setBefore(l.hook)
	s.cm.maintainEvery.Store(1)
	s.cm.sinceMaintain.Store(5)
	s.cm.maintain(false)
	select {
	case <-l.inside:
	case <-time.After(10 * time.Second):
		t.Fatal("the run did not start")
	}
	s.cm.sinceMaintain.Store(5)
	returned := make(chan struct{})
	go func() {
		s.cm.maintain(false)
		s.cm.maintain(false)
		close(returned)
	}()
	select {
	case <-returned:
	case <-time.After(5 * time.Second):
		t.Fatal("a trigger blocked on the running run")
	}
	if got := s.cm.sinceMaintain.Load(); got != 5 {
		t.Fatalf("a trigger that started nothing reset the count to %d", got)
	}
	close(l.holding)
	s.cm.mt.wait()
	if n := l.count("repack"); n != 1 {
		t.Fatalf("%d runs, want 1", n)
	}
	// After it ended, the next trigger starts a new run.
	s.cm.maintain(false)
	s.cm.mt.wait()
	if n := l.count("repack"); n != 2 {
		t.Fatalf("%d runs after the next trigger, want 2", n)
	}
	s.Close()
}

// Close while maintenance runs kills it (its git sees its context end), waits
// for it, and leaves a repository that passes fsck.
func TestCloseCancelsARunningMaintenanceAndWaitsForIt(t *testing.T) {
	needGit(t)
	root := t.TempDir()
	s := openTwoAuthors(t, root)
	mustCreate(t, s, "", meta("title", "One"), "1\n")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	inside := make(chan struct{})
	var once sync.Once
	var sawCancel sync.WaitGroup
	sawCancel.Add(1)
	var ended sync.Mutex
	endedAt := time.Time{}
	f := func(ctx context.Context, args []string) {
		if args[0] != "repack" {
			return
		}
		once.Do(func() { close(inside) })
		<-ctx.Done()
		sawCancel.Done()
		ended.Lock()
		endedAt = time.Now()
		ended.Unlock()
	}
	s.cm.git.beforeCtx.Store(&f)
	s.cm.maintainEvery.Store(1)
	s.cm.sinceMaintain.Store(5)
	s.cm.maintain(false)
	select {
	case <-inside:
	case <-time.After(10 * time.Second):
		t.Fatal("the run did not start")
	}
	closed := make(chan error, 1)
	go func() { closed <- s.Close() }()
	select {
	case err := <-closed:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("Close did not return after cancelling the maintenance")
	}
	sawCancel.Wait()
	ended.Lock()
	ok := !endedAt.IsZero()
	ended.Unlock()
	if !ok {
		t.Fatal("Close returned before the run saw its cancel")
	}
	if s.cm.mt.running() {
		t.Fatal("a run outlived Close")
	}
	git(t, root, "fsck", "--strict")
	// A trigger after Close starts nothing.
	s.cm.sinceMaintain.Store(5)
	s.cm.maintain(false)
	if s.cm.mt.running() {
		t.Fatal("a run started after Close")
	}
}

// Commits and pushes made while real repacks run all land, and what is left
// passes fsck and has the history that was made.
func TestCommitsAndPushesRacingARealRepackStayCorrect(t *testing.T) {
	f := newRemoteSpace(t)
	r := f.s.rem.Load()
	r.packEvery = 1_000_000 // the loop below is the only trigger
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	repacks := 0
	go func() {
		defer wg.Done()
		for {
			select {
			case <-stop:
				return
			default:
			}
			if f.s.cm.mt.start(r.repo.Maintain, 0) {
				repacks++
			}
			f.s.cm.mt.wait()
		}
	}()
	const changes = 30
	for i := 0; i < changes; i++ {
		mustCreate(t, f.s, "", meta("title", "Page "+string(rune('A'+i%26))+string(rune('a'+i/26))), strings.Repeat("line\n", 50+i))
	}
	close(stop)
	wg.Wait()
	if repacks == 0 {
		t.Fatal("no repack ran during the changes")
	}
	git(t, f.root, "fsck", "--strict")
	local := git(t, f.root, "log", "--format=%H", "main")
	if remote := git(t, f.remote, "log", "--format=%H", "main"); remote != local {
		t.Fatalf("the remote's history differs from the space's:\nremote %s\nlocal  %s", remote, local)
	}
	if got := len(strings.Split(local, "\n")); got < changes {
		t.Fatalf("%d commits, want at least %d", got, changes)
	}
	consistent(t, f.s)
}

// The same on a local space: commits made while real repacks run.
func TestLocalCommitsRacingARealRepackStayCorrect(t *testing.T) {
	needGit(t)
	root := t.TempDir()
	s := openTwoAuthors(t, root)
	stop := make(chan struct{})
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		for {
			select {
			case <-stop:
				return
			default:
			}
			s.cm.sinceMaintain.Store(1_000_000)
			s.cm.maintain(false)
			s.cm.mt.wait()
		}
	}()
	for i := 0; i < 30; i++ {
		mustCreate(t, s, "", meta("title", "Page "+string(rune('A'+i%26))+string(rune('a'+i/26))), strings.Repeat("line\n", 50+i))
		if err := s.Flush(); err != nil {
			t.Fatal(err)
		}
	}
	close(stop)
	wg.Wait()
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	git(t, root, "fsck", "--strict")
	if got := git(t, root, "rev-list", "--count", "HEAD"); got < "30" {
		t.Fatalf("%s commits, want at least 30", got)
	}
}
