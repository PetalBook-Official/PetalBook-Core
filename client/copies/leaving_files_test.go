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
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// newWritten is a phone's copy of n pages that may be written in.
func newWritten(t *testing.T, n int) *kept {
	t.Helper()
	k := newKept(t, n, 100)
	k.d.writes = true
	k.d.restart()
	return k.keep(t)
}

func (k *kept) draft(t *testing.T, page, body string) {
	t.Helper()
	if _, err := userstate.PutDraft(t.Context(), k.d.state.Q(), userstate.Draft{SpaceID: k.id, PageID: page, UserID: userstate.LocalUserID, BaseRev: "x",
		Meta: `{"title":"Page"}`, Body: body, Updated: time.Now()}, "", time.Hour, time.Hour); err != nil {
		t.Fatal(err)
	}
}

// send writes down that everything unsent is on its way, as before a request that
// gets no answer.
func (k *kept) send(t *testing.T) {
	t.Helper()
	k.d.in(k.id, func(sp *space.Space) {
		st := sp.Taker().(interface {
			Unsent(context.Context) ([]string, error)
			Send(context.Context, string, []string) error
		})
		paths, err := st.Unsent(t.Context())
		if err == nil {
			err = st.Send(t.Context(), "change-1", paths)
		}
		if err != nil {
			t.Fatal(err)
		}
	})
}

// closeUnsent ends the device without a network: it sends as it closes otherwise.
func (k *kept) closeUnsent() {
	k.srv.Always("", copiestest.Fault{Drop: "before"})
	defer k.srv.Always("", copiestest.Fault{})
	k.d.close()
}

// onlyOnThePhone is everything that a phone can have and its server not: what to
// do for it, and the lines that an export has then, by file ("" for any).
var onlyOnThePhone = map[string]struct {
	do   func(t *testing.T, k *kept)
	want map[string]string
}{
	"a changed page": {func(t *testing.T, k *kept) { k.d.edit(k.id, k.pages[0], add("mine\n")) }, map[string]string{"Page 0000.md": "mine"}},
	"a new page":     {func(t *testing.T, k *kept) { k.d.create(k.id, "Fir", "mine\n") }, map[string]string{"Fir.md": "mine"}},
	"a moved page": {func(t *testing.T, k *kept) {
		k.d.in(k.id, func(sp *space.Space) {
			if _, err := sp.Move(space.Author{}, k.pages[0], "Else"); err != nil {
				t.Fatal(err)
			}
		})
	}, map[string]string{"Else/Page 0000.md": "line-of-0"}},
	"a draft": {func(t *testing.T, k *kept) { k.draft(t, k.pages[0], "a draft\n") }, map[string]string{"Page 0000 (draft).md": "a draft"}},
	"a deletion": {func(t *testing.T, k *kept) {
		k.d.in(k.id, func(sp *space.Space) {
			if err := sp.Delete(space.Author{}, k.pages[0]); err != nil {
				t.Fatal(err)
			}
		})
	}, nil},
	"a change without an answer": {func(t *testing.T, k *kept) {
		k.d.edit(k.id, k.pages[0], add("as it went\n"))
		k.d.edit(k.id, k.pages[1], add("the same\n"))
		k.send(t)
		k.d.edit(k.id, k.pages[0], func(b string) string { return strings.Replace(b, "as it went", "as it is", 1) })
	}, map[string]string{"Page 0000.md": "as it is", "Page 0000 (sent).md": "as it went", "Page 0001.md": "the same"}},
	"one that was taken back": {func(t *testing.T, k *kept) {
		k.d.edit(k.id, k.pages[0], add("as it went\n"))
		k.send(t)
		k.d.edit(k.id, k.pages[0], func(b string) string { return strings.Replace(b, "as it went\n", "", 1) })
	}, map[string]string{"Page 0000.md": "line-of-0", "Page 0000 (sent).md": "as it went"}},
	"a file that was taken out": {func(t *testing.T, k *kept) {
		dir := filepath.Join(k.d.dir, "kept", k.id, "2026-12-25", "1")
		if err := os.MkdirAll(dir, 0o755); err != nil {
			t.Fatal(err)
		}
		write(t, filepath.Join(dir, "Old.md"), "---\nid: "+k.pages[0]+"\ntitle: Old\n---\nonce mine\n")
	}, map[string]string{"Kept/2026-12-25/1/Old.md": "once mine"}},
	"a record that cannot be read": {func(t *testing.T, k *kept) {
		k.d.edit(k.id, k.pages[0], add("mine\n"))
		k.closeUnsent()
		file := filepath.Join(k.d.dir, "unsent", k.id, k.pages[0]+".unsent")
		b, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		write(t, file, string(b)+"damage")
		k.d.gone = false
		k.d.open()
	}, map[string]string{"Page 0000.md": "mine", "": "damage"}},
	"a change that cannot be read": {func(t *testing.T, k *kept) {
		k.d.edit(k.id, k.pages[0], add("mine\n"))
		k.send(t)
		k.closeUnsent()
		file := filepath.Join(k.d.dir, "unsent", k.id, "change-1.sent")
		b, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		write(t, file, string(b)+"damage")
		k.d.gone = false
		k.d.open()
	}, map[string]string{"Page 0000.md": "mine", "Unreadable/change-1.sent": "damage"}},
}

