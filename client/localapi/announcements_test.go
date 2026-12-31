package localapi

import (
	"encoding/json"
	"testing"
	"time"
)

// A draft its writer shows to themselves says so, in the list and in the bar; any other says nothing of it.
func TestAnnouncementTestIsNamed(t *testing.T) {
	at := time.Date(2026, 12, 23, 8, 0, 0, 0, time.UTC)
	for _, test := range []bool{true, false} {
		item := announcementItem(Announcement{ID: "an_1", Level: "warning", Color: "amber", Title: "T", Lang: "en-US", At: at, Test: test})
		for name, v := range map[string]any{"payload": item.Payload, "bar": AnnouncementBar{ID: "an_1", Test: test}} {
			raw, err := json.Marshal(v)
			if err != nil {
				t.Fatal(err)
			}
			var got map[string]any
			if err := json.Unmarshal(raw, &got); err != nil {
				t.Fatal(err)
			}
			if said, there := got["test"]; there != test || test && said != true {
				t.Errorf("test %v: the %s says %s", test, name, raw)
			}
		}
	}
}
