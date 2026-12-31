package copies_test

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// Paused at any step, the service stops soon: after that nothing is asked and
// nothing is written. It is no failure, and what follows goes on from there.
func TestPausedAnywhere(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"make:row", "make:registered", "take:asked", "take:received", "take:batch", "take:placed", "make:filled"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			k := newKept(t, 120, 30_000).noted(t)
			paused := make(chan error, 1)
			k.d.onStep(func(name string) {
				if name != step {
					return
				}
				k.d.onStep(nil)
				go func() { paused <- k.d.svc.Pause(context.Background()) }()
				for !k.d.svc.Paused() { // until it is paused
					time.Sleep(time.Millisecond)
				}
			})
			done := make(chan struct{})
			go func() { defer close(done); k.d.svc.Poll() }()
			select {
			case err := <-paused:
				if err != nil {
					t.Fatal(err)
				}
			case <-time.After(time.Minute):
				t.Fatal("it does not stop")
			}
			k.srv.Reset()
			was := sizes(t, k.d.dir)
			if err := k.d.svc.Pause(t.Context()); err != nil {
				t.Errorf("paused twice: %v", err)
			}
			<-done
			k.d.pass(time.Hour)
			k.d.svc.Poll()
			if err := k.d.svc.SyncNow(t.Context(), k.id); !errors.Is(err, copies.ErrPaused) {
				t.Errorf("asked for by hand: %v", err)
			}
			if n := k.srv.Count(""); n != 0 {
				t.Errorf("%d requests while it is paused", n)
			}
			if now := sizes(t, k.d.dir); now != was {
				t.Errorf("written while it is paused:\n%s\n%s", was, now)
			}
			if s := k.d.status(k.id); s.Error != "" || !s.Next.IsZero() {
				t.Errorf("it counts as a failure: %+v", s)
			}
			k.d.svc.Resume()
			k.d.svc.Poll()
			k.d.svc.Poll()
			k.whole(t, k.d)
		})
	}
}

