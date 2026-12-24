package localapi

import (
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
