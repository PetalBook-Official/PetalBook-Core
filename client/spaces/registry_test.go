package spaces_test

import (
	"context"
	"errors"
	"path/filepath"
	"slices"
	"sort"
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
		t.Fatalf("favorites of the removed space: %v", f)
	}
	if f, _ := userstate.ListFavorites(ctx, st.Q(), "local", "BBBBBBBBBB"); len(f) != 1 {
		t.Fatalf("favorites of the other space: %v", f)
	}
}

func TestRegistryPinsKeepTheirOrderAndAreLimited(t *testing.T) {
	ctx := context.Background()
	r, st := newReg(t)
	var ids []string
	for i := 0; i < spaces.MaxPinned+2; i++ {
		id := string(rune('A'+i)) + "AAAAAAAAA"
		ids = append(ids, id)
		ins(t, r, id, "Space "+id, "", t0.Add(time.Duration(i)*time.Minute))
	}
	// Pinned in an order that is not the list's order.
	order := []string{ids[5], ids[2], ids[9]}
	for _, id := range order {
		if err := r.Pin(ctx, id); err != nil {
			t.Fatal(err)
		}
	}
	pinned := func(rr *spaces.Registry) []string {
		var l []spaces.Entry
		for _, e := range rr.List() {
			if e.PinnedAt != 0 {
				l = append(l, e)
			}
		}
		sort.Slice(l, func(i, j int) bool { return l[i].PinnedAt < l[j].PinnedAt })
		var out []string
		for _, e := range l {
			out = append(out, e.ID)
		}
		return out
	}
	if got := pinned(r); !slices.Equal(got, order) {
		t.Fatalf("pin order %v, want %v", got, order)
	}
	// Pinning a pinned space changes nothing, not even its place.
	if err := r.Pin(ctx, ids[5]); err != nil {
		t.Fatal(err)
	}
	if got := pinned(r); !slices.Equal(got, order) {
		t.Fatalf("pin order after a repeat %v", got)
	}
	// The order is in the file.
	r2, err := spaces.Load(ctx, st)
	if err != nil {
		t.Fatal(err)
	}
	if got := pinned(r2); !slices.Equal(got, order) {
		t.Fatalf("pin order after a reload %v", got)
	}
	// Up to the limit, then ErrPinLimit; a pinned one still pins, an unpin makes room.
	n := 3
	for _, id := range ids {
		if n == spaces.MaxPinned {
			break
		}
		if slices.Contains(order, id) {
			continue
		}
		if err := r.Pin(ctx, id); err != nil {
			t.Fatal(err)
		}
		n++
	}
	extra := ids[len(ids)-1]
	if err := r.Pin(ctx, extra); !errors.Is(err, spaces.ErrPinLimit) {
		t.Fatalf("at the limit: %v", err)
	}
	if err := r.Pin(ctx, ids[5]); err != nil {
		t.Fatalf("a pinned space pins again at the limit: %v", err)
	}
	if err := r.Unpin(ctx, ids[2]); err != nil {
		t.Fatal(err)
	}
	if err := r.Unpin(ctx, ids[2]); err != nil {
		t.Fatalf("unpinning an unpinned space: %v", err)
	}
	if err := r.Pin(ctx, extra); err != nil {
		t.Fatalf("after an unpin: %v", err)
	}
	if err := r.Pin(ctx, "ZZZZZZZZZZ"); !errors.Is(err, spaces.ErrNotFound) {
		t.Fatalf("unknown: %v", err)
	}
}