// sizes are the files below a folder with their sizes and times.
func sizes(t *testing.T, dir string) string {
	t.Helper()
	var out strings.Builder
	if err := filepath.WalkDir(dir, func(p string, e fs.DirEntry, err error) error {
		if err != nil || e.IsDir() {
			return err
		}
		fi, err := e.Info()
		if err == nil {
			out.WriteString(p + " " + fi.ModTime().Format(time.RFC3339Nano) + "\n")
		}
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return out.String()
}

// A round, a change and an attachment stop too, and what a server asked to wait
// for is still waited for.
func TestPausedWhileItAsks(t *testing.T) {
	t.Parallel()
	k := newKept(t, 3, 100).keep(t)
	for _, route := range []string{copiestest.Heads, copiestest.Changes} {
		edit(t, k.sp.Sp(), k.pages[0], add("more\n"))
		asked := make(chan struct{})
		k.srv.Next(route, copiestest.Fault{CutAt: 5, Stall: true, Before: func() { close(asked) }})
		k.d.pass(time.Hour)
		done := make(chan struct{})
		go func() { defer close(done); k.d.svc.Poll() }()
		<-asked
		ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
		if err := k.d.svc.Pause(ctx); err != nil {
			t.Fatalf("%s: %v", route, err)
		}
		cancel()
		<-done
		if s := k.d.status(k.id); s.Error != "" || s.State == copies.StateOffline || s.State == copies.StateSyncing {
			t.Errorf("%s: %+v", route, s)
		}
		k.d.svc.Resume()
		k.d.svc.Poll()
		k.whole(t, k.d)
	}
	k.srv.Next(copiestest.Heads, copiestest.Fault{Status: 429, Code: "rate_limited", RetryAfter: 600})
	k.d.pass(time.Hour)
	k.d.svc.Poll()
	if s := k.d.status(k.id); s.Next.Sub(k.d.now()) < 9*time.Minute {
		t.Errorf("%+v", s)
	}
	if err := k.d.svc.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	k.d.svc.Resume()
	k.srv.Reset()
	k.d.svc.Poll()
	if n := k.srv.Count(""); n != 0 {
		t.Errorf("asked %d times before that", n)
	}
	k.d.pass(11 * time.Minute)
	k.d.svc.Poll()
	if n := k.srv.Count(copiestest.Heads); n != 1 {
		t.Errorf("asked %d times after that", n)
	}
}

// A server that refuses is asked ever more seldom, and once when the network is
// back.
func TestASimulatedDayOfRefusals(t *testing.T) {
	t.Parallel()
	k := newKept(t, 2, 100).keep(t)
	k.srv.Always(copiestest.Heads, copiestest.Fault{Status: 503, Code: "unavailable"})
	k.srv.Reset()
	for range 24 * 60 {
		k.d.pass(time.Minute)
		k.d.svc.Poll()
	}
	if n := k.srv.Count(""); n < 20 || n > 70 {
		t.Errorf("%d requests in a day", n)
	}
	k.srv.Always(copiestest.Heads, copiestest.Fault{Drop: "before"})
	k.d.pass(time.Hour)
	k.d.svc.Poll()
	k.srv.Always(copiestest.Heads, copiestest.Fault{})
	k.srv.Reset()
	k.d.svc.Hint(copies.NetworkBack)
	k.d.svc.Poll()
	k.d.svc.Poll()
	if n := k.srv.Count(copiestest.Heads); n != 1 {
		t.Errorf("asked %d times when the network was back", n)
	}
	k.whole(t, k.d)
}

// The app's own sign-in: no server is asked to note the account, and its token
// is in no file.
func TestTheAppsSignIn(t *testing.T) {
	t.Parallel()
	k := newKept(t, 3, 100)
	k.d.close()
	k.d.app, k.d.gone = &secret{[]string{k.tok}}, false
	k.d.open()
	k.srv.Reset()
	a, err := k.d.svc.ConnectWith(t.Context(), k.srv.URL, "bo", "Bo")
	if err != nil || k.srv.Count("") != 0 {
		t.Fatalf("%+v %v, %d requests", a, err, k.srv.Count(""))
	}
	list, err := k.d.svc.Offers(t.Context(), a.ID)
	if err != nil || len(list) != 1 || list[0].Space != k.sp.ID {
		t.Fatalf("%+v %v", list, err)
	}
	if k.id, err = k.d.svc.Keep(t.Context(), a.ID, k.sp.ID); err != nil {
		t.Fatal(err)
	}
	k.d.sync(k.id)
	k.whole(t, k.d)
	k.d.restart()
	if b, err := k.d.svc.ConnectWith(t.Context(), k.srv.URL, "bo", "Bo"); err != nil || b != a || len(k.d.svc.Accounts()) != 1 {
		t.Errorf("again: %+v %v", b, err)
	}
	filepath.WalkDir(k.d.dir, func(p string, e fs.DirEntry, err error) error {
		if err == nil && !e.IsDir() {
			if b, _ := os.ReadFile(p); strings.Contains(string(b), k.tok) {
				t.Errorf("the token is in %s", p)
			}
		}
		return nil
	})
	// It ends: what is here can be read. Signed in again, it goes on.
	k.srv.Credential(k.tok, func(c *copiestest.Credential) { c.Ended = true })
	k.d.pass(time.Hour)
	k.d.svc.Poll()
	if s := k.d.status(k.id); s.State != copies.StateReadOnly || s.Reason != copies.ReasonSignedOut {
		t.Errorf("ended: %+v", s)
	}
	k.d.in(k.id, func(*space.Space) {})
	k.srv.Credential(k.tok, func(c *copiestest.Credential) { c.Ended = false })
	if _, err := k.d.svc.ConnectWith(t.Context(), k.srv.URL, "bo", "Bo"); err != nil {
		t.Fatal(err)
	}
	k.d.svc.Poll()
	k.whole(t, k.d)
	k.d.svc.LetGo(t.Context(), a.ID)
	if k.srv.Registered(k.sp.ID) != "" {
		t.Error("the server was not told that the copy is let go")
	}
}

// The network comes back while a request still fails for want of it: that is
// heard, and not covered by the wait after the failure.
func TestAHintWhileItAsks(t *testing.T) {
	t.Parallel()
	for name, hint := range map[string]copies.Hint{"network": copies.NetworkBack, "in front": copies.WindowSwitched} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			k := newKept(t, 2, 100).keep(t)
			k.srv.Next(copiestest.Heads, copiestest.Fault{Drop: "before", Before: func() { k.d.svc.Hint(hint) }})
			k.d.pass(time.Hour)
			k.d.svc.Poll()
			k.srv.Reset()
			k.d.svc.Poll()
			if n := k.srv.Count(copiestest.Heads); n != 1 {
				t.Errorf("asked %d times after it", n)
			}
			k.whole(t, k.d)

			// The same for a first copy, which asks for itself.
			sp := k.srv.AddSpace("SPACE00009", "Other", "bo", false)
			id, err := k.d.svc.Keep(t.Context(), k.d.svc.Accounts()[0].ID, sp.ID)
			if err != nil {
				t.Fatal(err)
			}
			k.srv.Next(copiestest.Changes, copiestest.Fault{Drop: "before", Before: func() { k.d.svc.Hint(hint) }})
			k.d.svc.Poll()
			k.d.svc.Poll()
			if s := k.d.status(id); s.State != copies.StateOK {
				t.Errorf("%+v", s)
			}
		})
	}
}

