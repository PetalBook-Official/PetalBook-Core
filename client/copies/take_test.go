package copies_test

import (
	"bytes"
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
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// kept is a phone with a copy of one space that has some pages.
type kept struct {
	srv   *copiestest.Server
	sp    *copiestest.Space
	d     *device
	tok   string
	id    string
	pages []string
}

// newKept makes the space with n pages of size bytes; the copy is not made yet.
func newKept(t *testing.T, n, size int) *kept {
	t.Helper()
	k := &kept{srv: copiestest.New(t)}
	k.sp = k.srv.AddSpace("SPACE00001", "Work", "bo", false)
	k.write(t, "Page", n, size)
	k.d, k.tok = newGitless(t), k.srv.Token("bo")
	return k
}

// write adds n pages of about size bytes to the server's space, as files.
func (k *kept) write(t *testing.T, name string, n, size int) {
	t.Helper()
	k.outside(t, func(root string) {
		for i := range n {
			id := page.NewID(time.Now())
			// Code in long lines without spaces: the index works through anything else
			// byte by byte, which is slow under -race.
			line := fmt.Sprintf("line-of-%d-", i) + strings.Repeat("x", min(size/3, 1000)) + "\n"
			text := fmt.Sprintf("---\nid: %s\ntitle: %s %04d\n---\n", id, name, i) + "```\n" + strings.Repeat(line, size/len(line)+1) + "```\n"
			write(t, filepath.Join(root, fmt.Sprintf("%s %04d.md", name, i)), text)
			k.pages = append(k.pages, id)
		}
	})
}

// outside changes the files of the server's space and commits them.
func (k *kept) outside(t *testing.T, f func(root string)) {
	t.Helper()
	k.sp.Outside(func(root string) {
		f(root)
		git(t, root, "add", "-A")
		git(t, root, "commit", "-qm", "outside")
	})
}

func (k *kept) keep(t *testing.T) *kept {
	t.Helper()
	k.id = k.d.keep(k.srv, k.tok, k.sp.ID)
	return k
}

// noted asks for the copy and makes nothing yet.
func (k *kept) noted(t *testing.T) *kept {
	t.Helper()
	id, err := k.d.svc.Keep(t.Context(), k.d.connect(k.srv, k.tok), k.sp.ID)
	if err != nil {
		t.Fatal(err)
	}
	k.id = id
	return k
}

// whole fails unless the phone has what the server has, in its files and lists.
func (k *kept) whole(t *testing.T, d *device) {
	t.Helper()
	if s := d.status(k.id); s.State != copies.StateOK || s.Unsent != 0 {
		t.Fatalf("%+v", s)
	}
	if at, tip := d.svc.Shared(k.id), k.sp.Tip(); at != tip {
		t.Fatalf("at %s, not %s", at, tip)
	}
	d.same(k.id, k.sp)
	want := listed(t, k.sp.Sp())
	d.in(k.id, func(sp *space.Space) {
		if got := listed(t, sp); got != want {
			t.Fatalf("%d pages in the list, not %d", got, want)
		}
	})
}

// listed is how many pages the lists of a space have.
func listed(t *testing.T, sp *space.Space) (n int) {
	t.Helper()
	for q := (index.Query{Limit: 200}); ; {
		r, err := sp.List(q)
		if err != nil {
			t.Fatal(err)
		}
		if n, q.Cursor = n+len(r.Items), r.Next; r.Next == "" {
			return n
		}
	}
}

// A first copy, and then only what changed.
func TestAPhoneKeepsASpace(t *testing.T) {
	t.Parallel()
	k := newKept(t, 30, 2000).keep(t)
	k.whole(t, k.d)
	if n := k.srv.Count(copiestest.Refs) + k.srv.Count(copiestest.Pack); n != 0 {
		t.Errorf("Git was asked %d times", n)
	}
	var no *copies.ReadOnlyError
	if err := k.d.svc.MayWrite(k.id); !errors.As(err, &no) || no.Reason != copies.ReasonNotYet {
		t.Errorf("it may be written: %v", err)
	}
	k.d.restart()
	if s := k.d.status(k.id); s.State != copies.StateOK {
		t.Errorf("after a start: %+v", s)
	}
	k.srv.Reset()
	edit(t, k.sp.Sp(), k.pages[3], add("made on the web\n"))
	if err := k.sp.Sp().Delete(space.Author{}, k.pages[4]); err != nil {
		t.Fatal(err)
	}
	create(t, k.sp.Sp(), "New", "new\n")
	k.d.pass(time.Hour)
	k.d.svc.Poll()
	k.whole(t, k.d)
	if _, out := k.srv.Bytes(); out > 20_000 || k.srv.Count(copiestest.Changes) != 1 {
		t.Errorf("%d bytes in %d answers for three pages", out, k.srv.Count(copiestest.Changes))
	}
	if !strings.HasSuffix(k.d.body(k.id, k.pages[3]), "made on the web\n") {
		t.Error("the change is not there")
	}
	k.srv.Reset()
	k.d.pass(time.Hour)
	k.d.svc.Poll()
	if n := k.srv.Count(copiestest.Changes); n != 0 {
		t.Errorf("asked for changes %d times when there are none", n)
	}
}

// The process ends anywhere in a first copy: the next start goes on, and nothing
// that was written down is asked for again.
func TestAFirstCopyIsStoppedAnywhere(t *testing.T) {
	t.Parallel()
	for step, times := range map[string][]int{"make:row": {1}, "make:registered": {1}, "take:asked": {1}, "take:received": {1, 3, 4}, "take:batch": {1, 2}, "take:placed": {1}, "take:done": {1}, "make:filled": {1}} {
		for _, nth := range times {
			t.Run(fmt.Sprint(step, nth), func(t *testing.T) {
				t.Parallel()
				k := newKept(t, 120, 30_000).noted(t) // four steps
				d := k.d.killAt(step, nth, func() { k.d.svc.SyncNow(context.Background(), k.id) })
				if d == nil {
					t.Fatal("not reached")
				}
				if _, err := os.Stat(filepath.Join(d.dir, "spaces", k.id)); err == nil {
					if _, _, err := d.mgr.Acquire(t.Context(), k.id); err == nil {
						t.Error("a copy that is not whole can be opened")
					}
				}
				k.srv.Reset()
				create(t, k.sp.Sp(), "Written meanwhile", "text\n")
				d.sync(k.id)
				d.sync(k.id)
				k.whole(t, d)
				if _, out := k.srv.Bytes(); step == "take:placed" && out > 100_000 {
					t.Errorf("%d bytes came again", out)
				}
			})
		}
	}
}

// The line breaks after a megabyte and a half, every time.
func TestALineThatAlwaysBreaks(t *testing.T) {
	t.Parallel()
	k := newKept(t, 230, 30_000).noted(t)
	k.srv.Always(copiestest.Changes, copiestest.Fault{CutAt: 1_600_000})
	tries, last := 0, 0
	for ; tries < 20; tries++ {
		err := k.d.svc.SyncNow(t.Context(), k.id)
		if err == nil {
			break
		}
		var no *copies.Unavailable
		if !errors.As(err, &no) {
			t.Fatal(err)
		}
		if s := k.d.status(k.id); s.State != copies.StateMaking || s.Progress.Files <= last || s.Progress.Of < 230 {
			t.Fatalf("after try %d: %+v", tries, s)
		} else {
			last = s.Progress.Files
		}
	}
	if tries < 4 || tries > 8 {
		t.Errorf("%d tries", tries)
	}
	k.whole(t, k.d)
}

// What the way or the server makes of an answer never reaches a file, and the
// next good answer is taken.
func TestAWrongAnswerChangesNothing(t *testing.T) {
	t.Parallel()
	for name, f := range map[string]copiestest.Fault{
		"another text": {Body: func(b []byte) []byte { return bytes.Replace(b, []byte("web"), []byte("wub"), 1) }},
		"a path outside": {Body: func(b []byte) []byte {
			return bytes.Replace(b, []byte(`"path":"Page 0000.md"`), []byte(`"path":"../Page.md"`), 1)
		}},
		"the last is gone": {Body: func(b []byte) []byte { return b[:bytes.LastIndex(b, []byte(`{"end"`))] }},
		"a sign-in page":   {HTML: true, Status: 200},
		"not marked":       {Foreign: true},
		"broken off":       {Cut: true},
		"unavailable":      {Status: 503, Code: "unavailable"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			k := newKept(t, 3, 100).keep(t)
			was := files(t, k.d.dir+"/spaces")
			edit(t, k.sp.Sp(), k.pages[0], add("made on the web\n"))
			k.srv.Next(copiestest.Changes, f)
			if err := k.d.svc.SyncNow(t.Context(), k.id); err == nil {
				t.Fatal("it was taken")
			}
			for p, text := range files(t, k.d.dir+"/spaces") {
				if was[p] != text {
					t.Errorf("%s changed", p)
				}
			}
			if _, err := os.Stat(filepath.Join(k.d.dir, "Page.md")); err == nil {
				t.Error("a file outside the space")
			}
			k.d.pass(time.Hour)
			k.d.sync(k.id)
			k.whole(t, k.d)
		})
	}
}

