// Package todos has the to-dos of a device without an account (docs/api.md, "To-dos on
// the device"): the rules of the server's to-dos, for one person, and the file they are
// kept in (store.go). They exist nowhere else.
package todos

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"petalbook.app/core/client/todos/repeat"
)

// The limits, those of the server.
const (
	// MaxOpen is how many open to-dos there may be, MaxDone how many done ones are kept.
	MaxOpen = 1000
	MaxDone = 200
	// MaxTitle is the longest title, in characters.
	MaxTitle = 200
	// Page is the most to-dos a list answers, MaxDue where the count of what is due stops.
	Page   = 100
	MaxDue = 100
	// LostKeep is how long a to-do is kept whose space is missing.
	LostKeep = 30 * 24 * time.Hour
	// maxAheadYears is how far ahead a reminder may be set.
	maxAheadYears = 5
)

// Todo is one to-do. A time that is not set is the zero time.
type Todo struct {
	ID string
	// Space and Page are the page it is of; both are empty for one of no page.
	Space, Page string
	Title       string
	// PageTitle is the title of the page as it was read last.
	PageTitle        string
	RemindAt         time.Time
	Repeat           *repeat.Rule // nil: it comes once
	TZ               string
	DoneAt           time.Time
	LostAt           time.Time // since when its space is missing
	Rev              int64
	Created, Updated time.Time
}

// HasPage says whether the to-do is of a page.
func (t Todo) HasPage() bool { return t.Space != "" }

// NewID is an id for a to-do made at t: the time in milliseconds, and chance.
func NewID(t time.Time) string {
	var b [3]byte
	rand.Read(b[:])
	return fmt.Sprintf("%012x", t.UnixMilli()) + hex.EncodeToString(b[:])
}

// ValidID says whether an id has the form of NewID's.
func ValidID(id string) bool {
	return len(id) == 18 && strings.Trim(id, "0123456789abcdef") == ""
}

// Change is the body of a change. What is absent stays; RemindAt null takes the time away.
type Change struct {
	Title    *string         `json:"title"`
	RemindAt json.RawMessage `json:"remindAt"`
	TZ       *string         `json:"tz"`
	// Email is taken and ignored: a device sends none.
	Email  *bool           `json:"email"`
	Done   *bool           `json:"done"`
	Rev    *int64          `json:"rev"`
	Repeat json.RawMessage `json:"repeat"`
	// Passed says that the time is known to have passed: an earlier state is put back.
	Passed bool `json:"passed"`
	// RRule is refused: a rule is given as Repeat.
	RRule json.RawMessage `json:"rrule"`
}

// Invalid is why a change cannot be made, as a sentence for the answer.
type Invalid string

func (e Invalid) Error() string { return string(e) }

func isNull(raw json.RawMessage) bool { return bytes.Equal(raw, []byte("null")) }

// Apply is cur with the change, at now. Its error is Invalid.
func (c Change) Apply(cur Todo, now time.Time) (Todo, error) {
	if len(c.RRule) > 0 {
		return cur, Invalid("A rule is given as repeat.")
	}
	next := cur
	next.Updated = now
	if c.Title != nil {
		t := strings.TrimSpace(*c.Title)
		if !utf8.ValidString(t) || utf8.RuneCountInString(t) > MaxTitle || strings.ContainsFunc(t, unicode.IsControl) {
			return cur, Invalid("A title is at most 200 characters on one line.")
		}
		next.Title = t
	}
	if !next.HasPage() && next.Title == "" {
		return cur, Invalid("A to-do with no page has a title of 1 to 200 characters.")
	}
	if c.TZ != nil {
		if !validZone(*c.TZ) {
			return cur, Invalid("tz is an IANA time zone, such as Europe/Paris.")
		}
		next.TZ = *c.TZ
	}
	timed := false
	switch {
	case len(c.RemindAt) == 0:
	case isNull(c.RemindAt):
		next.RemindAt, next.Repeat = time.Time{}, nil
	default:
		var s string
		if json.Unmarshal(c.RemindAt, &s) != nil {
			return cur, Invalid("remindAt is a time in RFC 3339, or null.")
		}
		at, err := time.Parse(time.RFC3339, s)
		if err != nil {
			return cur, Invalid("remindAt is a time in RFC 3339 with an offset, or null.")
		}
		if c.TZ == nil {
			return cur, Invalid("tz is required with remindAt.")
		}
		from := now.Add(-time.Minute)
		if c.Passed {
			from = now.AddDate(-maxAheadYears, 0, 0)
		}
		if at.Before(from) || at.After(now.AddDate(maxAheadYears, 0, 0)) {
			return cur, Invalid("remindAt is from one minute ago to five years ahead.")
		}
		next.RemindAt, timed = at.UTC().Truncate(time.Minute), true
	}
	zone, err := time.LoadLocation(next.TZ)
	if err != nil {
		zone = time.UTC
	}
	if timed && len(c.Repeat) == 0 {
		was, err := time.LoadLocation(cur.TZ)
		if err != nil {
			was = time.UTC
		}
		next.Repeat = cur.Repeat.Move(was, cur.RemindAt, zone, next.RemindAt)
	}
	if len(c.Repeat) > 0 {
		if next.Repeat, err = repeat.Read(c.Repeat, next.RemindAt, zone, c.Passed); err != nil {
			return cur, Invalid(err.Error())
		}
	}
	switch {
	case c.Done != nil && *c.Done:
		next.DoneAt = now
		if cur.DoneAt.IsZero() {
			// One that repeats goes on to its next time, while there is one.
			if rule, at, ok := next.Repeat.Finish(zone, next.RemindAt, now); ok {
				next.Repeat, next.RemindAt, next.DoneAt = rule, at.UTC(), time.Time{}
			}
		}
	case c.Done != nil, timed: // a time for one that is done opens it again
		next.DoneAt = time.Time{}
	}
	return next, nil
}

func validZone(tz string) bool {
	if tz == "" || tz == "Local" || len(tz) > 64 {
		return false
	}
	_, err := time.LoadLocation(tz)
	return err == nil
}
