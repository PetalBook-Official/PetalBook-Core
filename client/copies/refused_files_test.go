package copies_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// refuses has the server refuse each change with a file of this name in it.
func (w *writing) refuses(name string, f copiestest.Fault) {
	w.srv.RefuseApply(func(files []copiestest.Sent) *copiestest.Fault {
		if slices.ContainsFunc(files, func(s copiestest.Sent) bool { return s.Path == name }) {
			return &f
		}
		return nil
	})
}

// make has the phone write n pages.
func (w *writing) make(n int) {
	for i := range n {
		w.d.create(w.id, fmt.Sprintf("Page %02d", i), fmt.Sprintf("text %02d\n", i))
	}
}

// arrived fails unless the server has the n pages of make, once each.
func (w *writing) arrived(t *testing.T, n int) {
	t.Helper()
	w.sp.Tip()
	for i := range n {
		once(t, w.sp.Root, fmt.Sprintf("text %02d\n", i))
	}
}

// later has the service do by itself what is due after an hour.
func (w *writing) later() {
	w.d.pass(time.Hour)
	w.d.svc.Poll()
}

// The server refuses one page, in whatever words: it stays here with its reason,
// and the ten others go with the same sync. It is not sent again as it is, and is
// when it is another text.
func TestARefusedPageHoldsNothingBack(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		fault  copiestest.Fault
		reason string
	}{
		"its path":               {copiestest.Fault{Status: 400, Code: "invalid", Path: "Odd.md"}, copies.HeldRefused},
		"its place":              {copiestest.Fault{Status: 409, Code: "conflict", Path: "Odd.md"}, copies.HeldRefused},
		"its size":               {copiestest.Fault{Status: 413, Code: "file_too_large", Path: "Odd.md"}, copies.HeldTooLarge},
		"no file is named":       {copiestest.Fault{Status: 400, Code: "invalid"}, copies.HeldRefused},
		"a file nobody knows":    {copiestest.Fault{Status: 400, Code: "invalid", Path: "Else.md"}, copies.HeldRefused},
		"the size of a change":   {copiestest.Fault{Status: 413, Code: "change_too_large"}, copies.HeldTooLarge},
		"a word that is unknown": {copiestest.Fault{Status: 422, Code: "of_another_time"}, copies.HeldRefused},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			w.refuses("Odd.md", c.fault)
			odd := w.d.create(w.id, "Odd", "an odd text\n")
			w.make(10)
			soon(w.d)
			w.arrived(t, 10)
			s := w.d.status(w.id)
			if len(s.Held) != 1 || s.Held[0].Path != "Odd.md" || s.Held[0].Reason != c.reason || s.Unsent != 1 {
				t.Fatalf("%+v", s)
			}
			u, err := w.d.svc.Unsent(t.Context(), w.id)
			if err != nil || len(u.Items) != 1 || u.Items[0].Held != c.reason {
				t.Errorf("%+v %v", u, err)
			}
			// Others are sent and come as ever, and this one is not tried.
			edit(t, w.sp.Sp(), w.page, add("from the web\n"))
			w.sp.Tip()
			w.srv.Reset()
			w.d.restart()
			w.d.create(w.id, "Another", "another text\n")
			w.later()
			if n := w.srv.Count(copiestest.Apply); n != 1 {
				t.Errorf("%d changes were sent", n)
			}
			once(t, w.sp.Root, "another text")
			if got := w.d.body(w.id, w.page); got != text+"from the web\n" {
				t.Errorf("%q", got)
			}
			if got := w.d.body(w.id, odd); got != "an odd text\n" {
				t.Errorf("%q", got)
			}
			// It is another text, and the server takes it.
			w.srv.RefuseApply(nil)
			w.d.edit(w.id, odd, add("and more\n"))
			w.later()
			w.whole(t, w.d)
			once(t, w.sp.Root, "and more")
		})
	}
}

// What is typed while something is refused does not wait behind it.
func TestNewerEditsDoNotWaitBehindARefusal(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	w.refuses("Odd.md", copiestest.Fault{Status: 400, Code: "invalid", Path: "Odd.md"})
	w.d.create(w.id, "Odd", "an odd text\n")
	for i := range 3 {
		w.d.edit(w.id, w.page, add(fmt.Sprintf("line %d\n", i)))
		w.later()
		w.sp.Tip()
		once(t, w.sp.Root, fmt.Sprintf("line %d\n", i))
	}
	if s := w.d.status(w.id); s.Unsent != 1 || len(s.Held) != 1 {
		t.Errorf("%+v", s)
	}
}

