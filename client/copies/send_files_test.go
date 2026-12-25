package copies_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
)

// writing is a phone that may write, with a copy of a space of one page.
type writing struct {
	*kept
	page string
}

func newSender(t *testing.T) *writing {
	t.Helper()
	k := &kept{srv: copiestest.New(t)}
	k.sp = k.srv.AddSpace("SPACE00001", "Work", "bo", false)
	w := &writing{kept: k, page: create(t, k.sp.Sp(), "Page", text)}
	k.d, k.tok = newWriting(t), k.srv.Token("bo")
	k.keep(t)
	k.srv.Reset()
	return w
}

// commits is how many commits the server's space has.
func (w *writing) commits(t *testing.T) (n int) {
	t.Helper()
	w.sp.Tip()
	fmt.Sscan(git(t, w.sp.Root, "rev-list", "--count", "HEAD"), &n)
	return n
}

// soon has the service do what is due once the delay after a change is over.
func soon(d *device) {
	d.pass(time.Second)
	d.svc.Poll()
}

// What is written goes by itself after the usual delay, in one change with all of
// it, and what others wrote comes with the same sync.
func TestAPhoneSends(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	other := create(t, w.sp.Sp(), "Other", "other\n")
	w.sp.Tip()
	w.d.sync(w.id)
	was := w.commits(t)
	w.srv.Reset()
	w.d.edit(w.id, w.page, add("typed here\n"))
	made := w.d.create(w.id, "Made", "made here\n")
	w.d.in(w.id, func(sp *space.Space) {
		if err := sp.Delete(space.Author{}, other); err != nil {
			t.Fatal(err)
		}
	})
	if s := w.d.status(w.id); s.State != copies.StateUnsent {
		t.Errorf("before it went: %+v", s)
	}
	soon(w.d)
	if n := w.srv.Count(copiestest.Apply); n != 1 {
		t.Errorf("%d changes were sent", n)
	}
	if n := w.commits(t); n != was+1 {
		t.Errorf("%d commits were made", n-was)
	}
	w.whole(t, w.d)
	if s := w.d.status(w.id); s.State != copies.StateOK {
		t.Errorf("after it went: %+v", s)
	}
	if got := bodyOf(t, w.sp.Sp(), made); got != "made here\n" {
		t.Errorf("%q", got)
	}
	// Nothing to do is nothing asked but where it is.
	w.srv.Reset()
	w.d.pass(time.Hour)
	w.d.svc.Poll()
	if n := w.srv.Count(""); n != 1 {
		t.Errorf("%d requests for nothing", n)
	}
}

// A folder without a page goes too, and its number is not one of what is left.
func TestAnEmptyFolderGoes(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	w.d.in(w.id, func(sp *space.Space) {
		if _, err := sp.CreateFolder(space.Author{}, "Empty"); err != nil {
			t.Fatal(err)
		}
	})
	soon(w.d)
	if u, err := w.d.svc.Unsent(t.Context(), w.id); err != nil || len(u.Items) != 0 {
		t.Errorf("%+v %v", u, err)
	}
	if s := w.d.status(w.id); s.State != copies.StateOK || s.Unsent != 0 || len(s.Held) != 0 {
		t.Errorf("%+v", s)
	}
	if _, err := os.Stat(filepath.Join(w.sp.Root, "Empty", ".gitkeep")); err != nil {
		t.Error(err)
	}
}

// What is written is counted at once, without a sync and without a network, and so
// is a draft when its owner says so; not while the service is paused, but then.
func TestWhatIsWrittenIsCounted(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	w.srv.Always("", copiestest.Fault{Drop: "before"})
	counts := func(n int) {
		t.Helper()
		for end := time.Now().Add(20 * time.Second); w.d.status(w.id).Unsent != n; time.Sleep(time.Millisecond) {
			if time.Now().After(end) {
				t.Fatalf("%+v, not %d", w.d.status(w.id), n)
			}
		}
	}
	draft := func(page string) {
		t.Helper()
		if _, err := userstate.PutDraft(t.Context(), w.d.state.Q(), userstate.Draft{SpaceID: w.id, PageID: page, UserID: userstate.LocalUserID, BaseRev: "x",
			Meta: `{"title":"Page"}`, Body: "a draft", Updated: time.Now()}, "", time.Hour, time.Hour); err != nil {
			t.Fatal(err)
		}
		w.d.svc.Recount(w.id)
	}
	w.d.edit(w.id, w.page, add("typed here\n"))
	counts(1)
	draft(w.page)
	made := w.d.create(w.id, "Made", "x\n")
	counts(2)
	w.d.restart()
	counts(2) // from the row: the space is not open
	if err := w.d.svc.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	w.d.create(w.id, "Another", "x\n")
	disk := sizes(t, w.d.dir)
	w.d.svc.Recount(w.id)
	time.Sleep(20 * time.Millisecond)
	if now := sizes(t, w.d.dir); now != disk || w.d.status(w.id).Unsent != 2 {
		t.Errorf("counted while it is paused")
	}
	w.d.svc.Resume()
	counts(3)
	// A draft that ends without a change is found by who asks for the list.
	w.d.in(w.id, func(sp *space.Space) {
		if err := sp.Delete(space.Author{}, made); err != nil {
			t.Fatal(err)
		}
	})
	draft("DRAFT00001")
	counts(3)
	if _, err := w.d.state.Q().Exec(t.Context(), `DELETE FROM drafts`); err != nil {
		t.Fatal(err)
	}
	if u, err := w.d.svc.Unsent(t.Context(), w.id); err != nil || len(u.Items) != 2 {
		t.Errorf("%+v %v", u, err)
	}
	counts(2)
}

