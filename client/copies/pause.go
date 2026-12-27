package copies

import (
	"context"
	"errors"
	"maps"
	"slices"
)

// A pause is for a device whose app goes to the background: the system may stop
// it at any moment from then on, or keep it from the network. Whatever is asked
// or written ends soon and in order, and nothing begins until the service goes
// on. What was cut off by it is no failure: it is not counted, not shown, and
// adds nothing to the time before the next try.
//
// doing counts the pieces of work there are. A piece is counted in the same hold
// of mu in which it is found that the service is not paused, so that none begins
// behind the back of a Pause that has seen none.

// ErrPaused: the service is paused.
var ErrPaused = errors.New("the copies are paused")

// Pause ends what is being done and lets nothing begin until Resume. When it
// returns nil, no request is open and nothing is being written. A batch of files
// that is being placed ends first. A second Pause waits with the first. When ctx
// ends earlier the service is paused all the same, and its error is returned.
func (s *Service) Pause(ctx context.Context) error {
	s.mu.Lock()
	if !s.paused {
		s.paused = true
		s.halt(ErrPaused)
	}
	quiet := s.quiet
	if s.doing > 0 && quiet == nil {
		quiet = make(chan struct{})
		s.quiet = quiet
	}
	all := slices.Collect(maps.Values(s.accounts))
	s.mu.Unlock()
	s.changed()
	// The system may end the app without a word from now on, also when nobody waits here.
	opened := func() {
		for _, a := range all {
			a.cache.flush(ctx)
		}
	}
	opened()
	if quiet != nil {
		select {
		case <-quiet:
		case <-ctx.Done():
			return ctx.Err()
		}
		opened()
	}
	return nil
}

// Paused says whether the service is paused.
func (s *Service) Paused() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.paused
}

// Resume goes on, and asks at once; only what a server asked to wait for is
// still waited for.
func (s *Service) Resume() {
	s.mu.Lock()
	if !s.paused {
		s.mu.Unlock()
		return
	}
	s.paused = false
	s.run, s.halt = context.WithCancelCause(s.stop)
	now := s.now()
	for _, a := range s.accounts {
		for _, c := range a.creds {
			c.after, c.stalled = "", "" // what was answered before the pause may not be done
			if !c.Ended {
				c.due = now
				if c.notBefore.After(now) {
					c.due = c.notBefore
				}
			}
		}
	}
	var count []string
	for id, c := range s.copies {
		c.due = c.notBefore
		if c.uncounted {
			count = append(count, id)
		}
	}
	s.mu.Unlock()
	for _, id := range count {
		s.Recount(id)
	}
	s.changed()
	s.poke()
}

// begin counts a piece of work that somebody asks for. Its context ends with a
// pause.
func (s *Service) begin(ctx context.Context) (work context.Context, done func(), err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.paused {
		return ctx, nil, ErrPaused
	}
	s.doing++
	run := s.run
	work, cancel := context.WithCancelCause(ctx)
	un := context.AfterFunc(run, func() { cancel(context.Cause(run)) })
	return work, func() {
		un()
		cancel(nil)
		s.did()
	}, nil
}

// did says that a piece of work is over.
func (s *Service) did() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.doing--; s.doing == 0 && s.quiet != nil {
		close(s.quiet)
		s.quiet = nil
	}
}

// changed says that the status of something is another.
func (s *Service) changed() {
	if s.opt.Changed != nil {
		s.opt.Changed()
	}
}
