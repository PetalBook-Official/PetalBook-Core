package copies_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// The removal of a copy is asked for, and the sign-in that made the copy does
// not say so: another one of the account does, or the server does when the copy
// goes over to it.
func TestRemovalSaidToAnotherSignIn(t *testing.T) {
	t.Parallel()
	release := copies.ReleaseCopies
	for name, c := range map[string]struct {
		registered bool // the other sign-in had the copy before
		end        func(o *solo)
	}{
		"ended, the other says it": {true, func(o *solo) {
			o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &release })
		}},
		"ended, the server says it": {false, func(o *solo) {
			o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &release })
		}},
		"unknown, the other says it": {true, func(o *solo) { o.srv.Forget(o.tok) }},
		"out of reach": {true, func(o *solo) {
			o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Spaces = []string{"X"} })
		}},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			tok := o.srv.Token("bo")
			o.d.connect(o.srv, tok)
			if c.registered {
				if err := copies.NewUpstream(o.srv.URL, &secret{[]string{tok}}).Register(t.Context(), o.sp.ID, "this one", "laptop"); err != nil {
					t.Fatal(err)
				}
			}
			o.d.edit(o.id, o.page, add("given up\n"))
			c.end(o)
			o.srv.Remove(o.sp.ID, true)
			for range 4 {
				o.d.pass(time.Hour)
				o.d.svc.Poll()
			}
			o.isGone(t)
			if got := o.srv.Confirmed(); len(got) == 0 || got[0] != o.sp.ID {
				t.Errorf("confirmed %q", got)
			}
		})
	}
	// The other sign-in is refused itself, with the word that all is to go.
	t.Run("the other has ended, and says it", func(t *testing.T) {
		t.Parallel()
		o := newSolo(t)
		tok := o.srv.Token("bo")
		o.d.connect(o.srv, tok)
		remove := copies.RemoveCopies
		o.srv.Credential(tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &remove })
		o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &release })
		o.d.edit(o.id, o.page, add("given up\n"))
		for range 3 {
			o.d.pass(time.Hour)
			o.d.svc.Poll()
		}
		o.isGone(t)
	})
}

// A new sign-in takes the copies up though the server failed at the first try.
func TestTakenUpLater(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	o.d.edit(o.id, o.page, add("only here\n"))
	o.d.in(o.id, func(sp *space.Space) { sp.Flush() })
	o.srv.Forget(o.tok)
	o.d.pass(time.Hour)
	o.d.svc.Poll()
	o.srv.Next(copiestest.Register, copiestest.Fault{Status: 503})
	o.d.connect(o.srv, o.srv.Token("bo"))
	for range 3 {
		o.d.pass(time.Minute)
		o.d.svc.Poll()
	}
	has(t, o.sp.Root, "only here")
	if s := o.d.status(o.id); s.State != copies.StateOK {
		t.Errorf("%+v", s)
	}
}

// When the question where the copies are is itself refused, it can be seen.
func TestTheServerRefusesTheQuestion(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		f      copiestest.Fault
		polls  int
		reason string
	}{
		"too old":          {copiestest.Fault{Status: 426, Code: "client_too_old"}, 1, copies.ReasonTooOld},
		"not understood":   {copiestest.Fault{Status: 400, Code: "invalid"}, 1, ""},
		"it keeps failing": {copiestest.Fault{Status: 500}, 4, ""},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			for range c.polls {
				o.srv.Next(copiestest.Heads, c.f)
				o.d.pass(time.Hour)
				o.d.svc.Poll()
			}
			if s := o.d.status(o.id); s.State != copies.StateError || s.Error == "" || s.Reason != c.reason {
				t.Errorf("%+v", s)
			}
			o.d.pass(time.Hour)
			o.d.svc.Poll()
			if s := o.d.status(o.id); s.State != copies.StateOK || s.Error != "" || s.Reason != "" {
				t.Errorf("answered again: %+v", s)
			}
		})
	}
	// One failure is nothing to show.
	o := newSolo(t)
	o.srv.Next(copiestest.Heads, copiestest.Fault{Status: 500})
	o.d.pass(time.Hour)
	o.d.svc.Poll()
	if s := o.d.status(o.id); s.State != copies.StateOK {
		t.Errorf("after one failure: %+v", s)
	}
}

