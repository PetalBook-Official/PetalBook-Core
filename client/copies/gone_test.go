package copies_test

import (
	"errors"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

const day = 24 * time.Hour

// ask lets a while pass and asks the server.
func (o *solo) ask(by time.Duration) {
	o.d.pass(by)
	o.d.svc.Poll()
}

// isHeld fails unless the copy is there because the server does not know its
// space, and says until when.
func (o *solo) isHeld(t *testing.T) copies.Status {
	t.Helper()
	s := o.d.status(o.id)
	if s.State != copies.StateReadOnly || s.Reason != copies.ReasonGone || s.KeptUntil.IsZero() {
		t.Fatalf("%+v", s)
	}
	var ro *copies.ReadOnlyError
	if err := o.d.svc.MayWrite(o.id); !errors.As(err, &ro) || ro.Reason != copies.ReasonGone {
		t.Fatalf("%v", err)
	}
	return s
}

// lost is newSolo whose space the server does not know any more, and has said
// so once.
func lost(t *testing.T) *solo {
	t.Helper()
	o := newSolo(t)
	o.srv.Delete(o.sp.ID, true)
	o.ask(time.Hour)
	o.isHeld(t)
	return o
}

// A copy of a space that the server does not know is held for thirty days, with
// one date all the while; then it goes, but for what is unsent.
func TestGoneIsHeld(t *testing.T) {
	t.Parallel()
	for what, typed := range words {
		t.Run(what, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			typed(t, o)
			o.srv.Delete(o.sp.ID, true)
			o.ask(time.Hour)
			until := o.isHeld(t).KeptUntil
			if d := until.Sub(o.d.now().Add(30 * day)); d.Abs() > time.Second {
				t.Errorf("held until %v, which is %v off", until, d)
			}
			for i := range 58 {
				if i == 20 {
					o.d.restart()
				}
				o.ask(day / 2)
				if s := o.isHeld(t); s.KeptUntil.Sub(until).Abs() > time.Second {
					t.Fatalf("after %d half days it is held until %v, not %v", i, s.KeptUntil, until)
				}
			}
			o.stillHas(t, what)
			o.ask(day + time.Hour)
			o.ask(time.Hour)
			if len(o.srv.Confirmed()) != 0 {
				t.Error("the server was told of a removal it did not ask for")
			}
			if what == "nothing" {
				o.isGone(t)
				return
			}
			if s := o.d.status(o.id); s.State != copies.StateReadOnly || s.Reason != copies.ReasonGone || !s.KeptUntil.IsZero() {
				t.Errorf("%+v", s)
			}
			o.stillHas(t, what)
			o.d.restart()
			if s := o.d.status(o.id); s.Reason != copies.ReasonGone || !s.KeptUntil.IsZero() {
				t.Errorf("after a restart: %+v", s)
			}
		})
	}
}

// No date shortens the time, wherever it jumps; and one that stands still, or is
// wrong for good, does not make it endless.
func TestGoneByAWrongDate(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		pass func(o *solo)
		gone bool
	}{
		"years ahead": {func(o *solo) {
			o.d.jump(3000 * day)
			for range 20 {
				o.ask(time.Hour)
			}
		}, false},
		"years ahead, and restarted": {func(o *solo) {
			o.d.jump(3000 * day)
			o.d.restart()
			o.ask(time.Hour)
			o.ask(time.Hour)
		}, false},
		// A machine whose clock has no battery: years behind at each start, put
		// right a moment later.
		"behind at every start": {func(o *solo) {
			for range 60 {
				o.d.jump(-3000 * day)
				o.d.restart()
				o.ask(time.Minute)
				o.d.jump(3000 * day)
				o.ask(2 * time.Hour)
			}
		}, false},
		"ahead at every start": {func(o *solo) {
			for range 60 {
				o.d.jump(3000 * day)
				o.d.restart()
				o.ask(time.Minute)
				o.d.jump(-3000 * day)
				o.ask(2 * time.Hour)
			}
		}, false},
		"switched off for months": {func(o *solo) {
			o.d.jump(200 * day)
			o.d.restart()
			o.ask(time.Hour)
			o.ask(time.Hour)
		}, false},
		"running for months without an answer": {func(o *solo) {
			o.ask(200 * day)
			o.ask(time.Hour)
		}, false},
		// Without an answer nothing is known.
		"no answers": {func(o *solo) {
			for range 40 {
				o.d.restart()
				o.srv.Next(copiestest.Heads, copiestest.Fault{Drop: "before"}, copiestest.Fault{HTML: true}, copiestest.Fault{Status: 500}, copiestest.Fault{Status: 404, Code: "gone"})
				for range 4 {
					o.ask(6 * time.Hour)
				}
			}
		}, false},
		"started once a day": {func(o *solo) {
			for range 32 {
				o.d.jump(day)
				o.d.restart()
				o.ask(time.Minute)
			}
		}, true},
		"a date that was ahead once": {func(o *solo) {
			o.d.jump(3000 * day)
			o.ask(time.Hour)
			o.d.jump(-3000 * day)
			for range 31 {
				o.ask(time.Hour) // the due time of the wrong date
				o.ask(23 * time.Hour)
			}
		}, true},
		"a date that stands still": {func(o *solo) {
			for range 62 {
				o.ask(12 * time.Hour)
				o.d.jump(-11 * time.Hour)
			}
		}, true},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o := lost(t)
			c.pass(o)
			if c.gone {
				o.isGone(t)
				return
			}
			o.isHeld(t)
		})
	}
}

