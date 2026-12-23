package spaces

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"slices"
	"sync"
	"time"

	"petalbook.app/core/engine/space"
)

// Defaults of Options.
const (
	DefaultMaxOpen   = 8
	DefaultIdle      = 10 * time.Minute
	DefaultTick      = 30 * time.Second
	DefaultOpenLimit = 2
	// closeAllConcurrency is how many spaces CloseAll closes at once.
	closeAllConcurrency = 4
)

// ErrClosed: the manager is shutting down and opens no more spaces.
var ErrClosed = errors.New("the engine is shutting down")

// Opener opens the space of an entry. It is called at most once at a time for
// one space, and never while that space is being closed. ctx ends when the
// manager shuts down, not when the request that asked for the space ends.
type Opener func(ctx context.Context, e Entry) (*space.Space, error)

// Options configures a Manager.
type Options struct {
	// Registry is the spaces there are; required.
	Registry *Registry
	// Open opens a space; required.
	Open Opener
	// Close closes a space (the space's own Close when nil).
	Close func(*space.Space) error
	// MaxOpen is the number of open spaces above which opening another closes
	// the least recently used idle one first (DefaultMaxOpen when 0). It is
	// soft: when every open space is in use, one more is opened.
	MaxOpen int
	// Idle is how long a space nobody uses stays open (DefaultIdle when 0).
	Idle time.Duration
	// Tick is how often the janitor looks for idle spaces (DefaultTick when
	// 0); a negative value starts no janitor, and the caller calls Sweep.
	Tick time.Duration
	// OpenLimit is how many spaces may be opening at once, since an index
	// build is the expensive part (DefaultOpenLimit when 0).
	OpenLimit int
	// Now is the clock (time.Now when nil).
	Now    func() time.Time
	Logger *slog.Logger
}

type entryState int

const (
	opening entryState = iota + 1
	open
	closing
)

// slot is a space of the manager that is being opened, open or being closed.
type slot struct {
	id       string
	sp       *space.Space
	refs     int
	lastUsed time.Time
	state    entryState
	// done is closed when the current transition (opening or closing) ends.
	done chan struct{}
	// err is why opening failed; set before done is closed.
	err error
	// quiet: it was opened by AcquireQuiet and nobody else has asked for it
	// since.
	quiet bool
}

// Manager opens spaces on demand and closes them when they are idle. It is
// safe for concurrent use.
type Manager struct {
	opt Options
	reg *Registry
	now func() time.Time
	log *slog.Logger

	base   context.Context
	cancel context.CancelFunc
	sem    chan struct{} // opens in progress

	mu    sync.Mutex
	slots map[string]*slot
	// gone is the spaces being removed: they answer ErrNotFound to every new
	// Acquire while Retire waits for the users they have.
	gone map[string]bool
	shut bool
	// changed is closed and replaced whenever a ref is released or a slot is
	// removed, for CloseAll to wait on.
	changed chan struct{}

	janitorDone chan struct{}
	bg          sync.WaitGroup // opens and closes in flight
}

