package diskuse_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/client/diskuse"
)

// store is the row that the numbers are kept in.
type store struct {
	mu  sync.Mutex
	raw string
	n   int
}

func (s *store) Storage(context.Context) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.raw, nil
}

func (s *store) SetStorage(_ context.Context, raw string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.raw = raw
	s.n++
	return nil
}

type rig struct {
	t     *testing.T
	dir   string
	store *store
	m     *diskuse.Meter
	walks atomic.Int64
	busy  atomic.Bool

	mu    sync.Mutex
	ids   []string
	began func(id string) // told as the folders of a space are asked for, before its walk
}

func (r *rig) list() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	return slices.Clone(r.ids)
}

func (r *rig) set(ids ...string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.ids = ids
}

func (r *rig) onWalk(f func(string)) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.began = f
}

// never is a time that no test gets to: what happens before is asked for.
const never = time.Hour

func (r *rig) open(first, every time.Duration) {
	r.t.Helper()
	o := diskuse.Options{Store: r.store, Spaces: r.list, Busy: r.busy.Load, Base: []diskuse.Folder{{Path: filepath.Join(r.dir, "base")}},
		Parts: func(id string) diskuse.Parts {
			root := filepath.Join(r.dir, id)
			return diskuse.Parts{Bytes: []diskuse.Folder{{Path: root, Skip: []string{"only"}}}, OnlyHere: []diskuse.Folder{{Path: filepath.Join(root, "only"), FilesOnly: true}}}
		}}
	o.Times(first, every, 0, 0)
	o.Walks(func(id string) {
		r.walks.Add(1)
		r.mu.Lock()
		f := r.began
		r.mu.Unlock()
		if f != nil {
			f(id)
		}
	})
	r.m = diskuse.New(r.t.Context(), o)
	r.m.Start()
	m := r.m
	r.t.Cleanup(m.Close)
}

func newRig(t *testing.T, ids ...string) *rig {
	r := &rig{t: t, dir: t.TempDir(), store: &store{}, ids: ids}
	for _, id := range ids {
		put(t, filepath.Join(r.dir, id, "page"), 1000)
	}
	put(t, filepath.Join(r.dir, "base"), 1000)
	// Written some time ago.
	old := time.Now().Add(-time.Hour)
	for _, id := range ids {
		if err := errors.Join(os.Chtimes(filepath.Join(r.dir, id, "page"), old, old), os.Chtimes(filepath.Join(r.dir, id), old, old)); err != nil {
			t.Fatal(err)
		}
	}
	return r
}

// settled asks as a page does, until nothing is being measured.
func (r *rig) settled() diskuse.Report {
	r.t.Helper()
	for end := time.Now().Add(30 * time.Second); ; time.Sleep(2 * time.Millisecond) {
		if rep := r.m.Look(); !rep.Measuring {
			return rep
		}
		if time.Now().After(end) {
			r.t.Fatal("it is measured for ever")
		}
	}
}

func until(t *testing.T, what string, f func() bool) {
	t.Helper()
	for end := time.Now().Add(30 * time.Second); !f(); time.Sleep(2 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("not " + what)
		}
	}
}

func TestAPageThatAsksGetsNumbers(t *testing.T) {
	t.Parallel()
	r := newRig(t, "a", "b")
	put(t, filepath.Join(r.dir, "b", "only", "x"), 9000)
	r.open(never, never)
	if rep := r.m.Look(); !rep.Measuring || len(rep.Spaces) != 0 {
		t.Errorf("at first: %+v", rep)
	}
	rep := r.settled()
	a, b := rep.Spaces["a"], rep.Spaces["b"]
	if a.Bytes < 1000 || a.OnlyHere != 0 || b.Bytes != a.Bytes || b.OnlyHere < 9000 || rep.Base < 1000 || a.At == 0 {
		t.Errorf("%+v", rep)
	}
	n := r.walks.Load()
	r.settled()
	if r.walks.Load() != n {
		t.Error("measured again, though nothing was written")
	}
	put(t, filepath.Join(r.dir, "a", "big"), 100_000)
	r.m.Mark("a")
	if got := r.settled().Spaces["a"].Bytes; got < a.Bytes+100_000 {
		t.Errorf("after a write: %d", got)
	}
	if r.walks.Load() != n+1 {
		t.Errorf("%d walks for one space", r.walks.Load()-n)
	}
}

