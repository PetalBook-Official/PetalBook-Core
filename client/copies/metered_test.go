package copies_test

import (
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// waits fails unless the first copy waits for a network that is not metered, and
// nothing shows a failure.
func (k *kept) waits(t *testing.T) copies.Status {
	t.Helper()
	s := k.d.status(k.id)
	if s.State != copies.StateMaking || s.Reason != copies.ReasonWaitsForWifi || s.Error != "" || !s.Next.IsZero() {
		t.Errorf("it does not wait for Wi-Fi: %+v", s)
	}
	return s
}

// On a metered network no first copy begins, by itself or by hand; it begins at
// once when that ends.
func TestAFirstCopyWaitsForWifi(t *testing.T) {
	t.Parallel()
	k := newKept(t, 3, 100)
	k.d.svc.Metered(true)
	k.noted(t)
	k.srv.Reset()
	k.d.svc.Poll()
	k.d.pass(time.Hour)
	k.d.svc.Poll()
	if err := k.d.svc.SyncNow(t.Context(), k.id); err != nil {
		t.Errorf("by hand: %v", err)
	}
	if n := k.srv.Count(""); n != 0 {
		t.Errorf("%d requests", n)
	}
	k.waits(t)
	k.d.svc.Metered(false)
	k.d.svc.Poll()
	k.whole(t, k.d)
}

// A first copy that runs stops when the network becomes metered, and later goes
// on from what it has.
func TestAFirstCopyStopsForWifi(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"make:registered", "take:received", "take:batch"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			k := newKept(t, 120, 30_000).noted(t)
			k.d.onStep(func(name string) {
				if name == step {
					k.d.onStep(nil)
					k.d.svc.Metered(true)
				}
			})
			k.srv.Reset()
			k.d.svc.Poll()
			k.waits(t)
			_, first := k.srv.Bytes()
			k.srv.Reset()
			k.d.pass(time.Hour)
			k.d.svc.Poll()
			if n := k.srv.Count(""); n != 0 {
				t.Errorf("%d requests while it waits", n)
			}
			k.d.svc.Metered(false)
			k.d.svc.Poll()
			k.whole(t, k.d)
			if _, out := k.srv.Bytes(); step == "take:batch" && out > 100_000 {
				t.Errorf("%d bytes came again, after %d", out, first)
			} else if step == "take:received" && out > 3_000_000 {
				t.Errorf("%d bytes after the first step", out)
			}
		})
	}
}

// Everything but a first copy goes on: changes, and an attachment that a person
// opens. After a start that is told of a metered network it is the same.
func TestTheRestGoesOnWhenMetered(t *testing.T) {
	t.Parallel()
	k := newKept(t, 3, 100).keep(t)
	k.d.svc.Metered(true)
	create(t, k.sp.Sp(), "Written meanwhile", "text\n")
	k.d.pass(time.Hour)
	k.d.svc.Poll()
	k.whole(t, k.d)

	sp := k.srv.AddSpace("SPACE00009", "Other", "bo", true)
	sp.PutAsset("a.png", "picture")
	id, err := k.d.svc.Keep(t.Context(), k.d.svc.Accounts()[0].ID, sp.ID)
	if err != nil {
		t.Fatal(err)
	}
	k.d.metered = true
	k.d.restart()
	k.srv.Reset()
	k.d.svc.Poll()
	if n := k.srv.Count(copiestest.Register) + k.srv.Count(copiestest.Changes); n != 0 {
		t.Errorf("%d requests of a first copy after a start", n)
	}
	if s := k.d.status(id); s.State != copies.StateMaking || s.Reason != copies.ReasonWaitsForWifi {
		t.Errorf("%+v", s)
	}
	k.d.metered = false
	k.d.svc.Metered(false)
	k.d.svc.Poll()
	k.d.svc.Metered(true)
	k.d.in(id, func(sp *space.Space) {
		if text, err := read(t, sp, "assets/a.png"); err != nil || text != "picture" {
			t.Errorf("an attachment that is opened: %q %v", text, err)
		}
	})
}

// The network is back: a first copy that waits after a lost connection or a 503
// is tried at once, also when the account is not taken to be offline. What the
// server asked to wait for is waited for.
func TestAFirstCopyWhenTheNetworkIsBack(t *testing.T) {
	t.Parallel()
	for name, fault := range map[string]copiestest.Fault{
		"lost":        {Drop: "before"},
		"503":         {Status: 503, Code: "unavailable"},
		"retry-after": {Status: 503, Code: "unavailable", RetryAfter: 600},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			k := newKept(t, 2, 100).keep(t)
			sp := k.srv.AddSpace("SPACE00009", "Other", "bo", false)
			id, err := k.d.svc.Keep(t.Context(), k.d.svc.Accounts()[0].ID, sp.ID)
			if err != nil {
				t.Fatal(err)
			}
			k.srv.Next(copiestest.Register, fault)
			k.d.svc.Poll()
			// The other copy is answered: the account is not offline.
			if err := k.d.svc.SyncNow(t.Context(), k.id); err != nil {
				t.Fatal(err)
			}
			k.srv.Reset()
			k.d.svc.Hint(copies.NetworkBack)
			k.d.svc.Poll()
			k.d.svc.Poll()
			if fault.RetryAfter == 0 {
				if s := k.d.status(id); s.State != copies.StateOK {
					t.Errorf("not tried at once: %+v", s)
				}
				return
			}
			if n := k.srv.Count(copiestest.Register); n != 0 {
				t.Errorf("tried %d times before the server said", n)
			}
			k.d.pass(11 * time.Minute)
			k.d.svc.Poll()
			if s := k.d.status(id); s.State != copies.StateOK {
				t.Errorf("%+v", s)
			}
		})
	}
}

// A copy with Git has nothing to go on from: one whose fetch has begun is let
// end, not thrown away.
func TestACopyWithGitThatRunsIsLetEnd(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", false)
	create(t, sp.Sp(), "Hello", "one\n")
	sp.Tip()
	d := newDevice(t)
	d.onStep(func(name string) {
		if name == "make:init" {
			d.onStep(nil)
			d.svc.Metered(true)
		}
	})
	id := d.keep(srv, srv.Token("bo"), sp.ID)
	d.same(id, sp)
}
