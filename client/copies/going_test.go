package copies_test

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/engine/space"
)

// A copy that goes with all that is in it is deleted where it is when it cannot
// be moved, so in part first. Whoever asks for it to go only if nothing is lost
// was answered before that, and must not make what is left a copy again.
func TestHalfOfACopyIsNeverKept(t *testing.T) {
	t.Parallel()
	for name, first := range map[string]func(t *testing.T, o *solo){
		"given up":        func(t *testing.T, o *solo) { o.d.svc.Unkeep(t.Context(), o.id, true) },
		"the server asks": func(t *testing.T, o *solo) { o.srv.Remove(o.sp.ID, true); o.d.svc.Poll() },
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			create(t, o.sp.Sp(), "Other", "another page\n")
			o.d.pass(time.Hour)
			o.d.sync(o.id)
			had := files(t, o.sp.Root)
			letGo := o.d.hold(filepath.Join(o.d.svc.Root(o.id), "Page.md"))
			second := make(chan error, 1)
			o.d.onStep(func(s string) {
				if s != "removing noted" {
					return
				}
				o.d.onStep(nil)
				go func() { second <- o.d.svc.Unkeep(t.Context(), o.id, false) }()
				for o.d.svc.Waiting(o.id) == 0 {
					time.Sleep(time.Millisecond)
				}
			})
			o.d.pass(time.Hour)
			first(t, o)
			if err := <-second; err == nil {
				t.Error("it is said to be gone")
			}
			o.isGoing(t, "asked twice")
			letGo()
			o.d.pass(time.Hour)
			o.d.svc.Poll()
			o.isGone(t)
			o.sp.Tip()
			if now := files(t, o.sp.Root); len(now) != len(had) {
				t.Errorf("the server had %d files and has %d", len(had), len(now))
			}
		})
	}
}

// A removal that could not begin, as somebody had the space for too long, goes on
// later when nothing is unsent. What is written in between would go with the copy: it
// is refused. One that takes what is unsent along does not begin: what is there then
// is not known.
func TestNobodyWritesInACopyThatIsGoing(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	o.d.in(o.id, func(sp *space.Space) {
		ctx, cancel := context.WithTimeout(t.Context(), 100*time.Millisecond)
		defer cancel()
		if err := o.d.svc.Unkeep(ctx, o.id, true); err == nil {
			t.Error("it is said to be gone")
		}
		if s := o.d.status(o.id); s.State == copies.StateRemoving || o.d.svc.MayWrite(o.id) != nil {
			t.Fatalf("%+v", s)
		}
		// It waits for the space once it is noted: given up only then, however long the noting takes.
		ctx, cancel = context.WithTimeout(t.Context(), time.Minute)
		defer cancel()
		go func() {
			for ctx.Err() == nil && o.d.status(o.id).State != copies.StateRemoving {
				time.Sleep(time.Millisecond)
			}
			cancel()
		}()
		if err := o.d.svc.Unkeep(ctx, o.id, false); err == nil {
			t.Error("it is said to be gone")
		}
		if s := o.d.status(o.id); s.State != copies.StateRemoving {
			t.Fatalf("%+v", s)
		}
		if o.d.svc.MayWrite(o.id) == nil {
			t.Error("a person may write in it")
		}
		p, err := sp.Get(o.page)
		if err != nil {
			t.Fatal(err)
		}
		var ro *copies.ReadOnlyError
		if _, err := sp.Save(space.Author{}, o.page, p.Rev, p.Meta, p.Body+"typed since\n"); !errors.As(err, &ro) {
			t.Errorf("saved: %v", err)
		}
	})
	o.d.pass(time.Hour)
	o.d.svc.Poll()
	o.isGone(t)
}

// An attachment that comes when its copy is gone is not kept, and takes nothing
// from the copy that was made of the same space since.
func TestAnAttachmentComesTooLate(t *testing.T) {
	t.Parallel()
	o, rels := apart(t, 3)
	acc := o.d.svc.Accounts()[0].ID
	old := o.id
	ctx, cancel := context.WithCancel(t.Context())
	done := make(chan struct{})
	o.d.onStep(func(s string) {
		if s != "attachment coming" {
			return
		}
		o.d.onStep(nil)
		defer close(done)
		cancel() // whoever wanted it left
		if err := o.d.svc.Unkeep(t.Context(), old, false); err != nil {
			t.Error(err)
		}
		if n, on := o.d.svc.Cached(acc); n != 0 || on != 0 {
			t.Errorf("%d bytes, %d files", n, on)
		}
		var err error
		if o.id, err = o.d.svc.Keep(t.Context(), acc, o.sp.ID); err != nil {
			t.Error(err)
			return
		}
		o.d.sync(o.id)
		o.d.in(o.id, func(sp *space.Space) {
			if _, err := read(t, sp, rels[1]); err != nil {
				t.Error(err)
			}
		})
	})
	o.d.in(old, func(sp *space.Space) {
		if f, _, _, err := sp.OpenFileTag(ctx, rels[0]); err == nil {
			f.Close()
			t.Error("it came")
		}
	})
	<-done
	o.d.svc.Poll()
	if n, on := o.d.svc.Cached(acc); n != 1000 || on != 1 {
		t.Errorf("%d bytes in %d files are kept, not the one of the new copy", n, on)
	}
}

// Signing in again that fails leaves what is still there of the account to be
// deleted as before.
func TestAFailedSignInForgetsNoFileInUse(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	acc := o.d.svc.Accounts()[0].ID
	tok := o.d.tokens()[0]
	letGo := o.d.hold(tok)
	if err := o.d.svc.SignOut(t.Context(), acc, copies.DiscardThem, ""); !errors.Is(err, copies.ErrFilesLeft) {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	o.d.onStep(func(s string) {
		if s == "token written" {
			cancel()
		}
	})
	if _, err := o.d.svc.Connect(ctx, o.srv.URL, o.srv.Token("bo")); err == nil {
		t.Fatal("signed in")
	}
	letGo()
	o.d.pass(time.Hour)
	o.d.svc.Poll()
	if l := o.d.tokens(); len(l) != 0 {
		t.Errorf("%q is left", l)
	}
}
