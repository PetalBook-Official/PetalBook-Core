package phone

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// more writes another page.
func (w *world) more(t *testing.T, e *Engine, text string) {
	t.Helper()
	w.inSpace(t, e, func(sp *space.Space) error {
		_, err := sp.Create(space.Author{}, space.CreateInput{Body: text + "\n"})
		return err
	})
}

// has says that nothing was deleted: the text is there, and the space is served.
func (w *world) has(t *testing.T, e *Engine, text string) {
	t.Helper()
	if len(holding(t, w.dir, text)) == 0 {
		t.Fatalf("%q is gone", text)
	}
	w.inSpace(t, e, func(*space.Space) error { return nil })
}

// What is unsent goes only when the person was shown it: as it is now, whatever the
// count says.
func TestOnlyWhatWasShownIsDeleted(t *testing.T) {
	t.Parallel()
	for name, end := range map[string]func(t *testing.T, w *world, e *Engine) error{
		"signed out": func(t *testing.T, _ *world, e *Engine) error { return e.SignOut(t.Context(), copies.DiscardThem, "") },
		"removed":    func(t *testing.T, w *world, e *Engine) error { return e.Drop(t.Context(), w.bo.ID, true) },
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w, e, heal := secondUnseen(t)
			refused := func(when string) {
				t.Helper()
				if err := end(t, w, e); !errors.Is(err, copies.ErrUnsent) {
					t.Fatalf("%s: %v", when, err)
				}
				w.has(t, e, mine)
				w.has(t, e, theirs)
			}
			refused("not asked")
			agree(t, e)
			w.more(t, e, "written since")
			refused("something more")
			w.has(t, e, "written since")
			refused("asked once")
			heal()
			agree(t, e)
			if err := end(t, w, e); err != nil {
				t.Fatal(err)
			}
			if got := holding(t, w.dir, mine); len(got) > 0 {
				t.Errorf("left: %q", got)
			}
		})
	}
}

// With nothing unsent nobody need have been asked.
func TestNothingUnsentNeedsNoAnswer(t *testing.T) {
	t.Parallel()
	w, e := newWriting(t)
	if err := e.Drop(t.Context(), w.bo.ID, true); err != nil {
		t.Fatal(err)
	}
	w, e = newWriting(t)
	if err := e.SignOut(t.Context(), copies.DiscardThem, ""); err != nil {
		t.Fatal(err)
	}
	if got := holding(t, w.dir, ""); len(got) > 0 {
		t.Errorf("left: %q", got)
	}
}

// What cannot be looked at goes when the person was told so, and only as long as
// that is so.
func TestWhatCannotBeLookedAt(t *testing.T) {
	t.Parallel()
	w, e := newWriting(t)
	w.sent.off.Store(true)
	w.edit(t, e, mine)
	exec := func(q string) {
		t.Helper()
		if _, err := e.state.Q().Exec(t.Context(), q); err != nil {
			t.Fatal(err)
		}
	}
	refused := func(when string) {
		t.Helper()
		if err := e.SignOut(t.Context(), copies.DiscardThem, ""); !errors.Is(err, copies.ErrUnsent) {
			t.Fatalf("%s: %v", when, err)
		}
		w.has(t, e, mine)
	}
	agree(t, e)
	exec(`ALTER TABLE drafts RENAME TO away`)
	refused("it could be looked at when it was shown")
	agree(t, e)
	exec(`ALTER TABLE away RENAME TO drafts`)
	refused("it can be looked at now")
	exec(`ALTER TABLE drafts RENAME TO away`)
	agree(t, e)
	if err := e.SignOut(t.Context(), copies.DiscardThem, ""); err != nil {
		t.Fatal(err)
	}
	if got := holding(t, w.dir, ""); len(got) > 0 {
		t.Errorf("left: %q", got)
	}
}

// One space with more in it than was shown keeps all of them.
func TestOneSpaceWithMoreKeepsAll(t *testing.T) {
	t.Parallel()
	w, e := newWriting(t)
	other := w.srv.AddSpace("SPACE00003", "Other", "bo", false)
	commit(t, other, map[string]string{"Other.md": "---\nid: " + page.NewID(time.Now()) + "\ntitle: Other\n---\nmarigold\n"})
	w.keep(t, e, other.ID)
	w.sent.off.Store(true)
	w.edit(t, e, mine)
	agree(t, e)
	sp, release, err := e.mgr.Acquire(t.Context(), other.ID)
	if err == nil {
		_, err = sp.Create(space.Author{}, space.CreateInput{Body: theirs + "\n"})
		release()
	}
	if err != nil {
		t.Fatal(err)
	}
	if err := e.SignOut(t.Context(), copies.DiscardThem, ""); !errors.Is(err, copies.ErrUnsent) {
		t.Fatalf("%v", err)
	}
	if n := len(e.State().Spaces); n != 2 {
		t.Errorf("%d spaces", n)
	}
	w.has(t, e, mine)
	w.has(t, e, theirs)
}

