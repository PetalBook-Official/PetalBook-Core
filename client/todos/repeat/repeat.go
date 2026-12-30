// Package repeat is how a to-do comes again (docs/api.md, "Repeats"): the rule, the form it
// is stored in, and the time after a given one. The server and the engine of a phone share
// it; web/src/lib/repeat.ts is the same for the page, held to it by one table of cases.
package repeat

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	dayForm  = "2006-01-02"
	wallForm = "2006-01-02T15:04"
	// maxEvery is the most units between two times.
	maxEvery = 99
)

// Rule is the rule of a to-do that repeats.
type Rule struct {
	// Unit is "day", "week", "month" or "year"; Every how many of them lie between two times.
	Unit  string `json:"unit"`
	Every int    `json:"every"`
	// Days, of weeks alone: 1 Monday to 7 Sunday, in order.
	Days []int `json:"days,omitempty"`
	// Until is the last day on which it may come, nil for no end.
	Until *string `json:"until"`
	// From is the first time, as the clock of the to-do's zone reads it.
	From string `json:"from"`
	// Moved is the time of the rule that the to-do has been given another time for, by the
	// same clock: the rule goes on after it. Empty where the to-do is at its own time.
	Moved string `json:"moved,omitempty"`
}

var units = []struct{ unit, freq string }{{"day", "DAILY"}, {"week", "WEEKLY"}, {"month", "MONTHLY"}, {"year", "YEARLY"}}
var weekdays = []string{"MO", "TU", "WE", "TH", "FR", "SA", "SU"}

func (r Rule) check() error {
	if r.Every < 1 || r.Every > maxEvery {
		return errors.New("every is from 1 to 99.")
	}
	switch r.Unit {
	case "week":
		if len(r.Days) == 0 || r.Days[0] < 1 || r.Days[len(r.Days)-1] > 7 || !slices.IsSorted(r.Days) || len(slices.Compact(slices.Clone(r.Days))) != len(r.Days) {
			return errors.New("days are of 1 (Monday) to 7 (Sunday), in order, each once.")
		}
	case "day", "month", "year":
		if r.Days != nil {
			return errors.New("Only weeks have days.")
		}
	default:
		return errors.New("unit is day, week, month or year.")
	}
	if _, err := time.Parse(wallForm, r.From); err != nil {
		return errors.New("from is the time of a clock.")
	}
	if _, err := time.Parse(wallForm, r.Moved); r.Moved != "" && err != nil {
		return errors.New("moved is the time of a clock.")
	}
	if r.Until != nil {
		if _, err := time.Parse(dayForm, *r.Until); err != nil || *r.Until < r.From[:len(dayForm)] {
			return errors.New("until is a day, not before the first one.")
		}
	}
	return nil
}

// Read is the rule a body gives (nil for null) to a to-do that comes first at `first`, in
// zone. back: the body puts an earlier state back, so `from` and `moved` in it count. The error is a
// sentence for the answer.
func Read(raw json.RawMessage, first time.Time, zone *time.Location, back bool) (*Rule, error) {
	if raw = bytes.TrimSpace(raw); bytes.Equal(raw, []byte("null")) {
		return nil, nil
	}
	if first.IsZero() {
		return nil, errors.New("A to-do that repeats has a time.")
	}
	var r Rule
	if err := json.Unmarshal(raw, &r); err != nil {
		return nil, errors.New("repeat is a rule, or null.")
	}
	if !back {
		r.Moved = ""
	}
	if _, err := time.Parse(wallForm, r.From); !back || err != nil {
		r.From = first.In(zone).Format(wallForm)
	}
	if err := r.check(); err != nil {
		return nil, err
	}
	return &r, nil
}

// String is the rule as it is stored, in the words of RFC 5545 (MOVED is our own).
func (r Rule) String() string {
	var b strings.Builder
	fmt.Fprintf(&b, "DTSTART=%s;", r.From)
	for _, u := range units {
		if u.unit == r.Unit {
			fmt.Fprintf(&b, "FREQ=%s;INTERVAL=%d", u.freq, r.Every)
		}
	}
	for i, d := range r.Days {
		b.WriteString([]string{",", ";BYDAY="}[b2i(i == 0)] + weekdays[d-1])
	}
	if r.Until != nil {
		b.WriteString(";UNTIL=" + *r.Until)
	}
	if r.Moved != "" {
		b.WriteString(";MOVED=" + r.Moved)
	}
	return b.String()
}

func b2i(b bool) int {
	if b {
		return 1
	}
	return 0
}

// Stored is String of a rule that may be none: "".
func Stored(r *Rule) string {
	if r == nil {
		return ""
	}
	return r.String()
}

