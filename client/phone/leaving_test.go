package phone

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
)

const mine = "columbine" // in what is only on the device

// inSpace runs f with bo's space.
func (w *world) inSpace(t *testing.T, e *Engine, f func(sp *space.Space) error) {
	t.Helper()
	sp, release, err := e.mgr.Acquire(t.Context(), w.bo.ID)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	if err := f(sp); err != nil {
		t.Fatal(err)
	}
}

func (w *world) edit(t *testing.T, e *Engine, line string) {
	t.Helper()
	w.inSpace(t, e, func(sp *space.Space) error {
		p, err := sp.Get(w.page)
		if err == nil {
			_, err = sp.Save(space.Author{}, w.page, p.Rev, p.Meta, p.Body+line+"\n")
		}
		return err
	})
}

// unsentOnAPhone is what may be on the device alone, and whether an export has
// the word of it.
var unsentOnAPhone = map[string]struct {
	do   func(t *testing.T, w *world, e *Engine)
	text bool
}{
	"a page": {func(t *testing.T, w *world, e *Engine) { w.edit(t, e, mine) }, true},
	"a draft": {func(t *testing.T, w *world, e *Engine) {
		if _, err := userstate.PutDraft(t.Context(), e.state.Q(), userstate.Draft{SpaceID: w.bo.ID, PageID: w.page, UserID: userstate.LocalUserID, BaseRev: "x",
			Meta: `{"title":"One"}`, Body: mine, Updated: time.Now()}, "", time.Hour, time.Hour); err != nil {
			t.Fatal(err)
		}
	}, true},
	"a deletion": {func(t *testing.T, w *world, e *Engine) {
		w.inSpace(t, e, func(sp *space.Space) error { return sp.Delete(space.Author{}, w.page) })
	}, false},
	"a change without an answer": {func(t *testing.T, w *world, e *Engine) {
		w.edit(t, e, mine)
		w.inSpace(t, e, func(sp *space.Space) error {
			return sp.Taker().(interface {
				Send(context.Context, string, []string) error
			}).Send(t.Context(), "change-1", []string{"One.md"})
		})
	}, true},
}

func newWriting(t *testing.T) (*world, *Engine) {
	t.Helper()
	w := newWorld(t)
	w.writes = true
	e := w.open(t, "bo")
	w.keep(t, e, w.bo.ID)
	return w, e
}

// There is no way out of an account past what is not sent but the person's word,
// for an account that is open and for one that is not, with a network and without.
func TestSignOutAsks(t *testing.T) {
	t.Parallel()
	for name, c := range unsentOnAPhone {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w, e := newWriting(t)
			w.sent.off.Store(true)
			c.do(t, w, e)
			if err := e.SignOut(t.Context(), copies.NotAsked, ""); !errors.Is(err, copies.ErrUnsent) {
				t.Fatalf("signed out: %v", err)
			}
			if err := e.SignOut(t.Context(), copies.SendFirst, ""); err == nil {
				t.Fatal("signed out, and nothing was sent")
			}
			if err := e.SignOut(t.Context(), copies.ExportFirst, filepath.Join(w.dir, "export")); err == nil {
				t.Fatal("exported to where it is deleted")
			}
			w.inSpace(t, e, func(sp *space.Space) error { return nil }) // it goes on
			if err := e.Close(t.Context()); err != nil {
				t.Fatal(err)
			}
			for _, how := range []copies.Leaving{copies.NotAsked, copies.SendFirst} {
				if err := Forget(t.Context(), w.dir, w.srv.URL, "bo", how, ""); !errors.Is(err, copies.ErrUnsent) {
					t.Fatalf("forgotten with %d: %v", how, err)
				}
			}
			// Two ways that end it, on a copy of the disk.
			other := filepath.Join(t.TempDir(), "other")
			if err := os.CopyFS(other, os.DirFS(w.dir)); err != nil {
				t.Fatal(err)
			}
			to := filepath.Join(t.TempDir(), "export")
			if err := Forget(t.Context(), other, w.srv.URL, "bo", copies.ExportFirst, to); err != nil {
				t.Fatal(err)
			}
			if got := holding(t, to, mine); (len(got) > 0) != c.text {
				t.Errorf("exported: %q", got)
			}
			e = w.open(t, "bo")
			if len(e.State().Spaces) != 1 {
				t.Fatalf("%+v", e.State())
			}
			agree(t, e)
			if err := e.SignOut(t.Context(), copies.DiscardThem, ""); err != nil {
				t.Fatal(err)
			}
			for _, dir := range []string{w.dir, other} {
				if got := holding(t, dir, ""); len(got) != 0 {
					t.Errorf("left: %q", got)
				}
			}
		})
	}
}