// The server is put back to an older state: the phone has what it has then.
// Only what is not here comes with its text.
func TestTheServerWentBack(t *testing.T) {
	t.Parallel()
	k := newKept(t, 1500, 300)
	early := k.sp.Tip()
	edit(t, k.sp.Sp(), k.pages[0], add("later\n"))
	create(t, k.sp.Sp(), "Later", "later\n")
	k.keep(t)
	k.sp.Rewind(early)
	create(t, k.sp.Sp(), "After it", "after\n")
	k.srv.Reset()
	k.d.sync(k.id)
	k.whole(t, k.d)
	if _, out := k.srv.Bytes(); out > 600_000 { // a line for each page, and few texts
		t.Errorf("%d bytes came", out)
	}
	if strings.Contains(k.d.body(k.id, k.pages[0]), "later") {
		t.Error("the page is not as the server has it")
	}
}

// A part of a set is here, and the server does not have its commit any more.
func TestTheCommitOfASetIsGone(t *testing.T) {
	t.Parallel()
	k := newKept(t, 120, 30_000)
	early := k.sp.Tip()
	edit(t, k.sp.Sp(), k.pages[0], add("later\n"))
	k.noted(t)
	k.srv.Next(copiestest.Changes, copiestest.Fault{CutAt: 2_500_000})
	if err := k.d.svc.SyncNow(t.Context(), k.id); err == nil {
		t.Fatal("not cut")
	}
	k.sp.Rewind(early)
	edit(t, k.sp.Sp(), k.pages[1], add("another\n"))
	k.d.sync(k.id)
	k.whole(t, k.d)
}

