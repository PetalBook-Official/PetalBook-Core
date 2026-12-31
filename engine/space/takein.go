package space

import (
	"context"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// Taker is the space's store when it is one that receives what a server has, nil
// for a repository. Receiving takes no lock of the space's.
func (s *Space) Taker() gitstore.Taker {
	if s.cm == nil {
		return nil
	}
	store, _ := s.cm.kept.keep.(gitstore.Taker)
	return store
}

// WhileStill calls f while no change is being made, and with those before put
// right: what f reads of the space's store is whole, and nothing of it is taken
// back afterwards. f asks nothing of the space, and every save waits for it.
func (s *Space) WhileStill(ctx context.Context, f func() error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return ErrClosed
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := s.mayChangeLocked(); err != nil {
		return err
	}
	return f()
}

// TakeIn puts what the server has, and the space's store has received, into the
// space's files, a part at a time: other changes come in between. A page with a
// change that is not sent is left as it is, and so is one that leave names (it
// has a draft); it comes at a later TakeIn. ids are the pages that changed; all
// says that there may be others. After an error the rest is taken in by the next
// TakeIn.
func (s *Space) TakeIn(ctx context.Context, leave func(page string) bool) (ids []string, all bool, err error) {
	store := s.Taker()
	if store == nil {
		return nil, false, invalidf("the space does not take in files this way")
	}
	var took time.Duration // of the last part
	for {
		store.Plan(ctx) // changes go on meanwhile
		if err := ctx.Err(); err != nil {
			return ids, all, err
		}
		done, err := func() (bool, error) {
			s.mu.Lock()
			defer s.mu.Unlock()
			defer func(began time.Time) { took = time.Since(began) }(time.Now())
			if s.closed {
				return false, ErrClosed
			}
			if err := s.mayChangeLocked(); err != nil {
				return false, err
			}
			// What has begun ends by itself.
			p, err := store.Place(context.WithoutCancel(ctx), leave, took)
			if len(p.Changed) > 0 {
				more, every := s.applyChanges(s.ctx, p.Changed, nil)
				ids, all = append(ids, more...), all || every
			}
			if err != nil && store.Unsound() {
				// Some files may be in place already: the rest at once, if that
				// can be, so that no page is missing until the next change.
				if merr := s.mayChangeLocked(); merr != nil {
					s.log.Error("what was being taken in is put right before the next change", "error", merr)
				}
			}
			return p.Done, err
		}()
		if err != nil || done {
			return ids, all, err
		}
	}
}
