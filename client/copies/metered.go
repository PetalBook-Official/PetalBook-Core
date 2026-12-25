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
// A first copy that runs stops as it does for a pause, and goes on from what
// its store has. A copy with Git has nothing to go on from, so one whose fetch
// has begun is let end.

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

// unmetered is the context of a first copy: errMetered while the network is
// metered, and one that ends when it becomes so.
func (s *Service) unmetered(ctx context.Context) (context.Context, func(), error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.metered {
		return ctx, nil, errMetered
	}
	if s.opt.Stores == nil {
		return ctx, func() {}, nil
	}
	cheap := s.cheap
	work, cancel := context.WithCancelCause(ctx)
	un := context.AfterFunc(cheap, func() { cancel(context.Cause(cheap)) })
	return work, func() {
		un()
		cancel(nil)
	}, nil
}
