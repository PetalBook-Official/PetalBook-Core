package space

import (
	"context"
	"log/slog"
	"os"
	"sync"
	"time"
)

// maintenanceTimeout is how long one maintenance run may take.
const maintenanceTimeout = 10 * time.Minute

// maintainer runs a space's Git maintenance (Repo.Maintain: pack the loose
// objects, write the commit graph) in the background, one run at a time, off
// every lock of the space. A trigger never waits: it starts a run, or does
// nothing because one is already going. Close cancels the run (git is killed
// through its context) and waits until it has ended, so no git process
// outlives the space.
//
// Why no lock is needed: maintenance writes only objects (new packs, the
// commit graph) and deletes only objects that a pack now holds. It never
// writes a ref or the index, and it never removes an object that is not in a
// pack, so it cannot take anything from a commit being built, a fetch or a
// push. See Repo.Maintain.
type maintainer struct {
	log *slog.Logger
	// locks are the lock files git makes while it maintains (the commit
	// graph's); nil means none. See start.
	locks func() []string

	mu     sync.Mutex
	closed bool
	done   chan struct{} // set while a run is going, closed when it ends
	cancel context.CancelFunc
}

// start begins a run of run in the background, unless one is going or the
// maintainer is closed; it reports whether it began one. It never blocks.
// commits is only for the log.
func (m *maintainer) start(run func(ctx context.Context) error, commits int64) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.closed || m.done != nil {
		return false
	}
	// The locks that exist before the run are not the run's: a fetch's own gc
	// or another process may hold them.
	var before map[string]bool
	if m.locks != nil {
		before = map[string]bool{}
		for _, p := range m.locks() {
			if _, err := os.Lstat(p); err == nil {
				before[p] = true
			}
		}
	}
	ctx, cancel := context.WithTimeout(context.Background(), maintenanceTimeout)
	done := make(chan struct{})
	m.done, m.cancel = done, cancel
	go func() {
		began := time.Now()
		err := run(ctx)
		cancelled := ctx.Err() != nil
		cancel()
		if cancelled && m.locks != nil {
			// The run's git is gone (run returned) and was killed, so it could
			// not remove its locks; no other run of this space exists. Only
			// the paths that were not there at the start, only now.
			for _, p := range m.locks() {
				if !before[p] {
					os.Remove(p)
				}
			}
		}
		m.mu.Lock()
		m.done, m.cancel = nil, nil
		m.mu.Unlock()
		close(done)
		switch {
		case err == nil:
			m.log.Debug("packed the Git objects", "commits", commits, "took", time.Since(began))
		case cancelled:
			m.log.Debug("stopped packing the Git objects", "error", err)
		default:
			m.log.Warn("could not pack the Git objects; will try again later", "error", err)
		}
	}()
	return true
}

// running reports whether a run is going.
func (m *maintainer) running() bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.done != nil
}

// wait returns when no run is going.
func (m *maintainer) wait() {
	for {
		m.mu.Lock()
		d := m.done
		m.mu.Unlock()
		if d == nil {
			return
		}
		<-d
	}
}

// stop cancels the run that is going, if any, and waits until it has ended.
func (m *maintainer) stop() {
	m.mu.Lock()
	d, cancel := m.done, m.cancel
	m.mu.Unlock()
	if d != nil {
		cancel()
		<-d
	}
}

// close stops the run that is going and refuses every later start.
func (m *maintainer) close() {
	m.mu.Lock()
	m.closed = true
	m.mu.Unlock()
	m.stop()
}
