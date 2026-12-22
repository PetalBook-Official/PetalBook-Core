package spaces_test

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/space"
)

// rig is a manager over a fake opener: a space is an empty *space.Space the
// test can tell apart, and the fake records every open and close.
type rig struct {
	t   *testing.T
	m   *spaces.Manager
	reg *spaces.Registry

	mu      sync.Mutex
	opens   map[string]int
	live    map[string]int // opens not yet closed, per id: never above 1
	spaceOf map[*space.Space]string
	log     []string

	openGate  chan struct{} // when set, an open waits for it
	closeGate chan struct{}
	inClose   atomic.Int32
	maxClose  atomic.Int32
	inOpen    atomic.Int32
	maxInOpen atomic.Int32
	openErr   error

	now atomic.Int64 // fake clock, unix nanoseconds
}

func newRig(t *testing.T, ids int, opt spaces.Options) *rig {
	t.Helper()
	r := &rig{t: t, opens: map[string]int{}, live: map[string]int{}, spaceOf: map[*space.Space]string{}}
	r.now.Store(t0.UnixNano())
	reg, _ := newReg(t)
	r.reg = reg
	for i := 0; i < ids; i++ {
		ins(t, reg, fmt.Sprintf("S%09d", i), fmt.Sprintf("space %d", i), "", t0)
	}
	opt.Registry = reg
	opt.Tick = -1
	opt.Now = func() time.Time { return time.Unix(0, r.now.Load()).UTC() }
	opt.Open = func(ctx context.Context, e spaces.Entry) (*space.Space, error) {
		n := r.inOpen.Add(1)
		defer r.inOpen.Add(-1)
		for {
			old := r.maxInOpen.Load()
			if n <= old || r.maxInOpen.CompareAndSwap(old, n) {
				break
			}
		}
		if g := r.openGate; g != nil {
			select {
			case <-g:
			case <-ctx.Done():
				return nil, ctx.Err()
			}
		}
		if r.openErr != nil {
			return nil, r.openErr
		}
		r.mu.Lock()
		defer r.mu.Unlock()
		r.live[e.ID]++
		if r.live[e.ID] > 1 {
			t.Errorf("two opens of %s overlap", e.ID)
		}
		r.opens[e.ID]++
		sp := new(space.Space)
		r.spaceOf[sp] = e.ID
		r.log = append(r.log, "open "+e.ID)
		return sp, nil
	}
	opt.Close = func(sp *space.Space) error {
		n := r.inClose.Add(1)
		defer r.inClose.Add(-1)
		for {
			old := r.maxClose.Load()
			if n <= old || r.maxClose.CompareAndSwap(old, n) {
				break
			}
		}
		if g := r.closeGate; g != nil {
			<-g
		}
		r.mu.Lock()
		defer r.mu.Unlock()
		id := r.spaceOf[sp]
		r.live[id]--
		r.log = append(r.log, "close "+id)
		return nil
	}
	r.m = spaces.New(opt)
	t.Cleanup(func() { r.m.CloseAll(context.Background()) })
	return r
}

func (r *rig) advance(d time.Duration) { r.now.Add(int64(d)) }

func (r *rig) opened(id string) int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.opens[id]
}

func (r *rig) closed(id string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.live[id] == 0 && r.opens[id] > 0
}

func (r *rig) isOpen(id string) bool {
	for _, o := range r.m.OpenIDs() {
		if o == id {
			return true
		}
	}
	return false
}

// settle waits for a condition that depends on a background close.
func settle(t *testing.T, what string, cond func() bool) {
	t.Helper()
	for i := 0; i < 2000; i++ {
		if cond() {
			return
		}
		time.Sleep(time.Millisecond)
	}
	t.Fatalf("never became true: %s", what)
}

func id(i int) string { return fmt.Sprintf("S%09d", i) }