// New returns a manager and starts its janitor.
func New(opt Options) *Manager {
	if opt.Registry == nil || opt.Open == nil {
		panic("spaces: a manager needs a registry and an opener")
	}
	if opt.Close == nil {
		opt.Close = (*space.Space).Close
	}
	if opt.MaxOpen <= 0 {
		opt.MaxOpen = DefaultMaxOpen
	}
	if opt.Idle <= 0 {
		opt.Idle = DefaultIdle
	}
	if opt.Tick == 0 {
		opt.Tick = DefaultTick
	}
	if opt.OpenLimit <= 0 {
		opt.OpenLimit = DefaultOpenLimit
	}
	m := &Manager{opt: opt, reg: opt.Registry, now: opt.Now, log: opt.Logger, slots: map[string]*slot{}, gone: map[string]bool{}, changed: make(chan struct{})}
	if m.now == nil {
		m.now = time.Now
	}
	if m.log == nil {
		m.log = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	m.sem = make(chan struct{}, opt.OpenLimit)
	m.base, m.cancel = context.WithCancel(context.Background())
	if opt.Tick > 0 {
		m.janitorDone = make(chan struct{})
		go m.janitor(opt.Tick)
	}
	return m
}

// Registry is the registry the manager serves.
func (m *Manager) Registry() *Registry { return m.reg }

// Get, List and Personal answer from the registry, in memory.
func (m *Manager) Get(id string) (Entry, bool) { return m.reg.Get(id) }
func (m *Manager) List() []Entry               { return m.reg.List() }
func (m *Manager) Personal() (Entry, bool)     { return m.reg.Personal() }

// Pin, Unpin, Visit and FlushVisits are the person's own view of the spaces
// (see Pinner).
func (m *Manager) Pin(ctx context.Context, id string) error   { return m.reg.Pin(ctx, id) }
func (m *Manager) Unpin(ctx context.Context, id string) error { return m.reg.Unpin(ctx, id) }
func (m *Manager) Visit(id string)                            { m.reg.Visit(id) }
func (m *Manager) FlushVisits(ctx context.Context) error      { return m.reg.FlushVisits(ctx) }

func (m *Manager) janitor(tick time.Duration) {
	t := time.NewTicker(tick)
	defer t.Stop()
	for {
		select {
		case <-t.C:
			m.Sweep()
		case <-m.base.Done():
			close(m.janitorDone)
			return
		}
	}
}

// wake tells the waiters of CloseAll that something changed. Hold mu.
func (m *Manager) wake() {
	close(m.changed)
	m.changed = make(chan struct{})
}

// Acquire returns the space of an id, opening it when it is not open, and a
// release the caller must call when it is done with the space. A space with a
// ref is never closed. An id the registry does not have is ErrNotFound.
// Several callers asking for a space that is not open share one open. If ctx
// ends while the caller waits, the open goes on and the space is kept for the
// next caller.
func (m *Manager) Acquire(ctx context.Context, id string) (*space.Space, func(), error) {
	return m.acquire(ctx, id, false)
}

// AcquireQuiet is Acquire for work the engine does by itself that needs the
// space open (a copy of a server's space that has something to send). It does
// not count as use: it closes no other space to make room, and a space that is
// open for it alone is closed as soon as it is released.
func (m *Manager) AcquireQuiet(ctx context.Context, id string) (*space.Space, func(), error) {
	return m.acquire(ctx, id, true)
}

func (m *Manager) acquire(ctx context.Context, id string, quiet bool) (*space.Space, func(), error) {
	release := m.releaser
	if quiet {
		release = m.quietReleaser
	}
	for {
		sl, wait, err := m.take(id, quiet)
		if err != nil {
			return nil, nil, err
		}
		if sl != nil && wait == nil {
			return sl.sp, release(sl), nil
		}
		select {
		case <-wait:
		case <-ctx.Done():
			if sl != nil {
				// We counted ourselves in while it was opening: take it back.
				release(sl)()
			}
			return nil, nil, ctx.Err()
		}
		if sl == nil {
			// It was closing; go round and open it again.
			continue
		}
		// It was opening and has finished.
		m.mu.Lock()
		if sl.err != nil {
			err := sl.err
			m.mu.Unlock()
			return nil, nil, err
		}
		m.mu.Unlock()
		return sl.sp, release(sl), nil
	}
}

// take looks at the slot of an id under the lock and does what can be done at
// once. It returns:
//   - a slot and no channel: the space is open and a ref is taken;
//   - a slot and a channel: the space is opening, a ref is taken, and the
//     caller waits for the channel (and gives the ref back if it stops waiting);
//   - no slot and a channel: the space is closing; wait, then ask again.
func (m *Manager) take(id string, quiet bool) (*slot, <-chan struct{}, error) {
	e, ok := m.reg.Get(id)
	if !ok {
		return nil, nil, ErrNotFound
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.shut {
		return nil, nil, ErrClosed
	}
	if m.gone[id] {
		return nil, nil, ErrNotFound
	}
	sl := m.slots[id]
	if sl != nil && !quiet {
		sl.quiet = false
	}
	switch {
	case sl == nil:
		if !quiet {
			m.makeRoom()
		}
		sl = &slot{id: id, refs: 1, state: opening, done: make(chan struct{}), quiet: quiet}
		m.slots[id] = sl
		m.bg.Add(1)
		go m.doOpen(sl, e)
		return sl, sl.done, nil
	case sl.state == opening:
		sl.refs++
		return sl, sl.done, nil
	case sl.state == closing:
		return nil, sl.done, nil
	}
	sl.refs++
	if !quiet {
		sl.lastUsed = m.now()
	}
	return sl, nil, nil
}

// AcquireOpen is Acquire for a space that is open now and no other: it opens
// nothing and waits for nothing, and says false for a space that is closed,
// opening, closing or being removed. It is for work the engine does by itself
// (a timer's sync): holding the space does not count as the person using it,
// so a space nobody uses still closes after the idle time.
func (m *Manager) AcquireOpen(id string) (*space.Space, func(), bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	sl := m.slots[id]
	if m.shut || m.gone[id] || sl == nil || sl.state != open {
		return nil, nil, false
	}
	sl.refs++
	return sl.sp, m.quietReleaser(sl), true
}

// quietReleaser is releaser without the mark that the space was used. A space
// that nobody but AcquireQuiet asked for is closed with its last ref.
func (m *Manager) quietReleaser(sl *slot) func() {
	var once sync.Once
	return func() {
		once.Do(func() {
			m.mu.Lock()
			sl.refs--
			if sl.quiet && sl.refs == 0 && sl.state == open && !m.shut {
				m.startClose(sl)
			}
			m.wake()
			m.mu.Unlock()
		})
	}
}

// releaser gives back one ref of a slot, once however often it is called.
func (m *Manager) releaser(sl *slot) func() {
	var once sync.Once
	return func() {
		once.Do(func() {
			m.mu.Lock()
			sl.refs--
			sl.lastUsed = m.now()
			m.wake()
			m.mu.Unlock()
		})
	}
}

// makeRoom closes least recently used idle spaces until there is room for one
// more under MaxOpen, or none is idle. Hold mu.
func (m *Manager) makeRoom() {
	for {
		live := 0
		var victim *slot
		for _, sl := range m.slots {
			if sl.state == closing {
				continue
			}
			live++
			if sl.state == open && sl.refs == 0 && (victim == nil || sl.lastUsed.Before(victim.lastUsed)) {
				victim = sl
			}
		}
		if live < m.opt.MaxOpen {
			return
		}
		if victim == nil {
			m.log.Warn("more spaces are in use than the limit allows; opening another", "open", live, "limit", m.opt.MaxOpen)
			return
		}
		m.startClose(victim)
	}
}

// startClose begins closing an open, unused slot. Hold mu.
func (m *Manager) startClose(sl *slot) {
	sl.state = closing
	sl.done = make(chan struct{})
	m.bg.Add(1)
	go m.doClose(sl)
}

func (m *Manager) doOpen(sl *slot, e Entry) {
	defer m.bg.Done()
	var sp *space.Space
	var err error
	select {
	case m.sem <- struct{}{}:
		sp, err = m.opt.Open(m.base, e)
		<-m.sem
		if err == nil {
			if rerr := m.reg.RefreshInbox(m.base, e.ID, sp); rerr != nil {
				m.log.Warn("could not refresh the inbox of a space from its files", "space", e.ID, "error", rerr)
			}
		}
	case <-m.base.Done():
		err = ErrClosed
	}
	m.mu.Lock()
	if err != nil {
		delete(m.slots, sl.id)
		sl.err = err
	} else {
		sl.sp = sp
		sl.state = open
		sl.lastUsed = m.now()
	}
	close(sl.done)
	m.wake()
	m.mu.Unlock()
}

func (m *Manager) doClose(sl *slot) {
	defer m.bg.Done()
	err := m.opt.Close(sl.sp)
	if err != nil {
		m.log.Warn("closing a space failed", "space", sl.id, "error", err)
	}
	m.mu.Lock()
	delete(m.slots, sl.id)
	sl.err = err
	close(sl.done)
	m.wake()
	m.mu.Unlock()
}

// Sweep closes the spaces nobody has used for the idle time. The janitor
// calls it on a tick; tests call it with their own clock.
func (m *Manager) Sweep() {
	for _, sp := range m.closeIdle() {
		sp.DropOldBases()
	}
}

// closeIdle starts closing the spaces nobody has used for a while, and returns
// the others that are open.
func (m *Manager) closeIdle() (others []*space.Space) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.shut {
		return nil
	}
	now := m.now()
	for _, sl := range m.slots {
		if sl.state != open {
			continue
		}
		if sl.refs == 0 && now.Sub(sl.lastUsed) > m.opt.Idle {
			m.startClose(sl)
		} else {
			others = append(others, sl.sp)
		}
	}
	return others
}

// OpenIDs lists the spaces that are open now, in id order.
func (m *Manager) OpenIDs() []string {
	m.mu.Lock()
	defer m.mu.Unlock()
	var ids []string
	for id, sl := range m.slots {
		if sl.state == open {
			ids = append(ids, id)
		}
	}
	slices.Sort(ids)
	return ids
}

// EachOpen calls fn with every space that is open now, and holds each in use
// while fn runs. It opens nothing.
func (m *Manager) EachOpen(fn func(e Entry, sp *space.Space)) {
	m.mu.Lock()
	var held []*slot
	for _, sl := range m.slots {
		if sl.state == open {
			sl.refs++
			held = append(held, sl)
		}
	}
	m.mu.Unlock()
	slices.SortFunc(held, func(a, b *slot) int {
		switch {
		case a.id < b.id:
			return -1
		case a.id > b.id:
			return 1
		}
		return 0
	})
	for _, sl := range held {
		if e, ok := m.reg.Get(sl.id); ok {
			fn(e, sl.sp)
		}
		m.releaser(sl)()
	}
}

// CloseAll stops the manager and closes every space, four at a time. A space
// in use is closed when its last user is done; ctx is the budget for all of
// it. When it ends first, the spaces still in use or still closing are left
// as they are (what they have stored is safe: the write journal replays at
// the next open) and the error says how many. No space is opened after
// CloseAll starts.
func (m *Manager) CloseAll(ctx context.Context) error {
	m.mu.Lock()
	m.shut = true
	m.mu.Unlock()
	m.cancel()
	if m.janitorDone != nil {
		<-m.janitorDone
	}
	sem := make(chan struct{}, closeAllConcurrency)
	for {
		m.mu.Lock()
		var wait <-chan struct{}
		pending := 0
		for _, sl := range m.slots {
			pending++
			if sl.state == open && sl.refs == 0 {
				m.startCloseAll(sl, sem)
			}
		}
		wait = m.changed
		m.mu.Unlock()
		if pending == 0 {
			break
		}
		select {
		case <-wait:
		case <-ctx.Done():
			m.mu.Lock()
			left := len(m.slots)
			m.mu.Unlock()
			return fmt.Errorf("spaces: %d space(s) not closed within the budget: %w", left, ctx.Err())
		}
	}
	m.bg.Wait()
	return nil
}

// startCloseAll is startClose with CloseAll's own limit on closes at once.
// Hold mu.
func (m *Manager) startCloseAll(sl *slot, sem chan struct{}) {
	sl.state = closing
	sl.done = make(chan struct{})
	m.bg.Add(1)
	go func() {
		sem <- struct{}{}
		defer func() { <-sem }()
		m.doClose(sl)
	}()
}

// ErrInUse: a space still had users when the wait for them ended.
var ErrInUse = errors.New("the space is in use")

// Retire is the first step of removing a space: from now on every Acquire of
// the id is ErrNotFound, the call waits (until ctx ends) for the space's
// users to be done, and closes it, which commits what is pending. It returns
// ErrInUse when ctx ends first, and the space is then as it was. After a
// successful Retire the caller removes the registry row and calls Restore, as it
// does when it does not remove it.
func (m *Manager) Retire(ctx context.Context, id string) error {
	m.mu.Lock()
	if m.shut {
		m.mu.Unlock()
		return ErrClosed
	}
	m.gone[id] = true
	for {
		sl := m.slots[id]
		if sl == nil {
			m.mu.Unlock()
			return nil
		}
		if sl.state == open && sl.refs == 0 {
			m.startClose(sl)
		}
		wait := m.changed
		m.mu.Unlock()
		select {
		case <-wait:
		case <-ctx.Done():
			m.Restore(id)
			return ErrInUse
		}
		m.mu.Lock()
	}
}

// Restore undoes Retire: the space is served again (opened on the next
// Acquire).
func (m *Manager) Restore(id string) {
	m.mu.Lock()
	delete(m.gone, id)
	m.mu.Unlock()
}