// When the server knows the space again the copy goes on, with what it has and
// what was unsent in it; and the days before count for nothing later.
func TestGoneAndKnownAgain(t *testing.T) {
	t.Parallel()
	for name, between := range map[string]string{"at once": "", "after a while in the archive": "restoring", "disabled first": "disabled"} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			words["an edit in a commit"](t, o)
			o.srv.Delete(o.sp.ID, true)
			o.ask(time.Hour)
			for range 25 {
				o.ask(day)
			}
			o.isHeld(t)
			o.srv.Delete(o.sp.ID, false)
			o.srv.Reset()
			if between != "" {
				o.srv.Grant("bo", o.sp.ID, between)
				o.ask(time.Hour)
				if s := o.d.status(o.id); s.State != copies.StateReadOnly || s.Reason == copies.ReasonGone || s.Reason == "" || !s.KeptUntil.IsZero() {
					t.Errorf("%+v", s)
				}
				o.srv.Grant("bo", o.sp.ID, "ok")
			}
			o.ask(time.Hour)
			o.ask(time.Hour)
			if s := o.d.status(o.id); s.State != copies.StateOK || s.Reason != "" || !s.KeptUntil.IsZero() {
				t.Errorf("%+v", s)
			}
			has(t, o.sp.Root, "only here")
			o.d.edit(o.id, o.page, add("typed after\n"))
			o.d.sync(o.id)
			o.d.same(o.id, o.sp)
			if n := o.srv.Count(copiestest.Register); n != 0 {
				t.Errorf("the copy was made again: %d", n)
			}
			o.srv.Delete(o.sp.ID, true)
			for range 25 {
				o.ask(day)
			}
			o.isHeld(t)
		})
	}
	t.Run("nothing to fetch", func(t *testing.T) {
		t.Parallel()
		o := lost(t)
		o.srv.Delete(o.sp.ID, false)
		o.srv.Reset()
		o.ask(time.Hour)
		if s := o.d.status(o.id); s.State != copies.StateOK {
			t.Errorf("%+v", s)
		}
		if n := o.srv.Count(copiestest.Pack) + o.srv.Count(copiestest.Refs); n != 0 {
			t.Errorf("%d fetches", n)
		}
	})
}

// Access that is taken away with the membership after all is that.
func TestGoneThenUnshared(t *testing.T) {
	t.Parallel()
	o := lost(t)
	o.srv.Delete(o.sp.ID, false)
	o.srv.Unshare("bo", o.sp.ID, copies.UnsharedMembership)
	o.ask(time.Hour)
	o.isGone(t)
}

