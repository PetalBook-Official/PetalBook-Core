package index

import (
	"fmt"
	"reflect"
	"testing"
)

func manualFixture(t *testing.T) (*Index, []string) {
	t.Helper()
	x := openIndex(t)
	m := newMem()
	var ids []string // the pages of folder a, by created
	for i := 1; i <= 25; i++ {
		id := fmt.Sprintf("%010d", i)
		ids = append(ids, id)
		m.put(fmt.Sprintf("a/p%d.md", i), pageFile(id, fmt.Sprintf("P%d", i), "", []string{"t"}, fmt.Sprintf("2026-01-%02d", i), ""))
	}
	for i := 26; i <= 30; i++ {
		m.put(fmt.Sprintf("b/p%d.md", i), pageFile(fmt.Sprintf("%010d", i), fmt.Sprintf("P%d", i), "", []string{"t"}, fmt.Sprintf("2026-01-%02d", i), ""))
	}
	syncAll(t, x, m, false)
	return x, ids
}

func walkManual(t *testing.T, x *Index, q Query) []string {
	t.Helper()
	var got []string
	for rounds := 0; ; rounds++ {
		r, err := x.List(q)
		if err != nil {
			t.Fatal(err)
		}
		if len(r.Items) > q.Limit {
			t.Fatalf("%d rows for a limit of %d", len(r.Items), q.Limit)
		}
		for _, it := range r.Items {
			got = append(got, it.ID)
		}
		if r.Next == "" {
			return got
		}
		if len(r.Items) == 0 || rounds > 100 {
			t.Fatal("a page with a next and no rows, or no end")
		}
		q.Cursor = r.Next
	}
}

func TestManualOrderListsTheOrderFirstThenTheRestByCreated(t *testing.T) {
	t.Parallel()
	x, ids := manualFixture(t)
	folder := "a"
	// Out of order, a page of another folder, an id that is no page, and a
	// page twice.
	order := []string{ids[9], ids[2], "0000000030", "nonexistent", ids[20], ids[2], ids[0]}
	want := []string{ids[9], ids[2], ids[20], ids[0]}
	in := map[string]bool{}
	for _, id := range want {
		in[id] = true
	}
	for _, id := range ids {
		if !in[id] {
			want = append(want, id)
		}
	}
	for _, limit := range []int{1, 2, 3, 4, 5, 7, 25, 200} {
		got := walkManual(t, x, Query{Folder: &folder, Sort: "manual", Order: order, Limit: limit})
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("limit %d:\n got %v\nwant %v", limit, got, want)
		}
	}
	// With a tag and a filter the same way: the order holds for the pages that match.
	got := walkManual(t, x, Query{Tags: []string{"t"}, Sort: "manual", Order: []string{"0000000030", ids[3]}, Limit: 4})
	if len(got) != 30 || got[0] != "0000000030" || got[1] != ids[3] || got[2] != ids[0] {
		t.Fatalf("%v", got)
	}
	// No order: by created.
	got = walkManual(t, x, Query{Folder: &folder, Sort: "manual", Limit: 6})
	if !reflect.DeepEqual(got, ids) {
		t.Fatalf("%v", got)
	}
}

func TestManualOrderCapAndCursors(t *testing.T) {
	t.Parallel()
	x, _ := manualFixture(t)
	big := make([]string, MaxOrder+1)
	for i := range big {
		big[i] = fmt.Sprintf("%010d", 1000+i)
	}
	if _, err := x.List(Query{Sort: "manual", Order: big}); err == nil {
		t.Fatal("more than the most ids was taken")
	}
	// Exactly the most is fine.
	if _, err := x.List(Query{Sort: "manual", Order: big[:MaxOrder]}); err != nil {
		t.Fatal(err)
	}
	// A cursor of another sort is refused, and so is a manual one for another sort.
	r, err := x.List(Query{Sort: "manual", Limit: 2})
	if err != nil || r.Next == "" {
		t.Fatal(r, err)
	}
	if _, err := x.List(Query{Sort: "created", Limit: 2, Cursor: r.Next}); err == nil {
		t.Fatal("a manual cursor was taken for created")
	}
	if _, err := x.List(Query{Sort: "-manual"}); err == nil {
		t.Fatal("-manual was taken")
	}
}
