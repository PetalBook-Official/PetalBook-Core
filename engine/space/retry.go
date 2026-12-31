package space

import (
	"context"
	"errors"
	"time"
)

// Retry is how work that must not leave an attachment out (an export, a move)
// asks for one that cannot be had at the moment: a few times, with pauses. What
// it loses that way is bounded for the whole of the work, so that a host that is
// gone does not hold it for the time of every file. It is used by one goroutine.
type Retry struct {
	// Pauses are the waits before the second try, the third and so on.
	Pauses []time.Duration
	// Patience is how long may be lost in all on tries that failed and on the
	// pauses (0: no bound). After that each file is tried once more only, for
	// Last at most (0: as long as it takes).
	Patience, Last time.Duration
	// CountAll counts the tries that worked as lost too: for work that somebody
	// waits for.
	CountAll bool

	lost time.Duration
}

// longestPause bounds the wait that a host asks for (NotCachedError.RetryAfter).
const longestPause = time.Minute

// Do calls try until it works, is told the file does not exist (ErrNotFound) or
// has failed for the last time; the answer is try's last error.
func (r *Retry) Do(ctx context.Context, try func(ctx context.Context) error) error {
	for n := 0; ; n++ {
		out := r.Patience > 0 && r.lost >= r.Patience
		start := time.Now()
		err := r.once(ctx, out, try)
		if err == nil || errors.Is(err, ErrNotFound) {
			if r.CountAll {
				r.lost += time.Since(start)
			}
			return err
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
		r.lost += time.Since(start)
		if out || n >= len(r.Pauses) || r.Patience > 0 && r.lost >= r.Patience {
			return err
		}
		pause := r.Pauses[n]
		if nc := (*NotCachedError)(nil); errors.As(err, &nc) && nc.RetryAfter > pause {
			pause = min(nc.RetryAfter, longestPause)
		}
		if r.Patience > 0 {
			pause = min(pause, r.Patience-r.lost)
		}
		t := time.NewTimer(pause)
		select {
		case <-t.C:
		case <-ctx.Done():
			t.Stop()
			return ctx.Err()
		}
		r.lost += pause
	}
}

func (r *Retry) once(ctx context.Context, last bool, try func(ctx context.Context) error) error {
	if !last || r.Last <= 0 {
		return try(ctx)
	}
	tctx, cancel := context.WithTimeout(ctx, r.Last)
	defer cancel()
	err := try(tctx)
	if err != nil && ctx.Err() == nil && tctx.Err() != nil {
		return &NotCachedError{Fetching: true}
	}
	return err
}