// copy.db is gone: what the server has is found out by the ids of all files, and
// only the texts that are not here come, a thousand at a time; also of a file
// that has no id.
func TestTheStoreIsLost(t *testing.T) {
	t.Parallel()
	k := newKept(t, 2, 100).keep(t)
	k.d.close()
	for _, p := range []string{"copy.db", "copy.db-wal", "copy.db-shm"} {
		os.Remove(filepath.Join(k.d.dir, "state", k.id, p))
	}
	k.write(t, "More", 1100, 20)
	k.outside(t, func(root string) {
		write(t, filepath.Join(root, "Loose.md"), "no id\n")
		write(t, filepath.Join(root, ".petalbook", "space.yml"), "name: Other\nid: SPACE00001\n")
	})
	k.d.gone = false
	k.d.open()
	k.d.sync(k.id)
	k.whole(t, k.d)
}

// No room: what is here can be read, and it goes on when there is some.
func TestNoRoomToTakeIn(t *testing.T) {
	t.Parallel()
	k := newKept(t, 120, 30_000)
	k.d.setFree(900 << 20)
	if _, err := k.d.svc.Keep(t.Context(), k.d.connect(k.srv, k.tok), k.sp.ID); !errors.Is(err, copies.ErrDiskFull) {
		t.Fatalf("a first copy without room: %v", err)
	}
	k.d.setFree(1 << 40)
	k.noted(t)
	n := 0
	k.d.onStep(func(name string) {
		if name == "take:received" {
			if n++; n == 2 {
				k.d.setFree(1 << 20)
			}
		}
	})
	if err := k.d.svc.SyncNow(t.Context(), k.id); !errors.Is(err, copies.ErrDiskFull) {
		t.Fatalf("while it was made: %v", err)
	}
	if s := k.d.status(k.id); s.Reason != copies.ReasonSpace {
		t.Errorf("%+v", s)
	}
	k.d.setFree(1 << 40)
	k.d.sync(k.id)
	k.whole(t, k.d)
	edit(t, k.sp.Sp(), k.pages[0], add("made on the web\n"))
	k.d.setFree(1 << 20)
	if err := k.d.svc.SyncNow(t.Context(), k.id); !errors.Is(err, copies.ErrDiskFull) {
		t.Errorf("later: %v", err)
	}
	if k.d.body(k.id, k.pages[0]) == "" {
		t.Error("the page cannot be read")
	}
	k.d.setFree(1 << 40)
	k.d.pass(time.Hour)
	k.d.sync(k.id)
	k.whole(t, k.d)
}