// Killed at any step of a sign-out with an export, the text is on the device or
// in the export, and before the mark on both.
func TestSignOutIsKilled(t *testing.T) {
	w, e := newWriting(t)
	w.edit(t, e, mine)
	defer func() { step = func(string) {} }()
	killed := map[string]string{}
	to := filepath.Join(t.TempDir(), "export")
	step = func(name string) {
		dir := filepath.Join(t.TempDir(), "killed")
		copyInUse(t, dir, w.dir)
		killed[name] = dir
		if len(holding(t, to, mine)) != 1 {
			t.Errorf("%s: not in the export", name)
		}
	}
	if err := e.SignOut(t.Context(), copies.ExportFirst, to); err != nil {
		t.Fatal(err)
	}
	step = func(string) {}
	if len(killed) != 5 {
		t.Fatalf("%d steps", len(killed))
	}
	for name, dir := range killed {
		n, err := w.tryOpen(dir, "bo")
		if err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if there := len(n.State().Spaces) == 1; there != (name == "settled") || there != (len(holding(t, dir, mine)) > 0) {
			t.Errorf("%s: %+v", name, n.State())
		}
		if err := n.Close(t.Context()); err != nil {
			t.Error(err)
		}
	}
}

// A sign-out that is refused leaves an engine that goes on, also when the app
// went to the background and came back meanwhile.
func TestARefusedSignOut(t *testing.T) {
	t.Parallel()
	w, e := newWriting(t)
	w.edit(t, e, mine)
	came, gate := make(chan struct{}), make(chan struct{})
	w.srv.Next(copiestest.Heads, copiestest.Fault{Before: func() { close(came); <-gate }})
	ended := make(chan error, 1)
	go func() { ended <- e.SignOut(context.Background(), copies.SendFirst, "") }()
	select {
	case <-came:
	case <-time.After(20 * time.Second):
		t.Fatal("the server is not asked")
	}
	e.Event(InBackground)
	e.Event(InFront)
	close(gate)
	if err := <-ended; err == nil {
		t.Fatal("signed out")
	}
	if e.State().Reason == ReasonPaused {
		t.Error("it is paused for good")
	}
	w.edit(t, e, "more")
}

// What cannot be looked at counts as unsent: only the person's word deletes it.
func TestADamagedAccountIsNotForgotten(t *testing.T) {
	t.Parallel()
	for name, f := range map[string]func(t *testing.T, file string) error{
		"damaged": func(t *testing.T, file string) error {
			return os.WriteFile(file, []byte(strings.Repeat("x", 9000)), 0o600)
		},
		"lost": func(t *testing.T, file string) error { return os.Remove(file) },
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w, e := newWriting(t)
			w.sent.off.Store(true) // or it is sent as the engine closes
			w.edit(t, e, mine)
			if err := e.Close(t.Context()); err != nil {
				t.Fatal(err)
			}
			for _, ext := range []string{"-wal", "-shm"} {
				os.Remove(filepath.Join(e.root, "local.db"+ext))
			}
			if err := f(t, filepath.Join(e.root, "local.db")); err != nil {
				t.Fatal(err)
			}
			if err := Forget(t.Context(), w.dir, w.srv.URL, "bo", copies.NotAsked, ""); !errors.Is(err, copies.ErrUnsent) {
				t.Fatalf("%v", err)
			}
			if len(holding(t, w.dir, mine)) == 0 {
				t.Fatal("the text is gone")
			}
			if name == "lost" {
				// It can be opened, and the person asked: nothing goes that they were not shown.
				if err := Forget(t.Context(), w.dir, w.srv.URL, "bo", copies.DiscardThem, ""); !errors.Is(err, copies.ErrUnsent) {
					t.Fatalf("%v", err)
				}
				if len(holding(t, w.dir, mine)) == 0 {
					t.Fatal("the text is gone")
				}
				e = w.open(t, "bo")
				agree(t, e)
				if err := e.Close(t.Context()); err != nil {
					t.Fatal(err)
				}
			}
			if err := Forget(t.Context(), w.dir, w.srv.URL, "bo", copies.Everything, ""); err != nil {
				t.Fatal(err)
			}
			if got := holding(t, w.dir, ""); len(got) != 0 {
				t.Errorf("left: %q", got)
			}
		})
	}
}

// When a membership ended, what is unsent is there to be exported, and goes when
// the person says so.
func TestAMembershipEndsWithSomethingUnsent(t *testing.T) {
	t.Parallel()
	w, e := newWriting(t)
	w.edit(t, e, mine)
	w.srv.Unshare("bo", w.bo.ID, copies.UnsharedMembership)
	e.SyncNow(t.Context())
	s := until(t, e, "read only", func(s State) bool { return len(s.Spaces) == 1 && s.Spaces[0].State == copies.StateReadOnly })
	if s.Spaces[0].Reason != copies.ReasonUnshared {
		t.Errorf("%+v", s)
	}
	if err := e.Drop(t.Context(), w.bo.ID, false); !errors.Is(err, copies.ErrUnsent) {
		t.Fatal(err)
	}
	if err := e.Export(t.Context(), w.bo.ID, filepath.Join(e.root, "x")); err == nil {
		t.Fatal("exported into the account")
	}
	to := filepath.Join(t.TempDir(), "export")
	if err := e.Export(t.Context(), w.bo.ID, to); err != nil {
		t.Fatal(err)
	}
	if len(holding(t, to, mine)) != 1 {
		t.Error("the text is not in the export")
	}
	agree(t, e)
	if err := e.Drop(t.Context(), w.bo.ID, true); err != nil {
		t.Fatal(err)
	}
}

