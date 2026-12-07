package localapi

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path"
	"strings"
	"testing"
)

// The headings of a page, in the order of the text, with the anchors a link names them by.
func TestGetHeadings(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	p := w.create(t, "A", "", "# 总览\n\n## 小节\n\n```\n# code\n```\n\n## 小节\n\n### Notes & ideas\n\nSetext\n---\n")
	var got struct {
		Items []headingResp `json:"items"`
	}
	if err := json.Unmarshal(w.call(t, LocalUserID, false, (*Handlers).GetHeadings, "/api/spaces/default/pages/"+p.ID+"/headings", "id", p.ID), &got); err != nil {
		t.Fatal(err)
	}
	want := []headingResp{{1, "总览", "总览"}, {2, "小节", "小节"}, {2, "小节", "小节-1"}, {3, "Notes & ideas", "notes--ideas"}, {2, "Setext", "setext"}}
	if len(got.Items) != len(want) {
		t.Fatalf("got %+v", got.Items)
	}
	for i := range want {
		if got.Items[i] != want[i] {
			t.Errorf("heading %d: got %+v, want %+v", i, got.Items[i], want[i])
		}
	}
	// A page with none answers an empty list, not null.
	q := w.create(t, "A", "", "text only\n")
	if body := string(w.call(t, LocalUserID, false, (*Handlers).GetHeadings, "/api/spaces/default/pages/"+q.ID+"/headings", "id", q.ID)); !strings.Contains(body, `"items":[]`) {
		t.Errorf("no headings: %s", body)
	}
}

func TestGetHeadingsAreCapped(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	var b strings.Builder
	for i := 0; i < 520; i++ {
		b.WriteString("## H\n\n")
	}
	p := w.create(t, "A", "", b.String())
	var got struct{ Items []headingResp }
	if err := json.Unmarshal(w.call(t, LocalUserID, false, (*Handlers).GetHeadings, "/api/spaces/default/pages/"+p.ID+"/headings", "id", p.ID), &got); err != nil {
		t.Fatal(err)
	}
	if len(got.Items) != 500 || got.Items[499].Anchor != "h-499" {
		t.Errorf("%d headings, last %+v", len(got.Items), got.Items[len(got.Items)-1])
	}
}

func TestGetHeadingsOfAnUnknownPageIs404(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	r := httptest.NewRequest("GET", "/api/spaces/default/pages/0000000000/headings", nil)
	r.SetPathValue("id", "0000000000")
	rec := httptest.NewRecorder()
	(*Handlers).GetHeadings(w.l.h, &Call{W: rec, R: r, UserID: LocalUserID, Space: &Opened{Space: w.sp, ID: LocalSpaceID, Name: "Notes", CanManage: true}})
	if rec.Code != http.StatusNotFound {
		t.Errorf("%d %s", rec.Code, rec.Body)
	}
}

// A link to a heading the target has is not marked; one to a heading it lacks is.
func TestLinksSayWhenTheAnchorIsBroken(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	target := w.create(t, "A", "", "## 小节\n")
	base := path.Base(target.Path)
	linker := w.create(t, "A", "", "[ok]("+base+"#小节 \""+target.ID+"\") [bad]("+base+"#nope \""+target.ID+"\") [top]("+base+")\n")
	var links struct{ Items []linkResp }
	if err := json.Unmarshal(w.call(t, LocalUserID, false, (*Handlers).GetLinks, "/api/spaces/default/pages/"+linker.ID+"/links", "id", linker.ID), &links); err != nil {
		t.Fatal(err)
	}
	if len(links.Items) != 3 || links.Items[0].AnchorBroken || !links.Items[1].AnchorBroken || links.Items[2].AnchorBroken || links.Items[1].Broken {
		t.Errorf("links: %+v", links.Items)
	}
	raw := string(w.call(t, LocalUserID, false, (*Handlers).GetLinks, "/api/spaces/default/pages/"+linker.ID+"/links", "id", linker.ID))
	if strings.Count(raw, `"anchorBroken":true`) != 1 || strings.Contains(raw, `"anchorBroken":false`) {
		t.Errorf("the key is there for a broken anchor only: %s", raw)
	}
}