func TestConcurrentFirstAcquiresShareOneOpen(t *testing.T) {
	r := newRig(t, 1, spaces.Options{})
	r.openGate = make(chan struct{})
	const n = 32
	got := make([]*space.Space, n)
	var wg sync.WaitGroup
	for i := 0; i < n; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			sp, rel, err := r.m.Acquire(context.Background(), id(0))
			if err != nil {
				t.Error(err)
				return
			}
			got[i] = sp
			defer rel()
		}()
	}
	time.Sleep(20 * time.Millisecond)
	close(r.openGate)
	wg.Wait()
	if r.opened(id(0)) != 1 {
		t.Fatalf("opened %d times", r.opened(id(0)))
	}
	for _, sp := range got {
		if sp == nil || sp != got[0] {
			t.Fatal("callers got different spaces")
		}
	}
}

func TestAcquireOfAnUnknownSpaceIsNotFoundAndOpensNothing(t *testing.T) {
	r := newRig(t, 1, spaces.Options{})
	if _, _, err := r.m.Acquire(context.Background(), "nope"); !errors.Is(err, spaces.ErrNotFound) {
		t.Fatalf("err = %v", err)
	}
	if len(r.m.OpenIDs()) != 0 {
		t.Fatal("something was opened")
	}
}

func TestAFailedOpenIsReportedToAllAndTriedAgainLater(t *testing.T) {
	r := newRig(t, 1, spaces.Options{})
	r.openErr = errors.New("index is broken")
	if _, _, err := r.m.Acquire(context.Background(), id(0)); err == nil || err.Error() != "index is broken" {
		t.Fatalf("err = %v", err)
	}
	r.openErr = nil
	_, rel, err := r.m.Acquire(context.Background(), id(0))
	if err != nil {
		t.Fatal(err)
	}
	rel()
}

func TestAContextThatEndsAbandonsTheWaitNotTheOpen(t *testing.T) {
	r := newRig(t, 1, spaces.Options{})
	r.openGate = make(chan struct{})
	ctx, cancel := context.WithCancel(context.Background())
	errc := make(chan error, 1)
	go func() { _, _, err := r.m.Acquire(ctx, id(0)); errc <- err }()
	time.Sleep(10 * time.Millisecond)
	cancel()
	if err := <-errc; !errors.Is(err, context.Canceled) {
		t.Fatalf("err = %v", err)
	}
	close(r.openGate)
	settle(t, "the open finishes", func() bool { return r.isOpen(id(0)) })
	_, rel, err := r.m.Acquire(context.Background(), id(0))
	if err != nil || r.opened(id(0)) != 1 {
		t.Fatalf("second acquire: %v, opens %d", err, r.opened(id(0)))
	}
	rel()
}

func TestOpensAreLimited(t *testing.T) {
	r := newRig(t, 6, spaces.Options{MaxOpen: 10, OpenLimit: 2})
	r.openGate = make(chan struct{})
	var wg sync.WaitGroup
	for i := 0; i < 6; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			_, rel, err := r.m.Acquire(context.Background(), id(i))
			if err != nil {
				t.Error(err)
				return
			}
			rel()
		}()
	}
	time.Sleep(30 * time.Millisecond)
	if n := r.inOpen.Load(); n != 2 {
		t.Fatalf("%d opens at once, want 2", n)
	}
	close(r.openGate)
	wg.Wait()
	if m := r.maxInOpen.Load(); m != 2 {
		t.Fatalf("at most %d opens at once, want 2", m)
	}
}

func TestIdleSpacesCloseAndAUsedOneStays(t *testing.T) {
	r := newRig(t, 2, spaces.Options{Idle: time.Minute})
	_, relA, _ := r.m.Acquire(context.Background(), id(0))
	_, relB, _ := r.m.Acquire(context.Background(), id(1))
	relB()
	r.advance(2 * time.Minute)
	r.m.Sweep()
	settle(t, "idle space closes", func() bool { return r.closed(id(1)) })
	if !r.isOpen(id(0)) {
		t.Fatal("a space in use was closed")
	}
	relA()
	r.advance(30 * time.Second)
	r.m.Sweep()
	if !r.isOpen(id(0)) {
		t.Fatal("a space closed before the idle time")
	}
	r.advance(31 * time.Second)
	r.m.Sweep()
	settle(t, "second closes", func() bool { return r.closed(id(0)) })
	// It opens again when asked for.
	_, rel, err := r.m.Acquire(context.Background(), id(1))
	if err != nil || r.opened(id(1)) != 2 {
		t.Fatalf("reopen: %v, opens %d", err, r.opened(id(1)))
	}
	rel()
}