// exported fails unless the folder is an export with these lines, each in a page
// of its own.
func exported(t *testing.T, dir string, want map[string]string) {
	t.Helper()
	got := files(t, dir)
	ids := map[string]string{}
	for p, b := range got {
		if id := page.Parse([]byte(b)).Meta().ID(); strings.HasSuffix(p, ".md") && ids[id] != "" {
			t.Errorf("%s and %s are one page", p, ids[id])
		} else {
			ids[id] = p
		}
	}
	for p, line := range want {
		if p == "" {
			has(t, dir, line)
		} else if !strings.Contains(got[p], line) {
			t.Errorf("%s has no %q: %q", p, line, got)
		}
	}
	if len(got) != len(want) {
		t.Errorf("%d files, not %d: %q", len(got), len(want), got)
	}
}

// Whatever is only on the phone, the copy goes with no word of the person's
// neither at a sign-out nor when it is turned off. An export has all of it, needs
// no server, and then it goes.
func TestNothingGoesFromAPhoneUnasked(t *testing.T) {
	t.Parallel()
	for name, c := range onlyOnThePhone {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			k := newWritten(t, 3)
			c.do(t, k)
			acc := k.d.svc.Accounts()[0].ID
			before := files(t, k.d.dir+"/unsent")
			if err := k.d.svc.SignOut(t.Context(), acc, copies.NotAsked, ""); !errors.Is(err, copies.ErrUnsent) {
				t.Fatalf("signed out: %v", err)
			}
			if err := k.d.svc.Unkeep(t.Context(), k.id, false); !errors.Is(err, copies.ErrUnsent) {
				t.Fatalf("turned off: %v", err)
			}
			if stay, err := k.d.svc.Leave(t.Context(), acc, copies.NotAsked, ""); !errors.Is(err, copies.ErrUnsent) || stay != nil {
				t.Fatalf("left: %v", err)
			}
			if err := k.d.svc.MayWrite(k.id); err != nil {
				t.Errorf("it is not written in any more: %v", err)
			}
			if after := files(t, k.d.dir+"/unsent"); len(after) != len(before) {
				t.Errorf("%d files of what is unsent, not %d", len(after), len(before))
			}
			k.srv.Close()
			to := filepath.Join(t.TempDir(), "export")
			stay, err := k.d.svc.Leave(t.Context(), acc, copies.ExportFirst, to)
			if err != nil {
				t.Fatal(err)
			}
			exported(t, filepath.Join(to, k.id), c.want)
			if _, _, err := k.d.mgr.Acquire(t.Context(), k.id); err == nil {
				t.Error("somebody is given the space after it was looked at")
			}
			stay()
			k.d.edit(k.id, k.pages[2], add("not gone\n"))
			if err := k.d.svc.SignOut(t.Context(), acc, copies.ExportFirst, to+"2"); err != nil {
				t.Fatal(err)
			}
			if k.d.status(k.id).ID != "" {
				t.Error("the copy is there")
			}
		})
	}
}

// A kept page of a newer format is taken along as a page of its own too: not with the
// id and the address of the one it was made from, nor public. Its text stays as it is.
func TestExportingAKeptPageOfANewerFormat(t *testing.T) {
	t.Parallel()
	k := newWritten(t, 2)
	dir := filepath.Join(k.d.dir, "kept", k.id, "2026-12-25", "1")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	write(t, filepath.Join(dir, "Old.md"),
		"---\nid: "+k.pages[0]+"\ntitle: Old\npetalbook_format: 2\npublish: true\nslug: s\n---\nonce  mine \n")
	to := t.TempDir()
	stay, err := k.d.svc.Leave(t.Context(), k.d.svc.Accounts()[0].ID, copies.ExportFirst, to)
	if err != nil {
		t.Fatal(err)
	}
	stay()
	found := 0
	for p, b := range files(t, to) {
		if !strings.Contains(b, "once  mine \n") {
			continue
		}
		found++
		m := page.Parse([]byte(b)).Meta()
		if !m.Newer() || m.ID() == k.pages[0] || m.Index("publish") >= 0 || m.Index("slug") >= 0 || !strings.HasSuffix(b, "---\nonce  mine \n") {
			t.Errorf("%s: %q", p, b)
		}
	}
	if found != 1 {
		t.Errorf("%d of it", found)
	}
}