func TestRegistryVisitsAreNotedOncePerTenMinutesAndWrittenInBatches(t *testing.T) {
	ctx := context.Background()
	r, st := newReg(t)
	a := ins(t, r, "AAAAAAAAAA", "A", "", t0)
	b := ins(t, r, "BBBBBBBBBB", "B", "", t0)
	if !a.VisitedAt.IsZero() {
		t.Fatalf("never visited: %v", a.VisitedAt)
	}
	r.VisitAt(a.ID, t0)
	r.VisitAt(a.ID, t0.Add(9*time.Minute)) // too soon: not noted
	if e, _ := r.Get(a.ID); !e.VisitedAt.Equal(t0) {
		t.Fatalf("a visit within ten minutes is not noted: %v", e.VisitedAt)
	}
	r.VisitAt(a.ID, t0.Add(10*time.Minute))
	if e, _ := r.Get(a.ID); !e.VisitedAt.Equal(t0.Add(10 * time.Minute)) {
		t.Fatalf("a visit after ten minutes is noted: %v", e.VisitedAt)
	}
	r.VisitAt(b.ID, t0.Add(time.Hour))
	r.VisitAt("ZZZZZZZZZZ", t0) // unknown: nothing
	// Nothing is in the file yet: a visit is memory only until it is flushed.
	if r2, _ := spaces.Load(ctx, st); !entryOf(t, r2, a.ID).VisitedAt.IsZero() {
		t.Fatal("a visit was written before the flush")
	}
	if err := r.FlushVisits(ctx); err != nil {
		t.Fatal(err)
	}
	r2, err := spaces.Load(ctx, st)
	if err != nil {
		t.Fatal(err)
	}
	if got := entryOf(t, r2, a.ID).VisitedAt; !got.Equal(t0.Add(10 * time.Minute)) {
		t.Fatalf("after a reload: %v", got)
	}
	if got := entryOf(t, r2, b.ID).VisitedAt; !got.Equal(t0.Add(time.Hour)) {
		t.Fatalf("after a reload: %v", got)
	}
	// A second flush with nothing noted writes nothing and does not fail.
	if err := r.FlushVisits(ctx); err != nil {
		t.Fatal(err)
	}
}

func entryOf(t *testing.T, r *spaces.Registry, id string) spaces.Entry {
	t.Helper()
	e, ok := r.Get(id)
	if !ok {
		t.Fatalf("no space %s", id)
	}
	return e
}

// A copy of a server's space is never the space that holds the person's
// preferences: not as the first space there is, not when the personal one goes.
func TestACopyNeverBecomesThePersonalSpace(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	r, db := newReg(t)
	at := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	c, err := r.Insert(ctx, spaces.Entry{ID: "C", Name: "Shared", Inbox: "Inbox", Account: "acc", Created: at})
	if err != nil {
		t.Fatal(err)
	}
	if _, ok := r.Personal(); ok || c.Personal || !c.IsCopy() {
		t.Fatalf("the copy is the personal space: %+v", c)
	}
	if a := ins(t, r, "A", "Mine", "", at.Add(time.Hour)); !a.Personal {
		t.Error("the first space of the engine's own is not the personal one")
	}
	if promoted, err := r.Delete(ctx, "A"); err != nil || promoted != "" {
		t.Errorf("promoted %q, %v", promoted, err)
	}
	if _, ok := r.Personal(); ok {
		t.Error("the copy became the personal space")
	}
	again, err := spaces.Load(ctx, db)
	if err != nil {
		t.Fatal(err)
	}
	if e, ok := again.Get("C"); !ok || e.Account != "acc" || e.Personal {
		t.Errorf("read again: %+v", e)
	}
}

// What is written with a space's row is written with it or not at all.
func TestInsertAndDeleteWithMoreInTheSameTransaction(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	r, db := newReg(t)
	fail := errors.New("no")
	bad := func(q userstate.Q) error {
		if _, err := q.Exec(ctx, `INSERT INTO meta(key, value) VALUES ('x', 'y')`); err != nil {
			t.Error(err)
		}
		return fail
	}
	count := func() (n int) {
		if err := db.Q().QueryRow(ctx, `SELECT (SELECT COUNT(*) FROM spaces) + (SELECT COUNT(*) FROM meta WHERE key = 'x')`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if _, err := r.InsertWith(ctx, spaces.Entry{ID: "A", Name: "A", Inbox: "I"}, bad); !errors.Is(err, fail) || count() != 0 || r.Len() != 0 {
		t.Fatalf("%v, %d rows, %d spaces", err, count(), r.Len())
	}
	ins(t, r, "A", "A", "", time.Now())
	if _, err := r.DeleteWith(ctx, "A", bad); !errors.Is(err, fail) || count() != 1 || r.Len() != 1 {
		t.Fatalf("%v, %d rows, %d spaces", err, count(), r.Len())
	}
}