func TestTheNumbersAreThereAfterAStart(t *testing.T) {
	t.Parallel()
	r := newRig(t, "a", "b")
	r.open(never, never)
	was := r.settled()
	r.m.Close()
	// Written after the last measurement, and killed before it was told.
	put(t, filepath.Join(r.dir, "b", "late"), 50_000)
	later := time.Now().Add(time.Second)
	if err := os.Chtimes(filepath.Join(r.dir, "b", "late"), later, later); err != nil {
		t.Fatal(err)
	}
	n := r.walks.Load()
	r.open(never, never)
	if rep := r.m.Look(); rep.Spaces["a"] != was.Spaces["a"] || rep.Base != was.Base {
		t.Errorf("%+v, not %+v", rep, was)
	}
	rep := r.settled()
	if rep.Spaces["b"].Bytes < was.Spaces["b"].Bytes+50_000 || rep.Spaces["a"] != was.Spaces["a"] || r.walks.Load() != n+1 {
		t.Errorf("%d walks: %+v", r.walks.Load()-n, rep)
	}
	// What cannot be read is as if there were nothing.
	r.m.Close()
	r.store.SetStorage(t.Context(), "{")
	r.open(never, never)
	if rep := r.settled(); len(rep.Spaces) != 2 {
		t.Errorf("%+v", rep)
	}
}

// One that is measured by nobody, or is told of before it is in the list.
func TestAMarkOfASpaceThatIsNotInTheList(t *testing.T) {
	t.Parallel()
	r := newRig(t, "a", "b")
	r.set("a")
	r.open(never, never)
	r.m.Mark("b")
	if rep := r.settled(); len(rep.Spaces) != 1 {
		t.Errorf("%+v", rep)
	}
	r.set("a", "b")
	r.m.Mark("a")
	if rep := r.settled(); len(rep.Spaces) != 2 {
		t.Errorf("%+v", rep)
	}
}

// A sync of Git's writes in a space, and nobody marks it.
func TestAChangeNobodyToldOfIsFound(t *testing.T) {
	t.Parallel()
	r := newRig(t, "a", "b")
	r.open(never, never)
	was, n := r.settled(), r.walks.Load()
	put(t, filepath.Join(r.dir, "b", "fetched"), 50_000)
	r.m.Check()
	if rep := r.settled(); rep.Spaces["b"].Bytes < was.Spaces["b"].Bytes+50_000 || r.walks.Load() != n+1 {
		t.Errorf("%d walks: %+v", r.walks.Load()-n, rep)
	}
}

// The date of a file comes from a clock that lags behind the one the walk is dated by.
func TestAFileDatedJustBeforeTheWalkIsFound(t *testing.T) {
	t.Parallel()
	r := newRig(t, "a")
	r.open(never, never)
	was := r.settled()
	file, date := filepath.Join(r.dir, "a", "fetched"), time.UnixMilli(was.Spaces["a"].At).Add(-10*time.Millisecond)
	put(t, file, 50_000)
	if err := errors.Join(os.Chtimes(file, date, date), os.Chtimes(filepath.Dir(file), date, date)); err != nil {
		t.Fatal(err)
	}
	r.m.Check()
	if rep := r.settled(); rep.Spaces["a"].Bytes < was.Spaces["a"].Bytes+50_000 {
		t.Errorf("not found: %+v", rep)
	}
}

func TestItIsMeasuredByItself(t *testing.T) {
	t.Parallel()
	r := newRig(t, "a")
	r.open(20*time.Millisecond, 50*time.Millisecond)
	until(t, "measured after the start", func() bool { return r.walks.Load() == 1 })
	begun := time.Now()
	for range 20 {
		r.m.Mark("a")
		time.Sleep(time.Millisecond)
	}
	// The writes took longer on a machine whose sleep is long: one walk more for each time that went by.
	most := 3 + int64(time.Since(begun)/(50*time.Millisecond))
	until(t, "measured after a write", func() bool { return r.walks.Load() >= 2 })
	time.Sleep(150 * time.Millisecond)
	if n := int64(r.walks.Load()); n > most {
		t.Errorf("%d walks", n)
	}
}

