package drafts

import (
	"context"
	"errors"
	"testing"
	"time"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
)

// A host's guard has the last word on a draft: one that may be written later
// waits, any other is held, and a commit gets the reason. None loses its text.
func TestAGuardHoldsOrPutsOffADraft(t *testing.T) {
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		var answer error
		var asked Applying
		f.svc.SetGuard(func(_ context.Context, sp *space.Space, d Applying) error {
			asked = d
			return answer
		})
		p := f.page("T", "one\n")
		f.put(p, p.Rev, "two\n")
		full := errors.New("full")
		answer = &WaitError{For: 5 * time.Minute, Err: full}
		f.clk.t = f.clk.t.Add(3 * time.Minute)
		if r := f.svc.Sweep(ctx); r != (SweepResult{Denied: 1}) {
			t.Fatalf("%+v", r)
		}
		if asked.Body != "two\n" || asked.BaseRev != p.Rev || asked.PageID != p.ID || asked.Meta.Title() != "T" {
			t.Fatalf("%+v", asked)
		}
		if _, err := f.svc.Commit(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, p.ID, f.versions[p.ID]); !errors.Is(err, full) {
			t.Fatal("the commit does not say why:", err)
		}
		f.clk.t = f.clk.t.Add(4 * time.Minute)
		if r := f.svc.Sweep(ctx); r != (SweepResult{}) {
			t.Fatalf("it did not wait: %+v", r)
		}
		answer = errors.New("not this")
		f.clk.t = f.clk.t.Add(2 * time.Minute)
		if r := f.svc.Sweep(ctx); r != (SweepResult{Held: 1}) {
			t.Fatalf("%+v", r)
		}
		answer = nil
		f.put(p, p.Rev, "three\n")
		f.clk.t = f.clk.t.Add(time.Hour)
		if r := f.svc.Sweep(ctx); r != (SweepResult{Applied: 1}) {
			t.Fatalf("%+v", r)
		}
		if got, _ := f.sp.Get(p.ID); got.Body != "three\n" || f.count() != 0 {
			t.Fatalf("%q", got.Body)
		}
	})
}