// The request, or the answer, is lost: what was typed is there once, in one commit,
// also when more is typed before it goes again, and others write.
func TestTheAnswerToAPhoneIsLost(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		fault  copiestest.Fault
		forget bool
	}{
		"before the commit":           {copiestest.Fault{Drop: "before"}, false},
		"in the middle of the answer": {copiestest.Fault{Cut: true}, false},
		"after the commit":            {copiestest.Fault{Drop: "after"}, false},
		"and the server forgot it":    {copiestest.Fault{Drop: "after"}, true},
		"not the server's words":      {copiestest.Fault{Foreign: true}, false},
		"the server is busy":          {copiestest.Fault{Status: 503, Code: "unavailable"}, false},
		"not about these files": {copiestest.Fault{Body: func(b []byte) []byte {
			return []byte(strings.Replace(string(b), `"page":"`, `"page":"X`, 1))
		}}, false},
	} {
		for _, more := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s, more typed: %v", name, more), func(t *testing.T) {
				t.Parallel()
				w := newSender(t)
				was := w.commits(t)
				w.d.edit(w.id, w.page, add("typed once\n"))
				w.srv.Next(copiestest.Apply, c.fault)
				if err := w.d.svc.SyncNow(t.Context(), w.id); err == nil {
					t.Fatal("no error")
				}
				if u, err := w.d.svc.Unsent(t.Context(), w.id); err != nil || len(u.Items) != 1 {
					t.Errorf("%+v %v", u, err)
				}
				if c.forget {
					w.srv.ForgetApplies()
				}
				want, commits := text+"typed once\n", was+1
				if more {
					w.d.edit(w.id, w.page, add("typed later\n"))
					edit(t, w.sp.Sp(), w.page, func(b string) string { return "web\n" + b })
					want, commits = "web\n"+want+"typed later\n", was+3
				}
				w.d.restart()
				w.d.pass(time.Hour)
				w.d.svc.Poll()
				w.d.sync(w.id)
				w.whole(t, w.d)
				if got := w.d.body(w.id, w.page); got != want {
					t.Errorf("%q", got)
				}
				if n := w.commits(t); n != commits {
					t.Errorf("%d commits, not %d", n-was, commits-was)
				}
			})
		}
	}
}

// The process ends at any step of a sync that sends: the next start goes on by
// itself, and everything that was typed is there once, in one commit each time.
func TestAPhoneIsStoppedWhileItSends(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"send:noted", "send:answered", "send:settled", "take:asked", "take:received", "take:batch", "take:placed", "take:done"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			was := w.commits(t)
			w.d.edit(w.id, w.page, add("typed here\n"))
			edit(t, w.sp.Sp(), w.page, func(b string) string { return "web\n" + b })
			w.sp.Tip()
			d := w.d.killAt(step, 1, func() { w.d.svc.SyncNow(context.Background(), w.id) })
			if d == nil {
				if step == "take:batch" {
					t.Skip("only of a first copy")
				}
				t.Fatal("not reached")
			}
			if step == "send:noted" || step == "send:answered" {
				if s := d.status(w.id); s.State != copies.StateUnsent {
					t.Errorf("after the start: %+v", s)
				}
			}
			d.edit(w.id, w.page, add("after the start\n"))
			soon(d)
			d.sync(w.id)
			w.whole(t, d)
			if got := d.body(w.id, w.page); got != "web\n"+text+"typed here\nafter the start\n" {
				t.Errorf("%q", got)
			}
			if n := w.commits(t); n != was+3 {
				t.Errorf("%d commits", n-was)
			}
		})
	}
}