// Another sign-in that reaches the space has the copy go on, and one that does
// not answer keeps it, however long it has been.
func TestGoneAndAnotherSignIn(t *testing.T) {
	t.Parallel()
	o := lost(t)
	o.d.connect(o.srv, o.srv.Token("bo"))
	for range 29 {
		o.ask(day)
	}
	o.isHeld(t)
	o.srv.Reset()
	for range 30 {
		o.ask(time.Minute + time.Second)
	}
	if n := o.srv.Count(""); n > 32 {
		t.Errorf("%d requests in half an hour", n)
	}
	// The first answer of each round is the copy's own sign-in's.
	for range 3 {
		o.srv.Next(copiestest.Heads, copiestest.Fault{}, copiestest.Fault{Status: 500})
		o.ask(day)
	}
	if s := o.d.status(o.id); s.State != copies.StateReadOnly || s.Reason != copies.ReasonGone {
		t.Fatalf("%+v", s)
	}
	o.ask(day)
	o.ask(day)
	o.isGone(t)
}

// It goes at once when the person says so, having been told.
func TestGoneAndRemovedByHand(t *testing.T) {
	t.Parallel()
	o := lost(t)
	if err := o.d.svc.Unkeep(t.Context(), o.id, false); !errors.Is(err, copies.ErrUnsent) {
		t.Fatalf("%v", err)
	}
	o.isHeld(t)
	o.d.svc.AgreeNow(t, o.id)
	if err := o.d.svc.Unkeep(t.Context(), o.id, true); err != nil {
		t.Fatal(err)
	}
	o.isGone(t)
}

// A sign-out asks about it as about anything that is only here, also when the
// sign-in has ended since.
func TestGoneAndSignedOut(t *testing.T) {
	t.Parallel()
	for name, ended := range map[string]bool{"signed in": false, "sign-in ended": true} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o := lost(t)
			if ended {
				keep := copies.KeepCopies
				o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &keep })
				o.ask(time.Hour)
				if s := o.d.status(o.id); s.Reason != copies.ReasonSignedOut || !s.KeptUntil.IsZero() {
					t.Fatalf("%+v", s)
				}
			}
			acc := o.d.svc.Accounts()[0].ID
			if err := o.d.svc.SignOut(t.Context(), acc, copies.SendFirst, ""); err == nil {
				t.Fatal("signed out, and the copy gone unasked")
			}
			has(t, o.d.svc.Root(o.id), "id: "+o.page)
			to := t.TempDir()
			if err := o.d.svc.SignOut(t.Context(), acc, copies.ExportFirst, to); err != nil {
				t.Fatal(err)
			}
			o.isGone(t)
			if got := files(t, filepath.Join(to, o.id))["Page.md"]; !strings.Contains(got, text) {
				t.Errorf("%q", got)
			}
		})
	}
}

// The attachments that are here may be the last ones too: they stay whatever
// else is looked at, and go with the export.
func TestGoneAttachments(t *testing.T) {
	t.Parallel()
	o, rels := apart(t, 5)
	acc := o.d.svc.Accounts()[0].ID
	other := o.srv.AddSpace("SPACE00002", "Second", "bo", true)
	body := ""
	for i := range 12 {
		other.PutAsset("PAGE/"+strings.Repeat("x", i+1)+".bin", content(i))
		body += "![x](/assets/PAGE/" + strings.Repeat("x", i+1) + ".bin)\n"
	}
	create(t, other.Sp(), "Page", body)
	id2 := o.d.keep(o.srv, o.tok, other.ID)
	o.d.in(o.id, func(sp *space.Space) {
		for _, rel := range rels[:3] {
			if _, err := read(t, sp, rel); err != nil {
				t.Fatal(err)
			}
		}
	})
	o.srv.Delete(o.sp.ID, true)
	o.ask(time.Hour)
	o.isHeld(t)
	o.d.svc.SetCacheLimit(5000)
	o.d.in(id2, func(sp *space.Space) {
		for i := range 12 {
			o.d.pass(time.Second)
			if _, err := read(t, sp, "assets/PAGE/"+strings.Repeat("x", i+1)+".bin"); err != nil {
				t.Fatal(err)
			}
		}
	})
	if b, _ := o.d.svc.Cached(acc); b > 3000+5000 {
		t.Errorf("%d bytes are kept", b)
	}
	to := filepath.Join(t.TempDir(), "export")
	if err := o.d.svc.ExportUnsent(t.Context(), o.id, to); err != nil {
		t.Fatal(err)
	}
	got := files(t, to)
	for i, rel := range rels[:3] {
		if got[rel] != content(i) {
			t.Errorf("%s: %d bytes", rel, len(got[rel]))
		}
	}
	if !strings.Contains(got["Page.md"], text) || len(got) < 4 {
		t.Errorf("%d files", len(got))
	}
	o.isHeld(t)
}

