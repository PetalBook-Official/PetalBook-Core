package copies_test

import (
	"errors"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
)

// With the switch on a phone's copy can be written in, and what is not sent is
// told page by page. The number that is shown is the number of these, each page
// once, with drafts and deletions; a taking in changes none of it, nor a start.
// Once it may be sent, only the drafts are left.
func TestWhatAPhoneHasNotSent(t *testing.T) {
	t.Parallel()
	k := newKept(t, 5, 100)
	k.d.writes = true
	k.d.restart()
	k.keep(t)
	if err := k.d.svc.MayWrite(k.id); err != nil {
		t.Fatal(err)
	}
	if k.id != k.sp.ID {
		t.Fatalf("the copy of %s is %s", k.sp.ID, k.id)
	}
	is := func(want ...copies.Item) {
		t.Helper()
		got, err := k.d.svc.Unsent(t.Context(), k.id)
		if err != nil || len(got.Conflicts) != 0 || got.Conflicts == nil || len(got.Items) != len(want) || len(want) > 0 && !reflect.DeepEqual(got.Items, want) {
			t.Fatalf("%+v %v, not %+v", got, err, want)
		}
		if err := k.d.svc.SyncNow(t.Context(), k.id); err != nil {
			t.Fatal(err)
		}
		if s := k.d.status(k.id); s.Unsent != len(want) {
			t.Fatalf("%d are shown, not %d", s.Unsent, len(want))
		}
		if why, err := k.d.svc.WouldLose(t.Context(), k.id); err != nil || (why == "") != (len(want) == 0) {
			t.Fatalf("%q %v", why, err)
		}
	}
	draft := func(page string) {
		t.Helper()
		if _, err := userstate.PutDraft(t.Context(), k.d.state.Q(), userstate.Draft{SpaceID: k.id, PageID: page, UserID: userstate.LocalUserID, BaseRev: "x",
			Meta: `{"title":"Page"}`, Body: "a draft", Updated: time.Now()}, "", time.Hour, time.Hour); err != nil {
			t.Fatal(err)
		}
	}
	is()
	draft(k.pages[4])
	is(copies.Item{Page: k.pages[4], Kind: copies.ItemDraft})
	var made string
	k.d.in(k.id, func(sp *space.Space) {
		made = create(t, sp, "Made here", "here\n")
		edit(t, sp, k.pages[0], add("more\n"))
		edit(t, sp, k.pages[1], add("more\n"))
		if _, err := sp.Move(space.Author{}, k.pages[1], "Else"); err != nil {
			t.Fatal(err)
		}
		if err := sp.Delete(space.Author{}, k.pages[2]); err != nil {
			t.Fatal(err)
		}
	})
	draft(k.pages[0])                      // which is unsent already
	k.srv.Grant("bo", k.sp.ID, "readonly") // so that nothing goes
	want := []copies.Item{
		{Page: k.pages[1], Path: "Else/Page 0001.md", From: "Page 0001.md", Kind: copies.ItemMoved},
		{Page: made, Path: "Made here.md", Kind: copies.ItemNew},
		{Page: k.pages[0], Path: "Page 0000.md", Kind: copies.ItemChanged},
		{Page: k.pages[2], Path: "Page 0002.md", Kind: copies.ItemDeleted},
		{Page: k.pages[4], Kind: copies.ItemDraft},
	}
	is(want...)
	k.d.restart()
	is(want...)
	k.srv.Grant("bo", k.sp.ID, "ok")
	k.d.sync(k.id)
	left := []copies.Item{{Page: k.pages[0], Kind: copies.ItemDraft}, {Page: k.pages[4], Kind: copies.ItemDraft}}
	slices.SortFunc(left, func(a, b copies.Item) int { return strings.Compare(a.Page, b.Page) })
	is(left...)
	if _, err := k.d.svc.Unsent(t.Context(), "0000000000"); !errors.Is(err, copies.ErrNoCopy) {
		t.Fatal(err)
	}
	if _, err := k.d.svc.WouldLose(t.Context(), "0000000000"); !errors.Is(err, copies.ErrNoCopy) {
		t.Fatal(err)
	}
}

// An id of the server that cannot be a folder here makes no copy.
func TestAnIDThatCannotBeOneHere(t *testing.T) {
	t.Parallel()
	k := newKept(t, 1, 100)
	k.srv.AddSpace("..", "Odd", "bo", false)
	if id, err := k.d.svc.Keep(t.Context(), k.d.connect(k.srv, k.tok), ".."); err == nil {
		t.Fatalf("kept as %q", id)
	}
	if l := k.d.svc.List(); len(l) != 0 {
		t.Fatalf("%+v", l)
	}
}
