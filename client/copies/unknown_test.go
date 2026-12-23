package copies_test

import (
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// A state that a later server says of a space: nothing is done, the copy says
// why, and it goes on when the state is one that is known.
func TestAStateOfALaterServer(t *testing.T) {
	t.Parallel()
	for what, unsent := range map[string]bool{"nothing to send": false, "something to send": true} {
		t.Run(what, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			if unsent {
				o.d.edit(o.id, o.page, func(b string) string { return b + "\nwritten here\n" })
				o.d.in(o.id, func(sp *space.Space) { sp.Flush() })
			}
			before, applies := o.d.body(o.id, o.page), o.srv.Count("apply")
			o.srv.Grant("bo", o.sp.ID, "a-later-state")
			o.ask(time.Hour)
			o.wantsUpdate(t)
			asked := o.srv.Count("heads")
			o.d.svc.Poll()
			if n := o.srv.Count("heads"); n != asked {
				t.Errorf("asked again at once: %d then %d", asked, n)
			}
			o.ask(time.Hour)
			o.wantsUpdate(t)
			if o.srv.Count("heads") == asked {
				t.Error("not asked again later")
			}
			if err := o.d.svc.SyncNow(t.Context(), o.id); err == nil {
				t.Error("a sync by hand says it went well")
			}
			if o.d.body(o.id, o.page) != before || o.srv.Count("apply") != applies {
				t.Error("something was done")
			}
			if err := o.d.svc.MayWrite(o.id); err != nil {
				t.Error(err)
			}

			o.srv.Grant("bo", o.sp.ID, "ok")
			o.ask(time.Hour)
			if s := o.d.status(o.id); s.State != copies.StateOK || s.Reason != "" || s.Error != "" || s.Unsent != 0 {
				t.Errorf("%+v", s)
			}
			o.d.same(o.id, o.sp)
		})
	}
}

// The same, when it is only heard of because a fetch failed.
func TestAStateOfALaterServerAfterAFailure(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	create(t, o.sp.Sp(), "New", text)
	if err := o.sp.Sp().Flush(); err != nil {
		t.Fatal(err)
	}
	o.srv.Next("refs", copiestest.Fault{Status: 404, Code: "not_found", Before: func() { o.srv.Grant("bo", o.sp.ID, "a-later-state") }})
	if err := o.d.svc.SyncNow(t.Context(), o.id); err == nil || !strings.Contains(err.Error(), "later") {
		t.Errorf("%v", err)
	}
	o.wantsUpdate(t)
}

func (o *solo) wantsUpdate(t *testing.T) {
	t.Helper()
	if s := o.d.status(o.id); s.State != copies.StateError || s.Reason != copies.ReasonTooOld || s.Error == "" {
		t.Errorf("%+v", s)
	}
}

// A copy that is being removed says what holds the removal up, not what was
// last said of its space.
func TestAStateOfALaterServerAndARemoval(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	o.srv.Grant("bo", o.sp.ID, "a-later-state")
	o.ask(time.Hour)
	letGo := o.d.hold(filepath.Join(o.d.svc.Root(o.id), ".git", "HEAD"))
	defer letGo()
	if err := o.d.svc.Unkeep(t.Context(), o.id, true); err == nil {
		t.Fatal("removed")
	}
	o.srv.Grant("bo", o.sp.ID, "ok")
	o.ask(time.Hour)
	if s := o.d.status(o.id); s.State != copies.StateRemoving || s.Error == "" || strings.Contains(s.Error, "later version") {
		t.Errorf("%+v", s)
	}
}

// What the server asked to wait for is waited for, whatever it says of the
// space meanwhile.
func TestAStateOfALaterServerKeepsAWait(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	o.d.edit(o.id, o.page, add("written here\n"))
	o.d.in(o.id, func(sp *space.Space) { sp.Flush() })
	o.srv.Next(copiestest.Apply, copiestest.Fault{Status: 503, RetryAfter: 3000})
	applies := o.srv.Count(copiestest.Apply)
	o.ask(2 * time.Minute)
	if n := o.srv.Count(copiestest.Apply); n != applies+1 {
		t.Fatalf("%d applies", n-applies)
	}
	o.srv.Grant("bo", o.sp.ID, "a-later-state")
	o.ask(2 * time.Minute)
	o.srv.Grant("bo", o.sp.ID, "ok")
	for range 3 {
		o.ask(2 * time.Minute)
	}
	if n := o.srv.Count(copiestest.Apply); n != applies+1 {
		t.Errorf("%d applies within the wait", n-applies)
	}
	o.ask(time.Hour)
	if n := o.srv.Count(copiestest.Apply); n != applies+2 {
		t.Errorf("%d applies after the wait", n-applies)
	}
}

// A sign-in that has ended says why, and no more of a later version.
func TestAStateOfALaterServerThenSignedOut(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	o.srv.Grant("bo", o.sp.ID, "a-later-state")
	o.ask(time.Hour)
	keep := copies.KeepCopies
	o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &keep })
	o.srv.Grant("bo", o.sp.ID, "ok")
	for range 3 {
		o.ask(2 * time.Hour)
	}
	if s := o.d.status(o.id); s.State != copies.StateReadOnly || s.Reason != copies.ReasonSignedOut || s.Error != "" {
		t.Errorf("%+v", s)
	}
}

// An answer is an answer: the server is not offline, though it is not understood.
func TestAStateOfALaterServerAfterBeingOffline(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	o.srv.Next(copiestest.Heads, copiestest.Fault{Drop: "before"})
	o.ask(time.Hour)
	if s := o.d.status(o.id); s.State != copies.StateOffline {
		t.Fatalf("%+v", s)
	}
	o.srv.Grant("bo", o.sp.ID, "a-later-state")
	if err := o.d.svc.SyncNow(t.Context(), o.id); err == nil {
		t.Fatal("went well")
	}
	o.wantsUpdate(t)
}
