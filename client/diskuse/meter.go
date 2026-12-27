package diskuse

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"
)

// Parts are the folders of a space, by what is in them.
type Parts struct {
	Bytes, Attachments, Versions, OnlyHere []Folder
}

// Size is what the parts of a space took when it was measured.
type Size struct {
	// At is when, in milliseconds since 1970.
	At          int64 `json:"at"`
	Bytes       int64 `json:"bytes"`
	Attachments int64 `json:"attachments,omitempty"`
	Versions    int64 `json:"versions,omitempty"`
	OnlyHere    int64 `json:"onlyHere,omitempty"`
}

// Report is what a Meter knows.
type Report struct {
	// Measuring: some of it is being measured, or will be now.
	Measuring bool
	// Base is what Options.Base takes.
	Base int64
	// Spaces has those that were measured. One that is gone may be there still.
	Spaces map[string]Size
}

// Store keeps the numbers over a restart (localstate.State).
type Store interface {
	Storage(ctx context.Context) (string, error)
	SetStorage(ctx context.Context, raw string) error
}

// Options configure a Meter.
type Options struct {
	Store Store
	// Spaces are the ids of the spaces that can be measured now. It and Busy are
	// never called within a call of the Meter's.
	Spaces func() []string
	Parts  func(id string) Parts
	// Base is what belongs to no space.
	Base []Folder
	// Busy says that the disk is needed for something that matters more. Nil: never.
	Busy   func() bool
	Logger *slog.Logger

	times *times // a test's
	walks func(id string)
}

type times struct{ first, every, settle, fresh, busy time.Duration }

var usual = times{
	first:  30 * time.Second,
	every:  10 * time.Minute,
	settle: 30 * time.Second, // what is written comes in bursts
	fresh:  10 * time.Second, // a page asks every few seconds
	busy:   5 * time.Second,
}

// Meter knows how much room each space takes. A space is measured again after it was
// marked: one at a time, at most every ten minutes, or at once when a page asks.
// With nothing marked it does nothing at all. It is safe for concurrent use, and no
// call but Quiet and Close waits for the disk.
type Meter struct {
	opt Options
	times
	log   *slog.Logger
	began time.Time
	wake  chan struct{}
	stop  context.Context
	end   context.CancelFunc
	over  chan struct{}

	mu     sync.Mutex
	sizes  map[string]Size
	base   Size
	marked map[string]time.Time // since when
	tried  map[string]time.Time // when it was measured last by this process
	// looked: it is known which spaces were written to since the last run.
	looked   bool
	lookedAt time.Time
	asked    bool // by a page, and not all of it is done
	unsaved  bool
	halted   bool
	running  bool // Start was called
	// The round that is under way: cut ends it, quiet is closed when it is over.
	// walking is the space that is walked, skip ends that walk alone.
	cut     context.CancelFunc
	quiet   chan struct{}
	walking string
	skip    context.CancelFunc
}

// kept is what the Store has.
type kept struct {
	Base   Size            `json:"base"`
	Spaces map[string]Size `json:"spaces"`
}

// New has the numbers of the last run. Nothing is measured before Start.
func New(ctx context.Context, o Options) *Meter {
	m := &Meter{opt: o, times: usual, log: o.Logger, began: time.Now(), wake: make(chan struct{}, 1), over: make(chan struct{}),
		sizes: map[string]Size{}, marked: map[string]time.Time{}, tried: map[string]time.Time{}}
	if o.times != nil {
		m.times = *o.times
	}
	if m.log == nil {
		m.log = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	m.stop, m.end = context.WithCancel(context.Background())
	raw, err := o.Store.Storage(ctx)
	if err == nil && raw != "" {
		var k kept
		if err = json.Unmarshal([]byte(raw), &k); err == nil {
			m.base = k.Base
			for id, s := range k.Spaces {
				m.sizes[id] = s
			}
		}
	}
	if err != nil {
		m.log.Warn("how much room the spaces take is not known from before", "error", err)
	}
	return m
}

// Start begins to measure, beside.
func (m *Meter) Start() {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.running || m.stop.Err() != nil {
		return
	}
	m.running = true
	go m.run()
}

// Close ends a walk, and returns when it is over.
func (m *Meter) Close() {
	m.mu.Lock()
	m.end()
	running := m.running
	m.mu.Unlock()
	if running {
		<-m.over
	}
}

// Halt ends a walk that is under way and lets none begin until Resume. It does not
// wait (Quiet).
func (m *Meter) Halt() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.halted = true
	if m.cut != nil {
		m.cut()
	}
}

