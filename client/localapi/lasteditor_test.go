package localapi

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/space"
)

// A page names who last edited it and when, by name only; one with no commit
// known has no such key at all.
func TestAPageCarriesItsLastEditorByNameOnly(t *testing.T) {
	t.Parallel()
	p := &space.Page{ID: "01JD3K8Q7Z", Path: "a.md", Updated: time.Unix(0, 0)}
	without, err := json.Marshal(ToPage(p))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(without), "lastEditor") {
		t.Fatalf("no editor known: %s", without)
	}
	p.LastEditor = &index.Editor{Name: "暮雪", At: time.Date(2026, 11, 21, 8, 30, 0, 0, time.UTC)}
	with, err := json.Marshal(ToPage(p))
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		LastEditor map[string]string `json:"lastEditor"`
	}
	if err := json.Unmarshal(with, &got); err != nil {
		t.Fatal(err)
	}
	if len(got.LastEditor) != 2 || got.LastEditor["name"] != "暮雪" || got.LastEditor["at"] != "2026-11-21T08:30:00Z" {
		t.Fatalf("%s", with)
	}
	if strings.Contains(string(with), "@") {
		t.Fatalf("an address in %s", with)
	}
}
