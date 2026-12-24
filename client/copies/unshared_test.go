package copies_test

import (
	"errors"
	"path/filepath"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
)

// isLost fails unless the copy is there for reading because the space is not
// shared with the person any more.
func (o *solo) isLost(t *testing.T) copies.Status {
	t.Helper()
	s := o.d.status(o.id)
	if s.State != copies.StateReadOnly || s.Reason != copies.ReasonUnshared || s.KeptUntil.IsZero() {
		t.Fatalf("%+v", s)
	}
	return s
}

// A space that is not shared any more can be read for thirty days, on a computer
// and on a phone, whatever the date does; then the copy goes, but for what is
// unsent.
func TestALostSpaceIsHeld(t *testing.T) {
	t.Parallel()
	for _, reason := range []string{copies.UnsharedSpace, "", "a later word"} {
		t.Run("reason "+reason, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			o.srv.Unshare("bo", o.sp.ID, reason)
			o.ask(time.Hour)
			until := o.isLost(t).KeptUntil
			if d := until.Sub(o.d.now().Add(30 * day)); d.Abs() > time.Second {
				t.Errorf("held until %v, which is %v off", until, d)
			}
			o.d.jump(40 * day)
			o.ask(time.Hour)
			o.isLost(t)
			o.d.jump(-40 * day)
			for i := range 28 {
				if i == 10 {
					o.d.restart()
				}
				o.ask(day)
				o.isLost(t)
			}
			for range 3 {
				o.ask(day)
			}
			o.isGone(t)
			if len(o.srv.Confirmed()) != 0 {
				t.Error("the server was told of a removal it did not ask for")
			}
		})
	}
	t.Run("on a phone", func(t *testing.T) {
		t.Parallel()
		k := newKept(t, 2, 100).keep(t)
		o := &solo{srv: k.srv, sp: k.sp, d: k.d, id: k.id, tok: k.tok, page: k.pages[0]}
		o.srv.Unshare("bo", o.sp.ID, copies.UnsharedSpace)
		o.ask(time.Hour)
		o.isLost(t)
		if o.d.body(o.id, o.page) == "" {
			t.Error("it cannot be read")
		}
		for range 32 {
			o.ask(day)
		}
		o.isGone(t)
	})
}

// It is not the last copy: it goes without a question when it is turned off, and
// an export has only what is unsent.
func TestALostSpaceIsNotTheLastCopy(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	o.srv.Unshare("bo", o.sp.ID, copies.UnsharedSpace)
	o.ask(time.Hour)
	o.isLost(t)
	to := filepath.Join(t.TempDir(), "export")
	if err := o.d.svc.ExportUnsent(t.Context(), o.id, to); err != nil {
		t.Fatal(err)
	}
	if got := files(t, to); len(got) != 0 {
		t.Errorf("exported: %v", got)
	}
	if err := o.d.svc.Unkeep(t.Context(), o.id, false); err != nil {
		t.Errorf("turned off: %v", err)
	}
	o.isGone(t)
}

// The time a space was lost is not the time that the server does not know it:
// each begins anew, and a copy that may be the last one now is taken for it.
func TestALostSpaceIsDeleted(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	o.srv.Unshare("bo", o.sp.ID, copies.UnsharedSpace)
	for range 20 {
		o.ask(day)
	}
	o.isLost(t)
	o.srv.Delete(o.sp.ID, true)
	for range 25 {
		o.ask(day)
	}
	o.isHeld(t)
	if err := o.d.svc.Unkeep(t.Context(), o.id, false); !errors.Is(err, copies.ErrUnsent) {
		t.Errorf("turned off: %v", err)
	}
	o.srv.Delete(o.sp.ID, false)
	o.srv.Grant("bo", o.sp.ID, "ok")
	o.ask(day)
	if s := o.d.status(o.id); s.State != copies.StateOK || !s.KeptUntil.IsZero() {
		t.Errorf("shared again: %+v", s)
	}
	o.srv.Unshare("bo", o.sp.ID, copies.UnsharedMembership)
	o.ask(day)
	o.isGone(t)
}