// Used for less than an hour at a time, with a date that was ahead once: that
// time counts too, or the copy would never go.
func TestGoneCountsShortRuns(t *testing.T) {
	t.Parallel()
	o := lost(t)
	o.d.jump(3000 * day)
	o.ask(time.Minute)
	o.d.jump(-3000 * day)
	left := func() time.Duration { return o.isHeld(t).KeptUntil.Sub(o.d.now()) }
	before := left()
	for range 10 {
		o.d.restart()
		o.ask(time.Minute)
		for range 5 {
			o.ask(10 * time.Minute)
		}
	}
	if got := before - left(); got < 8*time.Hour || got > 9*time.Hour {
		t.Errorf("of 8h20m running %v were counted", got)
	}
}

// The sign-in of the copy has ended, as when the server was restored from a
// backup older than it, and it is the new one that is told that the space is not
// known: the copy is held all the same.
func TestGoneSaidToANewSignIn(t *testing.T) {
	t.Parallel()
	for name, end := range map[string]func(o *solo){
		"not known": func(o *solo) { o.srv.Forget(o.tok) },
		"ended, keep": func(o *solo) {
			keep := copies.KeepCopies
			o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &keep })
		},
	} {
		start := func(t *testing.T) *solo {
			o := newSolo(t)
			end(o)
			o.srv.Delete(o.sp.ID, true)
			o.ask(time.Hour)
			if s := o.d.status(o.id); s.Reason != copies.ReasonSignedOut {
				t.Fatalf("%+v", s)
			}
			o.d.connect(o.srv, o.srv.Token("bo"))
			o.ask(time.Second)
			o.isHeld(t)
			return o
		}
		t.Run(name+", and for good", func(t *testing.T) {
			t.Parallel()
			o := start(t)
			acc := o.d.svc.Accounts()[0].ID
			if err := o.d.svc.SignOut(t.Context(), acc, copies.SendFirst, ""); err == nil {
				t.Fatal("signed out, and the copy gone unasked")
			}
			for range 29 {
				o.ask(day)
			}
			o.isHeld(t)
			// Nobody says so any more: it stays.
			o.srv.Next(copiestest.Heads, copiestest.Fault{}, copiestest.Fault{Status: 500})
			o.ask(day)
			if s := o.d.status(o.id); s.State != copies.StateReadOnly {
				t.Fatalf("%+v", s)
			}
			o.ask(day)
			o.ask(day)
			o.isGone(t)
		})
		t.Run(name+", and known again", func(t *testing.T) {
			t.Parallel()
			o := start(t)
			o.srv.Delete(o.sp.ID, false)
			o.ask(time.Hour)
			o.ask(time.Hour)
			if s := o.d.status(o.id); s.State != copies.StateOK || !s.KeptUntil.IsZero() {
				t.Fatalf("%+v", s)
			}
			o.d.edit(o.id, o.page, add("typed after\n"))
			o.d.sync(o.id)
			o.d.same(o.id, o.sp)
		})
	}
}

// An organization that asked for the removal of a copy has it, though the space
// was deleted before the device heard of either.
func TestGoneAndToBeRemoved(t *testing.T) {
	t.Parallel()
	for name, end := range map[string]func(o *solo){
		"signed in": func(*solo) {},
		"held before": func(o *solo) {
			o.srv.Delete(o.sp.ID, true)
			o.ask(time.Hour)
		},
		"new sign-in": func(o *solo) {
			o.srv.Forget(o.tok)
			o.ask(time.Hour)
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			o.d.edit(o.id, o.page, add("given up\n"))
			end(o)
			o.srv.Remove(o.sp.ID, true)
			o.srv.Delete(o.sp.ID, true)
			if name == "new sign-in" {
				o.d.connect(o.srv, o.srv.Token("bo"))
			}
			o.ask(time.Hour)
			o.ask(time.Hour)
			o.isGone(t)
			if got := o.srv.Confirmed(); len(got) != 1 || got[0] != o.sp.ID {
				t.Errorf("confirmed %q", got)
			}
		})
	}
}
