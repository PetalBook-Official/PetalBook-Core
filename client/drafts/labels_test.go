package drafts

import (
	"strings"
	"testing"
	"time"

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
		ids := []string{titled.ID, lined.ID, long.ID, theirs.ID}
		none, err := f.svc.Labels(ctx, userstate.LocalSpaceID, userstate.LocalUserID, ids)
		if err != nil || none != nil {
			t.Fatalf("no drafts: %v %v", none, err)
		}
		put(userstate.LocalUserID, titled, page.Meta{{Key: "title", Value: "  新的  "}}, "body\n")
		put(userstate.LocalUserID, lined, nil, "\n```\n  in   code\n```\n")
		// Far past what is read: the label comes from the lines that are whole.
		put(userstate.LocalUserID, long, nil, strings.Repeat("\n", 10)+"## 第一行\n"+strings.Repeat("字", 3*labelRunes)+"\n")
		put("U2", theirs, page.Meta{{Key: "title", Value: "Theirs"}}, "")
		got, err := f.svc.Labels(ctx, userstate.LocalSpaceID, userstate.LocalUserID, ids)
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
		if other, err := f.svc.Labels(ctx, "another space", userstate.LocalUserID, ids); err != nil || other != nil {
			t.Fatalf("another space: %v %v", other, err)
		}
	})
}

// The start of a body gives the label the whole body gives; a first line of
// text that is not whole within the start gives none (the file's label stays).
func TestTheLabelOfTheStartOfABody(t *testing.T) {
	t.Parallel()
	whole := "\n\n**Bold** start\nrest"
	for _, cut := range []bool{false, true} {
		if got, ok := labelOf("", whole, cut); !ok || got != (Label{Label: "Bold start", Untitled: true}) {
			t.Errorf("cut %v: %+v %v", cut, got, ok)
		}
	}
	long := strings.Repeat("长", labelRunes)
	if got, ok := labelOf("", "\n"+long, true); ok {
		t.Errorf("a first line cut short has a label: %+v", got)
	}
	// Nothing but blank lines in the start says nothing either.
	if _, ok := labelOf("", "\n\n\n", true); ok {
		t.Error("blank lines have a label")
	}
	if got, ok := labelOf("T", "", true); !ok || got != (Label{Title: "T", Label: "T"}) {
		t.Errorf("a title: %+v %v", got, ok)
	}
}

// One draft whose header cannot be read does not fail the listing: it keeps
// its file's label and the others are labelled.
func TestADraftWithAnUnreadableHeaderIsSkipped(t *testing.T) {
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		bad, good := f.page("a", "x\n"), f.page("b", "x\n")
		if _, err := userstate.PutDraft(ctx, st.Q(), userstate.Draft{SpaceID: userstate.LocalSpaceID, PageID: bad.ID, UserID: userstate.LocalUserID,
			BaseRev: bad.Rev, Meta: "{not json", Body: "text", Updated: f.clk.now()}, "", time.Minute, time.Hour); err != nil {
			t.Fatal(err)
		}
		if _, err := f.svc.Put(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, good.ID, "", good.Rev, page.Meta{{Key: "title", Value: "Good"}}, ""); err != nil {
			t.Fatal(err)
		}
		got, err := f.svc.Labels(ctx, userstate.LocalSpaceID, userstate.LocalUserID, []string{bad.ID, good.ID})
		if err != nil {
			t.Fatalf("the listing fails: %v", err)
		}
		if _, ok := got[bad.ID]; ok || got[good.ID].Label != "Good" || len(got) != 1 {
			t.Errorf("labels: %+v", got)
		}
	})
}

// A first line of text longer than what is read gives no label from the
// draft: the page keeps its file's label rather than show raw markup.
func TestALongFirstLineKeepsTheFilesLabel(t *testing.T) {
	eachState(t, func(t *testing.T, st DB) {
		f := newFixture(t, st, Config{})
		p := f.page("", "x\n")
		body := "![](data:image/png;base64," + strings.Repeat("A", 3000) + ")\nthen text\n"
		if _, err := f.svc.Put(ctx, f.sp, userstate.LocalSpaceID, userstate.LocalUserID, p.ID, "", p.Rev, nil, body); err != nil {
			t.Fatal(err)
		}
		got, err := f.svc.Labels(ctx, userstate.LocalSpaceID, userstate.LocalUserID, []string{p.ID})
		if err != nil {
			t.Fatal(err)
		}
		if l, ok := got[p.ID]; ok {
			t.Errorf("a label from a cut line: %+v", l)
		}
	})
}
