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

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// adder is a phone with a space that a file is added to.
type adder struct {
	*writing
	data []byte
	rel  string // where the file is
}

// newAdder: separate says that the server keeps the attachments of the space apart.
func newAdder(t *testing.T, separate bool, size int) *adder {
	t.Helper()
	k := &kept{srv: copiestest.New(t)}
	k.sp = k.srv.AddSpace("SPACE00001", "Work", "bo", separate)
	a := &adder{writing: &writing{kept: k, page: create(t, k.sp.Sp(), "Page", text)}}
	k.d, k.tok = newWriting(t), k.srv.Token("bo")
	k.keep(t)
	k.srv.Reset()
	a.data = bytes.Repeat([]byte("\x89PNG\x00\xff\xfe."), size/8+1)[:size]
	return a
}

// add puts the file into the space and has the page show it.
func (a *adder) add(t *testing.T, page string) {
	t.Helper()
	a.d.in(a.id, func(sp *space.Space) {
		got, err := sp.PutAsset(space.Author{}, page, "Photo.png", a.data)
		if err != nil {
			t.Fatal(err)
		}
		a.rel = got.Rel
	})
	a.d.edit(a.id, page, add("![](/"+a.rel+")\n"))
}

// shown says whether the device gives the file.
func (a *adder) shown(t *testing.T) {
	t.Helper()
	a.d.in(a.id, func(sp *space.Space) {
		if got, err := read(t, sp, a.rel); err != nil || got != string(a.data) {
			t.Errorf("the device gives %d bytes, %v", len(got), err)
		}
	})
}

// server is what the server has of the file, nil for nothing.
func (a *adder) server() []byte {
	if got := a.sp.Asset(a.rel); got != nil {
		return got
	}
	b, _ := os.ReadFile(filepath.Join(a.sp.Root, filepath.FromSlash(a.rel)))
	return b
}

// there says that the server has the page with the file, once each.
func (a *adder) there(t *testing.T, page string) {
	t.Helper()
	a.sp.Tip()
	if got := a.server(); !bytes.Equal(got, a.data) {
		t.Errorf("the server has %d bytes at %s; %+v", len(got), a.rel, a.d.status(a.id))
	}
	if got := bodyOf(t, a.sp.Sp(), page); strings.Count(got, a.rel) != 1 {
		t.Errorf("the page of the server: %q", got)
	}
	named := 0
	for _, c := range a.srv.Applied() {
		for _, f := range c {
			if f.Path == a.rel {
				named++
			}
		}
	}
	if named == 0 {
		t.Error("the file was in no change")
	}
	if s := a.d.status(a.id); s.Unsent != 0 || len(s.Held) != 0 {
		t.Errorf("%+v", s)
	}
}

// folder is what of the attachments the space's own folder has.
func (a *adder) folder(t *testing.T) (out []string) {
	t.Helper()
	a.d.in(a.id, func(sp *space.Space) {
		for p := range files(t, sp.Root()) {
			if strings.HasPrefix(p, space.AssetsDir+"/") {
				out = append(out, p)
			}
		}
	})
	return out
}

// A file added without a network is shown from the device, also after a start
// without one, and goes to the server with the page. Then it is one of those that
// are kept as long as there is room.
func TestAFileAddedWithoutANetwork(t *testing.T) {
	t.Parallel()
	for _, separate := range []bool{false, true} {
		for _, size := range []int{100, 3 << 20} {
			for _, fresh := range []bool{false, true} {
				t.Run(fmt.Sprint("apart ", separate, ", ", size, " bytes, a new page ", fresh), func(t *testing.T) {
					t.Parallel()
					a := newAdder(t, separate, size)
					page := a.page
					if fresh {
						page = a.d.create(a.id, "Made here", "with a picture\n")
					}
					a.add(t, page)
					a.shown(t)
					if u, err := a.d.svc.Unsent(t.Context(), a.id); err != nil || len(u.Items) != 2 {
						t.Errorf("%+v, %v", u, err)
					}
					a.d.restart()
					a.shown(t)
					a.later()
					a.d.sync(a.id)
					a.there(t, page)
					if left := a.folder(t); len(left) != 0 {
						t.Errorf("still in the folder of the space: %v", left)
					}
					if n := a.srv.Count(copiestest.Stage); n != 1 {
						t.Errorf("the bytes went %d times", n)
					}
					a.srv.CloseClientConnections()
					a.srv.Close()
					a.d.restart()
					a.shown(t)
				})
			}
		}
	}
}

// Whatever step the app is ended at, the server gets page and file, and never the
// page alone.
func TestTheAppEndsWhileAFileIsSent(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"send:noted", "send:staged", "send:answered", "send:settled", "send:cached"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			a := newAdder(t, true, 3<<20)
			a.add(t, a.page)
			d := a.d.killAt(step, 1, func() { a.d.svc.SyncNow(context.Background(), a.id) })
			if d == nil {
				t.Fatal("not reached")
			}
			a.d = d
			a.shown(t)
			a.sp.Tip()
			if strings.Contains(bodyOf(t, a.sp.Sp(), a.page), a.rel) && a.server() == nil {
				t.Error("the page names a file that is not there")
			}
			a.later()
			a.d.sync(a.id)
			a.there(t, a.page)
			a.shown(t)
			if left := a.folder(t); len(left) != 0 {
				t.Errorf("still in the folder of the space: %v", left)
			}
		})
	}
}