// What was not sent when the process ended goes with the next start, without a
// change that says so.
func TestAPhoneSendsAfterAStart(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	w.d.edit(w.id, w.page, add("typed here\n"))
	w.srv.Always(copiestest.Apply, copiestest.Fault{Drop: "before"})
	w.srv.Always(copiestest.Heads, copiestest.Fault{Drop: "before"})
	w.d.restart()
	if s := w.d.status(w.id); s.State != copies.StateUnsent {
		t.Errorf("%+v", s)
	}
	w.srv.Always(copiestest.Apply, copiestest.Fault{})
	w.srv.Always(copiestest.Heads, copiestest.Fault{})
	w.d.svc.Poll()
	w.whole(t, w.d)
	has(t, w.sp.Root, "typed here")
}

// Written at any step of a sync: it goes with the next one, which needs nobody to
// ask for it, and nothing of it is taken for what the server undid.
func TestWritingWhileAPhoneSends(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"send:noted", "send:answered", "send:settled", "take:asked", "take:received", "take:placed", "take:done"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			w.d.edit(w.id, w.page, add("before\n"))
			n := 0
			made := ""
			w.d.onStep(func(s string) {
				if s != step {
					return
				}
				if n++; n == 1 {
					w.d.edit(w.id, w.page, add("meanwhile\n"))
					made = w.d.create(w.id, "Meanwhile", "a page made meanwhile\n")
					edit(t, w.sp.Sp(), w.page, func(b string) string { return "web\n" + b })
				}
			})
			soon(w.d)
			if n != 1 {
				t.Fatalf("the step was reached %d times", n)
			}
			if c := w.srv.Count(copiestest.Apply); c != 1 {
				t.Errorf("%d changes in one sync", c)
			}
			soon(w.d)
			if c := w.srv.Count(copiestest.Apply); c != 2 {
				t.Errorf("%d changes after the second", c)
			}
			w.d.sync(w.id)
			w.whole(t, w.d)
			if got := w.d.body(w.id, w.page); got != "web\n"+text+"before\nmeanwhile\n" {
				t.Errorf("%q", got)
			}
			if got := bodyOf(t, w.sp.Sp(), made); got != "a page made meanwhile\n" {
				t.Errorf("%q", got)
			}
		})
	}
}

// Paused while it sends, it stops soon and asks and writes nothing more; then it
// goes on, and the change is made once.
func TestPausedWhileAPhoneSends(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"send:noted", "at the server", "send:answered", "send:settled"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			was := w.commits(t)
			w.d.edit(w.id, w.page, add("typed here\n"))
			paused := make(chan error, 1)
			resumed := make(chan struct{})
			pause := func() {
				go func() { paused <- w.d.svc.Pause(context.Background()) }()
				for !w.d.svc.Paused() {
					select {
					case <-resumed: // the server's side may come to look late
						return
					case <-time.After(time.Millisecond):
					}
				}
			}
			if step == "at the server" {
				w.srv.Next(copiestest.Apply, copiestest.Fault{Before: pause})
			}
			w.d.onStep(func(s string) {
				if s == step {
					w.d.onStep(nil)
					pause()
				}
			})
			if err := w.d.svc.SyncNow(t.Context(), w.id); !errors.Is(err, copies.ErrPaused) {
				t.Errorf("%v", err)
			}
			select {
			case err := <-paused:
				if err != nil {
					t.Fatal(err)
				}
			case <-time.After(time.Minute):
				t.Fatal("it does not stop")
			}
			w.srv.Reset()
			disk := sizes(t, w.d.dir)
			soon(w.d)
			if n := w.srv.Count(""); n != 0 {
				t.Errorf("%d requests while it is paused", n)
			}
			if now := sizes(t, w.d.dir); now != disk {
				t.Errorf("written while it is paused:\n%s\n%s", disk, now)
			}
			if s := w.d.status(w.id); s.Error != "" {
				t.Errorf("it counts as a failure: %+v", s)
			}
			w.d.svc.Resume()
			close(resumed)
			w.d.svc.Poll()
			w.whole(t, w.d)
			if got := w.d.body(w.id, w.page); got != text+"typed here\n" {
				t.Errorf("%q", got)
			}
			if n := w.commits(t); n != was+1 {
				t.Errorf("%d commits", n-was)
			}
		})
	}
}

