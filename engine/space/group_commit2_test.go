package space

import (
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// Under writers that never stop, the change that started a push is answered
// once a push has its commit, not when the writers stop.
func TestTheChangeThatStartedAPushIsAnsweredUnderSteadyLoad(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	var pages []*Page
	for i := 0; i <= aheadWriters; i++ {
		pages = append(pages, mustCreate(t, f.s, "", meta("title", fmt.Sprintf("P%d", i)), "v0\n"))
	}
	started := make(chan struct{})
	var first sync.Once
	f.net.mu.Lock()
	ran := len(f.net.subs)
	f.net.beforePush = func() { first.Do(func() { close(started) }) }
	// Commits made while a push ends (after git read HEAD) wait for the
	// next one.
	f.net.afterPush = func() { time.Sleep(50 * time.Millisecond) }
	f.net.mu.Unlock()
	// The change measured starts the push; the writers come while it runs.
	done := make(chan error, 1)
	go func() {
		_, err := f.s.Save(Author{}, pages[0].ID, pages[0].Rev, meta("title", "P0"), "mine\n")
		done <- err
	}()
	<-started
	w := startWriters(f.s, pages[1:])
	w.counting.Store(true)
	failure, err := w.untilAnswered(done)
	if failure != "" {
		f.net.mu.Lock()
		subs := f.net.subs[ran:]
		f.net.mu.Unlock()
		t.Fatalf("the change was not answered under steady load: %s; git ran %d commands: %v", failure, len(subs), subs)
	}
	if err != nil {
		t.Fatal(err)
	}
}

// A push whose outcome cannot be told (what the remote has cannot be read
// after it) is a failed push: no change of it is answered as done.
func TestAPushWhoseOutcomeIsUnknownIsAFailure(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	p := mustCreate(t, f.s, "", meta("title", "P"), "v1\n")
	var once sync.Once
	f.net.mu.Lock()
	f.net.afterPush = func() {
		once.Do(func() { git(t, f.root, "update-ref", "-d", "refs/remotes/origin/main") })
	}
	f.net.mu.Unlock()
	if _, err := f.s.Save(Author{}, p.ID, p.Rev, meta("title", "P"), "v2\n"); err == nil {
		t.Error("the change was answered as done")
	}
}

// Disconnecting while a group push runs (with the space lock let go) waits
// for that push: it is never taken back from under the disconnect.
func TestDisconnectWaitsForAPushUnderWay(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	p := mustCreate(t, f.s, "", meta("title", "P"), "v1\n")
	release, entered := make(chan struct{}), make(chan struct{})
	var once, rel sync.Once
	letGo := func() { rel.Do(func() { close(release) }) }
	t.Cleanup(letGo)
	f.net.mu.Lock()
	f.net.beforePush = func() { once.Do(func() { close(entered); <-release }) }
	f.net.mu.Unlock()
	saved := make(chan error, 1)
	go func() {
		_, err := f.s.Save(Author{}, p.ID, p.Rev, meta("title", "P"), "v2\n")
		saved <- err
	}()
	<-entered
	disconnected := make(chan error, 1)
	go func() { disconnected <- f.s.Disconnect() }()
	select {
	case err := <-disconnected:
		letGo()
		<-saved
		t.Fatalf("disconnected while the push ran: %v", err)
	case <-time.After(200 * time.Millisecond):
	}
	letGo()
	if err := <-saved; err != nil {
		t.Fatal(err)
	}
	if err := <-disconnected; err != nil {
		t.Fatal(err)
	}
}

// aheadWriters is how many writers keep coming in the tests of a change's
// answer under load, and aheadMost how many changes one of them may make
// before that answer: a writer that makes more means the change starved.
//
// A change is answered at the push that has its commit, but the answer may
// wait for the writers already queued for the space lock, one change each
// (the pusher takes the lock to answer, and the request takes it again to
// return); never for those that keep coming after it. So these tests count
// the writers' changes, not the clock: a starved change sees every writer
// make change after change, however fast or slow the machine, while one
// answered in time sees each make at most the one that went out with it
// and the one it had queued. A wall-clock bound (ten changes made alone)
// came close by design: two passes of eight queued commits on a loaded
// Windows runner went past it.
const aheadWriters, aheadMost = 8, 2

// writers are aheadWriters goroutines, each saving its own page over and
// over until stopped, counting the changes they made once counting is set
// (from the start of each change: one begun before was already queued).
type writers struct {
	wg       sync.WaitGroup
	stop     atomic.Bool
	counting atomic.Bool
	made     []atomic.Int64
	failed   atomic.Pointer[error]
}

func startWriters(s *Space, pages []*Page) *writers {
	w := &writers{made: make([]atomic.Int64, len(pages))}
	for i, p := range pages {
		w.wg.Add(1)
		go func() {
			defer w.wg.Done()
			for n := 0; !w.stop.Load(); n++ {
				cur, err := s.Get(p.ID)
				if err != nil {
					return
				}
				counts := w.counting.Load()
				if _, err := s.Save(Author{}, p.ID, cur.Rev, meta("title", p.Meta.Title()), fmt.Sprintf("v%d\n", n)); err != nil {
					w.failed.CompareAndSwap(nil, &err)
				} else if counts {
					w.made[i].Add(1)
				}
			}
		}()
	}
	return w
}

// untilAnswered waits for done while the writers run, stops them, and
// returns why the change was not answered ("" when it was) and its error:
// a writer made more than aheadMost changes first, or a deadline passed
// (long: it only keeps a hung test from running to the package's timeout).
func (w *writers) untilAnswered(done <-chan error) (string, error) {
	start := time.Now()
	deadline := time.After(5 * time.Minute)
	tick := time.NewTicker(5 * time.Millisecond)
	defer tick.Stop()
	var err error
	why := ""
	for why == "" {
		select {
		case err = <-done:
			why = "answered"
		case <-deadline:
			why = "deadline passed"
		case <-tick.C:
			for i := range w.made {
				if w.made[i].Load() > aheadMost {
					why = "starved"
				}
			}
		}
	}
	took := time.Since(start)
	counts := make([]int64, len(w.made))
	for i := range w.made {
		counts[i] = w.made[i].Load()
	}
	w.stop.Store(true)
	w.wg.Wait()
	if why == "answered" {
		return "", err
	}
	err = <-done
	var first error
	if e := w.failed.Load(); e != nil {
		first = *e
	}
	return fmt.Sprintf("%s after %v, each writer's changes made meanwhile %v (at most %d each may come first); the first that failed: %v",
		why, took, counts, aheadMost, first), err
}
