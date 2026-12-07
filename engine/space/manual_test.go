package space

import (
	"errors"
	"fmt"
	"reflect"
	"strings"
	"testing"

	"petalbook.app/core/engine/index"
)

func manualIDs(t *testing.T, s *Space, q index.Query) []string {
	t.Helper()
	var out []string
	for rounds := 0; rounds < 100; rounds++ {
		r, err := s.List(q)
		if err != nil {
			t.Fatal(err)
		}
		for _, it := range r.Items {
			out = append(out, it.ID)
		}
		if r.Next == "" {
			return out
		}
		q.Cursor = r.Next
	}
	t.Fatal("does not end")
	return nil
}

func manualSpace(t *testing.T, n int) (*Space, []string) {
	t.Helper()
	s := open(t)
	var ids []string
	for i := 0; i < n; i++ {
		p := mustCreate(t, s, "文案", meta("title", fmt.Sprintf("P%02d", i), "created", fmt.Sprintf("2026-02-%02d", i+1)), "x\n")
		ids = append(ids, p.ID)
	}
	return s, ids
}

func isInvalidErr(err error) bool {
	var inv *InvalidError
	return errors.As(err, &inv) || errors.Is(err, index.ErrInvalidQuery)
}

func TestAViewKeepsAManualOrderAndTheListingFollowsIt(t *testing.T) {
	t.Parallel()
	s, ids := manualSpace(t, 12)
	order := []string{ids[7], ids[1], ids[11], ids[0]}
	l := mustPutViews(t, s, folderScope("文案"), View{Name: "手动", Layout: "list", Sort: "manual", Order: order})
	if !reflect.DeepEqual(l.Views[0].Order, order) || l.Views[0].Sort != "manual" {
		t.Fatalf("%+v", l.Views[0])
	}
	back, _ := s.Views(folderScope("文案"))
	if !reflect.DeepEqual(back.Views[0].Order, order) {
		t.Fatalf("not read back: %+v", back.Views[0])
	}
	if !strings.Contains(spaceYML(s.Root()), "order:") {
		t.Fatal(spaceYML(s.Root()))
	}
	id := l.Views[0].ID
	f := "文案"
	want := append([]string{}, order...)
	for _, x := range ids {
		if x != ids[7] && x != ids[1] && x != ids[11] && x != ids[0] {
			want = append(want, x)
		}
	}
	for _, limit := range []int{1, 3, 4, 5, 50} {
		got := manualIDs(t, s, index.Query{Folder: &f, Sort: "manual", View: id, Limit: limit})
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("limit %d:\n got %v\nwant %v", limit, got, want)
		}
	}
	// A page deleted, and one moved out of the folder, are skipped; the order
	// itself is left alone.
	if err := s.Delete(Author{}, ids[1]); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Move(Author{}, ids[11], "Elsewhere"); err != nil {
		t.Fatal(err)
	}
	got := manualIDs(t, s, index.Query{Folder: &f, Sort: "manual", View: id, Limit: 3})
	if got[0] != ids[7] || got[1] != ids[0] || len(got) != 10 {
		t.Fatalf("%v", got)
	}
	after, _ := s.Views(folderScope("文案"))
	if !reflect.DeepEqual(after.Views[0].Order, order) || after.Rev != back.Rev {
		t.Fatalf("the order changed: %+v", after.Views[0])
	}
	// Moved back, the page is where the order puts it.
	if _, err := s.Move(Author{}, ids[11], "文案"); err != nil {
		t.Fatal(err)
	}
	if got := manualIDs(t, s, index.Query{Folder: &f, Sort: "manual", View: id, Limit: 3}); got[0] != ids[7] || got[1] != ids[11] {
		t.Fatalf("%v", got)
	}
}

func TestAManualOrderOfATagsView(t *testing.T) {
	t.Parallel()
	s := open(t)
	var ids []string
	for i := 0; i < 4; i++ {
		ids = append(ids, mustCreate(t, s, "", meta("title", fmt.Sprintf("T%d", i), "tags", []any{"red"}, "created", fmt.Sprintf("2026-03-0%d", i+1)), "x\n").ID)
	}
	l := mustPutViews(t, s, tagScope("red"), View{Name: "m", Layout: "cards", Sort: "manual", Order: []string{ids[3], ids[2]}})
	got := manualIDs(t, s, index.Query{Tags: []string{"red"}, Sort: "manual", View: l.Views[0].ID, Limit: 10})
	if !reflect.DeepEqual(got, []string{ids[3], ids[2], ids[0], ids[1]}) {
		t.Fatalf("%v", got)
	}
}

func TestManualOrderValidation(t *testing.T) {
	t.Parallel()
	s, ids := manualSpace(t, 3)
	f := "文案"
	bad := map[string][]string{
		"a repeated id":  {ids[0], ids[0]},
		"not a page id":  {"has space"},
		"an empty id":    {""},
		"too many ids":   nil,
		"a long junk id": {strings.Repeat("a", 40)},
	}
	many := make([]string, index.MaxOrder+1)
	for i := range many {
		many[i] = fmt.Sprintf("%010d", i)
	}
	bad["too many ids"] = many
	for what, order := range bad {
		if _, err := putViews(s, folderScope(f), View{Name: "m", Layout: "list", Sort: "manual", Order: order}); !isInvalidErr(err) {
			t.Fatalf("%s: %v", what, err)
		}
	}
	// The most is fine, and does not count toward the size of a view.
	if _, err := putViews(s, folderScope(f), View{Name: "m", Layout: "list", Sort: "manual", Order: many[:index.MaxOrder]}); err != nil {
		t.Fatal(err)
	}
	// "-manual" is not a sort.
	if _, err := putViews(s, folderScope(f), View{Name: "m", Layout: "list", Sort: "-manual"}); !isInvalidErr(err) {
		t.Fatal(err)
	}
	l, _ := s.Views(folderScope(f))
	id := l.Views[0].ID
	other := "x"
	for name, q := range map[string]index.Query{
		"manual with no view":      {Folder: &f, Sort: "manual"},
		"a view without manual":    {Folder: &f, Sort: "created", View: id},
		"a view that is not there": {Folder: &f, Sort: "manual", View: "nope"},
		"no folder and no tag":     {Sort: "manual", View: id},
		"a folder and a tag":       {Folder: &f, Tags: []string{"a"}, Sort: "manual", View: id},
		"two tags":                 {Tags: []string{"a", "b"}, Sort: "manual", View: id},
		"another folder":           {Folder: &other, Sort: "manual", View: id},
	} {
		if _, err := s.List(q); !isInvalidErr(err) {
			t.Fatalf("%s: %v", name, err)
		}
	}
}
