package localapi

import (
	"encoding/json"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"
)

// A handler that deletes pages says which, for its host.
func TestACallSaysWhatItDeleted(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	one, two, three, deep, stays := w.create(t, "", "One", "x"), w.create(t, "", "Two", "x"), w.create(t, "", "Three", "x"), w.create(t, "Old/Deep", "Deep", "x"), w.create(t, "", "Stays", "x")
	for name, c := range map[string]struct {
		h            func(*Handlers, *Call)
		target, body string
		id           string
		want         []string
	}{
		"a page":        {(*Handlers).DeletePage, "/x", "", one.ID, []string{one.ID}},
		"a batch":       {(*Handlers).BatchPages, "/x", `{"op":"delete","ids":["` + two.ID + `","` + three.ID + `"]}`, "", []string{two.ID, three.ID}},
		"a folder":      {(*Handlers).DeleteFolder, "/x?path=Old&recursive=true", "", "", []string{deep.ID}},
		"a move":        {(*Handlers).BatchPages, "/x", `{"op":"move","folder":"","ids":["` + stays.ID + `"]}`, "", nil},
		"a missing one": {(*Handlers).DeletePage, "/x", "", "ZZZZZZZZZZ", nil},
	} {
		r := httptest.NewRequest("POST", c.target, strings.NewReader(c.body))
		r.Header.Set("Content-Type", "application/json")
		r.SetPathValue("id", c.id)
		call := &Call{W: httptest.NewRecorder(), R: r, UserID: "u", OwnDrafts: true, Space: &Opened{Space: w.sp, ID: LocalSpaceID}}
		c.h(w.l.h, call)
		if !slices.Equal(call.Deleted, c.want) {
			t.Errorf("%s: %v, want %v (%s)", name, call.Deleted, c.want, call.W.(*httptest.ResponseRecorder).Body)
		}
	}
}

// The author of a draft whose page somebody deleted gets it with the 404 of the
// page, and nobody else is told of it.
func TestAPageThatIsGoneGivesItsAuthorTheirText(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	p, bare := w.create(t, "", "Plan", "x"), w.create(t, "", "Bare", "x")
	pg, err := w.sp.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	w.draft(t, LocalUserID, pg, "Plan B", "only here\n")
	ask := func(h func(*Handlers, *Call), user string, own bool, id, query string) (int, string) {
		t.Helper()
		r := httptest.NewRequest("GET", "/x?"+query, nil)
		r.SetPathValue("id", id)
		rec := httptest.NewRecorder()
		h(w.l.h, &Call{W: rec, R: r, UserID: user, OwnDrafts: own, Space: &Opened{Space: w.sp, ID: LocalSpaceID}})
		return rec.Code, rec.Body.String()
	}
	for _, id := range []string{p.ID, bare.ID} {
		if code, body := ask((*Handlers).DeletePage, "other", true, id, ""); code != 204 || body != "" {
			t.Fatalf("%d %s", code, body)
		}
	}
	code, body := ask((*Handlers).GetPage, LocalUserID, true, p.ID, "")
	var got struct {
		Error string
		Draft *DraftResp
	}
	if err := json.Unmarshal([]byte(body), &got); err != nil || code != 404 || got.Error != "not_found" || got.Draft == nil || got.Draft.Body != "only here\n" || !got.Draft.Stale {
		t.Fatalf("%d %s", code, body)
	}
	for name, c := range map[string]struct {
		user, id string
		own      bool
	}{"who deleted it": {"other", p.ID, true}, "a view or a token": {LocalUserID, p.ID, false}, "a page without a draft": {LocalUserID, bare.ID, true}} {
		if code, body := ask((*Handlers).GetPage, c.user, c.own, c.id, ""); code != 404 || strings.Contains(body, "draft") || strings.Contains(body, "only here") {
			t.Errorf("%s: %d %s", name, code, body)
		}
	}
	if code, body := ask((*Handlers).DeleteDraft, LocalUserID, true, p.ID, "version="+got.Draft.Version); code != 204 {
		t.Fatalf("%d %s", code, body)
	}
	if code, body := ask((*Handlers).GetPage, LocalUserID, true, p.ID, ""); code != 404 || strings.Contains(body, "only here") {
		t.Fatalf("given up: %d %s", code, body)
	}
}