// Without anything unsent nobody has to be asked; and a choice that is none is
// refused.
func TestLeavingWithNothingUnsent(t *testing.T) {
	t.Parallel()
	k := newWritten(t, 1)
	acc := k.d.svc.Accounts()[0].ID
	for _, how := range []copies.Leaving{-1, copies.DiscardThem + 1, copies.ExportFirst} {
		if err := k.d.svc.SignOut(t.Context(), acc, how, "relative"); err == nil {
			t.Fatalf("signed out with %d", how)
		}
	}
	if err := k.d.svc.SignOut(t.Context(), acc, copies.NotAsked, ""); err != nil {
		t.Fatal(err)
	}
}

// What is written after the export, before the last look, is in no export: the
// account stays.
func TestAPhoneIsWrittenInAfterTheExport(t *testing.T) {
	t.Parallel()
	k := newWritten(t, 2)
	k.d.edit(k.id, k.pages[0], add("mine\n"))
	k.d.onStep(func(s string) {
		if s == "exported" {
			k.draft(t, k.pages[1], "late\n")
		}
	})
	if _, err := k.d.svc.Leave(t.Context(), k.d.svc.Accounts()[0].ID, copies.ExportFirst, t.TempDir()); !errors.Is(err, copies.ErrUnsent) {
		t.Fatal(err)
	}
	k.d.onStep(nil)
	k.d.edit(k.id, k.pages[0], add("and more\n"))
}

// An export that cannot be written whole is no export: nothing of it stays but
// what somebody else put there, nothing of the copy goes, and it can be tried
// again.
func TestAnExportThatFails(t *testing.T) {
	t.Parallel()
	k := newWritten(t, 3)
	k.d.edit(k.id, k.pages[0], add("mine\n"))
	k.d.edit(k.id, k.pages[1], add("mine too\n"))
	k.d.in(k.id, func(sp *space.Space) {
		if _, err := sp.Move(space.Author{}, k.pages[1], "Sub"); err != nil {
			t.Fatal(err)
		}
	})
	k.d.setFree(0)
	acc, to := k.d.svc.Accounts()[0].ID, t.TempDir()
	n := 0
	k.d.onStep(func(s string) {
		if s != "export file" {
			return
		}
		if n++; n == 2 { // where its folder belongs
			write(t, filepath.Join(to, k.id, "Sub"), "somebody else's")
		}
	})
	if err := k.d.svc.SignOut(t.Context(), acc, copies.ExportFirst, to); err == nil {
		t.Fatal("signed out without a whole export")
	}
	k.d.onStep(nil)
	if got := files(t, to); len(got) != 1 {
		t.Errorf("left: %q", got)
	}
	remove(t, filepath.Join(to, k.id, "Sub"))
	if err := k.d.svc.SignOut(t.Context(), acc, copies.ExportFirst, to); err != nil {
		t.Fatal(err)
	}
	exported(t, filepath.Join(to, k.id), map[string]string{"Page 0000.md": "mine", "Sub/Page 0001.md": "mine too"})
}

// Access that is lost takes nothing away that the person was not shown: with
// something unsent the copy stays for an export, also when the membership ended.
func TestAccessIsLostWithSomethingUnsent(t *testing.T) {
	t.Parallel()
	for name, c := range onlyOnThePhone {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			k := newWritten(t, 3)
			c.do(t, k)
			k.srv.Unshare("bo", k.sp.ID, copies.UnsharedMembership)
			o := &solo{srv: k.srv, sp: k.sp, d: k.d, id: k.id, tok: k.tok, page: k.pages[0]}
			for range 2 {
				o.ask(time.Hour)
				if s := k.d.status(k.id); s.State != copies.StateReadOnly || s.Reason != copies.ReasonUnshared {
					t.Fatalf("%+v", s)
				}
			}
			to := filepath.Join(t.TempDir(), "export")
			if err := k.d.svc.ExportUnsent(t.Context(), k.id, to); err != nil {
				t.Fatal(err)
			}
			exported(t, to, c.want)
			if err := k.d.svc.Unkeep(t.Context(), k.id, false); !errors.Is(err, copies.ErrUnsent) {
				t.Fatalf("turned off: %v", err)
			}
			k.d.svc.AgreeNow(t, k.id)
			if err := k.d.svc.Unkeep(t.Context(), k.id, true); err != nil {
				t.Fatal(err)
			}
			for _, dir := range []string{"unsent", "kept", "spaces", "state"} {
				if _, err := os.Lstat(filepath.Join(k.d.dir, dir, k.id)); !errors.Is(err, fs.ErrNotExist) {
					t.Errorf("%s: %v", dir, err)
				}
			}
		})
	}
	t.Run("nothing", func(t *testing.T) {
		t.Parallel()
		k := newWritten(t, 1)
		k.srv.Unshare("bo", k.sp.ID, copies.UnsharedMembership)
		(&solo{srv: k.srv, sp: k.sp, d: k.d, id: k.id, tok: k.tok, page: k.pages[0]}).ask(time.Hour)
		if k.d.status(k.id).ID != "" {
			t.Error("it is kept with nothing unsent")
		}
	})
}

