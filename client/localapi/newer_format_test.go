package localapi

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A page of a newer format is answered with its text and the mark, and every write is
// 409 page_format_newer.
func TestAPageOfANewerFormat(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	sp, release, err := localSpaces{l}.Acquire(t.Context(), LocalSpaceID)
	if err != nil {
		t.Fatal(err)
	}
	defer release()
	const text = "---\nid: A000000001\ntitle: Later\npetalbook_format: 2\n---\n::new::\n"
	file := filepath.Join(sp.Root(), "Later.md")
	if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := sp.Reindex(); err != nil {
		t.Fatal(err)
	}
	page := "/api/spaces/" + LocalSpaceID + "/pages/A000000001"
	w := send(t, l, "GET", page, "", nil)
	var got struct {
		Rev, Body   string
		NewerFormat bool
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || !got.NewerFormat || got.Body != "::new::\n" {
		t.Fatalf("%v %s", err, w.Body)
	}
	for _, c := range [][3]string{
		{"PUT", page, `{"baseRev":"` + got.Rev + `","meta":{"title":"Later"},"body":"x"}`},
		{"PUT", page + "/draft", `{"baseRev":"` + got.Rev + `","meta":{"title":"Later"},"body":"x"}`},
		{"PATCH", page + "/props", `{"baseRev":"` + got.Rev + `","set":{"a":"b"}}`},
		{"POST", "/api/spaces/" + LocalSpaceID + "/pages", `{"meta":{"title":"N","petalbook_format":2},"body":"x"}`},
	} {
		if w := send(t, l, c[0], c[1], "application/json", []byte(c[2])); w.Code != http.StatusConflict || !strings.Contains(w.Body.String(), `"page_format_newer"`) {
			t.Errorf("%s %s: %d %s", c[0], c[1], w.Code, w.Body)
		}
	}
	if data, err := os.ReadFile(file); err != nil || string(data) != text {
		t.Errorf("%q %v", data, err)
	}
	var plain struct{ NewerFormat *bool }
	w = send(t, l, "POST", "/api/spaces/"+LocalSpaceID+"/pages", "application/json", []byte(`{"meta":{"title":"N"},"body":"x"}`))
	if err := json.Unmarshal(w.Body.Bytes(), &plain); err != nil || plain.NewerFormat != nil {
		t.Errorf("a plain page: %s", w.Body)
	}
}

func TestMetaHasTheNumberOfTheInterface(t *testing.T) {
	t.Parallel()
	w := send(t, local(t, LocalOptions{}), "GET", "/api/meta", "", nil)
	if !strings.Contains(w.Body.String(), `"api":1,`) {
		t.Errorf("%s", w.Body)
	}
}