// More pages are refused than one sync finds out: the others go all the same, with
// the next ones at the latest.
func TestManyRefusedPages(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	w.srv.RefuseApply(func(files []copiestest.Sent) *copiestest.Fault {
		for _, f := range files {
			if strings.HasPrefix(f.Path, "Odd") {
				return &copiestest.Fault{Status: 400, Code: "invalid", Path: f.Path}
			}
		}
		return nil
	})
	for i := range 25 {
		w.d.create(w.id, fmt.Sprintf("Odd %02d", i), "odd\n")
	}
	w.make(10)
	for range 3 {
		w.later()
	}
	w.arrived(t, 10)
	if s := w.d.status(w.id); len(s.Held) != 25 || s.Unsent != 25 {
		t.Errorf("%d held of %d", len(s.Held), s.Unsent)
	}
}

// Without room at the server everything stays, and is not sent again and again;
// what makes room goes.
func TestAPhoneIsOverQuota(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	gone := create(t, w.sp.Sp(), "Large", "to be deleted\n")
	w.sp.Tip()
	w.d.sync(w.id)
	w.srv.RefuseApply(func(files []copiestest.Sent) *copiestest.Fault {
		if slices.ContainsFunc(files, func(s copiestest.Sent) bool { return !s.Deleted }) {
			return &copiestest.Fault{Status: 507, Code: "quota_exceeded"}
		}
		return nil
	})
	w.make(10)
	w.d.in(w.id, func(sp *space.Space) {
		if err := sp.Delete(space.Author{}, gone); err != nil {
			t.Fatal(err)
		}
	})
	w.later()
	w.sp.Tip()
	if _, err := os.Stat(filepath.Join(w.sp.Root, "Large.md")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the deletion did not go: %v", err)
	}
	w.later() // the deletion may have made room
	if s := w.d.status(w.id); s.State != copies.StateError || s.Reason != copies.ReasonServerFull || s.Unsent != 10 || len(s.Held) != 0 {
		t.Errorf("%+v", s)
	}
	w.srv.Reset()
	for range 22 {
		w.later()
	}
	if n := w.srv.Count(copiestest.Apply); n != 0 {
		t.Errorf("sent %d times for nothing", n)
	}
	// While it is tried again the reason stays: what is shown does not go and come back.
	var tried []copies.Status
	w.srv.RefuseApply(func([]copiestest.Sent) *copiestest.Fault {
		tried = append(tried, w.d.status(w.id))
		return nil
	})
	w.d.sync(w.id) // by hand
	if len(tried) == 0 || tried[0].State != copies.StateSyncing || tried[0].Reason != copies.ReasonServerFull {
		t.Errorf("while it was sent: %+v", tried)
	}
	if s := w.d.status(w.id); s.Reason != "" {
		t.Errorf("sent, and %+v", s)
	}
	w.arrived(t, 10)
	w.whole(t, w.d)
}

// Room is made at the server and nothing changes in the space: the phone finds out
// by itself within a day. Until then it asks once a day, with the least there is.
func TestThereIsRoomAgain(t *testing.T) {
	t.Parallel()
	for name, day := range map[string]func(w *writing){
		"running": func(w *writing) {
			for range 24 {
				w.later()
			}
		},
		"asleep": func(w *writing) { // no clock ran but the date
			w.d.jump(24 * time.Hour)
			w.d.svc.Poll()
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			var tried [][]copiestest.Sent
			w.srv.RefuseApply(func(files []copiestest.Sent) *copiestest.Fault {
				tried = append(tried, files)
				return &copiestest.Fault{Status: 507, Code: "quota_exceeded"}
			})
			w.d.create(w.id, "A long one", strings.Repeat("much text\n", 1000))
			w.make(10)
			w.later()
			tried = nil
			for range 3 {
				day(w)
			}
			if len(tried) != 3 {
				t.Errorf("tried %d times in three days", len(tried))
			}
			for _, files := range tried {
				if len(files) != 1 || files[0].Path == "A long one.md" {
					t.Errorf("tried with %+v", files)
				}
			}
			if s := w.d.status(w.id); s.Reason != copies.ReasonServerFull || s.Unsent != 11 {
				t.Errorf("%+v", s)
			}
			w.srv.RefuseApply(nil)
			day(w)
			w.arrived(t, 10)
			w.whole(t, w.d)
			if s := w.d.status(w.id); s.Reason != "" || s.Unsent != 0 {
				t.Errorf("%+v", s)
			}
		})
	}
}

