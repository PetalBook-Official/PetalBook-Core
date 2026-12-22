package localapi

import (
	"encoding/json"
	"strings"
	"testing"
)

// The mark a client stores a draft with comes back in the draft's version, everywhere the version is shown.
func TestTheMarkOfADraftIsInItsVersion(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	p := w.create(t, "", "Page", "one\n")
	url := "/api/spaces/" + LocalSpaceID + "/pages/" + p.ID
	type draft struct {
		Version string `json:"version"`
	}
	call := func(method, path string, in map[string]any) (int, []byte) {
		t.Helper()
		var body []byte
		if in != nil {
			body, _ = json.Marshal(in)
		}
		rec := send(t, w.l, method, url+path, "application/json", body)
		return rec.Code, rec.Body.Bytes()
	}
	store := func(prev string, mark any) (int, []byte) {
		t.Helper()
		in := map[string]any{"prev": prev, "baseRev": p.Rev, "meta": map[string]any{"title": "Page"}, "body": "two\n"}
		if mark != nil {
			in["mark"] = mark
		}
		return call("PUT", "/draft", in)
	}

	for name, bad := range map[string]string{
		"a dot": "abc-1.x", "an upper-case letter": "Abc-1", "a space": "abc 1", "another alphabet": "玉-1", "too long": strings.Repeat("a", 201),
	} {
		if code, body := store("", bad); code != 400 || !strings.Contains(string(body), `"invalid"`) {
			t.Errorf("%s: %d %s", name, code, body)
		}
	}
	mark := strings.Repeat("a", 196) + "-1_b"
	code, body := store("", mark)
	var st draft
	if err := json.Unmarshal(body, &st); err != nil || code != 200 || !strings.HasSuffix(st.Version, "."+mark) {
		t.Fatalf("%d %s", code, body)
	}
	var page struct {
		Draft draft `json:"draft"`
	}
	code, body = call("GET", "", nil)
	if err := json.Unmarshal(body, &page); err != nil || code != 200 || page.Draft != st {
		t.Fatalf("GET %d %s", code, body)
	}
	page.Draft = draft{}
	code, body = store("", "other-1")
	if err := json.Unmarshal(body, &page); err != nil || code != 409 || page.Draft != st {
		t.Fatalf("409 %d %s", code, body)
	}
	code, body = store(st.Version, nil)
	if err := json.Unmarshal(body, &st); err != nil || code != 200 || strings.Contains(st.Version, ".") {
		t.Fatalf("without a mark: %d %s", code, body)
	}
}