// Parse reads what Stored gave: nil for "", and for what is no rule, which then repeats no
// more.
func Parse(s string) *Rule {
	var r Rule
	for part := range strings.SplitSeq(s, ";") {
		name, v, _ := strings.Cut(part, "=")
		switch name {
		case "DTSTART":
			r.From = v
		case "FREQ":
			for _, u := range units {
				if u.freq == v {
					r.Unit = u.unit
				}
			}
		case "INTERVAL":
			r.Every, _ = strconv.Atoi(v)
		case "BYDAY":
			for d := range strings.SplitSeq(v, ",") {
				r.Days = append(r.Days, slices.Index(weekdays, d)+1)
			}
		case "UNTIL":
			r.Until = &v
		case "MOVED":
			r.Moved = v
		}
	}
	if s == "" || r.check() != nil {
		return nil
	}
	return &r
}

// Next is the first time of the rule after an instant, by the clock of zone; false when there
// is none any more. A nil rule has none.
func (r *Rule) Next(zone *time.Location, after time.Time) (time.Time, bool) {
	if r == nil {
		return time.Time{}, false
	}
	from, err := time.Parse(wallForm, r.From)
	if err != nil || r.Every < 1 {
		return time.Time{}, false
	}
	start, clock := dayOf(from), time.Duration(from.Hour())*time.Hour+time.Duration(from.Minute())*time.Minute
	now := after.In(zone)
	days := int(dayOf(now).Sub(start) / (24 * time.Hour))
	months := (now.Year()-from.Year())*12 + int(now.Month()) - int(from.Month())
	passed := map[string]int{"day": days, "week": days / 7, "month": months, "year": months / 12}[r.Unit]
	first := max(0, passed/r.Every-1)
	for k := first; k < first+5; k++ {
		for _, day := range r.round(start, k) {
			if r.Until != nil && day.Format(dayForm) > *r.Until {
				return time.Time{}, false
			}
			if at := instant(day.Add(clock), zone); at.After(after) {
				return at, true
			}
		}
	}
	return time.Time{}, false
}

// Move is the rule of a to-do that was at `was` and is given the time `at` alone, each with
// its zone.
func (r *Rule) Move(zoneWas *time.Location, was time.Time, zone *time.Location, at time.Time) *Rule {
	if r == nil {
		return nil
	}
	out := *r
	if out.Moved == "" {
		out.Moved = was.In(zoneWas).Format(wallForm)
	}
	if own, err := time.Parse(wallForm, out.Moved); err != nil || instant(own, zone).Equal(at) {
		out.Moved = ""
	}
	return &out
}

// After is when a to-do at `at` comes again: the first time of the rule after now, after
// `at`, and after the time that was moved to it.
func (r *Rule) After(zone *time.Location, at, now time.Time) (time.Time, bool) {
	if r == nil {
		return time.Time{}, false
	}
	if at.After(now) {
		now = at
	}
	if own, err := time.Parse(wallForm, r.Moved); err == nil && instant(own, zone).After(now) {
		now = instant(own, zone)
	}
	return r.Next(zone, now)
}

// Finish is After with the rule the to-do has from then on: that time is its own.
func (r *Rule) Finish(zone *time.Location, at, now time.Time) (*Rule, time.Time, bool) {
	next, ok := r.After(zone, at, now)
	if !ok {
		return r, next, false
	}
	out := *r
	out.Moved = ""
	return &out, next, true
}

func dayOf(t time.Time) time.Time {
	return time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
}

// round is the days of the k-th round of the rule, in order.
func (r *Rule) round(start time.Time, k int) []time.Time {
	n := k * r.Every
	switch r.Unit {
	case "day":
		return []time.Time{start.AddDate(0, 0, n)}
	case "week":
		monday := start.AddDate(0, 0, 7*n-(int(start.Weekday())+6)%7)
		var out []time.Time
		for _, d := range r.Days {
			if day := monday.AddDate(0, 0, d-1); !day.Before(start) {
				out = append(out, day)
			}
		}
		return out
	case "year":
		n *= 12
	}
	// A month without the day takes its last one.
	month := time.Date(start.Year(), start.Month()+time.Month(n), 1, 0, 0, 0, 0, time.UTC)
	last := month.AddDate(0, 1, -1).Day()
	return []time.Time{month.AddDate(0, 0, min(start.Day(), last)-1)}
}

// instant is when the clock of zone reads wall (a time in UTC): the first of two, and past a
// gap when it reads it never.
func instant(wall time.Time, zone *time.Location) time.Time {
	with := func(near time.Time) time.Time {
		_, off := near.In(zone).Zone()
		return wall.Add(-time.Duration(off) * time.Second)
	}
	reads := func(at time.Time) bool { return at.In(zone).Format(wallForm) == wall.Format(wallForm) }
	before, after := with(wall.Add(-24*time.Hour)), with(wall.Add(24*time.Hour))
	if !reads(before) && reads(after) {
		return after
	}
	return before
}
