package localapi

import (
	"encoding/json"
	"testing"

	"petalbook.app/core/client/userstate"
)

// A draft that may have been in the file already stays stale, on the file as it
// is too, until the person has chosen it.
func TestAMarkedDraftIsKeptOnlyByChoice(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	p := w.create(t, "", "Page", "one\n")
	url := "/api/spaces/" + LocalSpaceID + "/pages/" + p.ID + "/draft"
	var st struct {
		Version string `json:"version"`
		Stale   bool   `json:"stale"`
	}
	store := func(more map[string]any) {
		t.Helper()
		in := map[string]any{"prev": st.Version, "baseRev": p.Rev, "meta": map[string]any{"title": "Page"}, "body": "one\n\ntwo\n"}
		for k, v := range more {
			in[k] = v
		}
		body, _ := json.Marshal(in)
		rec := send(t, w.l, "PUT", url, "application/json", body)
		if err := json.Unmarshal(rec.Body.Bytes(), &st); err != nil || rec.Code != 200 {
			t.Fatalf("%d %s", rec.Code, rec.Body)
		}
	}
	store(nil)
	if st.Stale {
		t.Fatal("a new draft is stale")
	}
	d := userstate.Draft{SpaceID: LocalSpaceID, PageID: p.ID, UserID: LocalUserID, Version: st.Version}
	if err := userstate.ApplyDraft(t.Context(), w.state.Q(), &d); err != nil {
		t.Fatal(err)
	}
	if store(nil); !st.Stale {
		t.Fatal("stored again, it is a draft like any other")
	}
	if store(map[string]any{"chosen": true, "baseRev": "0000000000000000000000000000000000000000"}); !st.Stale {
		t.Fatal("chosen over a file that is another one now")
	}
	if store(map[string]any{"chosen": true}); st.Stale {
		t.Fatal("chosen, it is stale")
	}
}
