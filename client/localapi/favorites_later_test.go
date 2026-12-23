package localapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/userstate"
)

// A favorite of a kind that a later version made is not said to be gone, can be
// moved and taken off, and none can be made.
func TestAFavoriteOfALaterKind(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	for _, f := range []userstate.Favorite{{Kind: "page", Target: "01JD3K8Q7Z"}, {Kind: "later", Target: "x"}} {
		if _, err := userstate.AddFavorite(context.Background(), w.state.Q(), LocalUserID, LocalSpaceID, f, time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	ask := func(h func(*Handlers, *Call), method, query, body string, want int) []favoriteResp {
		t.Helper()
		r := httptest.NewRequest(method, "/api/spaces/default/favorites"+query, strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		h(w.l.h, &Call{W: rec, R: r, UserID: LocalUserID, OwnDrafts: true, Space: &Opened{Space: w.sp, ID: LocalSpaceID, Name: "Notes", CanManage: true}})
		if rec.Code != want {
			t.Fatalf("%s %s %s: %d %s", method, query, body, rec.Code, rec.Body)
		}
		var out favoritesResp
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out.Items
	}
	items := ask((*Handlers).GetFavorites, "GET", "", "", http.StatusOK)
	if len(items) != 2 || items[1].Missing {
		t.Fatalf("%+v", items)
	}
	items = ask((*Handlers).PutFavoritesOrder, "PUT", "/order", `{"items":[{"kind":"later","target":"x"},{"kind":"page","target":"01JD3K8Q7Z"}]}`, http.StatusOK)
	if items[0].Kind != "later" {
		t.Fatalf("%+v", items)
	}
	ask((*Handlers).PutFavoritesOrder, "PUT", "/order", `{"items":[{"kind":"later","target":"y"}]}`, http.StatusBadRequest)
	ask((*Handlers).DeleteFavorite, "DELETE", "?kind=later&target=y", "", http.StatusBadRequest)
	ask((*Handlers).AddFavorite, "POST", "", `{"kind":"later","target":"y"}`, http.StatusBadRequest)
	if items = ask((*Handlers).DeleteFavorite, "DELETE", "?kind=later&target=x", "", http.StatusOK); len(items) != 1 {
		t.Fatalf("%+v", items)
	}
}