// With too little room to take anything in, what is here still goes, also when it
// changes again.
func TestAPhoneSendsWithoutRoom(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	edit(t, w.sp.Sp(), w.page, func(b string) string { return "web\n" + b })
	w.sp.Tip()
	w.d.setFree(1 << 20)
	for i := range 2 {
		w.d.edit(w.id, w.page, add(fmt.Sprintf("typed %d\n", i)))
		if err := w.d.svc.SyncNow(t.Context(), w.id); !errors.Is(err, copies.ErrDiskFull) {
			t.Errorf("%v", err)
		}
		has(t, w.sp.Root, fmt.Sprintf("typed %d", i))
		if s := w.d.status(w.id); s.Unsent != 0 || s.Reason != copies.ReasonSpace {
			t.Errorf("%+v", s)
		}
	}
	if n := w.srv.Count(copiestest.Changes); n != 0 {
		t.Errorf("it asked for changes %d times", n)
	}
	w.d.setFree(1 << 40)
	w.d.pass(time.Hour)
	w.d.svc.Poll()
	w.whole(t, w.d)
	if got := w.d.body(w.id, w.page); got != "web\n"+text+"typed 0\ntyped 1\n" {
		t.Errorf("%q", got)
	}
}

// Who may only read sends nothing, whatever is here from before; it stays, and
// goes once they may write again. What the server has comes all the same.
func TestAViewerSendsNothing(t *testing.T) {
	t.Parallel()
	for _, onItsWay := range []bool{false, true} {
		t.Run(fmt.Sprint("on its way ", onItsWay), func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			other := create(t, w.sp.Sp(), "Other", "other\n")
			w.d.sync(w.id)
			w.d.edit(w.id, w.page, add("typed here\n"))
			if onItsWay {
				w.srv.Next(copiestest.Apply, copiestest.Fault{Drop: "after"})
				if err := w.d.svc.SyncNow(t.Context(), w.id); err == nil {
					t.Fatal("no error")
				}
			}
			w.srv.Grant("bo", w.sp.ID, "readonly")
			edit(t, w.sp.Sp(), other, add("from the web\n"))
			w.sp.Tip()
			w.srv.Reset()
			w.d.pass(time.Hour)
			w.d.svc.Poll()
			w.d.sync(w.id)
			if n := w.srv.Count(copiestest.Apply); n != 0 {
				t.Errorf("%d changes were sent", n)
			}
			if s := w.d.status(w.id); s.State != copies.StateReadOnly || s.Unsent != 1 {
				t.Errorf("%+v", s)
			}
			if w.d.body(w.id, other) != "other\nfrom the web\n" || w.d.body(w.id, w.page) != text+"typed here\n" {
				t.Errorf("%q %q", w.d.body(w.id, other), w.d.body(w.id, w.page))
			}
			w.srv.Grant("bo", w.sp.ID, "ok")
			w.d.pass(time.Hour)
			w.d.svc.Poll()
			w.d.sync(w.id)
			w.whole(t, w.d)
			once(t, w.sp.Root, "typed here")
		})
	}
}

// A change that the server refuses keeps nothing of others from coming, and what is
// in it stays and is tried again.
func TestTakingInGoesOnWhenSendingIsRefused(t *testing.T) {
	t.Parallel()
	for _, f := range []copiestest.Fault{{Status: 409, Code: "base_unknown"}, {Status: 507, Code: "quota"}, {Status: 413, Code: "change_too_large"}, {Status: 400, Code: "invalid"}} {
		t.Run(f.Code, func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			other := create(t, w.sp.Sp(), "Other", "other\n")
			w.sp.Tip()
			w.d.edit(w.id, w.page, add("typed here\n"))
			w.srv.Always(copiestest.Apply, f)
			var re *copies.Refusal
			err := w.d.svc.SyncNow(t.Context(), w.id)
			switch f.Status {
			case 409:
				if !errors.As(err, &re) || re.Code != f.Code {
					t.Errorf("%v", err)
				}
			case 507:
				if err == nil {
					t.Error("no error")
				}
			default: // the page is held, and nothing is wrong with the rest
				if err != nil {
					t.Error(err)
				}
			}
			if got := w.d.body(w.id, other); got != "other\n" {
				t.Errorf("%q", got)
			}
			if s := w.d.status(w.id); s.State != copies.StateError && len(s.Held) != 1 || s.Unsent != 1 {
				t.Errorf("%+v", s)
			}
			if got := w.d.body(w.id, w.page); got != text+"typed here\n" {
				t.Errorf("%q", got)
			}
			w.srv.Always(copiestest.Apply, copiestest.Fault{})
			w.d.pass(time.Hour)
			w.d.svc.Poll()
			w.d.sync(w.id)
			w.whole(t, w.d)
			once(t, w.sp.Root, "typed here")
		})
	}
}