func TestReleaseTwiceGivesBackOneRef(t *testing.T) {
	r := newRig(t, 1, spaces.Options{Idle: time.Minute})
	_, rel1, _ := r.m.Acquire(context.Background(), id(0))
	_, rel2, _ := r.m.Acquire(context.Background(), id(0))
	rel1()
	rel1()
	r.advance(2 * time.Minute)
	r.m.Sweep()
	if !r.isOpen(id(0)) {
		t.Fatal("closed while one holder remained")
	}
	rel2()
}

func TestLRUIdleSpaceIsEvictedAtMaxOpen(t *testing.T) {
	r := newRig(t, 4, spaces.Options{MaxOpen: 2, Idle: time.Hour})
	for i := 0; i < 2; i++ {
		_, rel, err := r.m.Acquire(context.Background(), id(i))
		if err != nil {
			t.Fatal(err)
		}
		rel()
		r.advance(time.Second)
	}
	// Touch space 0 again: space 1 is now the least recently used.
	_, rel, _ := r.m.Acquire(context.Background(), id(0))
	rel()
	r.advance(time.Second)
	_, rel, err := r.m.Acquire(context.Background(), id(2))
	if err != nil {
		t.Fatal(err)
	}
	rel()
	settle(t, "LRU closes", func() bool { return r.closed(id(1)) })
	if !r.isOpen(id(0)) || !r.isOpen(id(2)) || r.isOpen(id(1)) {
		t.Fatalf("open: %v", r.m.OpenIDs())
	}
}

func TestMaxOpenIsSoftWhenEverythingIsInUse(t *testing.T) {
	r := newRig(t, 3, spaces.Options{MaxOpen: 2})
	var rels []func()
	for i := 0; i < 3; i++ {
		_, rel, err := r.m.Acquire(context.Background(), id(i))
		if err != nil {
			t.Fatal(err)
		}
		rels = append(rels, rel)
	}
	if n := len(r.m.OpenIDs()); n != 3 {
		t.Fatalf("%d open, want all 3 in use to stay open", n)
	}
	for _, rel := range rels {
		rel()
	}
}

func TestAcquireDuringClosingReopensAfterTheCloseCompletes(t *testing.T) {
	r := newRig(t, 1, spaces.Options{Idle: time.Minute})
	_, rel, _ := r.m.Acquire(context.Background(), id(0))
	rel()
	r.closeGate = make(chan struct{})
	r.advance(2 * time.Minute)
	r.m.Sweep() // closing starts and waits on the gate
	got := make(chan error, 1)
	go func() {
		_, rel, err := r.m.Acquire(context.Background(), id(0))
		if err == nil {
			rel()
		}
		got <- err
	}()
	select {
	case err := <-got:
		t.Fatalf("acquire did not wait for the close: %v", err)
	case <-time.After(30 * time.Millisecond):
	}
	if r.opened(id(0)) != 1 {
		t.Fatal("reopened while closing")
	}
	close(r.closeGate)
	if err := <-got; err != nil {
		t.Fatal(err)
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	want := []string{"open " + id(0), "close " + id(0), "open " + id(0)}
	if fmt.Sprint(r.log) != fmt.Sprint(want) {
		t.Fatalf("log %v, want %v", r.log, want)
	}
}

func TestCloseAllWaitsForRefsThenClosesEverything(t *testing.T) {
	r := newRig(t, 3, spaces.Options{})
	var rels []func()
	for i := 0; i < 3; i++ {
		_, rel, _ := r.m.Acquire(context.Background(), id(i))
		rels = append(rels, rel)
	}
	done := make(chan error, 1)
	go func() { done <- r.m.CloseAll(context.Background()) }()
	select {
	case err := <-done:
		t.Fatalf("CloseAll returned with spaces in use: %v", err)
	case <-time.After(30 * time.Millisecond):
	}
	if _, _, err := r.m.Acquire(context.Background(), id(0)); !errors.Is(err, spaces.ErrClosed) {
		t.Fatalf("acquire after CloseAll began: %v", err)
	}
	rels[0]()
	rels[1]()
	rels[2]()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 3; i++ {
		if !r.closed(id(i)) {
			t.Errorf("space %d not closed", i)
		}
	}
}

func TestCloseAllGivesUpAtItsBudgetAndLeavesWhatIsInUse(t *testing.T) {
	r := newRig(t, 2, spaces.Options{})
	_, relBusy, _ := r.m.Acquire(context.Background(), id(0))
	_, rel, _ := r.m.Acquire(context.Background(), id(1))
	rel()
	ctx, cancel := context.WithTimeout(context.Background(), 50*time.Millisecond)
	defer cancel()
	err := r.m.CloseAll(ctx)
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v", err)
	}
	if !r.closed(id(1)) || r.closed(id(0)) {
		t.Fatal("the idle space should be closed and the busy one left")
	}
	relBusy()
}