// A server that takes no copies any more, nor the last change, is not sent that
// change every minute.
func TestARefusedChangeIsNotSentEveryMinute(t *testing.T) {
	t.Parallel()
	for _, state := range []string{"off", "ok"} {
		t.Run(state, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			o.d.edit(o.id, o.page, add("only here\n"))
			o.d.in(o.id, func(sp *space.Space) { sp.Flush() })
			o.srv.Grant("bo", o.sp.ID, state)
			for range 40 {
				o.srv.Next(copiestest.Apply, copiestest.Fault{Status: 403, Code: "no_permission"})
			}
			o.srv.Reset()
			for range 20 {
				o.d.pass(time.Minute + time.Second)
				o.d.svc.Poll()
			}
			if n := o.srv.Count(copiestest.Apply); n < 1 || n > 6 {
				t.Errorf("%d applies in twenty minutes", n)
			}
			has(t, o.d.svc.Root(o.id), "only here")
			if s := o.d.status(o.id); s.State != copies.StateReadOnly {
				t.Errorf("%+v", s)
			}
		})
	}
}

// Copies that are kept only for what is in them do not have every sign-in of
// the account asked about each of them each minute.
func TestKeptCopiesCostNothing(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	ids := []string{o.id}
	for _, s := range []string{"SPACE00002", "SPACE00003"} {
		sp := o.srv.AddSpace(s, s, "bo", false)
		create(t, sp.Sp(), "Page", text)
		ids = append(ids, o.d.keep(o.srv, o.tok, sp.ID))
	}
	for range 2 {
		o.d.connect(o.srv, o.srv.Token("bo"))
	}
	for i, id := range ids {
		write(t, o.d.svc.Root(id)+"/loose.txt", "only here\n")
		o.srv.Grant("bo", []string{o.sp.ID, "SPACE00002", "SPACE00003"}[i], "")
	}
	o.d.pass(time.Hour)
	o.srv.Reset()
	o.d.svc.Poll()
	if n := o.srv.Count(copiestest.Heads); n > 3 {
		t.Errorf("%d requests to find out", n)
	}
	o.srv.Reset()
	for range 30 {
		o.d.pass(time.Minute + time.Second)
		o.d.svc.Poll()
	}
	if n := o.srv.Count(""); n > 32 {
		t.Errorf("%d requests in half an hour", n)
	}
	// One of the others reaches it again: that is found out all the same.
	for _, id := range ids {
		if s := o.d.status(id); s.State != copies.StateReadOnly {
			t.Errorf("%+v", s)
		}
	}
	o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Spaces = []string{"X"} })
	o.srv.Grant("bo", o.sp.ID, "ok")
	for range 3 {
		o.d.pass(time.Hour)
		o.d.svc.Poll()
	}
	if s := o.d.status(o.id); s.State != copies.StateOK {
		t.Errorf("%+v", s)
	}
}

// A file that the server refused, and that is put right while the rest is being
// sent, goes with the next sync.
func TestAHeldFileThatIsPutRightMeanwhile(t *testing.T) {
	t.Parallel()
	var page, other string
	p := newPair(t, func(sp *space.Space) {
		page = create(t, sp, "Page", text)
		other = create(t, sp, "Other", text)
	})
	p.a.edit(p.ia, page, add("typed here\n"))
	p.a.edit(p.ia, other, add("not taken\n"))
	p.srv.Next(copiestest.Apply, copiestest.Fault{Status: 400, Code: "invalid", Path: "Other.md"})
	done := false
	p.a.onStep(func(s string) {
		if s == "answered" && !done {
			done = true
			p.a.edit(p.ia, other, add("put right\n"))
			p.a.in(p.ia, func(sp *space.Space) { sp.Flush() })
		}
	})
	p.a.sync(p.ia)
	p.a.onStep(nil)
	for range 3 {
		p.a.pass(time.Hour)
		p.a.svc.Poll()
	}
	has(t, p.sp.Root, "put right")
}

// After the server had no room once, a sync that fails is tried again like any
// other.
func TestAFailureAfterTheServerWasFull(t *testing.T) {
	t.Parallel()
	var page string
	p := newPair(t, func(sp *space.Space) { page = create(t, sp, "Page", text) })
	p.a.edit(p.ia, page, add("typed here\n"))
	// Typed while the refusal comes: that was not refused.
	p.srv.Next(copiestest.Apply, copiestest.Fault{Status: 507, Code: "quota", Before: func() {
		p.a.edit(p.ia, page, add("less\n"))
		p.a.in(p.ia, func(sp *space.Space) { sp.Flush() })
	}})
	if err := p.a.svc.SyncNow(t.Context(), p.ia); err == nil {
		t.Error("no error")
	}
	p.srv.Next(copiestest.Apply, copiestest.Fault{Status: 400, Code: "invalid"})
	for range 3 {
		p.a.pass(time.Hour)
		p.a.svc.Poll()
	}
	has(t, p.sp.Root, "less")
	if s := p.a.status(p.ia); s.State != copies.StateOK {
		t.Errorf("%+v", s)
	}
}

