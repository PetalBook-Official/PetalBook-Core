package copies_test

import (
	"os"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// rich is a pair with every kind of change waiting on both sides: on the
// device an edit, a new page, a rename, a deletion and a file that cannot go;
// on the server an edit of the same page, another, and a new page.
type rich struct {
	*pair
	page, moved, gone, still string
}

// held is the path of the file in m that is too large to go.
func held(m map[string]string) string {
	for p := range m {
		if strings.HasPrefix(p, "assets/") && strings.Contains(p, "/huge") {
			return p
		}
	}
	return ""
}

func newRich(t *testing.T) *rich {
	t.Helper()
	r := &rich{}
	r.pair = newPair(t, func(sp *space.Space) {
		r.page = create(t, sp, "Page", text)
		r.moved = create(t, sp, "Moved", "a page that moves\n")
		r.gone = create(t, sp, "Gone", "a page that goes\n")
		r.still = create(t, sp, "Still", "a page nobody touches\n")
	})
	r.sp.MaxFile = 4000
	r.a.close() // so that the limit is read again
	r.a.gone = false
	r.a.open()
	r.change(t, r.a, r.ia)
	return r
}

func (r *rich) change(t *testing.T, d *device, id string) {
	t.Helper()
	d.edit(id, r.page, add("typed on the device\n"))
	d.create(id, "Device page", "made on the device\n")
	d.in(id, func(sp *space.Space) {
		if _, err := sp.Move(space.Author{}, r.moved, "Folder"); err != nil {
			t.Fatal(err)
		}
		if err := sp.Delete(space.Author{}, r.gone); err != nil {
			t.Fatal(err)
		}
		if _, err := sp.PutAsset(space.Author{}, r.page, "huge.bin", []byte(strings.Repeat("x", 5000))); err != nil {
			t.Fatal(err)
		}
	})
	edit(t, r.sp.Sp(), r.page, func(b string) string { return "written on the web\n" + b })
	create(t, r.sp.Sp(), "Web page", "made on the web\n")
	r.sp.Tip()
	// And one more just before the change comes, so that the answer has
	// something new as well.
	r.srv.Next(copiestest.Apply, copiestest.Fault{Before: func() { edit(t, r.sp.Sp(), r.still, add("written while it was sent\n")) }})
}

// whole syncs the device until it is quiet and checks that nothing of either
// side is lost, doubled or undone.
func (r *rich) whole(t *testing.T, d *device) {
	t.Helper()
	for range 2 {
		d.pass(time.Hour)
		d.sync(r.ia)
	}
	r.b.sync(r.ib)
	r.b.same(r.ib, r.sp)
	want := map[string]string{
		"Page.md":         "written on the web\n" + text + "typed on the device\n",
		"Device page.md":  "made on the device\n",
		"Web page.md":     "made on the web\n",
		"Folder/Moved.md": "a page that moves\n",
		"Still.md":        "a page nobody touches\nwritten while it was sent\n",
	}
	got := files(t, r.sp.Root)
	for p, b := range want {
		if !strings.HasSuffix(got[p], "---\n"+b) && !strings.HasSuffix(got[p], "---\n\n"+b) {
			t.Errorf("%s on the server: %q", p, got[p])
		}
	}
	for p := range got {
		if _, ok := want[p]; !ok && !strings.HasPrefix(p, ".petalbook/") {
			t.Errorf("%s is on the server", p)
		}
	}
	// The held file stays where it is.
	here := files(t, d.svc.Root(r.ia))
	big := held(here)
	if len(here[big]) != 5000 {
		t.Errorf("the held file has %d bytes", len(here[big]))
	}
	delete(here, big)
	for p, b := range got {
		if here[p] != b {
			t.Errorf("%s:\nserver %q\ndevice %q", p, b, here[p])
		}
	}
	if len(here) != len(got) {
		t.Errorf("%d files here, %d there", len(here), len(got))
	}
	s := d.status(r.ia)
	if s.State != copies.StateUnsent || s.Unsent != 1 || len(s.Held) != 1 || s.Held[0].Path != big || s.Held[0].Reason != copies.HeldTooLarge {
		t.Errorf("%+v", s)
	}
	if d.svc.Pending(r.ia) || d.svc.Shared(r.ia) != r.sp.Tip() {
		t.Error("something is still on its way")
	}
}

func TestHeldAndSettled(t *testing.T) {
	t.Parallel()
	r := newRich(t)
	r.a.sync(r.ia)
	r.whole(t, r.a)
}

var syncSteps = []string{"repaired", "fetched", "move noted", "moved", "joined", "cut", "saved", "staged", "answered", "accepted", "settled"}

// Killed at any step of a sync, and again at any step of what follows, the
// device ends with everything, once.
func TestSyncKilled(t *testing.T) {
	t.Parallel()
	needsKill(t)
	for _, step := range syncSteps {
		for nth := 1; nth <= 2; nth++ {
			t.Run(step+"/"+string(rune('0'+nth)), func(t *testing.T) {
				t.Parallel()
				r := newRich(t)
				d := r.a.killAt(step, nth, func() { r.a.svc.SyncNow(t.Context(), r.ia) })
				if d == nil {
					if nth == 1 {
						t.Fatal("the step was not reached")
					}
					return // it comes once in a sync
				}
				// And again, at whatever comes first of the recovery.
				if e := d.killAt(map[string]string{"move noted": "move finished", "answered": "accepted", "saved": "answered"}[step], 1, func() { d.svc.SyncNow(t.Context(), r.ia) }); e != nil {
					d = e
				}
				if e := d.killAt("fetched", 1, func() { d.svc.SyncNow(t.Context(), r.ia) }); e != nil {
					d = e
				}
				r.whole(t, d)
			})
		}
	}
}

// The files of a copy are in the middle of a move when the process ends: some
// new, some old, Git's lock still there.
func TestKilledInTheMiddleOfAMove(t *testing.T) {
	t.Parallel()
	needsKill(t)
	for nth := 1; nth <= 2; nth++ {
		t.Run(string(rune('0'+nth)), func(t *testing.T) {
			t.Parallel()
			r := newRich(t)
			d := r.a.killAt("move noted", nth, func() { r.a.svc.SyncNow(t.Context(), r.ia) })
			if d == nil {
				t.Fatal("not reached")
			}
			// The page of the web is there already, and one page is half gone.
			root := d.svc.Root(r.ia)
			write(t, root+"/.git/index.lock", "")
			long := time.Now().Add(-time.Hour) // a young one may be a Git at work, and is waited for
			if err := os.Chtimes(root+"/.git/index.lock", long, long); err != nil {
				t.Fatal(err)
			}
			tip := copiestest.Git(t, root, "rev-parse", "refs/remotes/origin/main")
			write(t, root+"/Web page.md", copiestest.Git(t, root, "show", tip+":Web page.md")+"\n")
			r.whole(t, d)
		})
	}
}

// What was cut and saved cannot be read any more: a disk that lost it.
func TestTheCutIsLost(t *testing.T) {
	t.Parallel()
	needsKill(t)
	for _, step := range []string{"saved", "answered", "accepted"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			r := newRich(t)
			var before map[string]string
			r.a.onStep(nil)
			before = files(t, r.a.svc.Root(r.ia)+"/.git/objects")
			d := r.a.killAt(step, 1, func() { r.a.svc.SyncNow(t.Context(), r.ia) })
			if d == nil {
				t.Fatal("not reached")
			}
			cut := d.svc.Cut(r.ia)
			loose := "/.git/objects/" + cut[:2] + "/" + cut[2:]
			if before[cut[:2]+"/"+cut[2:]] != "" {
				t.Fatal("the cut is older than the sync")
			}
			remove(t, d.svc.Root(r.ia)+loose)
			r.whole(t, d)
		})
	}
}