// The app may end in the middle of a sign-out, and go on with it in the next run
// without asking: only while all is as it was shown.
func TestASignOutGoesOnInTheNextRun(t *testing.T) {
	t.Parallel()
	for name, more := range map[string]bool{"the same": false, "something more": true} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w, e := newWriting(t)
			w.sent.off.Store(true)
			w.edit(t, e, mine)
			agree(t, e)
			if err := e.Close(t.Context()); err != nil {
				t.Fatal(err)
			}
			if more {
				e = w.open(t, "bo")
				w.more(t, e, theirs)
				if err := e.Close(t.Context()); err != nil {
					t.Fatal(err)
				}
			}
			err := Forget(t.Context(), w.dir, w.srv.URL, "bo", copies.DiscardThem, "")
			if !more {
				if got := holding(t, w.dir, ""); err != nil || len(got) > 0 {
					t.Fatalf("%v, left: %q", err, got)
				}
				return
			}
			if !errors.Is(err, copies.ErrUnsent) {
				t.Fatalf("%v", err)
			}
			w.has(t, w.open(t, "bo"), theirs)
		})
	}
}

// A space that does not open is shown by what is on the disk, which is what is compared:
// or no answer would ever do.
func TestASpaceThatDoesNotOpenIsShown(t *testing.T) {
	t.Parallel()
	if runtime.GOOS == "windows" || os.Getuid() == 0 {
		t.Skip("the folder can be written")
	}
	w, e := newWriting(t)
	w.sent.off.Store(true)
	w.edit(t, e, mine)
	if err := e.mgr.Retire(t.Context(), w.bo.ID); err != nil {
		t.Fatal(err)
	}
	e.mgr.Restore(w.bo.ID)
	state := filepath.Join(e.root, "state", w.bo.ID)
	if err := os.Chmod(state, 0o500); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(state, 0o700)
	if _, release, err := e.mgr.AcquireQuiet(t.Context(), w.bo.ID); err == nil {
		release()
		t.Skip("it opens")
	}
	var got copies.Unsent
	if code := ask(t, e.Handle, "GET", "/api/copies/"+w.bo.ID+"/unsent", nil, &got); code != 200 || len(got.Items) != 1 || got.Seen == "" {
		t.Fatalf("%d %+v", code, got)
	}
	if err := e.SignOut(t.Context(), copies.DiscardThem, ""); !errors.Is(err, copies.ErrUnsent) {
		t.Fatalf("not asked: %v", err)
	}
	agree(t, e)
	if err := e.SignOut(t.Context(), copies.DiscardThem, ""); err != nil && !errors.Is(err, ErrLeft) {
		t.Fatal(err)
	}
}

// That something cannot be looked at is no answer any more once it could be.
func TestUnknownEndsWithAList(t *testing.T) {
	t.Parallel()
	w, e := newWriting(t)
	w.sent.off.Store(true)
	w.edit(t, e, mine)
	of := "/api/copies/" + w.bo.ID + "/unsent"
	if code := ask(t, e.Handle, "POST", of+"/seen", `{"unknown": true}`, nil); code != 200 {
		t.Fatal(code)
	}
	if code := ask(t, e.Handle, "GET", of, nil, nil); code != 200 {
		t.Fatal(code)
	}
	if _, err := e.state.Q().Exec(t.Context(), `ALTER TABLE drafts RENAME TO away`); err != nil {
		t.Fatal(err)
	}
	if err := e.SignOut(t.Context(), copies.DiscardThem, ""); !errors.Is(err, copies.ErrUnsent) {
		t.Fatalf("%v", err)
	}
}

// The page is told why all of a space goes. One that the server does not have is asked
// about without a change in it; one that is not shared any more is not.
func TestWhyAllOfASpaceGoes(t *testing.T) {
	t.Parallel()
	for reason, c := range map[string]struct {
		lose func(w *world)
		asks bool
	}{
		copies.ReasonGone:     {func(w *world) { w.srv.Delete(w.bo.ID, true) }, true},
		copies.ReasonUnshared: {func(w *world) { w.srv.Unshare("bo", w.bo.ID, copies.ReasonUnshared) }, false},
	} {
		t.Run(reason, func(t *testing.T) {
			t.Parallel()
			w, e := newWriting(t)
			list := func() (u copies.Unsent) {
				if code := ask(t, e.Handle, "GET", "/api/copies/"+w.bo.ID+"/unsent", nil, &u); code != 200 {
					t.Fatal(code)
				}
				return u
			}
			if u := list(); u.Gone != "" || u.Seen != "" {
				t.Fatalf("a space that is there: %+v", u)
			}
			c.lose(w)
			e.SyncNow(t.Context())
			until(t, e, reason, func(s State) bool { return s.Spaces[0].Reason == reason })
			if u := list(); u.Gone != reason || (u.Seen != "") != c.asks {
				t.Fatalf("%+v", u)
			}
			if err := e.SignOut(t.Context(), copies.DiscardThem, ""); errors.Is(err, copies.ErrUnsent) != c.asks {
				t.Fatalf("%v", err)
			}
		})
	}
}
