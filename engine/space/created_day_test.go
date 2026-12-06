package space

import (
	"strings"
	"testing"
	"time"
)

// A page is dated by the day of the person who makes it, when their client
// says where they are: in the evening in the Americas, the UTC date is already
// tomorrow. Its untitled file name carries the same day.
func TestAPageIsDatedByTheDayOfThePersonWhoMakesIt(t *testing.T) {
	t.Parallel()
	s := open(t)
	for _, tz := range []int{-840, -480, 0, 330, 840} {
		before := time.Now().UTC().Add(time.Duration(tz) * time.Minute).Format("2006-01-02")
		p, err := s.Create(Author{}, CreateInput{Body: "x\n", TZ: &tz})
		after := time.Now().UTC().Add(time.Duration(tz) * time.Minute).Format("2006-01-02")
		if err != nil {
			t.Fatal(err)
		}
		if c := p.Meta.Created(); c != before && c != after {
			t.Fatalf("tz %d: created %q, want %q", tz, c, before)
		}
		if !strings.HasPrefix(p.Path, p.Meta.Created()+"-") {
			t.Fatalf("tz %d: untitled path %q does not carry the day %q", tz, p.Path, p.Meta.Created())
		}
	}
	// Without an offset the day is UTC's, as before.
	p, err := s.Create(Author{}, CreateInput{Body: "y\n"})
	if err != nil {
		t.Fatal(err)
	}
	if c, now := p.Meta.Created(), time.Now().UTC().Format("2006-01-02"); c != now {
		t.Fatalf("no offset: created %q, want %q", c, now)
	}
}
