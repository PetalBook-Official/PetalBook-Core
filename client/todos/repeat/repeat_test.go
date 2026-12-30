package repeat

import (
	"encoding/json"
	"os"
	"testing"
	"time"
	_ "time/tzdata"
)

// The cases of the page's own rule (web/src/lib/repeat.test.ts).
func TestTheCasesThePageHas(t *testing.T) {
	t.Parallel()
	raw, err := os.ReadFile("../../../web/src/lib/repeatCases.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		Name, TZ    string
		Rule        Rule
		After, Next *time.Time
	}
	if err := json.Unmarshal(raw, &cases); err != nil || len(cases) < 10 {
		t.Fatal(len(cases), err)
	}
	for _, c := range cases {
		zone, err := time.LoadLocation(c.TZ)
		if err != nil {
			t.Fatal(err)
		}
		kept := Parse(c.Rule.String())
		if kept == nil {
			t.Errorf("%s: %q is not read again", c.Name, c.Rule)
			continue
		}
		got, ok := kept.Next(zone, *c.After)
		if ok != (c.Next != nil) || ok && !got.Equal(*c.Next) {
			t.Errorf("%s: %v %v, not %v", c.Name, got, ok, c.Next)
		}
	}
}

func TestWhatIsARule(t *testing.T) {
	t.Parallel()
	first := time.Date(2026, 12, 22, 1, 0, 0, 0, time.UTC)
	zone, err := time.LoadLocation("Asia/Shanghai")
	if err != nil {
		t.Fatal(err)
	}
	for body, stored := range map[string]string{
		`null`:                     "",
		`{"unit":"day","every":1}`: "DTSTART=2026-12-22T09:00;FREQ=DAILY;INTERVAL=1",
		`{"unit":"week","every":2,"days":[1,5],"until":"2027-06-30","from":"2020-01-01T00:00"}`: "DTSTART=2026-12-22T09:00;FREQ=WEEKLY;INTERVAL=2;BYDAY=MO,FR;UNTIL=2027-06-30",
		`{"unit":"day","every":0}`:                      "invalid",
		`{"unit":"day","every":100}`:                    "invalid",
		`{"unit":"day","every":1.5}`:                    "invalid",
		`{"unit":"hour","every":1}`:                     "invalid",
		`{"unit":"day","every":1,"days":[1]}`:           "invalid",
		`{"unit":"day","every":1,"days":[]}`:            "invalid",
		`{"unit":"week","every":1}`:                     "invalid",
		`{"unit":"week","every":1,"days":[5,1]}`:        "invalid",
		`{"unit":"week","every":1,"days":[1,1]}`:        "invalid",
		`{"unit":"week","every":1,"days":[0]}`:          "invalid",
		`{"unit":"week","every":1,"days":[8]}`:          "invalid",
		`{"unit":"day","every":1,"until":"2026-12-21"}`: "invalid",
		`{"unit":"day","every":1,"until":"tomorrow"}`:   "invalid",
		`"daily"`: "invalid",
	} {
		r, err := Read([]byte(body), first, zone, false)
		if got := Stored(r); err != nil && stored != "invalid" || err == nil && got != stored {
			t.Errorf("%s: %q %v, not %q", body, got, err, stored)
		}
	}
	if _, err := Read([]byte(`{"unit":"day","every":1}`), time.Time{}, zone, false); err == nil {
		t.Error("a rule without a time")
	}
	r, err := Read([]byte(`{"unit":"day","every":1,"from":"2026-12-01T08:00"}`), first, zone, true)
	if err != nil || r.From != "2026-12-01T08:00" {
		t.Errorf("put back: %v %v", r, err)
	}
	for _, s := range []string{"FREQ=DAILY", "DTSTART=2026-12-22T09:00;FREQ=HOURLY;INTERVAL=1", "x"} {
		if Parse(s) != nil {
			t.Errorf("%q is a rule", s)
		}
	}
}
