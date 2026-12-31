package drafts

import (
	"errors"
	"testing"
	"time"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
)

// crashed applies the draft that is due and stops the process between writing
// the file and removing the draft; f goes on with a service started again.
func (f *fixture) crashed() {
	f.t.Helper()
	f.svc.afterSave = func() { panic("crash") }
	func() {
		defer func() {
			if recover() == nil {
				f.t.Fatal("the draft was not applied")
			}
		}()
		f.svc.Sweep(ctx)
	}()
	svc, err := New(ctx, f.st, f.mgr, Config{Now: f.clk.now}, nil)
	if err != nil {
		f.t.Fatal(err)
	}
	f.svc = svc
}

func (f *fixture) draft(p *space.Page) *Draft {
	f.t.Helper()
	cur, err := f.sp.Get(p.ID)
	if err != nil {
		f.t.Fatal(err)
	}
	d, err := f.svc.Get(ctx, f.sp, userstate.LocalSpaceID, p.ID, userstate.LocalUserID, cur.Rev)
	if err != nil {
		f.t.Fatal(err)
	}
	return d
}

// A process that ends between writing a draft to the file and removing it finds
// the draft again. What somebody took out of the page in between does not come
// back with it, neither by the sweep nor in what is shown, and a commit asks.
func TestADraftAppliedBeforeACrashIsNotMergedAgain(t *testing.T) {
	t.Parallel()
	const with = "One.\n\nTwo.\n\nThree.\n\nFour, by me.\n"
	for name, c := range map[string]struct{ before, after string }{
		"the page was at the draft's base":   {"", "One.\n\nTwo.\n\nThree, by Bo.\n"},
		"the page was merged with the draft": {"One, by Bo.\n\nTwo.\n\nThree.\n", "One, by Bo.\n\nTwo.\n\nThree.\n"},
		"the page is as it was before":       {"", threeParagraphs},
	} {
		t.Run(name, func(t *testing.T) {
			eachState(t, func(t *testing.T, st DB) {
				f := newFixture(t, st, Config{})
				p := f.page("N", threeParagraphs)
				s := f.stored(p, "", p.Rev, with)
				if c.before != "" {
					f.other(p, c.before)
				}
				f.clk.t = f.clk.t.Add(3 * time.Minute)
				f.crashed()
				f.other(p, c.after)
				for range 2 {
					f.clk.t = f.clk.t.Add(time.Hour)
					f.svc.Sweep(ctx)
				}
				if got, _ := f.sp.Get(p.ID); got.Body != c.after {
					t.Fatalf("the sweep made it %q", got.Body)
				}
				if d := f.draft(p); d == nil || !d.Stale || d.Merged || d.Body != with {
					t.Fatalf("shown as %+v", d)
				}
				var cf *Conflict
				if _, err := f.svc.Commit(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, p.ID, s.Version); !errors.As(err, &cf) || cf.Draft == nil || !cf.Draft.Stale {
					t.Fatalf("committed: %v", err)
				}
				if got, _ := f.sp.Get(p.ID); got.Body != c.after {
					t.Fatalf("the commit made it %q", got.Body)
				}
				if c.before == "" {
					return
				}
				// Typing on from it is on the same old base: asked about as well.
				if s := f.stored(p, s.Version, p.Rev, with+"\nMore.\n"); !s.Stale {
					t.Fatal("typed on, it counts as mergeable")
				}
				if d := f.draft(p); !d.Stale {
					t.Fatalf("typed on, it is shown as %+v", d)
				}
				// Chosen over the file, it is a draft like any other.
				cur, _ := f.sp.Get(p.ID)
				d := f.draft(p)
				put := func(prev string, chosen bool) *Stored {
					s, err := f.svc.PutText(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, p.ID, Text{Prev: prev, BaseRev: cur.Rev, Meta: p.Meta, Body: with, Chosen: chosen})
					if err != nil {
						t.Fatal(err)
					}
					return s
				}
				// (Being on the file as it is does not say so: it may be what the draft started from.)
				if s = put(d.Version, false); !s.Stale {
					t.Fatal("not chosen, it is a draft like any other")
				}
				if s = put(s.Version, true); s.Stale {
					t.Fatal("chosen, it is still stale")
				}
				f.clk.t = f.clk.t.Add(time.Hour)
				if r := f.svc.Sweep(ctx); r.Applied != 1 {
					t.Fatalf("%+v", r)
				}
			})
		})
	}
}

// When nobody wrote after the crash the file says all the draft says: it goes,
// and nothing is asked.
func TestADraftAppliedBeforeACrashGoes(t *testing.T) {
	t.Parallel()
	for _, before := range []string{"", "One, by Bo.\n\nTwo.\n\nThree.\n"} {
		eachState(t, func(t *testing.T, st DB) {
			f := newFixture(t, st, Config{})
			p := f.page("N", threeParagraphs)
			f.stored(p, "", p.Rev, "One.\n\nTwo.\n\nThree, by me.\n")
			if before != "" {
				f.other(p, before)
			}
			f.clk.t = f.clk.t.Add(3 * time.Minute)
			f.crashed()
			was, _ := f.sp.Get(p.ID)
			f.svc.Sweep(ctx)
			if d := f.draft(p); d != nil {
				t.Fatalf("still there: %+v", d)
			}
			if got, _ := f.sp.Get(p.ID); got.Rev != was.Rev {
				t.Fatal("written again")
			}
		})
	}
}

// A draft whose save failed was not applied: it is tried again as before.
func TestADraftThatCouldNotBeAppliedIsTriedAgain(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		p := f.page("N", threeParagraphs)
		s := f.stored(p, "", p.Rev, "One.\n\nTwo.\n\nThree, by me.\n")
		f.other(p, "One.\n\nTwo.\n\nThree, by Bo.\n")
		f.clk.t = f.clk.t.Add(3 * time.Minute)
		if r := f.svc.Sweep(ctx); r.Held != 1 {
			t.Fatalf("%+v", r)
		}
		// Bo takes it back: nothing is left to choose.
		f.other(p, "One, by Bo.\n\nTwo.\n\nThree.\n")
		if d := f.draft(p); d.Stale || !d.Merged {
			t.Fatalf("%+v", d)
		}
		q, err := f.svc.Commit(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, p.ID, s.Version)
		if err != nil || q.Body != "One, by Bo.\n\nTwo.\n\nThree, by me.\n" {
			t.Fatalf("%v", err)
		}
	})
}