// Quiet waits until no walk is under way.
func (m *Meter) Quiet(ctx context.Context) error {
	m.mu.Lock()
	quiet := m.quiet
	m.mu.Unlock()
	if quiet == nil {
		return nil
	}
	select {
	case <-quiet:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (m *Meter) Resume() {
	m.mu.Lock()
	m.halted = false
	m.mu.Unlock()
	m.poke()
}

// Mark says that something of a space is another, or that the space is new.
func (m *Meter) Mark(id string) {
	m.mu.Lock()
	_, was := m.marked[id]
	if !was {
		m.marked[id] = time.Now()
	}
	m.mu.Unlock()
	if !was {
		m.poke()
	}
}

// Stop ends the walk over a space that is about to go. Its number stays until Forget.
func (m *Meter) Stop(id string) {
	m.mu.Lock()
	defer m.mu.Unlock()
	delete(m.marked, id)
	if m.walking == id {
		m.walking = ""
		m.skip()
	}
}

// Forget is told that a space is gone.
func (m *Meter) Forget(id string) {
	m.Stop(id)
	m.mu.Lock()
	defer m.mu.Unlock()
	if _, ok := m.sizes[id]; ok {
		delete(m.sizes, id)
		m.unsaved = true
	}
	delete(m.tried, id)
}

// Check has the next round look, once more, which spaces were written to: for spaces
// whose files others change too, as Git does with a sync.
func (m *Meter) Check() {
	m.mu.Lock()
	defer m.mu.Unlock()
	if time.Since(m.lookedAt) >= m.fresh {
		m.looked = false
	}
}

// Look gives the numbers there are, for a page, and has what may have changed
// measured now.
func (m *Meter) Look() Report {
	m.mu.Lock()
	defer m.mu.Unlock()
	if !m.asked {
		m.asked = !m.looked
		for id := range m.marked {
			m.asked = m.asked || time.Since(m.tried[id]) >= m.fresh
		}
		if m.asked {
			m.poke()
		}
	}
	r := Report{Measuring: m.asked || m.quiet != nil, Base: m.base.Bytes, Spaces: make(map[string]Size, len(m.sizes))}
	for id, s := range m.sizes {
		r.Spaces[id] = s
	}
	return r
}

func (m *Meter) poke() {
	select {
	case m.wake <- struct{}{}:
	default:
	}
}

func (m *Meter) run() {
	defer close(m.over)
	for {
		wait, some := m.round()
		if !some {
			wait = 24 * time.Hour // nothing but a word wakes it
		}
		t := time.NewTimer(max(wait, 0))
		select {
		case <-m.stop.Done():
			t.Stop()
			return
		case <-m.wake:
		case <-t.C:
		}
		t.Stop()
	}
}

var errBusy = errors.New("the disk is needed for something else")

// round measures what is due. It says how long it is until something is, if it is
// known that something will be.
func (m *Meter) round() (wait time.Duration, some bool) {
	m.mu.Lock()
	if m.halted || m.stop.Err() != nil {
		m.mu.Unlock()
		return 0, false
	}
	if early := m.first - time.Since(m.began); early > 0 && !m.asked {
		m.mu.Unlock()
		return early, true
	}
	if m.looked && !m.asked && len(m.marked) == 0 && !m.unsaved {
		m.mu.Unlock()
		return 0, false
	}
	ctx, cut := context.WithCancel(m.stop)
	defer cut()
	m.cut, m.quiet = cut, make(chan struct{})
	m.mu.Unlock()
	defer func() {
		m.mu.Lock()
		close(m.quiet)
		m.cut, m.quiet = nil, nil
		m.mu.Unlock()
	}()
	err := m.measure(ctx)
	m.save()
	m.mu.Lock()
	defer m.mu.Unlock()
	switch {
	case ctx.Err() != nil:
		return 0, false
	case err != nil:
		return m.busy, true
	}
	m.asked = false
	for id := range m.marked {
		if d := time.Until(m.dueLocked(id)); !some || d < wait {
			wait, some = d, true
		}
	}
	return wait, some
}

// dueLocked is when a marked space is measured.
func (m *Meter) dueLocked(id string) time.Time {
	tried := m.tried[id]
	if m.asked {
		return tried.Add(m.fresh)
	}
	at := m.marked[id].Add(m.settle)
	if next := tried.Add(m.every); next.After(at) {
		at = next
	}
	return at
}

// measure walks over what is due, one space after the other.
func (m *Meter) measure(ctx context.Context) error {
	may := func() error {
		if m.opt.Busy != nil && m.opt.Busy() {
			return errBusy
		}
		return nil
	}
	if err := may(); err != nil {
		return err
	}
	ids := m.opt.Spaces()
	m.sort(ctx, ids)
	did := false
	for _, id := range ids {
		m.mu.Lock()
		_, marked := m.marked[id]
		due := marked && !m.dueLocked(id).After(time.Now())
		m.mu.Unlock()
		if !due {
			continue
		}
		if err := may(); err != nil {
			return err
		}
		if err := m.one(ctx, id, may); err != nil {
			return err
		}
		did = true
	}
	m.mu.Lock()
	did = did || m.base.At == 0
	m.mu.Unlock()
	if !did {
		return nil
	}
	at := time.Now().UnixMilli()
	n, err := (&walk{ctx: ctx, may: may}).measure(m.opt.Base)
	if ctx.Err() != nil || errors.Is(err, errBusy) {
		return err
	} else if err != nil {
		m.log.Warn("how much room the shared files take could not be measured", "error", err)
		return nil
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	m.base, m.unsaved = Size{At: at, Bytes: n}, true
	return nil
}

// sort drops what is known of spaces that are gone, or not to be measured, and marks
// those without a number. Once, it also marks those that were written to since they were
// measured: a run that is killed tells nobody.
func (m *Meter) sort(ctx context.Context, ids []string) {
	due := time.Now().Add(-m.settle)
	listed := make(map[string]bool, len(ids))
	for _, id := range ids {
		listed[id] = true
	}
	m.mu.Lock()
	for id := range m.sizes {
		if !listed[id] {
			delete(m.sizes, id)
			delete(m.tried, id)
			m.unsaved = true
		}
	}
	for id := range m.marked {
		if !listed[id] {
			delete(m.marked, id)
		}
	}
	mark := func(id string) {
		if _, ok := m.marked[id]; !ok {
			m.marked[id] = due
		}
	}
	at := map[string]int64{}
	for _, id := range ids {
		if size, ok := m.sizes[id]; ok {
			at[id] = size.At
		} else if _, tried := m.tried[id]; !tried {
			mark(id)
		}
	}
	looked := m.looked
	m.mu.Unlock()
	if looked {
		return
	}
	for id, at := range at {
		if ctx.Err() != nil {
			return
		}
		if m.changedSince(id, at) {
			m.mu.Lock()
			mark(id)
			m.mu.Unlock()
		}
	}
	m.mu.Lock()
	m.looked, m.lookedAt = true, time.Now()
	m.mu.Unlock()
}

// coarse: a file system dates a file by a clock that lags a few milliseconds behind, so
// what is written just after a walk can bear a date from before it.
const coarse = 100 * time.Millisecond

// changedSince looks at the files directly in the folders of a space: every write
// touches a database or a journal there.
func (m *Meter) changedSince(id string, at int64) bool {
	if at > time.Now().UnixMilli() {
		return true // the date was wrong
	}
	since := time.UnixMilli(at).Add(-coarse)
	p := m.opt.Parts(id)
	for _, f := range slices.Concat(p.Bytes, p.Attachments, p.Versions, p.OnlyHere) {
		if fi, err := os.Stat(f.Path); err == nil && !fi.ModTime().Before(since) {
			return true
		}
		es, _ := os.ReadDir(f.Path)
		for _, e := range es {
			if fi, err := os.Lstat(filepath.Join(f.Path, e.Name())); err == nil && !fi.ModTime().Before(since) {
				return true
			}
		}
	}
	return false
}

// one measures a space.
func (m *Meter) one(ctx context.Context, id string, may func() error) error {
	ctx, skip := context.WithCancel(ctx)
	defer skip()
	began := time.Now()
	m.mu.Lock()
	since, marked := m.marked[id]
	if !marked { // it is to go
		m.mu.Unlock()
		return nil
	}
	delete(m.marked, id) // a write from here on marks it again
	m.walking, m.skip = id, skip
	m.mu.Unlock()
	if m.opt.walks != nil {
		m.opt.walks(id)
	}
	size, err := m.walk(ctx, id, may)
	size.At = began.UnixMilli()
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.walking != id {
		return nil // it went meanwhile
	}
	m.walking = ""
	if ctx.Err() != nil || errors.Is(err, errBusy) {
		m.marked[id] = since
		return err
	}
	m.tried[id] = time.Now()
	if err != nil {
		// The number of before stays, if there is one, until the next write or start.
		m.log.Warn("how much room a space takes could not be measured", "space", id, "error", err)
		return nil
	}
	m.sizes[id], m.unsaved = size, true
	return nil
}

func (m *Meter) walk(ctx context.Context, id string, may func() error) (s Size, err error) {
	p, w := m.opt.Parts(id), &walk{ctx: ctx, may: may}
	for _, part := range []struct {
		to   *int64
		from []Folder
	}{{&s.Bytes, p.Bytes}, {&s.Attachments, p.Attachments}, {&s.Versions, p.Versions}, {&s.OnlyHere, p.OnlyHere}} {
		if *part.to, err = w.measure(part.from); err != nil {
			return s, err
		}
	}
	return s, nil
}

// save writes the numbers down, once for a round.
func (m *Meter) save() {
	m.mu.Lock()
	if !m.unsaved {
		m.mu.Unlock()
		return
	}
	m.unsaved = false
	raw, err := json.Marshal(kept{m.base, m.sizes})
	m.mu.Unlock()
	if err == nil {
		// Also as it is closed: the store is open until then.
		err = m.opt.Store.SetStorage(context.WithoutCancel(m.stop), string(raw))
	}
	if err != nil {
		m.log.Warn("how much room the spaces take could not be written down", "error", err)
	}
}