// More than one change can have goes in several, and what belongs together in one.
func TestAPhoneSendsInParts(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	var a, b string
	w.outside(t, func(root string) {
		for _, d := range []string{"Aa"} {
			if err := os.MkdirAll(filepath.Join(root, d), 0o755); err != nil {
				t.Fatal(err)
			}
		}
		for i := range 3 {
			write(t, filepath.Join(root, "Aa", fmt.Sprintf("In %d.md", i)), fmt.Sprintf("---\nid: 0A0A0A0A0%d\ntitle: In %d\n---\nin\n", i, i))
		}
	})
	a, b = create(t, w.sp.Sp(), "Swap A", "one\n"), create(t, w.sp.Sp(), "Swap Z", "two\n")
	w.sp.Tip()
	w.d.sync(w.id)
	w.srv.Reset()
	w.d.svc.SetPartFiles(4)
	w.make(11)
	rename := func(id, title string) {
		w.d.in(w.id, func(sp *space.Space) {
			if _, err := sp.Update(space.Author{}, id, "", func(m page.Meta, body string) (page.Meta, string, error) {
				m[m.Index("title")].Value = title
				return m, body, nil
			}); err != nil {
				t.Fatal(err)
			}
		})
	}
	rename(a, "Swap M")
	rename(b, "Swap A")
	rename(a, "Swap Z")
	w.d.in(w.id, func(sp *space.Space) {
		if _, err := sp.MoveFolder(space.Author{}, "Aa", "Zz/Aa"); err != nil {
			t.Fatal(err)
		}
	})
	w.later()
	w.arrived(t, 11)
	w.whole(t, w.d)
	in := func(part string) (n int) {
		for _, c := range w.srv.Applied() {
			if slices.ContainsFunc(c, func(s copiestest.Sent) bool { return strings.Contains(s.Path, part) }) {
				n++
			}
			if len(c) > 4 {
				t.Errorf("%d files in a change", len(c))
			}
		}
		return n
	}
	if n := in("Swap"); n != 1 {
		t.Errorf("the swapped names went in %d changes: %v", n, w.srv.Applied())
	}
	if n := in("In "); n != 1 {
		t.Errorf("the moved folder went in %d changes: %v", n, w.srv.Applied())
	}
	if bodyOf(t, w.sp.Sp(), a) != "one\n" || bodyOf(t, w.sp.Sp(), b) != "two\n" {
		t.Error("the texts are not with their pages")
	}
}

// The server takes less than the phone thinks: it finds out how much.
func TestTheServerTakesSmallerChanges(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	w.srv.RefuseApply(func(files []copiestest.Sent) *copiestest.Fault {
		if len(files) > 3 {
			return &copiestest.Fault{Status: 413, Code: "change_too_large"}
		}
		return nil
	})
	w.make(20)
	w.later()
	w.arrived(t, 20)
	w.whole(t, w.d)
}

// tooLarge is the answer of a proxy that takes no request of that size.
var tooLarge = copiestest.Fault{Status: 413, HTML: true}

// What is before the server takes less than the server: the phone finds out how
// much. What is too large by itself stays, and holds nothing back.
func TestAProxyTakesSmallerChanges(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	w.srv.RefuseApply(func(files []copiestest.Sent) *copiestest.Fault {
		if len(files) > 3 || slices.ContainsFunc(files, func(s copiestest.Sent) bool { return s.Path == "Odd.md" }) {
			return &tooLarge
		}
		return nil
	})
	odd := w.d.create(w.id, "Odd", "an odd text\n")
	w.make(20)
	w.later()
	w.arrived(t, 20)
	s := w.d.status(w.id)
	if len(s.Held) != 1 || s.Held[0].Path != "Odd.md" || s.Held[0].Reason != copies.HeldTooLarge || s.Held[0].Limit != 0 || s.Unsent != 1 {
		t.Fatalf("%+v", s) // nobody said how large it may be
	}
	w.srv.Reset()
	for range 5 {
		w.later()
	}
	w.d.create(w.id, "Another", "another text\n")
	w.later()
	if n := w.srv.Count(copiestest.Apply); n != 1 {
		t.Errorf("%d changes were sent", n)
	}
	w.srv.RefuseApply(nil)
	w.d.edit(w.id, odd, add("and more\n"))
	w.later()
	w.whole(t, w.d)
	once(t, w.sp.Root, "and more")
}

