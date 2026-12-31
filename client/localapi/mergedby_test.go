package localapi

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/space"
)

func TestWhoAMergeNames(t *testing.T) {
	t.Parallel()
	from := &space.MergedFrom{At: time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC), Self: true}
	for _, name := range strings.Split("ABCDEFG", "") {
		from.Changes = append(from.Changes, space.MergedChange{Name: name, At: from.At})
	}
	got, _ := json.Marshal(attribution(from))
	var people []string
	for _, name := range strings.Split("ABCDE", "") {
		people = append(people, `{"name":"`+name+`","at":"2026-01-02T03:04:05Z"}`)
	}
	want := `{"mergedBy":[` + strings.Join(people, ",") + `],"mergedMore":2,"mergedSelf":true,"mergedAt":"2026-01-02T03:04:05Z"}`
	if string(got) != want {
		t.Fatalf("got %s\nwant %s", got, want)
	}
	if got, _ := json.Marshal(attribution(nil)); string(got) != "{}" {
		t.Fatalf("unknown: %s", got)
	}
}