// A lost file, which only a broken disk loses, holds its page and nothing else.
func TestAnAddedFileIsLost(t *testing.T) {
	t.Parallel()
	a := newAdder(t, false, 3<<20)
	a.add(t, a.page)
	a.make(2)
	a.d.in(a.id, func(sp *space.Space) { remove(t, filepath.Join(sp.Root(), filepath.FromSlash(a.rel))) })
	a.later()
	a.arrived(t, 2)
	why := map[string]string{}
	for _, h := range a.d.status(a.id).Held {
		why[h.Path] = h.Reason
	}
	if len(why) != 2 || why[a.rel] != copies.HeldMissing || why["Page.md"] != copies.HeldWith {
		t.Errorf("%v", why)
	}
}

// Text does not wait for a large file.
func TestTextGoesBeforeALargeFile(t *testing.T) {
	t.Parallel()
	a := newAdder(t, false, 3<<20)
	a.add(t, a.page)
	other := a.d.create(a.id, "Z, after the page", "only text\n")
	a.srv.Always(copiestest.Stage, copiestest.Fault{Status: 503})
	a.d.svc.SyncNow(t.Context(), a.id)
	a.sp.Tip()
	if got := bodyOf(t, a.sp.Sp(), other); got != "only text\n" {
		t.Errorf("%q", got)
	}
	if _, err := os.Stat(filepath.Join(a.sp.Root, filepath.FromSlash(a.rel))); err == nil {
		t.Error("the file is there")
	}
}

// Whatever becomes of a request, the file and the page arrive once.
func TestAnAnswerAboutAFileIsLost(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		op     string
		fault  copiestest.Fault
		forget bool // what was staged, as after a day
	}{
		"the bytes on their way":      {copiestest.Stage, copiestest.Fault{Drop: "before"}, false},
		"the answer to the bytes":     {copiestest.Stage, copiestest.Fault{Drop: "after"}, false},
		"the change on its way":       {copiestest.Apply, copiestest.Fault{Drop: "before"}, false},
		"the bytes ran out":           {copiestest.Apply, copiestest.Fault{Drop: "before"}, true},
		"the answer to the change":    {copiestest.Apply, copiestest.Fault{Drop: "after"}, false},
		"that, and the bytes ran out": {copiestest.Apply, copiestest.Fault{Drop: "after"}, true},
	} {
		for _, separate := range []bool{false, true} {
			t.Run(fmt.Sprint(name, ", apart ", separate), func(t *testing.T) {
				t.Parallel()
				a := newAdder(t, separate, 3<<20)
				a.add(t, a.page)
				a.srv.Next(c.op, c.fault)
				if err := a.d.svc.SyncNow(t.Context(), a.id); err == nil {
					t.Fatal("no error")
				}
				a.shown(t)
				if c.forget {
					a.srv.DropStaged()
				}
				a.d.restart()
				a.later()
				a.d.sync(a.id)
				a.there(t, a.page)
				a.shown(t)
				if left := a.folder(t); len(left) != 0 {
					t.Errorf("still in the folder of the space: %v", left)
				}
			})
		}
	}
}

// What the server refuses stays with its page, and the person is told which it is.
// The rest goes. Once the server takes it, it goes too.
func TestAnAddedFileIsRefused(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		op     string
		fault  copiestest.Fault
		reason string
	}{
		"too large, by its bytes":  {copiestest.Stage, copiestest.Fault{Status: 413, Code: "file_too_large"}, copies.HeldTooLarge},
		"too large, by the change": {copiestest.Apply, copiestest.Fault{Status: 413, Code: "file_too_large"}, copies.HeldTooLarge},
		"not allowed":              {copiestest.Apply, copiestest.Fault{Status: 400, Code: "invalid"}, copies.HeldRefused},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newAdder(t, true, 3<<20)
			a.add(t, a.page)
			a.make(3)
			if c.op == copiestest.Stage {
				a.srv.Always(c.op, c.fault)
			} else {
				c.fault.Path = a.rel
				a.refuses(a.rel, c.fault)
			}
			a.later()
			a.arrived(t, 3)
			if strings.Contains(bodyOf(t, a.sp.Sp(), a.page), a.rel) {
				t.Error("the page names a file that is not there")
			}
			why := map[string]string{}
			for _, h := range a.d.status(a.id).Held {
				why[h.Path] = h.Reason
			}
			if len(why) != 2 || why[a.rel] != c.reason || why["Page.md"] != copies.HeldWith {
				t.Errorf("%v", why)
			}
			a.d.restart()
			a.shown(t)
		})
	}
}