// A proxy's refusal says nothing of what became of the change: only the server does.
func TestAProxyRefusesWhatWasMade(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	n := w.commits(t)
	w.srv.Next(copiestest.Apply, copiestest.Fault{Drop: "after"}, tooLarge)
	w.make(4)
	w.later()
	if got := w.srv.Count(copiestest.Apply); got != 1 {
		t.Fatalf("sent %d times", got)
	}
	// While the server cannot be asked, the change stays as it is.
	w.srv.Always(copiestest.Changes, copiestest.Fault{Drop: "before"})
	w.later()
	if s := w.d.status(w.id); s.State != copies.StateOffline || s.Unsent != 4 || len(s.Held) != 0 {
		t.Errorf("%+v", s)
	}
	w.srv.Always(copiestest.Changes, copiestest.Fault{})
	w.srv.Next(copiestest.Apply, tooLarge)
	w.later()
	w.arrived(t, 4)
	w.whole(t, w.d)
	if got := w.commits(t); got != n+1 {
		t.Errorf("%d commits, not one more than %d", got, n)
	}
}

// A file that goes ahead of its change is too large for the server, or for what is
// before it.
func TestAFileIsTooLargeToGoAhead(t *testing.T) {
	t.Parallel()
	for name, f := range map[string]copiestest.Fault{"the server": {Status: 413, Code: "file_too_large"}, "a proxy": tooLarge} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			w.srv.Always(copiestest.Stage, f)
			w.picture(t, "assets/z.png")
			w.make(10)
			w.later()
			w.arrived(t, 10)
			if s := w.d.status(w.id); len(s.Held) != 1 || s.Held[0].Reason != copies.HeldTooLarge || s.Unsent != 1 {
				t.Errorf("%+v", s)
			}
		})
	}
}

// Windows cannot store a folder of this name, and the server has it: what is written
// in it goes, after a new name and as the page an edit becomes.
func TestTextInAFolderOfAReservedName(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("no such folder can be made here, and phones are what this is about")
	}
	t.Parallel()
	const in = "0A0A0A0A01"
	for _, back := range []bool{false, true} {
		t.Run(fmt.Sprintf("put back %v", back), func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			w.outside(t, func(root string) {
				if err := os.MkdirAll(filepath.Join(root, "con"), 0o755); err != nil {
					t.Fatal(err)
				}
				write(t, filepath.Join(root, "con", "In.md"), "---\nid: "+in+"\ntitle: In\n---\nin\n")
			})
			first := w.sp.Tip()
			edit(t, w.sp.Sp(), in, add("second\n"))
			w.sp.Tip()
			w.d.sync(w.id)
			if back {
				w.sp.Rewind(first)
			} else {
				w.d.in(w.id, func(sp *space.Space) {
					if _, err := sp.Update(space.Author{}, in, "", func(m page.Meta, body string) (page.Meta, string, error) {
						m[m.Index("title")].Value = "Other"
						return m, body, nil
					}); err != nil {
						t.Fatal(err)
					}
				})
			}
			w.d.edit(w.id, in, add("typed here\n"))
			w.later()
			w.whole(t, w.d)
			once(t, w.sp.Root, "typed here")
		})
	}
}