func TestNothingIsWalkedWhilePaused(t *testing.T) {
	t.Parallel()
	r := newRig(t, "a", "b")
	in, out := make(chan struct{}), make(chan struct{})
	r.onWalk(func(string) { in <- struct{}{}; <-out })
	r.open(never, never)
	r.m.Look()
	<-in
	r.m.Halt()
	r.onWalk(nil)
	over := make(chan error, 1)
	go func() { over <- r.m.Quiet(context.Background()) }()
	select {
	case <-over:
		t.Error("it is quiet with a walk under way")
	case <-time.After(20 * time.Millisecond):
	}
	close(out)
	if err := <-over; err != nil {
		t.Fatal(err)
	}
	n := r.walks.Load()
	r.m.Look()
	r.m.Mark("a")
	time.Sleep(50 * time.Millisecond)
	if r.walks.Load() != n {
		t.Error("a walk while it is paused")
	}
	r.m.Resume()
	if rep := r.settled(); len(rep.Spaces) != 2 {
		t.Errorf("%+v", rep)
	}
}

func TestNothingIsWalkedWhileItIsBusy(t *testing.T) {
	t.Parallel()
	r := newRig(t, "a")
	r.busy.Store(true)
	r.open(never, never)
	for range 20 {
		if rep := r.m.Look(); !rep.Measuring || len(rep.Spaces) != 0 {
			t.Fatalf("%+v", rep)
		}
		time.Sleep(time.Millisecond)
	}
	if r.walks.Load() != 0 {
		t.Error("a walk while it is busy")
	}
	r.busy.Store(false)
	if rep := r.settled(); rep.Spaces["a"].Bytes == 0 {
		t.Errorf("%+v", rep)
	}
}

// A space that goes while it is walked has no number afterwards, also when one with
// its id comes again.
func TestASpaceGoesDuringItsWalk(t *testing.T) {
	t.Parallel()
	r := newRig(t, "a", "b")
	r.onWalk(func(id string) {
		if id == "a" {
			r.onWalk(nil)
			r.m.Stop("a")
			os.RemoveAll(filepath.Join(r.dir, "a"))
			r.set("b")
			r.m.Forget("a")
		}
	})
	r.open(never, never)
	rep := r.settled()
	if _, ok := rep.Spaces["a"]; ok || rep.Spaces["b"].Bytes == 0 {
		t.Errorf("%+v", rep)
	}
	r.set("a", "b")
	if _, ok := r.m.Look().Spaces["a"]; ok {
		t.Error("the new one has the number of the old")
	}
	r.m.Mark("a")
	if _, ok := r.settled().Spaces["a"]; !ok {
		t.Error("the new one is not measured")
	}
}

// Whoever closes the engine deletes its folder next.
func TestCloseEndsAWalk(t *testing.T) {
	t.Parallel()
	r := newRig(t, "a")
	in, out := make(chan struct{}), make(chan struct{})
	r.onWalk(func(string) { close(in); <-out })
	r.open(never, never)
	r.m.Look()
	<-in
	done := make(chan struct{})
	go func() { defer close(done); r.m.Close() }()
	select {
	case <-done:
		t.Error("closed with a walk under way")
	case <-time.After(20 * time.Millisecond):
	}
	close(out)
	<-done
	r.m.Mark("a")
	r.m.Look()
	r.m.Close()
}

func TestTwoHundredSpaces(t *testing.T) {
	t.Parallel()
	var ids []string
	for i := range 200 {
		ids = append(ids, fmt.Sprintf("space%03d", i))
	}
	r := newRig(t, ids...)
	r.open(never, never)
	if rep := r.settled(); len(rep.Spaces) != 200 {
		t.Fatalf("%d", len(rep.Spaces))
	}
	r.store.mu.Lock()
	defer r.store.mu.Unlock()
	if r.store.n > 5 {
		t.Errorf("written down %d times", r.store.n)
	}
}