// With a sign-in that may be new every copy is registered again, each once: what
// is left goes on after a failure, and after a start.
func TestTakenUpWithANewSignIn(t *testing.T) {
	t.Parallel()
	k := newKept(t, 1, 100)
	k.d.close()
	k.d.app, k.d.gone = &secret{[]string{k.tok}}, false
	k.d.open()
	connect := func() string {
		a, err := k.d.svc.ConnectWith(t.Context(), k.srv.URL, "bo", "Bo")
		if err != nil {
			t.Fatal(err)
		}
		return a.ID
	}
	a := connect()
	for _, sp := range []string{k.sp.ID, k.srv.AddSpace("SPACE00002", "Two", "bo", false).ID, k.srv.AddSpace("SPACE00003", "Three", "bo", false).ID} {
		id, err := k.d.svc.Keep(t.Context(), a, sp)
		if err != nil {
			t.Fatal(err)
		}
		k.d.sync(id)
	}
	k.d.svc.Poll()
	round := func(want int) {
		t.Helper()
		k.srv.Reset()
		k.d.pass(time.Hour)
		k.d.svc.Poll()
		if n := k.srv.Count(copiestest.Register); n != want {
			t.Errorf("%d registered, not %d", n, want)
		}
	}
	round(0)
	connect()
	k.srv.Next(copiestest.Register, copiestest.Fault{}, copiestest.Fault{Status: 429, Code: "rate_limited"})
	round(2)
	k.srv.Next(copiestest.Register, copiestest.Fault{Drop: "before"})
	round(1) // the next would meet the same
	k.d.restart()
	round(3) // how far it was is not written down
	round(0)
	k.d.restart()
	round(0)
	// The sign-in ends, and the token is good again: of another one, it may be.
	k.srv.Credential(k.tok, func(c *copiestest.Credential) { c.Ended = true })
	round(0)
	k.srv.Credential(k.tok, func(c *copiestest.Credential) { c.Ended = false })
	k.srv.Reset()
	k.d.pass(time.Hour)
	k.d.svc.Poll()
	k.d.svc.Poll()
	if n := k.srv.Count(copiestest.Register); n != 3 {
		t.Errorf("%d registered after it had ended", n)
	}
}
