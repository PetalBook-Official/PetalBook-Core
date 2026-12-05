package drafts

import (
	"strings"
	"testing"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// A draft is labelled as its file would be (page.Label), from its title or
// the first line of its body, and only the start of the body is read.
func TestLabelsOfTheUsersDrafts(t *testing.T) {
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		titled, lined, long, theirs := f.page("a", "x\n"), f.page("b", "x\n"), f.page("c", "x\n"), f.page("d", "x\n")
		put := func(user string, p *space.Page, meta page.Meta, body string) {
			t.Helper()
			if _, err := f.svc.Put(ctx, f.sp, userstate.LocalSpaceID, user, p.ID, "", p.Rev, meta, body); err != nil {
				t.Fatal(err)
			}
		}
		none, err := f.svc.Labels(ctx, userstate.LocalSpaceID, userstate.LocalUserID)
		if err != nil || none != nil {
			t.Fatalf("no drafts: %v %v", none, err)
		}
		put(userstate.LocalUserID, titled, page.Meta{{Key: "title", Value: "  新的  "}}, "body\n")
		put(userstate.LocalUserID, lined, nil, "\n```\n  in   code\n```\n")
		// Far past what is read: the label comes from the lines that are whole.
		put(userstate.LocalUserID, long, nil, strings.Repeat("\n", 10)+"## 第一行\n"+strings.Repeat("字", 3*labelRunes)+"\n")
		put("U2", theirs, page.Meta{{Key: "title", Value: "Theirs"}}, "")
		got, err := f.svc.Labels(ctx, userstate.LocalSpaceID, userstate.LocalUserID)
		if err != nil {
			t.Fatal(err)
		}
		want := map[string]Label{
			titled.ID: {Title: "新的", Label: "新的"},
			lined.ID:  {Label: "in code", Untitled: true},
			long.ID:   {Label: "第一行", Untitled: true},
		}
		if len(got) != len(want) {
			t.Fatalf("labels: %+v", got)
		}
		for id, w := range want {
			if got[id] != w {
				t.Errorf("%s: %+v, want %+v", id, got[id], w)
			}
		}
		if other, err := f.svc.Labels(ctx, "another space", userstate.LocalUserID); err != nil || other != nil {
			t.Fatalf("another space: %v %v", other, err)
		}
	})
}

// The start of a body gives the label the whole body gives, and a line longer
// than the start is cut as a file's long first line is.
func TestTheLabelOfTheStartOfABody(t *testing.T) {
	t.Parallel()
	whole := "\n\n**Bold** start\nrest"
	for _, cut := range []bool{false, true} {
		if got := labelOf("", whole, cut); got != (Label{Label: "Bold start", Untitled: true}) {
			t.Errorf("cut %v: %+v", cut, got)
		}
	}
	long := strings.Repeat("长", labelRunes)
	want, _ := page.Label("", long)
	if got := labelOf("", "\n"+long, true); got.Label != want || !got.Untitled {
		t.Errorf("a long first line: %+v, want %q", got, want)
	}
	if got := labelOf("T", "", true); got != (Label{Title: "T", Label: "T"}) {
		t.Errorf("a title: %+v", got)
	}
}
