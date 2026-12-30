package phone

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localstate"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/convert"
)

// withANewerItem is an account that opens, with one change in it that a later version of
// the app wrote, and that the person was shown.
func withANewerItem(t *testing.T) (*world, *Engine) {
	t.Helper()
	w, _ := closedWith(t)
	files, err := filepath.Glob(filepath.Join(w.dir, "*", "unsent", w.bo.ID, w.page+".unsent"))
	if err != nil || len(files) != 1 {
		t.Fatalf("%q, %v", files, err)
	}
	data, err := os.ReadFile(files[0])
	if err != nil {
		t.Fatal(err)
	}
	magic, rest, _ := strings.Cut(string(data), " 1 ")
	if err := os.WriteFile(files[0], []byte(magic+" 99 "+rest), 0o600); err != nil {
		t.Fatal(err)
	}
	e := w.open(t, "bo")
	agree(t, e)
	return w, e
}

// It is named for what it is, and not as something damaged.
func TestAChangeOfANewerVersionIsListedAsOne(t *testing.T) {
	t.Parallel()
	w, e := withANewerItem(t)
	got, err := e.copies.Unsent(t.Context(), w.bo.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(got.Items) != 1 || got.Items[0].Kind != copies.ItemNewer || got.Items[0].Page != w.page {
		t.Fatalf("%+v", got.Items)
	}
}

// No sign-out deletes it, whatever the person chose and was shown.
func TestNoSignOutDeletesAChangeOfANewerVersion(t *testing.T) {
	t.Parallel()
	w, e := withANewerItem(t)
	w.more(t, e, theirs)
	agree(t, e)
	hows := []copies.Leaving{copies.NotAsked, copies.SendFirst, copies.ExportFirst, copies.DiscardThem, copies.Everything}
	refused := func(when string, err error) {
		t.Helper()
		if !errors.Is(err, convert.ErrNewer) || errors.Is(err, copies.ErrUnsent) {
			t.Errorf("%s: %v", when, err)
		}
		w.all(t, when)
	}
	for _, how := range hows {
		out := filepath.Join(t.TempDir(), "out")
		refused(fmt.Sprint("open, ", how), e.SignOut(t.Context(), how, out))
		w.has(t, e, theirs)
		if _, err := os.Stat(out); err == nil {
			t.Errorf("%d: something was exported", how)
		}
	}
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	for _, how := range hows {
		refused(fmt.Sprint("not open, ", how), forget(t.Context(), Options{Dir: w.dir, Origin: w.srv.URL, Person: "bo", Host: nobody{}, CacheLimit: DefaultCacheLimit,
			Logger: slog.New(slog.DiscardHandler)}, how, filepath.Join(t.TempDir(), "out")))
	}
}

// It is said before anything else is done or asked: no draft is written to its page, and
// an answer about something else is not forgotten.
func TestAChangeOfANewerVersionIsSaidFirst(t *testing.T) {
	t.Parallel()
	w, e := withANewerItem(t)
	var other string
	w.inSpace(t, e, func(sp *space.Space) error {
		p, err := sp.Create(space.Author{}, space.CreateInput{Body: "as it was\n"})
		other = p.ID
		return err
	})
	if _, err := userstate.PutDraft(t.Context(), e.state.Q(), userstate.Draft{SpaceID: w.bo.ID, PageID: other, UserID: userstate.LocalUserID, BaseRev: "x",
		Meta: `{}`, Body: theirs, Updated: time.Now()}, "", time.Hour, time.Hour); err != nil {
		t.Fatal(err)
	}
	rest := filepath.Join(e.root, "kept", "NOSUCHSPACE", "a.md")
	if err := errors.Join(os.MkdirAll(filepath.Dir(rest), 0o755), os.WriteFile(rest, []byte("x"), 0o600)); err != nil {
		t.Fatal(err)
	}
	for _, how := range []copies.Leaving{copies.NotAsked, copies.SendFirst, copies.DiscardThem, copies.Everything} {
		if err := e.SignOut(t.Context(), how, ""); !errors.Is(err, convert.ErrNewer) || errors.Is(err, copies.ErrUnsent) {
			t.Errorf("%d: %v", how, err)
		}
	}
	w.inSpace(t, e, func(sp *space.Space) error {
		p, err := sp.Get(other)
		if err == nil && strings.Contains(p.Body, theirs) {
			t.Error("the draft was written to its page")
		}
		return err
	})
}

// Nor of an account that cannot be opened now, and is only looked at.
func TestAChangeOfANewerVersionIsSeenWithoutOpening(t *testing.T) {
	t.Parallel()
	w, e := withANewerItem(t)
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	full := fullDisk(t)
	for _, how := range []copies.Leaving{copies.DiscardThem, copies.Everything} {
		o := Options{Dir: w.dir, Origin: w.srv.URL, Person: "bo", Host: nobody{}, Logger: slog.New(slog.DiscardHandler)}
		o.openState = func(context.Context, string) (*localstate.State, error) { return nil, full }
		if err := forget(t.Context(), o, how, ""); !errors.Is(err, convert.ErrNewer) || errors.Is(err, copies.ErrUnsent) {
			t.Errorf("%d: %v", how, err)
		}
		w.all(t, fmt.Sprint(how))
	}
}

// The last look, after which it would go, sees it too: an earlier one may have failed.
func TestTheLastLookSeesAChangeOfANewerVersion(t *testing.T) {
	t.Parallel()
	_, e := withANewerItem(t)
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	state, err := localstate.Look(t.Context(), filepath.Join(e.root, "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer state.Close()
	all, err := copies.Look(t.Context(), copies.Options{DB: state, Layout: spaces.Layout{Dir: e.root}, Beside: besides(e.root), Stores: storesOf(e.opt, e.root),
		Logger: slog.New(slog.DiscardHandler)})
	if err != nil {
		t.Fatal(err)
	}
	if err := all.MayGo(t.Context()); !errors.Is(err, convert.ErrNewer) {
		t.Fatalf("%v", err)
	}
}

// Who removes that space by itself, and was told, has it deleted.
func TestASpaceWithAChangeOfANewerVersionCanBeRemoved(t *testing.T) {
	t.Parallel()
	w, e := withANewerItem(t)
	if err := e.Drop(t.Context(), w.bo.ID, false); !errors.Is(err, copies.ErrUnsent) {
		t.Fatalf("not asked: %v", err)
	}
	w.all(t, "not asked")
	agree(t, e)
	if err := e.Drop(t.Context(), w.bo.ID, true); err != nil {
		t.Fatal(err)
	}
	if got := holding(t, w.dir, mine); len(got) > 0 {
		t.Errorf("left: %q", got)
	}
	if err := e.SignOut(t.Context(), copies.NotAsked, ""); err != nil {
		t.Errorf("signed out after it: %v", err)
	}
}
