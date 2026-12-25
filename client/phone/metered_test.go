package phone

import (
	"testing"

	"petalbook.app/core/client/copies"
)

// The app says that the network is metered, as it opens and later: a space that
// is kept then waits, and is made when the app says that it is not.
func TestTheAppSaysTheNetworkIsMetered(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	o := w.open(t, "bo")
	if err := o.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	e, err := Open(t.Context(), Options{Dir: w.dir, Origin: w.srv.URL, Person: "bo", Host: w.boApp, Transport: w.sent, Metered: true})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { e.Close(t.Context()) })
	if _, err := e.Keep(t.Context(), w.bo.ID); err != nil {
		t.Fatal(err)
	}
	if err := e.SyncNow(t.Context()); err != nil {
		t.Errorf("by hand: %v", err)
	}
	s := e.State()
	if len(s.Spaces) != 1 || s.Spaces[0].State != copies.StateMaking || s.Spaces[0].Reason != copies.ReasonWaitsForWifi || s.Spaces[0].Error != "" || s.Spaces[0].Next != 0 {
		t.Fatalf("%+v", s)
	}
	e.Metered(false)
	until(t, e, "a whole copy", done)
}
