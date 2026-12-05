package spaces_test

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
	"time"

	"petalbook.app/core/client/localstate"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/userstate"
)

func openDB(t *testing.T) *localstate.State {
	t.Helper()
	st, err := localstate.Open(context.Background(), filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return st
}

func newReg(t *testing.T) (*spaces.Registry, *localstate.State) {
	t.Helper()
	st := openDB(t)
	r, err := spaces.Load(context.Background(), st)
	if err != nil {
		t.Fatal(err)
	}
	return r, st
}

func ins(t *testing.T, r *spaces.Registry, id, name, path string, at time.Time) spaces.Entry {
	t.Helper()
	e, err := r.Insert(context.Background(), spaces.Entry{ID: id, Name: name, Inbox: "Inbox", Path: path, Created: at})
	if err != nil {
		t.Fatal(err)
	}
	return e
}

var t0 = time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)

func TestRegistryInsertListGetAndReload(t *testing.T) {
	ctx := context.Background()
	r, st := newReg(t)
	a := ins(t, r, "AAAAAAAAAA", "Zeta", "", t0)
	b := ins(t, r, "BBBBBBBBBB", "alpha", "/data/b", t0.Add(time.Hour))
	if !a.Personal || b.Personal {
		t.Fatalf("the first space is the personal one: %+v %+v", a, b)
	}
	if a.Sync != spaces.SyncLocal || a.Remote != "{}" {
		t.Fatalf("defaults: %+v", a)
	}
	l := r.List()
	if len(l) != 2 || l[0].ID != a.ID || l[1].ID != b.ID {
		t.Fatalf("the personal space comes first, then by name: %+v", l)
	}
	if got, ok := r.Get(b.ID); !ok || got.Path != "/data/b" {
		t.Fatalf("Get: %+v %v", got, ok)
	}
	if _, ok := r.Get("nope"); ok {
		t.Fatal("a space that is not there is found")
	}
	if err := r.UpdateNameInbox(ctx, b.ID, "Beta", "Quick"); err != nil {
		t.Fatal(err)
	}
	if err := r.SetSync(ctx, b.ID, spaces.SyncOffline); err != nil {
		t.Fatal(err)
	}
	if err := r.UpdateNameInbox(ctx, "nope", "x", "y"); !errors.Is(err, spaces.ErrNotFound) {
		t.Fatalf("update of a missing space: %v", err)
	}
	// A fresh load sees what was written through.
	r2, err := spaces.Load(ctx, st)
	if err != nil {
		t.Fatal(err)
	}
	got, _ := r2.Get(b.ID)
	if got.Name != "Beta" || got.Inbox != "Quick" || got.Sync != spaces.SyncOffline || !got.Created.Equal(b.Created) || got.Personal {
		t.Fatalf("reloaded: %+v", got)
	}
	if p, ok := r2.Personal(); !ok || p.ID != a.ID {
		t.Fatalf("personal after reload: %+v %v", p, ok)
	}
}

func TestRegistryRefusesADuplicateIDOrPath(t *testing.T) {
	ctx := context.Background()
	r, _ := newReg(t)
	ins(t, r, "AAAAAAAAAA", "One", "/x", t0)
	if _, err := r.Insert(ctx, spaces.Entry{ID: "AAAAAAAAAA", Name: "n", Inbox: "Inbox"}); !errors.Is(err, spaces.ErrExists) {
		t.Fatalf("same id: %v", err)
	}
	if _, err := r.Insert(ctx, spaces.Entry{ID: "BBBBBBBBBB", Name: "n", Inbox: "Inbox", Path: "/x"}); !errors.Is(err, spaces.ErrPathTaken) {
		t.Fatalf("same path: %v", err)
	}
	// Spaces the engine made have no path of their own and never clash.
	ins(t, r, "CCCCCCCCCC", "Two", "", t0)
	ins(t, r, "DDDDDDDDDD", "Three", "", t0)
	if r.Len() != 3 {
		t.Fatalf("Len = %d", r.Len())
	}
	if _, err := r.Insert(ctx, spaces.Entry{ID: "EEEEEEEEEE", Inbox: "Inbox"}); err == nil {
		t.Fatal("a space without a name is accepted")
	}
}

func TestRegistryPromotesTheOldestWhenThePersonalSpaceGoes(t *testing.T) {
	ctx := context.Background()
	r, _ := newReg(t)
	ins(t, r, "AAAAAAAAAA", "First", "", t0)
	ins(t, r, "CCCCCCCCCC", "Newest", "", t0.Add(2*time.Hour))
	ins(t, r, "BBBBBBBBBB", "Older", "", t0.Add(time.Hour))
	if p, err := r.Delete(ctx, "BBBBBBBBBB"); err != nil || p != "" {
		t.Fatalf("deleting a plain space promotes nothing: %q %v", p, err)
	}
	ins(t, r, "BBBBBBBBBB", "Older", "", t0.Add(time.Hour))
	p, err := r.Delete(ctx, "AAAAAAAAAA")
	if err != nil || p != "BBBBBBBBBB" {
		t.Fatalf("promoted %q %v", p, err)
	}
	if e, ok := r.Personal(); !ok || e.ID != "BBBBBBBBBB" {
		t.Fatalf("personal: %+v %v", e, ok)
	}
	if l := r.List(); len(l) != 2 || l[0].ID != "BBBBBBBBBB" {
		t.Fatalf("list: %+v", l)
	}
	if _, err := r.Delete(ctx, "AAAAAAAAAA"); !errors.Is(err, spaces.ErrNotFound) {
		t.Fatalf("second delete: %v", err)
	}
	// The last one: no personal space, and none is invented.
	r.Delete(ctx, "BBBBBBBBBB")
	r.Delete(ctx, "CCCCCCCCCC")
	if _, ok := r.Personal(); ok || r.Len() != 0 {
		t.Fatal("an empty registry has no personal space")
	}
}

func TestDeletingASpaceForgetsItsRowsInTheSameStep(t *testing.T) {
	ctx := context.Background()
	r, st := newReg(t)
	ins(t, r, "AAAAAAAAAA", "One", "", t0)
	ins(t, r, "BBBBBBBBBB", "Two", "", t0)
	for _, id := range []string{"AAAAAAAAAA", "BBBBBBBBBB"} {
		if _, err := userstate.AddFavorite(ctx, st.Q(), "local", id, userstate.Favorite{Kind: "page", Target: "p1"}, t0); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := r.Delete(ctx, "AAAAAAAAAA"); err != nil {
		t.Fatal(err)
	}
	if f, _ := userstate.ListFavorites(ctx, st.Q(), "local", "AAAAAAAAAA"); len(f) != 0 {
		t.Fatalf("favourites of the removed space: %v", f)
	}
	if f, _ := userstate.ListFavorites(ctx, st.Q(), "local", "BBBBBBBBBB"); len(f) != 1 {
		t.Fatalf("favourites of the other space: %v", f)
	}
}