// The server was put back to before what the phone began from, once or again while
// that is dealt with: both versions of the page are there then, and no text twice.
func TestAnEditOfWhatTheServerDoesNotHave(t *testing.T) {
	t.Parallel()
	for _, times := range []int{1, 2} {
		t.Run(fmt.Sprint(times), func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			first := w.sp.Tip()
			edit(t, w.sp.Sp(), w.page, add("the second\n"))
			second := w.sp.Tip()
			edit(t, w.sp.Sp(), w.page, add("the third\n"))
			w.sp.Tip()
			w.d.sync(w.id)
			w.d.edit(w.id, w.page, add("typed here\n"))
			w.make(10)
			n := 0
			w.d.onStep(func(s string) {
				if s == "send:rebased" && n == 1 && times == 2 {
					n++
					w.sp.Rewind(first)
				}
			})
			if times == 2 {
				w.sp.Rewind(second)
			} else {
				w.sp.Rewind(first)
			}
			n = 1
			w.d.sync(w.id)
			w.whole(t, w.d)
			w.arrived(t, 10)
			once(t, w.sp.Root, "typed here")
			want := text
			if got := bodyOf(t, w.sp.Sp(), w.page); got != want {
				t.Errorf("%q", got)
			}
			if times == 2 && n != 2 {
				t.Error("it was put back once only")
			}
		})
	}
}

// The change that was being sent is damaged on the disk, and the server has made it
// or not: what was typed is there once, and sending goes on.
func TestAChangeThatCannotBeRead(t *testing.T) {
	t.Parallel()
	for _, made := range []bool{false, true} {
		for _, all := range []bool{false, true} {
			for _, undone := range []bool{false, true} {
				if undone && !made {
					continue
				}
				t.Run(fmt.Sprintf("made %v, nothing of it can be read %v, undone %v", made, all, undone), func(t *testing.T) {
					t.Parallel()
					w := newSender(t)
					w.d.edit(w.id, w.page, add("typed here\n"))
					drop := "before"
					if made {
						drop = "after"
					}
					w.srv.Next(copiestest.Apply, copiestest.Fault{Drop: drop})
					if err := w.d.svc.SyncNow(t.Context(), w.id); err == nil {
						t.Fatal("no error")
					}
					if undone {
						edit(t, w.sp.Sp(), w.page, func(string) string { return text })
					}
					w.d.close()
					dir := filepath.Join(w.d.dir, "unsent", w.id)
					list, err := filepath.Glob(filepath.Join(dir, "*.sent"))
					if err != nil || len(list) != 1 {
						t.Fatal(list, err)
					}
					b, err := os.ReadFile(list[0])
					if err != nil {
						t.Fatal(err)
					}
					at := len(b) - 3
					if all {
						at = 3
					}
					b[at] ^= 0x55
					if err := os.WriteFile(list[0], b, 0o600); err != nil {
						t.Fatal(err)
					}
					w.d.open()
					w.d.create(w.id, "Another", "another text\n")
					w.later()
					w.d.sync(w.id)
					w.whole(t, w.d)
					once(t, w.sp.Root, "typed here")
					once(t, w.sp.Root, "another text")
				})
			}
		}
	}
}

// aside are the texts that are kept beside the copy.
func (w *writing) aside(t *testing.T) (out []string) {
	t.Helper()
	filepath.WalkDir(filepath.Join(w.d.dir, "kept", w.id), func(p string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			b, err := os.ReadFile(p)
			if err != nil {
				t.Fatal(err)
			}
			out = append(out, string(b))
		}
		return nil
	})
	return out
}

func (w *writing) keptOnce(t *testing.T, line string) {
	t.Helper()
	n := 0
	for _, b := range w.aside(t) {
		n += strings.Count(b, line)
	}
	if n != 1 {
		t.Errorf("%q is kept %d times", line, n)
	}
}

// The phone sent a text, and then the server was put back to before that: before or
// after the answer was settled, or after everything was taken in. The phone has the
// last copy, which is kept beside the space, is in the export, and is told of.
func TestTheServerIsPutBackAfterAPhoneSent(t *testing.T) {
	t.Parallel()
	for _, when := range []string{"send:answered", "send:settled", "take:asked", "later"} {
		for _, goesOn := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s, goes on %v", when, goesOn), func(t *testing.T) {
				t.Parallel()
				w := newSender(t)
				before := w.sp.Tip()
				back := func() {
					w.sp.Rewind(before)
					w.srv.ForgetApplies()
					if goesOn {
						create(t, w.sp.Sp(), "After it", "after\n")
						w.sp.Tip()
					}
				}
				w.d.edit(w.id, w.page, add("typed here\n"))
				done := false
				w.d.onStep(func(s string) {
					if s == when && !done {
						done = true
						back()
					}
				})
				w.d.svc.SyncNow(t.Context(), w.id)
				if when == "later" {
					w.whole(t, w.d)
					back()
				} else if !done {
					t.Fatal("not reached")
				}
				w.later()
				w.d.sync(w.id)
				w.whole(t, w.d)
				if got := w.d.body(w.id, w.page); got != text {
					t.Errorf("%q", got)
				}
				w.keptOnce(t, "typed here")
				if u, err := w.d.svc.Unsent(t.Context(), w.id); err != nil || u.Aside != 1 || w.d.status(w.id).Aside != 1 {
					t.Errorf("%+v %v", u, err)
				}
				to := filepath.Join(t.TempDir(), "out")
				if err := w.d.svc.ExportUnsent(t.Context(), w.id, to); err != nil {
					t.Fatal(err)
				}
				once(t, to, "typed here")
				if s := w.d.status(w.id); s.Aside != 1 { // it may not have been saved
					t.Errorf("after the export: %+v", s)
				}
				if left, err := w.d.svc.ShowedAside(t.Context(), w.id, 1); err != nil || left != 0 {
					t.Errorf("%d left: %v", left, err)
				}
			})
		}
	}
}