func TestCloseAllClosesFourAtATime(t *testing.T) {
	r := newRig(t, 10, spaces.Options{MaxOpen: 20})
	for i := 0; i < 10; i++ {
		_, rel, _ := r.m.Acquire(context.Background(), id(i))
		rel()
	}
	r.closeGate = make(chan struct{})
	done := make(chan error, 1)
	go func() { done <- r.m.CloseAll(context.Background()) }()
	time.Sleep(50 * time.Millisecond)
	if n := r.inClose.Load(); n != 4 {
		t.Fatalf("%d closes at once while held, want 4", n)
	}
	close(r.closeGate)
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if m := r.maxClose.Load(); m != 4 {
		t.Fatalf("at most %d closes at once, want 4", m)
	}
	for i := 0; i < 10; i++ {
		if !r.closed(id(i)) {
			t.Errorf("space %d not closed", i)
		}
	}
}

func TestTheJanitorClosesIdleSpacesOnItsOwn(t *testing.T) {
	r := newRig(t, 1, spaces.Options{})
	// The rig's manager has no janitor; make one on the real clock.
	var closed atomic.Bool
	m := spaces.New(spaces.Options{Registry: r.reg, Idle: 10 * time.Millisecond, Tick: 5 * time.Millisecond,
		Open:  func(context.Context, spaces.Entry) (*space.Space, error) { return new(space.Space), nil },
		Close: func(*space.Space) error { closed.Store(true); return nil }})
	defer m.CloseAll(context.Background())
	_, rel, err := m.Acquire(context.Background(), id(0))
	if err != nil {
		t.Fatal(err)
	}
	rel()
	settle(t, "janitor closes", closed.Load)
}

func TestEachOpenSeesOnlyOpenSpacesAndOpensNothing(t *testing.T) {
	r := newRig(t, 3, spaces.Options{})
	_, rel, _ := r.m.Acquire(context.Background(), id(1))
	defer rel()
	var seen []string
	r.m.EachOpen(func(e spaces.Entry, sp *space.Space) { seen = append(seen, e.ID) })
	if fmt.Sprint(seen) != fmt.Sprint([]string{id(1)}) {
		t.Fatalf("seen %v", seen)
	}
	if len(r.m.List()) != 3 || r.opened(id(0)) != 0 {
		t.Fatal("listing opened a space")
	}
}

