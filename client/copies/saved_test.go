package copies_test

import (
	"net/http"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies/copiestest"
)

// holds says whether a file of the copy has the text.
func (d *device) holds(id, text string) bool {
	for _, b := range files(d.t, d.svc.Root(id)) {
		if strings.Contains(b, text) {
			return true
		}
	}
	return false
}

// What the window saves to the server is on the device seconds later, and not
// with the next minute.
func TestSavedIsFetchedSoon(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", false)
	create(t, sp.Sp(), "Before", text)
	d := newDevice(t)
	id := d.keep(srv, srv.Token("bo"), sp.ID)
	d.svc.Poll()
	create(t, sp.Sp(), "Just made", text)
	d.svc.Poll()
	if d.holds(id, "Just made") {
		t.Fatal("it came without a word")
	}
	if err := d.svc.Saved(id); err != nil {
		t.Fatal(err)
	}
	// The server gives what it has committed, which it does 5 seconds after a write.
	d.pass(6 * time.Second)
	d.svc.Poll()
	if !d.holds(id, "Just made") {
		t.Fatal("it is not on the device")
	}
	if err := d.svc.Saved("NOTHERE001"); err == nil {
		t.Error("a space that is not kept was taken")
	}
}

// However often it is said, the server is asked twice a minute, and what was
// said last is fetched too.
func TestSavedAsksSeldom(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", false)
	page := create(t, sp.Sp(), "Page", text)
	d := newDevice(t)
	id := d.keep(srv, srv.Token("bo"), sp.ID)
	d.svc.Poll()
	srv.Reset()
	for range 300 { // five times a second for a minute
		if err := d.svc.Saved(id); err != nil {
			t.Fatal(err)
		}
		d.svc.Poll()
		d.pass(200 * time.Millisecond)
	}
	if n := srv.Count(copiestest.Heads); n < 1 || n > 3 {
		t.Errorf("%d questions in a minute", n)
	}
	edit(t, sp.Sp(), page, add("the last word\n"))
	if err := d.svc.Saved(id); err != nil {
		t.Fatal(err)
	}
	d.pass(6 * time.Second)
	d.svc.Poll()
	has(t, d.svc.Root(id), "the last word")
}

// A server that asks to wait is not asked, and has it fetched with the next minute.
func TestSavedWaitsForTheServer(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", false)
	d := newDevice(t)
	id := d.keep(srv, srv.Token("bo"), sp.ID)
	d.svc.Poll()
	srv.Reset()
	srv.Next(copiestest.Heads, copiestest.Fault{Status: http.StatusTooManyRequests, Code: "rate_limited", RetryAfter: 40})
	for range 3 {
		d.pass(6 * time.Second)
		if err := d.svc.Saved(id); err != nil {
			t.Fatal(err)
		}
		d.pass(6 * time.Second)
		d.svc.Poll()
	}
	if n := srv.Count(copiestest.Heads); n != 1 {
		t.Errorf("asked %d times", n)
	}
	create(t, sp.Sp(), "Later", text)
	d.pass(time.Minute)
	d.svc.Poll()
	if !d.holds(id, "Later") {
		t.Error("it never came")
	}
}

// Not committed yet when it was asked for, it is asked for once more.
func TestSavedAsksOnceMore(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", false)
	d := newDevice(t)
	id := d.keep(srv, srv.Token("bo"), sp.ID)
	d.svc.Poll()
	srv.Reset()
	if err := d.svc.Saved(id); err != nil {
		t.Fatal(err)
	}
	d.pass(6 * time.Second)
	d.svc.Poll()
	create(t, sp.Sp(), "Late", text)
	for range 5 {
		d.pass(6 * time.Second)
		d.svc.Poll()
	}
	if !d.holds(id, "Late") {
		t.Error("it is not on the device")
	}
	if n := srv.Count(copiestest.Heads); n != 2 {
		t.Errorf("asked %d times", n)
	}
}