// What is kept beside the copy goes 30 days after the person was told of it, and
// not before, whatever the date says; what nobody was told of stays.
func TestWhatIsKeptBesideACopyGoes(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	before := w.sp.Tip()
	back := func(line string) {
		t.Helper()
		w.d.edit(w.id, w.page, add(line))
		w.d.sync(w.id)
		w.sp.Rewind(before)
		w.d.sync(w.id)
		w.keptOnce(t, line)
	}
	day := func() {
		w.d.pass(24 * time.Hour)
		w.d.svc.Poll()
		w.d.sync(w.id)
	}
	back("the first\n")
	for range 40 {
		day()
	}
	w.keptOnce(t, "the first")
	show := func(n, want int) {
		t.Helper()
		if left, err := w.d.svc.ShowedAside(t.Context(), w.id, n); err != nil || left != want {
			t.Fatalf("%d left, not %d: %v", left, want, err)
		}
	}
	back("the second\n")
	show(1, 2) // there is one more by now
	show(2, 0)
	w.d.jump(300 * 24 * time.Hour)
	w.d.sync(w.id)
	w.d.jump(-300 * 24 * time.Hour)
	w.d.restart()
	for range 28 {
		day()
	}
	w.keptOnce(t, "the first")
	w.keptOnce(t, "the second")
	back("the third\n")
	for range 4 {
		day()
	}
	if got := w.aside(t); len(got) != 1 {
		t.Errorf("%q", got)
	}
	w.keptOnce(t, "the third")
	if s := w.d.status(w.id); s.Aside != 1 {
		t.Errorf("%+v", s)
	}
}

// An export is not told of: the app writes it before the person says where it is to
// go, and they may say nowhere. The same goes for a sign-out that is not gone on with.
func TestAnExportThatNobodySaved(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	before := w.sp.Tip()
	w.d.edit(w.id, w.page, add("typed here\n"))
	w.d.sync(w.id)
	w.sp.Rewind(before)
	w.d.sync(w.id)
	to := t.TempDir()
	if err := w.d.svc.ExportUnsent(t.Context(), w.id, filepath.Join(to, "one")); err != nil {
		t.Fatal(err)
	}
	stay, err := w.d.svc.Leave(t.Context(), w.d.svc.Accounts()[0].ID, copies.ExportFirst, filepath.Join(to, "all"))
	if err != nil {
		t.Fatal(err)
	}
	stay()
	for _, dir := range []string{"one", "all"} {
		once(t, filepath.Join(to, dir), "typed here")
	}
	for range 40 {
		w.d.pass(24 * time.Hour)
		w.d.svc.Poll()
		w.d.sync(w.id)
	}
	w.keptOnce(t, "typed here")
	if s := w.d.status(w.id); s.Aside != 1 {
		t.Errorf("%+v", s)
	}
}

// note has the store of a space take note of files, past what the space allows.
func note(t *testing.T, sp *space.Space, files ...gitstore.Noted) {
	t.Helper()
	n, err := sp.Taker().(interface {
		Note(context.Context, []gitstore.Noted) (gitstore.Noting, error)
	}).Note(t.Context(), files)
	if err != nil {
		t.Fatal(err)
	}
	if err := n.Done(t.Context()); err != nil {
		t.Fatal(err)
	}
}

