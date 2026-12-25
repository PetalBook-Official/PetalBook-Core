package copies

import (
	"context"
	"errors"
)

// A metered network is one that is paid by what it carries, mobile data for
// example. The app says when the device is on one, and here it is decided what
// waits for another: the first copy of a space, which is all of it at once.
// All else goes on: changes come and go as they are made, and an attachment is
// fetched only when a person opens it.
//
// A first copy that runs asks for no more, and later goes on from what its store
// has. With every file here it is finished: placing them needs no network, and it
// can be opened then. What came after them comes as a change. A copy with Git has
// nothing to go on from, so one whose fetch has begun is let end.
//
// A first copy does not wait when there is something of the person's in it, of one
// before it whose row was lost (nothingYet): that is sent when the copy is made, and
// sending what was written never waits.

// errMetered: the first copy waits while the network is metered.
var errMetered = errors.New("the first copy waits for a network that is not metered")

// Metered says whether the network is metered from now on. It does not wait.
// When it is not any more, what waited begins at once.
func (s *Service) Metered(on bool) {
	s.mu.Lock()
	if s.metered == on {
		s.mu.Unlock()
		return
	}
	s.metered = on
	for _, c := range s.copies {
		c.waits = false // it is found out anew
	}
	if on {
		s.cut(errMetered)
	} else {
		s.cheap, s.cut = context.WithCancelCause(s.stop)
		for _, c := range s.copies {
			if c.State == stateMaking {
				c.due = c.notBefore
			}
		}
	}
	s.mu.Unlock()
	s.changed()
	s.poke()
}

// metered says that a context of unmetered has ended for that reason.
func metered(net context.Context) bool { return context.Cause(net) == errMetered }

// unmetered is ctx for what a first copy asks of the server: it ends when the
// network becomes metered, and has ended while it is.
func (s *Service) unmetered(ctx context.Context, c *copyState) (net context.Context, done func()) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if c.own || s.opt.Stores == nil && !s.metered {
		return ctx, func() {}
	}
	cheap := s.cheap
	net, cancel := context.WithCancelCause(ctx)
	if cheap.Err() != nil {
		cancel(context.Cause(cheap)) // now, not in a while
	}
	un := context.AfterFunc(cheap, func() { cancel(context.Cause(cheap)) })
	return net, func() {
		un()
		cancel(nil)
	}
}

// allHere says whether a first copy can be finished with what its store has. It
// only looks; the caller has the copy.
func (s *Service) allHere(ctx context.Context, id string) bool {
	if s.opt.Stores == nil {
		return false
	}
	st, done := s.store(id)
	defer done()
	own, ok := st.(receiver)
	if !ok {
		return false
	}
	c, err := own.Coming(ctx)
	return err == nil && (c.Begun || c.Whole || reached(c))
}

// ownIn says whether a first copy has something of the person's to send.
func (s *Service) ownIn(id string) bool {
	if s.opt.Stores == nil {
		return false
	}
	unsent, onItsWay := s.unsentAtStart(id)
	return unsent || onItsWay
}

// waitsForWifi says whether the network being metered is what a copy waits for,
// and not a sign-in or a newer version of the app. Hold mu.
func (s *Service) waitsForWifi(c *copyState) bool {
	if !s.metered || c.State != stateMaking || c.Removing != "" || c.Reason != "" || c.own || c.whole || c.unknown || c.why != "" {
		return false
	}
	a := s.accounts[c.Account]
	if a == nil {
		return false
	}
	cred := s.credLocked(a, c.Credential)
	return cred != nil && !cred.Ended
}
