package phone

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
)

func none(s State) bool { return len(s.Spaces) == 0 }

// A server tells a sign-in of a removal only for what was registered with it. So
// what is kept is registered again with a new one, however that came about, and an
// organization's removal reaches the phone.
func TestANewSignInIsToldOfARemoval(t *testing.T) {
	t.Parallel()
	for name, f := range map[string]func(t *testing.T, w *world, e *Engine) *Engine{
		"it ended while the engine was closed": func(t *testing.T, w *world, e *Engine) *Engine {
			if err := e.Close(t.Context()); err != nil {
				t.Fatal(err)
			}
			w.boApp.set(w.srv.Token("bo"), nil)
			w.srv.Remove(w.bo.ID, true)
			return w.open(t, "bo")
		},
		"the next start got nowhere": func(t *testing.T, w *world, e *Engine) *Engine {
			w.boApp.set("", &Ended{})
			e.SyncNow(t.Context())
			if err := e.Close(t.Context()); err != nil {
				t.Fatal(err)
			}
			w.srv.Remove(w.bo.ID, true)
			w.boApp.set("", ErrNotNow)
			e = w.open(t, "bo")
			until(t, e, "locked", func(s State) bool { return s.Reason == ReasonLocked })
			if err := e.Close(t.Context()); err != nil {
				t.Fatal(err)
			}
			w.boApp.set(w.srv.Token("bo"), nil)
			return w.open(t, "bo")
		},
		"it ended while the engine was open": func(t *testing.T, w *world, e *Engine) *Engine {
			w.boApp.set("", &Ended{})
			e.SyncNow(t.Context())
			w.srv.Remove(w.bo.ID, true)
			w.boApp.set(w.srv.Token("bo"), nil)
			e.SyncNow(t.Context())
			return e
		},
		"only the app knows that it is new": func(t *testing.T, w *world, e *Engine) *Engine {
			w.srv.Remove(w.bo.ID, true)
			w.boApp.set(w.srv.Token("bo"), nil)
			e.Event(SignedInAgain)
			return e
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w := newWorld(t)
			e := w.open(t, "bo")
			w.keep(t, e, w.bo.ID)
			e = f(t, w, e)
			end := time.Now().Add(20 * time.Second)
			for !none(e.State()) && time.Now().Before(end) {
				time.Sleep(10 * time.Millisecond)
			}
			if s := e.State(); !none(s) {
				t.Errorf("it is kept: %+v", s)
			}
			if got := holding(t, w.dir, word); len(got) != 0 {
				t.Errorf("left: %q", got)
			}
		})
	}
}

// An app that gives the token of somebody else gets an error, also when that
// sign-in has ended and its copies are to go: those are not this person's.
func TestTheEndOfAnothersSignIn(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	e := w.open(t, "bo")
	id := w.keep(t, e, w.bo.ID)
	own, remove := w.boApp.tok, copies.RemoveCopies
	hers := w.srv.Token("kim")
	w.srv.Credential(hers, func(c *copiestest.Credential) {
		c.Ended, c.Copies, c.Remove = true, &remove, []string{w.bo.ID}
	})
	w.boApp.set(hers, nil)
	if err := e.SyncNow(t.Context()); err == nil {
		t.Error("in step with it")
	}
	if s := e.State(); len(s.Spaces) != 1 {
		t.Fatalf("%+v", s)
	}
	if code, _ := get(t, e, "/api/spaces/"+id+"/pages/"+w.page); code != 200 {
		t.Errorf("%d", code)
	}
	w.boApp.set(own, nil)
	if err := e.SyncNow(t.Context()); err != nil {
		t.Error(err)
	}
	until(t, e, "going on", done)
	// Of the person's own, it counts: from the server, and from the app.
	w.srv.Credential(own, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &remove })
	e.SyncNow(t.Context())
	until(t, e, "removed", none)
}

// While an account is signed out nobody else gets its folder, so that nothing of a
// new one is deleted with the old.
func TestOpenedWhileItIsSignedOut(t *testing.T) {
	w := newWorld(t)
	e := w.open(t, "bo")
	w.keep(t, e, w.bo.ID)
	defer func() { step = func(string) {} }()
	inside := false
	step = func(name string) {
		if inside {
			return // of a second one, which should not get here
		}
		inside = true
		defer func() { inside = false }()
		if n, err := w.tryOpen(w.dir, "bo"); !errors.Is(err, ErrOpen) {
			t.Errorf("%s: opened: %v", name, err)
			if err == nil {
				defer n.Close(context.Background())
			}
		}
		if err := e.SignOut(context.Background(), copies.NotAsked, ""); !errors.Is(err, ErrClosed) {
			t.Errorf("%s: signed out twice: %v", name, err)
		}
		// In front again, or closed by another part of the app, in the middle of it.
		e.Event(InFront)
		if err := e.SyncNow(context.Background()); err == nil && len(e.State().Spaces) > 0 && name != "settled" && name != "marked" {
			t.Errorf("%s: it goes on", name)
		}
	}
	if err := e.SignOut(t.Context(), copies.NotAsked, ""); err != nil {
		t.Fatal(err)
	}
	step = func(string) {}
	if w.srv.Registered(w.bo.ID) != "" {
		t.Error("the copy was registered again")
	}
	e = w.open(t, "bo")
	if _, err := os.Stat(filepath.Join(e.root, markName)); err == nil {
		t.Error("the new folder is marked")
	}
	w.keep(t, e, w.bo.ID)
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	if e = w.open(t, "bo"); len(e.State().Spaces) != 1 {
		t.Error("what was kept after it is gone")
	}
}

// Changed may close the engine, or sign out.
func TestClosedFromChanged(t *testing.T) {
	t.Parallel()
	for name, f := range map[string]func(*Engine) error{
		"close":    func(e *Engine) error { return e.Close(context.Background()) },
		"sign out": func(e *Engine) error { return e.SignOut(context.Background(), copies.NotAsked, "") },
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w := newWorld(t)
			var mu sync.Mutex
			var e *Engine
			ended := make(chan error, 1)
			w.changed = func() {
				mu.Lock()
				in := e
				e = nil
				mu.Unlock()
				if in != nil {
					ended <- f(in)
				}
			}
			open := w.open(t, "bo")
			mu.Lock()
			e = open
			mu.Unlock()
			if _, err := open.Keep(t.Context(), w.bo.ID); err != nil && !errors.Is(err, ErrClosed) {
				t.Log(err) // it may be closed already
			}
			select {
			case err := <-ended:
				if err != nil {
					t.Error(err)
				}
			case <-time.After(20 * time.Second):
				t.Fatal("it never returns")
			}
			w.changed = nil
			w.open(t, "bo")
		})
	}
}

// Whatever order Pause and Resume come in, State says what holds.
func TestPauseAndResumeAtOnce(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	e := w.open(t, "bo")
	for i := range 20000 {
		var wg sync.WaitGroup
		for range 2 {
			wg.Go(func() { e.Event(InBackground) })
			wg.Go(e.Resume)
		}
		wg.Wait()
		_, err := e.copies.Offers(canceled, e.account)
		if said, is := e.State().Reason == ReasonPaused, errors.Is(err, copies.ErrPaused); said != is {
			t.Fatalf("after %d times: State says paused %v, and it is %v", i, said, is)
		}
	}
}

var canceled = func() context.Context {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	return ctx
}()