// An attachment that is only listed here and was moved goes as a move, without its
// content; of two with the same content each goes from one place. One of which the
// place it came from is not known is held, and the others go.
func TestListedAttachmentsThatWereMoved(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	contents := map[string]string{"one": "picture one", "two": "picture two", "same": "picture two"}
	w.outside(t, func(root string) {
		if err := os.MkdirAll(filepath.Join(root, "Trip"), 0o755); err != nil {
			t.Fatal(err)
		}
		for n, text := range contents {
			write(t, filepath.Join(root, "Trip", n+".png"), text)
		}
	})
	before := w.sp.Tip()
	w.outside(t, func(root string) { write(t, filepath.Join(root, "Trip", "lost.png"), "nowhere") })
	w.d.sync(w.id)
	w.make(10)
	w.d.in(w.id, func(sp *space.Space) {
		moved := func(n, text string) gitstore.Noted {
			return gitstore.Noted{Path: "Travel/" + n + ".png", From: "Trip/" + n + ".png", ID: gitstore.BlobID([]byte(text))}
		}
		files := []gitstore.Noted{moved("lost", "nowhere")}
		for n, text := range contents {
			files = append(files, moved(n, text))
		}
		note(t, sp, files...)
	})
	w.sp.Rewind(before) // so the server does not have the last one any more
	w.srv.Reset()
	w.later()
	w.arrived(t, 10)
	for n, want := range contents {
		if b, err := os.ReadFile(filepath.Join(w.sp.Root, "Travel", n+".png")); err != nil || string(b) != want {
			t.Errorf("%s: %q %v", n, b, err)
		}
		if _, err := os.Stat(filepath.Join(w.sp.Root, "Trip", n+".png")); !errors.Is(err, os.ErrNotExist) {
			t.Errorf("%s is at its old place: %v", n, err)
		}
	}
	if n := w.srv.Count(copiestest.Files); n != 0 {
		t.Errorf("the contents were asked for %d times", n)
	}
	if s := w.d.status(w.id); len(s.Held) != 1 || s.Held[0].Reason != copies.HeldMissing || s.Held[0].Path != "Travel/lost.png" || s.Unsent != 1 {
		t.Errorf("%+v", s)
	}
}

// A page goes in one change with the attachment it shows, and stays with it when
// that is refused.
func TestAPageGoesWithItsAttachment(t *testing.T) {
	t.Parallel()
	for _, refused := range []bool{false, true} {
		t.Run(fmt.Sprint("refused ", refused), func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			if refused {
				w.refuses("assets/z.png", copiestest.Fault{Status: 413, Code: "file_too_large", Path: "assets/z.png"})
			}
			w.d.svc.SetPartFiles(3)
			w.d.create(w.id, "A page", "![](assets/z.png)\n")
			w.make(10)
			w.d.in(w.id, func(sp *space.Space) {
				if err := os.MkdirAll(filepath.Join(sp.Root(), "assets"), 0o755); err != nil {
					t.Fatal(err)
				}
				write(t, filepath.Join(sp.Root(), "assets", "z.png"), "picture")
				note(t, sp, gitstore.Noted{Path: "assets/z.png", ID: gitstore.BlobID([]byte("picture")), Data: func() ([]byte, error) { return []byte("picture"), nil }})
			})
			w.later()
			w.arrived(t, 10)
			if !refused {
				w.whole(t, w.d)
				if !slices.ContainsFunc(w.srv.Applied(), func(c []copiestest.Sent) bool {
					return slices.ContainsFunc(c, func(s copiestest.Sent) bool { return s.Path == "A page.md" }) && slices.ContainsFunc(c, func(s copiestest.Sent) bool { return s.Path == "assets/z.png" })
				}) {
					t.Errorf("%v", w.srv.Applied())
				}
				return
			}
			why := map[string]string{}
			for _, h := range w.d.status(w.id).Held {
				why[h.Path] = h.Reason
			}
			if len(why) != 2 || why["A page.md"] != copies.HeldWith || why["assets/z.png"] != copies.HeldTooLarge {
				t.Errorf("%v", why)
			}
		})
	}
}

