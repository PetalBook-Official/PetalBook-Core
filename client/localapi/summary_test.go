package localapi

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/space"
)

// A summary names its cover from the root of the space, with a leading "/";
// a page without one has no cover key at all, and is otherwise the same.
func TestASummaryCarriesItsCoverFromTheRoot(t *testing.T) {
	t.Parallel()
	s := index.Summary{ID: "01JD3K8Q7Z", Path: "a.md", Tags: []string{}, Updated: time.Unix(0, 0)}
	without, err := json.Marshal(ToSummary(s, space.TypeResolver{}))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(without), "cover") {
		t.Fatalf("no cover: %s", without)
	}
	s.Cover = "assets/01JD3K8Q7Z/sea.jpg"
	with, err := json.Marshal(ToSummary(s, space.TypeResolver{}))
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal(with, &got); err != nil || got["cover"] != "/assets/01JD3K8Q7Z/sea.jpg" {
		t.Fatalf("%s %v", with, err)
	}
	delete(got, "cover")
	var want map[string]any
	if err := json.Unmarshal(without, &want); err != nil || len(got) != len(want) {
		t.Fatalf("the rest changed: %s vs %s", with, without)
	}
}
