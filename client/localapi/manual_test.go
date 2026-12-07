package localapi

import (
	"encoding/json"
	"net/http/httptest"
	"net/url"
	"reflect"
	"testing"

	"petalbook.app/core/engine/space"
)

// A listing with sort=manual&view= follows the order of the view of the folder,
// and the combinations that make no sense are 400 invalid.
func TestAListingFollowsAManualOrder(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	sp := l.opt.Space
	var ids []string
	for range 3 {
		p, err := sp.Create(space.Author{}, space.CreateInput{Folder: "f", Body: "x\n"})
		if err != nil {
			t.Fatal(err)
		}
		ids = append(ids, p.ID)
	}
	f := "f"
	cur, _ := sp.Views(space.ViewScope{Folder: &f})
	vl, err := sp.PutViews(space.Author{}, space.ViewScope{Folder: &f}, cur.Rev, []space.View{{Name: "m", Layout: "list", Sort: "manual", Order: []string{ids[2], ids[0]}}})
	if err != nil {
		t.Fatal(err)
	}
	id := vl.Views[0].ID
	list := func(q url.Values) (int, []string) {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("GET", "/api/spaces/default/pages?"+q.Encode(), nil)
		r.Host = "127.0.0.1:8080"
		l.ServeHTTP(w, r)
		var body struct {
			Items []struct{ ID string }
		}
		_ = json.Unmarshal(w.Body.Bytes(), &body)
		var out []string
		for _, it := range body.Items {
			out = append(out, it.ID)
		}
		return w.Code, out
	}
	code, got := list(url.Values{"folder": {"f"}, "sort": {"manual"}, "view": {id}})
	if code != 200 || len(got) != 3 || got[0] != ids[2] || got[1] != ids[0] || got[2] != ids[1] {
		t.Fatalf("%d %v want %v", code, got, ids)
	}
	for name, q := range map[string]url.Values{
		"no view":      {"folder": {"f"}, "sort": {"manual"}},
		"no sort":      {"folder": {"f"}, "view": {id}},
		"another view": {"folder": {"f"}, "sort": {"manual"}, "view": {"zzzzzz"}},
		"no folder":    {"sort": {"manual"}, "view": {id}},
	} {
		if code, got := list(q); code != 400 || !reflect.DeepEqual(got, []string(nil)) {
			t.Errorf("%s: %d %v", name, code, got)
		}
	}
}