// The process ends while a refusal is dealt with: nothing is lost or there twice
// after the next start, and the others go.
func TestAPhoneIsStoppedWhileItIsRefused(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"send:refused", "send:dropped", "take:asked", "take:placed", "take:done", "send:rebased"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			before := w.sp.Tip()
			edit(t, w.sp.Sp(), w.page, add("the second\n"))
			w.sp.Tip()
			w.d.sync(w.id)
			w.d.edit(w.id, w.page, add("typed here\n"))
			w.make(10)
			w.sp.Rewind(before)
			d := w.d.killAt(step, 1, func() { w.d.svc.SyncNow(context.Background(), w.id) })
			if d == nil {
				t.Fatal("not reached")
			}
			w.d = d
			w.later()
			w.d.sync(w.id)
			w.whole(t, w.d)
			w.arrived(t, 10)
			once(t, w.sp.Root, "typed here")
			if got := bodyOf(t, w.sp.Sp(), w.page); got != text {
				t.Errorf("%q", got)
			}
		})
	}
}

// picture has the phone hold a new file that is no text, and gives its bytes.
func (w *writing) picture(t *testing.T, at string) string {
	t.Helper()
	const picture = "\x89PNG\r\n\x1a\n\x00\xff\xfe"
	w.d.in(w.id, func(sp *space.Space) {
		if err := os.MkdirAll(filepath.Join(sp.Root(), filepath.Dir(at)), 0o755); err != nil {
			t.Fatal(err)
		}
		write(t, filepath.Join(sp.Root(), at), picture)
		note(t, sp, gitstore.Noted{Path: at, ID: gitstore.BlobID([]byte(picture)), Data: func() ([]byte, error) { return []byte(picture), nil }})
	})
	return picture
}

// A file that is no text gets to the server byte by byte, also when the server has
// dropped what was sent ahead of the change.
func TestAFileThatIsNoText(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	picture := w.picture(t, "assets/z.png")
	w.srv.Next(copiestest.Apply, copiestest.Fault{Before: w.srv.DropStaged})
	if err := w.d.svc.SyncNow(t.Context(), w.id); err == nil {
		t.Error("no error")
	}
	w.later()
	w.sp.Tip()
	if b, err := os.ReadFile(filepath.Join(w.sp.Root, "assets", "z.png")); err != nil || string(b) != picture {
		t.Errorf("%q %v; %+v", b, err, w.d.status(w.id))
	}
}

// The store's database is lost with something unsent, and others wrote meanwhile:
// what was typed is at the server once, and nothing of the others is undone.
func TestTheStoreIsLostWithSomethingUnsent(t *testing.T) {
	t.Parallel()
	for _, same := range []bool{true, false} {
		t.Run(fmt.Sprint("the same page ", same), func(t *testing.T) {
			t.Parallel()
			w := newSender(t)
			other := create(t, w.sp.Sp(), "Other", "other\n")
			w.sp.Tip()
			w.d.sync(w.id)
			w.d.edit(w.id, w.page, add("typed here\n"))
			w.make(10)
			w.d.close()
			for _, p := range []string{"copy.db", "copy.db-wal", "copy.db-shm"} {
				os.Remove(filepath.Join(w.d.dir, "state", w.id, p))
			}
			at := other
			if same {
				at = w.page
			}
			edit(t, w.sp.Sp(), at, func(b string) string { return "from the web\n" + b })
			w.sp.Tip()
			w.d.open()
			w.later()
			w.d.sync(w.id)
			w.whole(t, w.d)
			w.arrived(t, 10)
			once(t, w.sp.Root, "typed here")
			if got := bodyOf(t, w.sp.Sp(), at); !strings.HasPrefix(got, "from the web\n") {
				t.Errorf("%q", got)
			}
		})
	}
}

// One page among many is refused without its name: finding it takes few changes, and
// the others do not go one by one after that.
func TestFindingARefusedPageIsCheap(t *testing.T) {
	t.Parallel()
	w := newSender(t)
	w.refuses("Odd.md", copiestest.Fault{Status: 400, Code: "invalid"})
	w.d.create(w.id, "Odd", "an odd text\n")
	w.make(99)
	w.srv.Reset()
	w.later()
	w.arrived(t, 99)
	if n := w.srv.Count(copiestest.Apply); n > 20 {
		t.Errorf("%d changes were sent", n)
	}
	if n := w.srv.Count(copiestest.Info); n != 0 {
		t.Errorf("the limits were asked for %d times", n)
	}
}