// A folder that cannot be marked is no account that is signed out: the engine
// goes on, and the next start finds everything.
func TestASignOutThatCannotBegin(t *testing.T) {
	t.Parallel()
	w, e := newWriting(t)
	if err := os.Mkdir(filepath.Join(e.root, markName), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := e.SignOut(t.Context(), copies.NotAsked, ""); err == nil {
		t.Fatal("signed out")
	}
	w.edit(t, e, mine)
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	if e = w.open(t, "bo"); len(e.State().Spaces) != 1 {
		t.Fatalf("%+v", e.State())
	}
}

// A file of a signed-out account that cannot be deleted is in nobody's way: not
// in another person's, and not in that of the same one who signs in again.
func TestFilesThatStayAreInNobodysWay(t *testing.T) {
	w, e := newWriting(t)
	w.edit(t, e, mine)
	defer func() { removeTree = spaces.RemoveAll }()
	removeTree = func(string) error { return errors.New("a file is in use") }
	for range 2 { // what stays of the first time does not stop the second
		agree(t, e)
		if err := e.SignOut(t.Context(), copies.DiscardThem, ""); !errors.Is(err, ErrLeft) {
			t.Fatalf("%v", err)
		}
		if err := w.open(t, "kim").Close(t.Context()); err != nil {
			t.Fatal(err)
		}
		if e = w.open(t, "bo"); len(e.State().Spaces) != 0 {
			t.Fatalf("%+v", e.State())
		}
	}
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	// Whoever asks for the files of this account to go hears that some are left.
	if err := Forget(t.Context(), w.dir, w.srv.URL, "bo", copies.NotAsked, ""); !errors.Is(err, ErrLeft) {
		t.Errorf("%v", err)
	}
	removeTree = spaces.RemoveAll
	if err := Forget(t.Context(), w.dir, w.srv.URL, "kim", copies.NotAsked, ""); err != nil {
		t.Error(err)
	}
	if got := holding(t, w.dir, ""); len(got) != 0 {
		t.Errorf("left: %q", got)
	}
}

// Where not even another name can be given, the account stays signed out, and
// the others open all the same.
func TestAFolderThatCannotBeRenamed(t *testing.T) {
	t.Parallel()
	if runtime.GOOS == "windows" || os.Getuid() == 0 {
		t.Skip("a folder closed to its owner is needed")
	}
	w, e := newWriting(t)
	if err := w.open(t, "kim").Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(w.dir, 0o500); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(w.dir, 0o700)
	if err := e.SignOut(t.Context(), copies.DiscardThem, ""); !errors.Is(err, ErrLeft) {
		t.Fatalf("%v", err)
	}
	if _, err := w.tryOpen(w.dir, "bo"); !errors.Is(err, ErrLeft) {
		t.Fatalf("%v", err)
	}
	if err := Forget(t.Context(), w.dir, w.srv.URL, "bo", copies.DiscardThem, ""); !errors.Is(err, ErrLeft) {
		t.Fatalf("%v", err)
	}
	kim, err := w.tryOpen(w.dir, "kim")
	if err != nil {
		t.Fatal(err)
	}
	if err := kim.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(w.dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if e = w.open(t, "bo"); len(e.State().Spaces) != 0 {
		t.Fatalf("%+v", e.State())
	}
}

// Given up before the mark, a sign-out deletes nothing, whatever was chosen.
func TestASignOutThatIsGivenUp(t *testing.T) {
	w, e := newWriting(t)
	w.sent.off.Store(true)
	w.edit(t, e, mine)
	ctx, cancel := context.WithCancel(t.Context())
	defer func() { step = func(string) {} }()
	step = func(name string) {
		if name == "settled" {
			cancel()
		}
	}
	agree(t, e)
	if err := e.SignOut(ctx, copies.DiscardThem, ""); !errors.Is(err, context.Canceled) {
		t.Fatalf("%v", err)
	}
	w.edit(t, e, "more")
	if len(holding(t, w.dir, mine)) == 0 {
		t.Error("the text is gone")
	}
}

// An account that cannot be opened for want of room says so.
func TestOpenedWithoutRoom(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	e := w.open(t, "bo")
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(e.root, "local.db")
	if err := errors.Join(os.Remove(file), os.Mkdir(file, 0o700)); err != nil { // it opens no more
		t.Fatal(err)
	}
	if _, err := w.tryOpen(w.dir, "bo"); err == nil || errors.Is(err, copies.ErrDiskFull) {
		t.Fatalf("with room: %v", err)
	}
	w.freeDisk = func() (int64, error) { return 4 << 10, nil }
	if _, err := w.tryOpen(w.dir, "bo"); !errors.Is(err, copies.ErrDiskFull) {
		t.Fatalf("%v", err)
	}
}