// Attachments come when they are looked at, whichever way the space keeps them.
func TestAttachmentsOfAPhone(t *testing.T) {
	t.Parallel()
	for _, separate := range []bool{false, true} {
		t.Run(fmt.Sprint("apart ", separate), func(t *testing.T) {
			t.Parallel()
			k := &kept{srv: copiestest.New(t)}
			k.sp = k.srv.AddSpace("SPACE00001", "Work", "bo", separate)
			page := create(t, k.sp.Sp(), "Page", "![](assets/a.png)\n")
			if separate {
				k.sp.PutAsset("a.png", "picture")
			} else {
				k.outside(t, func(root string) {
					if err := os.MkdirAll(filepath.Join(root, "assets"), 0o755); err != nil {
						t.Fatal(err)
					}
					write(t, filepath.Join(root, "assets", "a.png"), "picture")
				})
			}
			k.d, k.tok = newGitless(t), k.srv.Token("bo")
			k.keep(t)
			if n := k.srv.Count(copiestest.Files); n != 0 {
				t.Errorf("%d attachments were asked for", n)
			}
			look := func() (text string, err error) {
				k.d.in(k.id, func(sp *space.Space) {
					if bodyOf(t, sp, page) == "" {
						t.Error("no page")
					}
					text, err = read(t, sp, "assets/a.png")
				})
				return text, err
			}
			k.srv.Always(copiestest.Files, copiestest.Fault{Drop: "before"})
			var not *space.NotCachedError
			if _, err := look(); !errors.As(err, &not) {
				t.Errorf("without a network: %v", err)
			}
			k.srv.Always(copiestest.Files, copiestest.Fault{})
			if text, err := look(); err != nil || text != "picture" {
				t.Errorf("%q %v", text, err)
			}
			k.srv.Always(copiestest.Files, copiestest.Fault{Drop: "before"})
			k.d.restart()
			if text, err := look(); err != nil || text != "picture" {
				t.Errorf("the second time: %q %v", text, err)
			}
		})
	}
}

// Turned off, nothing of the copy is left.
func TestACopyOfAPhoneGoes(t *testing.T) {
	t.Parallel()
	k := newKept(t, 3, 100).keep(t)
	if err := k.d.svc.Unkeep(t.Context(), k.id, false); err != nil {
		t.Fatal(err)
	}
	for _, dir := range []string{"spaces", "state", "unsent", "kept"} {
		if _, err := os.Lstat(filepath.Join(k.d.dir, dir, k.id)); err == nil {
			t.Errorf("%s is there", dir)
		}
	}
	if k.srv.Registered(k.sp.ID) != "" {
		t.Error("the server was not told")
	}
}