// The organization has no room: text that names no new file goes, and file and
// page wait.
func TestThereIsNoRoomForAnAddedFile(t *testing.T) {
	t.Parallel()
	a := newAdder(t, true, 3<<20)
	a.add(t, a.page)
	a.refuses(a.rel, copiestest.Fault{Status: 507, Code: "quota_exceeded"})
	a.d.svc.SyncNow(t.Context(), a.id)
	a.shown(t)
	if u, err := a.d.svc.Unsent(t.Context(), a.id); err != nil || len(u.Items) != 2 {
		t.Errorf("%+v, %v", u, err)
	}
	a.srv.RefuseApply(nil)
	a.d.sync(a.id)
	a.there(t, a.page)
}

// The page is moved or deleted before it was sent, here or by somebody else.
func TestThePageOfAnAddedFileIsElsewhere(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		do   func(a *adder)
		gone bool
	}{
		"moved here": {func(a *adder) {
			a.d.in(a.id, func(sp *space.Space) { sp.Move(space.Author{}, a.page, "Drawer") })
		}, false},
		"moved there": {func(a *adder) { a.sp.Sp().Move(space.Author{}, a.page, "Drawer") }, false},
		"deleted here": {func(a *adder) {
			a.d.in(a.id, func(sp *space.Space) { sp.Delete(space.Author{}, a.page) })
		}, true},
		"deleted there": {func(a *adder) { a.sp.Sp().Delete(space.Author{}, a.page) }, false},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newAdder(t, true, 3<<20)
			a.add(t, a.page)
			c.do(a)
			a.sp.Tip()
			a.later()
			a.d.sync(a.id)
			if u, err := a.d.svc.Unsent(t.Context(), a.id); err != nil || len(u.Items) != 0 {
				t.Errorf("%+v, %v", u, err)
			}
			if !bytes.Equal(a.server(), a.data) {
				t.Error("the server does not have the file")
			}
			a.sp.Tip()
			if c.gone {
				return
			}
			if out := git(t, a.sp.Root, "grep", "-c", "-F", a.rel, "HEAD", "--", "*.md"); !strings.HasSuffix(strings.TrimSpace(out), ":1") {
				t.Errorf("the server's page: %q", out)
			}
		})
	}
}

// Signing out asks about the file, exports it with its page, or sends it.
func TestSigningOutWithAnAddedFile(t *testing.T) {
	t.Parallel()
	for _, how := range []copies.Leaving{copies.SendFirst, copies.ExportFirst, copies.DiscardThem} {
		t.Run(fmt.Sprint(how), func(t *testing.T) {
			t.Parallel()
			a := newAdder(t, true, 3<<20)
			a.add(t, a.page)
			acc := a.d.svc.Accounts()[0].ID
			if err := a.d.svc.SignOut(t.Context(), acc, copies.NotAsked, ""); err == nil {
				t.Fatal("nobody was asked")
			}
			to := filepath.Join(t.TempDir(), "export")
			if how == copies.ExportFirst {
				a.srv.Close()
			}
			a.d.svc.AgreeNow(t, a.id)
			if err := a.d.svc.SignOut(t.Context(), acc, how, to); err != nil {
				t.Fatal(err)
			}
			switch how {
			case copies.SendFirst:
				if !bytes.Equal(a.server(), a.data) {
					t.Error("the server does not have the file")
				}
			case copies.ExportFirst:
				if b, err := os.ReadFile(filepath.Join(to, a.id, filepath.FromSlash(a.rel))); err != nil || !bytes.Equal(b, a.data) {
					t.Errorf("exported: %d bytes, %v", len(b), err)
				}
			}
		})
	}
}

// What waits is counted within the room for attachments, and lets others go.
func TestAddedFilesTakeRoom(t *testing.T) {
	t.Parallel()
	a := newAdder(t, true, 3<<20)
	if err := a.d.svc.MayAdd(t.Context(), a.id, "x", a.sp.MaxFile+1, 0); !errors.As(err, new(*space.FileTooLargeError)) {
		t.Errorf("%v", err)
	}
	a.sp.MaxFile = 2 << 30
	if err := a.d.svc.MayAdd(t.Context(), a.id, "x", 1<<30, 0); err != nil {
		t.Fatal(err)
	}
	a.add(t, a.page)
	if err := a.d.svc.MayAdd(t.Context(), a.id, "x", 1<<30, 0); !errors.Is(err, copies.ErrFilesFull) {
		t.Errorf("%v", err)
	}
	a.d.setFree(100 << 20)
	if err := a.d.svc.MayAdd(t.Context(), a.id, "x", 20<<20, 40<<20); !errors.Is(err, copies.ErrDiskFull) {
		t.Errorf("%v", err)
	}
	if err := a.d.svc.MayAdd(t.Context(), a.id, "x", 10<<20, 20<<20); err != nil {
		t.Errorf("%v", err)
	}
}