// No room on the disk at a step: the sync fails, nothing is lost, and with room
// again it goes on.
func TestSyncWithoutRoom(t *testing.T) {
	t.Parallel()
	r := newRich(t)
	r.a.setFree(1 << 20)
	r.srv.Reset()
	r.a.svc.SyncNow(t.Context(), r.ia)
	if n := r.srv.Count(copiestest.Pack); n != 0 {
		t.Errorf("%d fetches without room", n)
	}
	// What is written can still go.
	if n := r.srv.Count(copiestest.Apply); n != 1 {
		t.Errorf("%d applies", n)
	}
	has(t, r.sp.Root, "typed on the device")
	r.a.edit(r.ia, r.page, add("typed later\n"))
	r.a.svc.SyncNow(t.Context(), r.ia)
	r.a.create(r.ia, "Another", "another page\n")
	r.a.svc.SyncNow(t.Context(), r.ia)
	has(t, r.sp.Root, "another page")
	for p := range files(t, r.sp.Root) {
		// The page that went once waits: sent on what this device knows of it,
		// it would be a conflict every time.
		if strings.Contains(p, "conflict") {
			t.Errorf("%s on the server", p)
		}
	}
	r.a.setFree(1 << 40)
	r.a.sync(r.ia)
	r.a.sync(r.ia)
	has(t, r.sp.Root, "typed later")
	if got := r.a.body(r.ia, r.page); got != "written on the web\n"+text+"typed on the device\ntyped later\n" {
		t.Errorf("%q", got)
	}
}