// The server loses the commit of a set each time its texts are asked for: one new
// start is made in a run, and then it is waited as after any failure.
func TestTheCommitOfASetIsGoneEveryTime(t *testing.T) {
	t.Parallel()
	k := newKept(t, 5, 100)
	early := k.sp.Tip()
	edit(t, k.sp.Sp(), k.pages[0], add("later\n"))
	k.keep(t)
	k.sp.Rewind(early)
	create(t, k.sp.Sp(), "After it", "after\n")
	gone := copiestest.Fault{Status: 409, Code: copies.SaysAtUnknown}
	// What changed, every file by its id, the texts; and the last two again.
	k.srv.Next(copiestest.Changes, copiestest.Fault{}, copiestest.Fault{}, gone, copiestest.Fault{}, gone)
	k.srv.Reset()
	if err := k.d.svc.SyncNow(t.Context(), k.id); err == nil {
		t.Error("it began again a second time")
	}
	if n := k.srv.Count(copiestest.Changes); n != 5 {
		t.Errorf("%d requests", n)
	}
	if s := k.d.status(k.id); s.Next.Sub(k.d.now()) < 30*time.Second {
		t.Errorf("no wait after it: %+v", s)
	}
	k.d.sync(k.id)
	k.whole(t, k.d)
}

// An attachment of the space's repository that was changed or deleted on the
// server is not given from the cache any more, once that was taken in: also when
// the process ended in between, or the old one was still on its way.
func TestAnAttachmentThatWasReplaced(t *testing.T) {
	t.Parallel()
	for _, how := range []string{"taken in", "killed", "on its way"} {
		t.Run(how, func(t *testing.T) {
			t.Parallel()
			k := newKept(t, 1, 100)
			put := func(name, content string) {
				k.outside(t, func(root string) {
					p := filepath.Join(root, "assets", name)
					if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
						t.Fatal(err)
					}
					if content == "" {
						remove(t, p)
						return
					}
					write(t, p, content)
				})
			}
			put("a.png", "the first")
			put("b.png", "the same")
			k.keep(t)
			d := k.d
			look := func(name string) (text string, err error) {
				d.in(k.id, func(sp *space.Space) { text, err = read(t, sp, "assets/"+name) })
				return text, err
			}
			for name, want := range map[string]string{"a.png": "the first", "b.png": "the same"} {
				if how == "on its way" && name == "a.png" {
					continue
				}
				if text, err := look(name); err != nil || text != want {
					t.Fatalf("%q %v", text, err)
				}
			}
			switch how {
			case "taken in":
				put("a.png", "the second")
				d.sync(k.id)
			case "killed":
				put("a.png", "the second")
				if d = d.killAt("take:done", 1, func() { k.d.svc.SyncNow(context.Background(), k.id) }); d == nil {
					t.Fatal("not reached")
				}
				d.sync(k.id)
			case "on its way":
				d.onStep(func(step string) {
					if step == "attachment coming" {
						d.onStep(nil)
						put("a.png", "the second")
						d.sync(k.id)
					}
				})
				look("a.png")
			}
			k.srv.Reset()
			if text, err := look("a.png"); err != nil || text != "the second" {
				t.Errorf("after it was replaced: %q %v", text, err)
			}
			if text, err := look("b.png"); err != nil || text != "the same" {
				t.Errorf("the other: %q %v", text, err)
			}
			want := 1
			if how == "on its way" {
				want = 0 // it was asked for again at once
			}
			if n := k.srv.Count(copiestest.Files); n != want {
				t.Errorf("%d requests for one new file", n)
			}
			put("a.png", "")
			d.sync(k.id)
			if text, err := look("a.png"); !errors.Is(err, space.ErrNotFound) {
				t.Errorf("after it was deleted: %q %v", text, err)
			}
			if _, n := d.svc.Cached(d.svc.Accounts()[0].ID); n != 1 {
				t.Errorf("%d files are in the cache", n)
			}
		})
	}
}
