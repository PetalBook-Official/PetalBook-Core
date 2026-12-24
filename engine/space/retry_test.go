package space

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestRetryAsksAFewTimes(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	fail := errors.New("not now")
	r := &Retry{Pauses: []time.Duration{time.Millisecond, time.Millisecond}}
	n := 0
	failing := func(times int) func(context.Context) error {
		n = 0
		return func(context.Context) error {
			if n++; n <= times {
				return fail
			}
			return nil
		}
	}
	if err := r.Do(ctx, failing(2)); err != nil || n != 3 {
		t.Fatalf("%v after %d tries", err, n)
	}
	if err := r.Do(ctx, failing(3)); err != fail || n != 3 {
		t.Fatalf("%v after %d tries", err, n)
	}
	n = 0
	if err := r.Do(ctx, func(context.Context) error { n++; return ErrNotFound }); err != ErrNotFound || n != 1 {
		t.Fatalf("a file that does not exist: %v after %d tries", err, n)
	}
	cctx, cancel := context.WithCancel(ctx)
	r = &Retry{Pauses: []time.Duration{time.Hour}}
	if err := r.Do(cctx, func(context.Context) error { cancel(); return fail }); err != context.Canceled {
		t.Fatalf("called off: %v", err)
	}
}

// What is lost on files that do not come is bounded for all of them together.
func TestRetryRunsOutOfPatience(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	r := &Retry{Pauses: []time.Duration{20 * time.Millisecond, time.Hour}, Patience: 50 * time.Millisecond, Last: 10 * time.Millisecond}
	if err := r.Do(ctx, func(context.Context) error { return errors.New("no") }); err == nil {
		t.Fatal("it worked")
	}
	n := 0
	err := r.Do(ctx, func(c context.Context) error { n++; <-c.Done(); return c.Err() })
	var nc *NotCachedError
	if n != 1 || !errors.As(err, &nc) {
		t.Fatalf("%v after %d tries", err, n)
	}
	all := &Retry{Patience: 10 * time.Millisecond, Last: time.Millisecond, CountAll: true}
	all.Do(ctx, func(context.Context) error { time.Sleep(20 * time.Millisecond); return nil })
	if err := all.Do(ctx, func(c context.Context) error { <-c.Done(); return c.Err() }); !errors.As(err, &nc) {
		t.Fatalf("the time of a try that worked was not counted: %v", err)
	}
	// One that is at hand is had all the same.
	if err := r.Do(ctx, func(context.Context) error { return nil }); err != nil {
		t.Fatal(err)
	}
}