func TestRetireWaitsForUsersThenClosesAndRefusesNewOnes(t *testing.T) {
	r := newRig(t, 1, spaces.Options{})
	_, rel, err := r.m.Acquire(context.Background(), id(0))
	if err != nil {
		t.Fatal(err)
	}
	done := make(chan error, 1)
	go func() { done <- r.m.Retire(context.Background(), id(0)) }()
	// While a user is there the space is not closed, but nobody new gets it.
	settle(t, "new users refused", func() bool {
		_, rel, err := r.m.Acquire(context.Background(), id(0))
		if err == nil {
			rel() // asked before Retire began
		}
		return errors.Is(err, spaces.ErrNotFound)
	})
	select {
	case err := <-done:
		t.Fatalf("Retire returned with the space in use: %v", err)
	case <-time.After(30 * time.Millisecond):
	}
	rel()
	if err := <-done; err != nil {
		t.Fatal(err)
	}
	if !r.closed(id(0)) || r.isOpen(id(0)) {
		t.Fatal("not closed")
	}
	r.m.Restore(id(0))
	if _, rel, err := r.m.Acquire(context.Background(), id(0)); err != nil {
		t.Fatal(err)
	} else {
		rel()
	}
	if r.opened(id(0)) != 2 {
		t.Fatalf("opened %d times", r.opened(id(0)))
	}
}

func TestRetireGivesUpWithErrInUseAndTheSpaceIsServedAgain(t *testing.T) {
	r := newRig(t, 1, spaces.Options{})
	sp, rel, err := r.m.Acquire(context.Background(), id(0))
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Millisecond)
	defer cancel()
	if err := r.m.Retire(ctx, id(0)); !errors.Is(err, spaces.ErrInUse) {
		t.Fatalf("%v", err)
	}
	again, rel2, err := r.m.Acquire(context.Background(), id(0))
	if err != nil || again != sp {
		t.Fatalf("%v", err)
	}
	rel()
	rel2()
}

func TestAcquireOpenOpensNothingAndDoesNotCountAsUse(t *testing.T) {
	r := newRig(t, 2, spaces.Options{Idle: time.Minute})
	if _, _, ok := r.m.AcquireOpen(id(0)); ok {
		t.Fatal("a space that is not open was acquired")
	}
	if r.opened(id(0)) != 0 {
		t.Fatal("AcquireOpen opened a space")
	}
	_, rel, err := r.m.Acquire(context.Background(), id(0))
	if err != nil {
		t.Fatal(err)
	}
	rel()
	r.advance(50 * time.Second)
	_, quiet, ok := r.m.AcquireOpen(id(0))
	if !ok {
		t.Fatal("an open space was not acquired")
	}
	// Held, it is not closed; released, it has not been used again.
	r.advance(20 * time.Second)
	r.m.Sweep()
	if !r.isOpen(id(0)) {
		t.Fatal("a space in use was closed")
	}
	quiet()
	quiet() // once however often
	r.m.Sweep()
	settle(t, "a space only the engine held closes by its idle time", func() bool { return r.closed(id(0)) })
}

// A space opened for the engine's own work closes with it, and makes no other
// give way; one a person came to meanwhile stays.
func TestAcquireQuietClosesWhatItOpened(t *testing.T) {
	r := newRig(t, 2, spaces.Options{MaxOpen: 1, Idle: time.Minute})
	ctx := context.Background()
	_, release, err := r.m.Acquire(ctx, "S000000000")
	if err != nil {
		t.Fatal(err)
	}
	release()
	_, quiet, err := r.m.AcquireQuiet(ctx, "S000000001")
	if err != nil {
		t.Fatal(err)
	}
	if got := r.m.OpenIDs(); len(got) != 2 {
		t.Errorf("open: %v", got)
	}
	quiet()
	quiet()
	settle(t, "a space opened quietly closes with its last use", func() bool { return len(r.m.OpenIDs()) == 1 })
	if got := r.m.OpenIDs(); got[0] != "S000000000" {
		t.Errorf("open after: %v", got)
	}
	_, quiet, err = r.m.AcquireQuiet(ctx, "S000000000")
	if err != nil {
		t.Fatal(err)
	}
	quiet()
	if got := r.m.OpenIDs(); len(got) != 1 {
		t.Errorf("a space in use was closed: %v", got)
	}
}
