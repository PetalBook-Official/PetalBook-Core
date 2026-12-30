package phone

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
)

// loseFiles ends the engine, takes these files of the account away, and starts
// again.
func (w *writer) loseFiles(t *testing.T, names ...string) {
	t.Helper()
	if err := w.e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	for _, n := range names {
		if err := os.RemoveAll(filepath.Join(w.e.root, n)); err != nil {
			t.Fatal(err)
		}
	}
	w.start(t)
}

// The list of the copies is lost with something unsent on the disk, and the space
// is kept again: it has the same id, so what is not sent is its own again. Until
// the copy is whole, and when it cannot be made, that goes only at the person's
// word.
func TestKeptAgainWithSomethingUnsent(t *testing.T) {
	t.Parallel()
	refusal := map[string]copiestest.Fault{
		"not now":   {Status: 503, Code: "unavailable"},
		"refused":   {Status: 403, Code: "no_permission"},
		"not known": {Status: 404, Code: "not_found"},
	}
	list := []string{"local.db", "local.db-wal", "local.db-shm"}
	for name, lost := range map[string][]string{"the list": list, "the list and what the server has": append([]string{"state/SPACE00001"}, list...)} {
		for answer, f := range refusal {
			t.Run(name+", "+answer, func(t *testing.T) {
				t.Parallel()
				a := newWriter(t)
				a.sent.off.Store(true)
				a.replace(t, a.page1(), "grows", mine)
				a.loseFiles(t, lost...)
				a.sent.off.Store(false)
				a.srv.Always("changes", f)
				a.srv.Always(copiestest.Changes, f)
				if _, err := a.e.Keep(t.Context(), a.bo.ID); err != nil {
					t.Fatal(err)
				}
				if err := a.e.SyncNow(t.Context()); err == nil {
					t.Fatal("the copy was made")
				}
				s := until(t, a.e, "not made", func(s State) bool { return len(s.Spaces) == 1 && !done(s) && s.Spaces[0].Reason != "" }) // (it is tried again meanwhile)
				if want := map[string]string{"not now": ReasonWaiting, "refused": copies.ReasonNoPermission, "not known": copies.ReasonGone}[answer]; s.Spaces[0].Reason != want {
					t.Errorf("%+v", s)
				}
				here := func(what string) {
					t.Helper()
					if len(holding(t, a.dir, mine)) == 0 {
						t.Fatalf("%s: the text is nowhere", what)
					}
				}
				here("not made")
				if err := a.e.SignOut(t.Context(), copies.NotAsked, ""); !errors.Is(err, copies.ErrUnsent) {
					t.Errorf("signed out: %v", err)
				}
				here("signed out")
				if err := a.e.SignOut(t.Context(), copies.SendFirst, ""); err == nil {
					t.Error("signed out, and nothing was sent")
				}
				here("to be sent")
				if err := a.e.Drop(t.Context(), a.bo.ID, false); !errors.Is(err, copies.ErrUnsent) {
					t.Errorf("dropped: %v", err)
				}
				here("dropped")
				to := t.TempDir()
				if err := a.e.Export(t.Context(), a.bo.ID, filepath.Join(to, "one")); err != nil {
					t.Error(err)
				}
				if got := holding(t, filepath.Join(to, "one"), mine); len(got) != 1 {
					t.Errorf("exported: %q", got)
				}
				if err := a.e.SignOut(t.Context(), copies.ExportFirst, filepath.Join(to, "all")); err != nil {
					t.Fatal(err)
				}
				if got := holding(t, filepath.Join(to, "all"), mine); len(got) != 1 {
					t.Errorf("exported at the sign-out: %q", got)
				}
			})
		}
	}
	t.Run("dropped at a word", func(t *testing.T) {
		t.Parallel()
		a := newWriter(t)
		a.sent.off.Store(true)
		a.replace(t, a.page1(), "grows", mine)
		a.loseFiles(t, list...)
		a.sent.off.Store(false)
		a.srv.Always(copiestest.Changes, refusal["refused"])
		if _, err := a.e.Keep(t.Context(), a.bo.ID); err != nil {
			t.Fatal(err)
		}
		a.e.SyncNow(t.Context())
		agree(t, a.e)
		if err := a.e.Drop(t.Context(), a.bo.ID, true); err != nil {
			t.Fatal(err)
		}
		if got := holding(t, a.dir, mine); len(got) != 0 {
			t.Errorf("left: %q", got)
		}
		// With nothing of its own, a copy that may not be kept leaves no trace.
		if _, err := a.e.Keep(t.Context(), a.bo.ID); err != nil {
			t.Fatal(err)
		}
		a.e.SyncNow(t.Context())
		until(t, a.e, "gone", none)
	})
	t.Run("the sign-in ends", func(t *testing.T) {
		t.Parallel()
		a := newWriter(t)
		a.sent.off.Store(true)
		a.replace(t, a.page1(), "grows", mine)
		a.loseFiles(t, list...)
		a.sent.off.Store(false)
		a.srv.Always(copiestest.Changes, refusal["not now"])
		if _, err := a.e.Keep(t.Context(), a.bo.ID); err != nil {
			t.Fatal(err)
		}
		release := copies.ReleaseCopies
		a.srv.Credential(a.boApp.tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &release })
		a.boApp.set("", &Ended{Code: "unauthorized", Copies: copies.ReleaseCopies})
		if err := a.e.SyncNow(t.Context()); err == nil {
			t.Fatal("in step")
		}
		if s := a.e.State(); len(s.Spaces) != 1 || len(holding(t, a.dir, mine)) == 0 {
			t.Errorf("%+v, and the text in %q", s, holding(t, a.dir, mine))
		}
	})
	// What was written goes out on a metered network too, and the copy is made for it.
	for _, metered := range []bool{false, true} {
		name := ""
		if metered {
			name = ", metered"
		}
		t.Run("made"+name, func(t *testing.T) {
			t.Parallel()
			a := newWriter(t)
			a.sent.off.Store(true)
			a.replace(t, a.page1(), "grows", mine)
			a.loseFiles(t, list...)
			a.sent.off.Store(false)
			a.e.Metered(metered)
			if _, err := a.e.Keep(t.Context(), a.bo.ID); err != nil {
				t.Fatal(err)
			}
			until(t, a.e, "whole and sent", func(s State) bool { // nobody asks for it
				a.bo.Tip()
				return done(s) && len(holding(t, a.bo.Root, mine)) > 0
			})
			a.inStep(t)
		})
		t.Run("sent at the sign-out"+name, func(t *testing.T) {
			t.Parallel()
			a := newWriter(t)
			a.sent.off.Store(true)
			a.replace(t, a.page1(), "grows", mine)
			a.loseFiles(t, list...)
			a.sent.off.Store(false)
			a.e.Metered(metered)
			if _, err := a.e.Keep(t.Context(), a.bo.ID); err != nil {
				t.Fatal(err)
			}
			if err := a.e.SignOut(t.Context(), copies.SendFirst, ""); err != nil {
				t.Fatal(err)
			}
			a.bo.Tip()
			if len(holding(t, a.bo.Root, mine)) == 0 {
				t.Error("the text is not at the server")
			}
		})
	}
	t.Run("made after a start, metered", func(t *testing.T) {
		t.Parallel()
		a := newWriter(t)
		a.sent.off.Store(true)
		a.replace(t, a.page1(), "grows", mine)
		a.loseFiles(t, list...)
		a.sent.off.Store(false)
		a.srv.Always(copiestest.Changes, refusal["not now"])
		if _, err := a.e.Keep(t.Context(), a.bo.ID); err != nil {
			t.Fatal(err)
		}
		if err := a.e.SyncNow(t.Context()); err == nil {
			t.Fatal("the copy was made")
		}
		a.restart(t)
		a.e.Metered(true)
		a.srv.Always(copiestest.Changes, copiestest.Fault{})
		if err := a.e.SyncNow(t.Context()); err != nil {
			t.Fatal(err)
		}
		a.bo.Tip()
		if len(holding(t, a.bo.Root, mine)) == 0 {
			t.Error("the text is not at the server")
		}
	})
}
