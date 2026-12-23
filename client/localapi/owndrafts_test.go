package localapi

import (
	"archive/zip"
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"path"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
)

// draftMark is in every text of the drafts of TestACallReadsDraftsOnlyWhenItSaysSo,
// and in no file of the space.
const draftMark = "zzdraftonly"

// A call reads drafts only when it says so (Call.OwnDrafts): whatever handler
// it is given to, a call that does not say it gets no text, title or name of a
// draft, and is not told that there is one. The person's own calls get them.
func TestACallReadsDraftsOnlyWhenItSaysSo(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	target := w.create(t, "A", "Target", "needle target\n")
	linker := w.create(t, "A", "Linker", "needle [x]("+path.Base(target.Path)+" \""+target.ID+"\")\n")
	for _, p := range []struct{ id, body string }{
		{target.ID, draftMark + " body\n"},
		{linker.ID, draftMark + " [x](" + path.Base(target.Path) + " \"" + target.ID + "\")\n"},
	} {
		pg, err := w.sp.Get(p.id)
		if err != nil {
			t.Fatal(err)
		}
		w.draft(t, LocalUserID, pg, draftMark+" title", p.body)
	}
	if _, err := userstate.AddFavorite(context.Background(), w.state.Q(), LocalUserID, LocalSpaceID, userstate.Favorite{Kind: "page", Target: target.ID}, time.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := w.sp.PinPage(space.Author{}, "A", linker.ID, ""); err != nil {
		t.Fatal(err)
	}
	version := w.draftVersion(t, target)

	// ask gives a request to a handler and returns the status and everything
	// the answer says, a zip's files among it.
	ask := func(own bool, rt localRoute, query, body string) (int, string) {
		t.Helper()
		r := httptest.NewRequest(rt.method, "/x?"+query, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r.SetPathValue("space", LocalSpaceID)
		r.SetPathValue("id", target.ID)
		rec := httptest.NewRecorder()
		c := &Call{W: rec, R: r, UserID: LocalUserID, OwnDrafts: own}
		if rt.kind == localSpace || rt.kind == localSpaceID {
			c.Space = &Opened{Space: w.sp, ID: LocalSpaceID, Name: "Notes", CanManage: true}
		}
		rt.h(w.l.h, c)
		out := rec.Body.String()
		if z, err := zip.NewReader(bytes.NewReader(rec.Body.Bytes()), int64(rec.Body.Len())); err == nil {
			for _, f := range z.File {
				rc, err := f.Open()
				if err != nil {
					t.Fatal(err)
				}
				b, err := io.ReadAll(rc)
				rc.Close()
				if err != nil {
					t.Fatal(err)
				}
				out += f.Name + string(b)
			}
		}
		return rec.Code, out
	}
	queries := []string{"", "folder=A&pins=first&body=1", "q=needle", "q=" + draftMark, "recent=1", "sort=title",
		url.Values{"folder": {"A"}, "format": {"md"}}.Encode()}

	// Every route that reads; the search of every space is added to them by the
	// engine.
	search := searchRoute
	search.h = func(_ *Handlers, c *Call) { w.l.search(c) }
	for _, rt := range append(slices.Clone(localRoutes), search) {
		if rt.method != http.MethodGet {
			continue
		}
		for _, q := range queries {
			// A search that asks for the mark may say it back, and finds nothing.
			_, out := ask(false, rt, q, "")
			if strings.Contains(out, `"drafts":`) {
				t.Errorf("GET %s?%s without OwnDrafts has drafts: %s", rt.pattern, q, out)
			}
			if strings.Contains(out, draftMark) && !strings.HasPrefix(q, "q="+draftMark) {
				t.Errorf("GET %s?%s without OwnDrafts: %s", rt.pattern, q, out)
			}
			if strings.Contains(out, `"draft":`) || strings.Contains(out, `"committed":`) {
				t.Errorf("GET %s?%s without OwnDrafts says there is a draft: %s", rt.pattern, q, out)
			}
		}
	}

	route := func(method, pattern string) localRoute {
		t.Helper()
		for _, rt := range localRoutes {
			if rt.method == method && rt.pattern == pattern {
				return rt
			}
		}
		t.Fatalf("no route %s %s", method, pattern)
		return localRoute{}
	}

	// The draft's own routes are refused: nothing is said of the draft, and it
	// stays as it was. A store or a commit of another version would answer
	// with the draft.
	const at = "/api/spaces/{space}/pages/{id}"
	save := `{"baseRev":"` + target.Rev + `","meta":{"id":"` + target.ID + `"},"body":"other\n"}`
	for _, c := range []struct{ method, pattern, query, body string }{
		{"PUT", at + "/draft", "", save},
		{"DELETE", at + "/draft", "version=other", ""},
		{"DELETE", at + "/draft", "", ""},
		{"POST", at + "/commit", "", `{"version":"other"}`},
		{"POST", at + "/commit", "", `{"version":"` + version + `"}`},
	} {
		code, out := ask(false, route(c.method, c.pattern), c.query, c.body)
		if code != http.StatusForbidden || strings.Contains(out, draftMark) {
			t.Errorf("%s %s?%s without OwnDrafts: %d %s", c.method, c.pattern, c.query, code, out)
		}
	}
	if got := w.draftVersion(t, target); got != version {
		t.Errorf("the draft changed: %s, was %s", got, version)
	}

	// A search for what only the drafts say finds nothing without OwnDrafts,
	// and both pages with it.
	for own, want := range map[bool]bool{false: false, true: true} {
		for _, rt := range []localRoute{route("GET", "/api/spaces/{space}/pages"), search} {
			_, out := ask(own, rt, "q="+draftMark, "")
			if strings.Contains(out, target.ID) != want || strings.Contains(out, linker.ID) != want {
				t.Errorf("GET %s, OwnDrafts %v: %s", rt.pattern, own, out)
			}
		}
	}

	// The person's own calls have their drafts.
	for _, c := range []struct{ pattern, query string }{
		{at, ""},
		{"/api/spaces/{space}/pages", "folder=A"},
		{"/api/spaces/{space}/pages", "q=needle"},
		{"/api/spaces/{space}/favorites", ""},
		{at + "/backlinks", ""},
	} {
		if _, out := ask(true, route("GET", c.pattern), c.query, ""); !strings.Contains(out, draftMark) {
			t.Errorf("GET %s?%s with OwnDrafts has no draft: %s", c.pattern, c.query, out)
		}
	}
}