// Of a space that the server does not know an export is everything.
func TestAnExportOfTheLastCopyOnAPhone(t *testing.T) {
	t.Parallel()
	k := newWritten(t, 3)
	k.d.edit(k.id, k.pages[0], add("mine\n"))
	k.srv.Delete(k.sp.ID, true)
	(&solo{srv: k.srv, sp: k.sp, d: k.d, id: k.id, tok: k.tok, page: k.pages[0]}).ask(time.Hour)
	to := filepath.Join(t.TempDir(), "export")
	if err := k.d.svc.ExportUnsent(t.Context(), k.id, to); err != nil {
		t.Fatal(err)
	}
	exported(t, to, map[string]string{"Page 0000.md": "mine", "Page 0001.md": "line-of-1", "Page 0002.md": "line-of-2"})
}

// Cut off anywhere before the copies go, a sign-out has lost nothing.
func TestAPhoneIsKilledWhileItLeaves(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"export file", "exported"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			k := newWritten(t, 2)
			k.d.edit(k.id, k.pages[0], add("mine\n"))
			k.draft(t, k.pages[1], "a draft\n")
			acc, to := k.d.svc.Accounts()[0].ID, t.TempDir()
			next := k.d.killAt(step, 1, func() { k.d.svc.SignOut(context.Background(), acc, copies.ExportFirst, to) })
			if next == nil {
				t.Fatal("not killed")
			}
			if err := next.svc.SignOut(t.Context(), acc, copies.NotAsked, ""); !errors.Is(err, copies.ErrUnsent) {
				t.Fatal(err)
			}
			again := filepath.Join(t.TempDir(), "export")
			if err := next.svc.ExportUnsent(t.Context(), k.id, again); err != nil {
				t.Fatal(err)
			}
			exported(t, again, map[string]string{"Page 0000.md": "mine", "Page 0001 (draft).md": "a draft"})
		})
	}
}

// A sign-out that sends first stays where it is when the server cannot be reached.
func TestAPhoneCannotSendFirst(t *testing.T) {
	t.Parallel()
	k := newWritten(t, 1)
	k.d.edit(k.id, k.pages[0], add("mine\n"))
	k.srv.Always(copiestest.Heads, copiestest.Fault{Drop: "before"})
	if err := k.d.svc.SignOut(t.Context(), k.d.svc.Accounts()[0].ID, copies.SendFirst, ""); err == nil {
		t.Fatal("signed out")
	}
	if !strings.Contains(k.d.body(k.id, k.pages[0]), "mine") {
		t.Error("the text is gone")
	}
}

// A space that cannot be opened, as on a disk without any room, is exported from
// what is written down of it.
func TestAnExportOnAPhoneWithoutTheSpace(t *testing.T) {
	t.Parallel()
	k := newWritten(t, 2)
	k.d.edit(k.id, k.pages[0], add("mine\n"))
	k.draft(t, k.pages[1], "a draft\n")
	k.closeUnsent()
	list, err := filepath.Glob(filepath.Join(k.d.dir, "state", k.id, "index.db*"))
	if err != nil || len(list) == 0 {
		t.Fatal(list, err)
	}
	for _, f := range list {
		remove(t, f)
	}
	if err := os.MkdirAll(filepath.Join(k.d.dir, "state", k.id, "index.db", "x"), 0o755); err != nil {
		t.Fatal(err)
	}
	k.d.gone = false
	k.d.open()
	if _, release, err := k.d.mgr.Acquire(t.Context(), k.id); err == nil {
		release()
		t.Fatal("it is opened")
	}
	to := t.TempDir()
	if err := k.d.svc.SignOut(t.Context(), k.d.svc.Accounts()[0].ID, copies.ExportFirst, to); err != nil {
		t.Fatal(err)
	}
	exported(t, filepath.Join(to, k.id), map[string]string{"Page 0000.md": "mine", "Drafts/" + k.pages[1] + ".md": "a draft"})
}