// What the server could not combine is told page by page, with where the other
// version is.
func TestWhatAPhoneIsToldOfConflicts(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	w.d.edit(w.id, w.page, func(b string) string { return strings.Replace(b, "second line", "second here", 1) })
	edit(t, w.sp.Sp(), w.page, func(b string) string { return strings.Replace(b, "second line", "second there", 1) })
	w.d.sync(w.id)
	w.whole(t, w.d)
	u, err := w.d.svc.Unsent(t.Context(), w.id)
	if err != nil || len(u.Conflicts) != 1 || u.Conflicts[0].Page != w.page || u.Conflicts[0].CopyPage == "" || len(u.Items) != 0 {
		t.Fatalf("%+v %v", u, err)
	}
	if s := w.d.status(w.id); s.Conflicts != 1 {
		t.Errorf("%+v", s)
	}
	if got := w.d.body(w.id, u.Conflicts[0].CopyPage); !strings.Contains(got, "second here") {
		t.Errorf("%q", got)
	}
}

// It was stopped while the pages of others were being written, with a change on its
// way that the server had made. They are finished first, and the server is asked
// whether they have the change in them.
func TestAPhoneSendsWithASetHalfPlaced(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	w.write(t, "Many", 400, 100)
	w.d.sync(w.id)
	w.d.edit(w.id, w.page, add("typed once\n"))
	w.srv.Next(copiestest.Apply, copiestest.Fault{Drop: "after"})
	if err := w.d.svc.SyncNow(t.Context(), w.id); err == nil {
		t.Fatal("no error")
	}
	w.outside(t, func(root string) {
		for i, id := range w.pages {
			name := fmt.Sprintf("Many %04d", i)
			write(t, filepath.Join(root, name+".md"), "---\nid: "+id+"\ntitle: "+name+"\n---\nanother\n")
		}
	})
	w.srv.Always(copiestest.Apply, copiestest.Fault{Status: 409, Code: "conflict"}) // so that the rest is taken in
	paused := make(chan error, 1)
	w.d.onStep(func(s string) {
		if s != "take:received" {
			return
		}
		go func() {
			// (Windows refuses to read a file that is just taking its name.)
			for t.Context().Err() == nil {
				if b, _ := os.ReadFile(filepath.Join(w.d.svc.Root(w.id), "Many 0000.md")); strings.Contains(string(b), "another") {
					break
				}
				time.Sleep(time.Millisecond)
			}
			paused <- w.d.svc.Pause(context.Background())
		}()
		w.d.onStep(nil)
	})
	w.d.svc.SyncNow(t.Context(), w.id)
	if err := <-paused; err != nil {
		t.Fatal(err)
	}
	w.srv.Always(copiestest.Apply, copiestest.Fault{})
	w.d.edit(w.id, w.page, add("typed later\n"))
	w.d.svc.Resume()
	w.d.sync(w.id)
	w.d.sync(w.id)
	w.whole(t, w.d)
	if got := w.d.body(w.id, w.page); got != text+"typed once\ntyped later\n" {
		t.Errorf("%q", got)
	}
}

// After a change went, others put the page back to what it was before, and that is
// all: it comes, though nothing differs from where the copy was.
func TestOthersTakeBackWhatAPhoneSent(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	w.d.edit(w.id, w.page, add("typed here\n"))
	w.srv.Next(copiestest.Changes, copiestest.Fault{Status: 503, Code: "unavailable"})
	if err := w.d.svc.SyncNow(t.Context(), w.id); err == nil {
		t.Fatal("no error")
	}
	edit(t, w.sp.Sp(), w.page, func(string) string { return text })
	w.d.pass(time.Hour)
	w.d.sync(w.id)
	w.whole(t, w.d)
	if got := w.d.body(w.id, w.page); got != text {
		t.Errorf("%q", got)
	}
}

// A page that waited for its draft comes with the next sync after the draft has
// gone, also when the server has nothing newer.
func TestAPageComesWhenItsDraftHasGone(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	if _, err := userstate.PutDraft(t.Context(), w.d.state.Q(), userstate.Draft{SpaceID: w.id, PageID: w.page, UserID: userstate.LocalUserID, BaseRev: "x",
		Meta: `{"title":"Page"}`, Body: "a draft", Updated: time.Now()}, "", time.Hour, time.Hour); err != nil {
		t.Fatal(err)
	}
	edit(t, w.sp.Sp(), w.page, add("from the web\n"))
	w.d.sync(w.id)
	if got := w.d.body(w.id, w.page); got != text {
		t.Fatalf("%q", got)
	}
	if _, err := w.d.state.Q().Exec(t.Context(), `DELETE FROM drafts`); err != nil {
		t.Fatal(err)
	}
	w.d.sync(w.id)
	w.whole(t, w.d)
}