// There is a little room, and not enough for what the server has: nothing is
// moved, what was written here goes, and it is shown.
func TestNotEnoughRoomForWhatComes(t *testing.T) {
	t.Parallel()
	r := newRich(t)
	big := create(t, r.sp.Sp(), "Big", "")
	attach(t, r.sp.Sp(), big, "big.bin", 3<<20)
	r.sp.Tip()
	r.a.setFree(64<<20 + 1)
	before := files(t, r.a.svc.Root(r.ia))
	// 64 MB are asked for before a fetch; the move wants its size and a rest.
	r.a.svc.SetRoomLeft(64<<20 - 1<<20)
	err := r.a.svc.SyncNow(t.Context(), r.ia)
	if !errors.Is(err, copies.ErrDiskFull) {
		t.Errorf("%v", err)
	}
	if s := r.a.status(r.ia); s.State != copies.StateError || s.Error == "" {
		t.Errorf("%+v", s)
	}
	after := files(t, r.a.svc.Root(r.ia))
	for p, b := range before {
		if after[p] != b {
			t.Errorf("%s changed", p)
		}
	}
	has(t, r.sp.Root, "typed on the device")
	if err := r.a.svc.MayWrite(r.ia); err != nil {
		t.Errorf("%v", err)
	}
	r.a.svc.SetRoomLeft(0)
	r.a.setFree(1 << 40)
	r.a.pass(time.Hour)
	r.a.sync(r.ia)
	has(t, r.a.svc.Root(r.ia), "made on the web")
}

// What the server did not have may come later, and what did not fit in one
// answer is asked for again.
func TestAttachmentsThatWereNotInAnAnswer(t *testing.T) {
	t.Parallel()
	o, rels := apart(t, 12)
	o.srv.FilesLimit = 2500
	come, letGo := blocked(t, o.srv, copiestest.Files)
	o.d.in(o.id, func(sp *space.Space) {
		errs := make(chan error, len(rels))
		get := func(i int) {
			b, err := read(t, sp, rels[i])
			if err == nil && b != content(i) {
				err = errors.New("another content")
			}
			errs <- err
		}
		go get(0)
		<-come
		for i := range rels[1:] {
			go get(i + 1)
		}
		time.Sleep(200 * time.Millisecond) // so that they are one batch
		letGo()
		for range rels {
			if err := <-errs; err != nil {
				t.Errorf("%v", err)
			}
		}
		const late = "assets/PAGE/late.bin"
		if _, err := read(t, sp, late); !errors.Is(err, space.ErrNotFound) {
			t.Errorf("before it is there: %v", err)
		}
		o.sp.PutAsset("PAGE/late.bin", "came later")
		o.d.pass(10 * time.Minute)
		if b, err := read(t, sp, late); err != nil || b != "came later" {
			t.Errorf("%q %v", b, err)
		}
	})
}

// A slow line that goes on is waited for; one that stands still is not.
func TestSlowTransfers(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	slow := newSlowServer(t)
	up := copies.NewUpstreamWithin(slow.url, &secret{[]string{"tok"}}, 400*time.Millisecond)
	data := make([]byte, 8<<20)
	for i := range data {
		data[i] = 'a' + byte(i%7)
	}
	change := copies.Change{ID: "c", Files: []copies.ChangeFile{{Path: "a.md", Data: data}}}
	if _, err := up.Apply(ctx, "S", change); err != nil {
		t.Errorf("a slow apply: %v", err)
	}
	if err := up.Stage(ctx, "abc", int64(len(data)), bytesOf(data)); err != nil {
		t.Errorf("a slow file: %v", err)
	}
	n := 0
	if err := up.Files(ctx, "S", []string{"f"}, countInto(&n)); err != nil || n != 4000 {
		t.Errorf("slow attachments: %d bytes, %v", n, err)
	}
	if slow.least < 800*time.Millisecond {
		t.Fatalf("too fast to say anything: %v", slow.least)
	}
	slow.stall.Store(true)
	for name, f := range map[string]func() error{
		"apply": func() error { _, err := up.Apply(ctx, "S", change); return err },
		"stage": func() error { return up.Stage(ctx, "abc", int64(len(data)), bytesOf(data)) },
		"files": func() error { return up.Files(ctx, "S", []string{"f"}, countInto(&n)) },
	} {
		begun := time.Now()
		err := f()
		var u *copies.Unavailable
		if !errors.As(err, &u) || !u.Offline || time.Since(begun) > 10*time.Second {
			t.Errorf("%s stands still: %v after %v", name, err, time.Since(begun))
		}
	}
}
