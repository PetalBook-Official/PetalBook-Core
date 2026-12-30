package phone

import (
	"testing"
	"time"

	"petalbook.app/core/engine/space"
)

// failCount has every count of what is not sent fail, as on a full disk, until the
// returned function is called.
func failCount(t *testing.T, e *Engine) (heal func()) {
	t.Helper()
	exec := func(q string) {
		if _, err := e.state.Q().Exec(t.Context(), q); err != nil {
			t.Fatal(err)
		}
	}
	exec(`CREATE TRIGGER no_count BEFORE UPDATE ON copies BEGIN SELECT RAISE(ABORT, 'no room'); END`)
	return func() { exec(`DROP TRIGGER no_count`) }
}

// secondUnseen is an engine with one page that is counted, and another that was
// written while nothing could be counted.
func secondUnseen(t *testing.T) (*world, *Engine, func()) {
	t.Helper()
	w := newWorld(t)
	w.writes = true
	e := w.open(t, "bo")
	w.keep(t, e, w.bo.ID)
	w.sent.off.Store(true)
	w.edit(t, e, mine)
	until(t, e, "counted", func(s State) bool { return s.Spaces[0].Unsent == 1 })
	heal := failCount(t, e)
	w.inSpace(t, e, func(sp *space.Space) error {
		_, err := sp.Create(space.Author{}, space.CreateInput{Body: theirs + "\n"})
		return err
	})
	time.Sleep(300 * time.Millisecond)
	if n := e.State().Spaces[0].Unsent; n != 1 {
		t.Fatalf("%d: it was counted", n)
	}
	return w, e, heal
}

// A count that failed is made again by itself.
func TestACountThatFailedIsMadeAgain(t *testing.T) {
	t.Parallel()
	_, e, heal := secondUnseen(t)
	heal()
	end := time.Now().Add(20 * time.Second)
	for e.State().Spaces[0].Unsent != 2 {
		if time.Now().After(end) {
			t.Fatalf("still %d", e.State().Spaces[0].Unsent)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

// So it is of a space that nobody has open any more.
func TestACountThatFailedIsMadeAgainWhenTheSpaceIsClosed(t *testing.T) {
	t.Parallel()
	w, e, heal := secondUnseen(t)
	if err := e.mgr.Retire(t.Context(), w.bo.ID); err != nil {
		t.Fatal(err)
	}
	e.mgr.Restore(w.bo.ID)
	heal()
	until(t, e, "counted", func(s State) bool { return s.Spaces[0].Unsent == 2 })
}

// agree is a person who is shown what is not sent, and wants it deleted.
func agree(t *testing.T, e *Engine) {
	t.Helper()
	say := func(of string) {
		var got struct{ Seen string }
		body := `{"unknown": true}`
		if ask(t, e.Handle, "GET", of, nil, &got) == 200 {
			if got.Seen == "" {
				return // nothing would be lost
			}
			body = `{"seen": "` + got.Seen + `"}`
		}
		if code := ask(t, e.Handle, "POST", of+"/seen", body, nil); code != 200 {
			t.Fatalf("%s: %d", of, code)
		}
	}
	for _, s := range e.State().Spaces {
		say("/api/copies/" + s.Space + "/unsent")
	}
	say("/api/unsent")
}
