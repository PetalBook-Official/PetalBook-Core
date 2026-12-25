package copies_test

import (
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// pair is a server's space with two devices of one person that keep it.
type pair struct {
	srv    *copiestest.Server
	sp     *copiestest.Space
	a, b   *device
	ia, ib string
}

func newPair(t *testing.T, fill func(sp *space.Space)) *pair {
	t.Helper()
	return pairOf(t, newDevice, fill)
}

func pairOf(t *testing.T, device func(*testing.T) *device, fill func(sp *space.Space)) *pair {
	t.Helper()
	p := &pair{srv: copiestest.New(t)}
	p.sp = p.srv.AddSpace("SPACE00001", "Work", "bo", false)
	if fill != nil {
		fill(p.sp.Sp())
	}
	p.a, p.b = device(t), device(t)
	p.ia = p.a.keep(p.srv, p.srv.Token("bo"), p.sp.ID)
	p.ib = p.b.keep(p.srv, p.srv.Token("bo"), p.sp.ID)
	return p
}

// settle syncs both until nothing moves, and wants them equal to the server.
func (p *pair) settle(t *testing.T) {
	t.Helper()
	for range 2 {
		p.a.sync(p.ia)
		p.b.sync(p.ib)
	}
	p.a.sync(p.ia)
	p.a.same(p.ia, p.sp)
	p.b.same(p.ib, p.sp)
	for _, s := range []copies.Status{p.a.status(p.ia), p.b.status(p.ib)} {
		if s.State != copies.StateOK || s.Unsent != 0 || len(s.Held) != 0 {
			t.Errorf("%+v", s)
		}
	}
}

// A folder without a page goes between two copies, with Git and without: made,
// moved and deleted.
func TestAnEmptyFolderGoesAround(t *testing.T) {
	t.Parallel()
	for name, device := range map[string]func(*testing.T) *device{"with Git": newDevice, "without": newWriting} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			p := pairOf(t, device, func(sp *space.Space) { create(t, sp, "One", text) })
			for _, step := range []struct {
				do   func(sp *space.Space) error
				want string
			}{
				{func(sp *space.Space) error { _, err := sp.CreateFolder(space.Author{}, "Shelf"); return err }, "Shelf"},
				{func(sp *space.Space) error { _, err := sp.MoveFolder(space.Author{}, "Shelf", "Box"); return err }, "Box"},
				{func(sp *space.Space) error { _, err := sp.DeleteFolder(space.Author{}, "Box", false); return err }, ""},
			} {
				p.a.in(p.ia, func(sp *space.Space) {
					if err := step.do(sp); err != nil {
						t.Fatal(err)
					}
				})
				p.settle(t)
				for _, root := range []string{p.sp.Root, p.b.svc.Root(p.ib)} {
					got, err := filepath.Glob(filepath.Join(root, "*", ".gitkeep"))
					if err != nil || step.want == "" && len(got) != 0 || step.want != "" && (len(got) != 1 || filepath.Base(filepath.Dir(got[0])) != step.want) {
						t.Errorf("%q %v, not %q", got, err, step.want)
					}
				}
			}
		})
	}
}

const text = "first line\n\nsecond line\n\nthird line\n\nfourth line\n"

func TestSendAndReceive(t *testing.T) {
	t.Parallel()
	var one, two string
	p := newPair(t, func(sp *space.Space) {
		one = create(t, sp, "One", text)
		two = create(t, sp, "Two", text)
	})
	p.a.edit(p.ia, one, add("from a\n"))
	three := p.a.create(p.ia, "Three", "new on a\n")
	p.a.in(p.ia, func(sp *space.Space) {
		if _, err := sp.PutAsset(space.Author{}, three, "pic.bin", []byte("\x00\x01picture")); err != nil {
			t.Fatal(err)
		}
		if err := sp.Delete(space.Author{}, two); err != nil {
			t.Fatal(err)
		}
	})
	if s := p.a.status(p.ia); s.State != copies.StateOK && s.State != copies.StateUnsent {
		t.Errorf("%+v", s)
	}
	p.srv.Reset()
	p.a.sync(p.ia)
	if n := p.srv.Count(copiestest.Apply); n != 1 {
		t.Errorf("%d applies for one change", n)
	}
	if s := p.a.status(p.ia); s.State != copies.StateOK || s.Unsent != 0 || p.a.svc.Shared(p.ia) != p.sp.Tip() || p.a.svc.Pending(p.ia) {
		t.Errorf("%+v", s)
	}
	p.settle(t)
	if p.b.body(p.ib, one) != text+"from a\n" || p.b.body(p.ib, three) != "new on a\n" {
		t.Errorf("on the other device: %q, %q", p.b.body(p.ib, one), p.b.body(p.ib, three))
	}
	// The server's own people.
	edit(t, p.sp.Sp(), one, add("from the web\n"))
	p.settle(t)
	if p.a.body(p.ia, one) != text+"from a\nfrom the web\n" {
		t.Errorf("%q", p.a.body(p.ia, one))
	}
	// Nothing to do is nothing asked but where it is.
	p.srv.Reset()
	p.a.pass(1e11)
	p.a.svc.Poll()
	if p.srv.Count(copiestest.Heads) != 1 || p.srv.Count("") != 1 {
		t.Errorf("%d requests for nothing", p.srv.Count(""))
	}
}

// Two devices that change the same space end with the same files, and every
// line that was typed is in one of them.
func TestCrossedChanges(t *testing.T) {
	t.Parallel()
	replace := func(from, to string) func(string) string {
		return func(b string) string { return strings.Replace(b, from, to, 1) }
	}
	title := func(t *testing.T, d *device, id, page, to string) {
		d.in(id, func(sp *space.Space) {
			p, err := sp.Get(page)
			if err != nil {
				t.Fatal(err)
			}
			m := p.Meta.Clone()
			m[m.Index("title")].Value = to
			if _, err := sp.Save(space.Author{}, page, p.Rev, m, p.Body); err != nil {
				t.Fatal(err)
			}
		})
	}
	del := func(t *testing.T, d *device, id, page string) {
		d.in(id, func(sp *space.Space) {
			if err := sp.Delete(space.Author{}, page); err != nil {
				t.Fatal(err)
			}
		})
	}
	for name, c := range map[string]struct {
		do    func(t *testing.T, p *pair, page, other string)
		lines []string
	}{
		"other lines": {func(t *testing.T, p *pair, page, _ string) {
			p.a.edit(p.ia, page, replace("first", "FIRST"))
			p.b.edit(p.ib, page, replace("fourth", "FOURTH"))
		}, []string{"FIRST line", "FOURTH line"}},
		"the same line": {func(t *testing.T, p *pair, page, _ string) {
			p.a.edit(p.ia, page, replace("second line", "second by a"))
			p.b.edit(p.ib, page, replace("second line", "second by b"))
		}, []string{"second by a", "second by b"}},
		"deleted and edited": {func(t *testing.T, p *pair, page, _ string) {
			del(t, p.a, p.ia, page)
			p.b.edit(p.ib, page, add("typed by b\n"))
		}, []string{"typed by b"}},
		"edited and deleted": {func(t *testing.T, p *pair, page, _ string) {
			p.a.edit(p.ia, page, add("typed by a\n"))
			del(t, p.b, p.ib, page)
		}, []string{"typed by a"}},
		"renamed and edited": {func(t *testing.T, p *pair, page, _ string) {
			title(t, p.a, p.ia, page, "Another name")
			p.b.edit(p.ib, page, add("typed by b\n"))
		}, []string{"typed by b", "Another name"}},
		"renamed twice": {func(t *testing.T, p *pair, page, _ string) {
			title(t, p.a, p.ia, page, "Name by a")
			title(t, p.b, p.ib, page, "Name by b")
		}, []string{"Name by"}},
		"one name for two new pages": {func(t *testing.T, p *pair, _, _ string) {
			p.a.create(p.ia, "Same", "body by a\n")
			p.b.create(p.ib, "Same", "body by b\n")
		}, []string{"body by a", "body by b"}},
		"names swapped": {func(t *testing.T, p *pair, page, other string) {
			title(t, p.a, p.ia, page, "Third")
			title(t, p.a, p.ia, other, "Page")
			title(t, p.a, p.ia, page, "Other")
			p.b.edit(p.ib, other, add("typed by b\n"))
		}, []string{"typed by b", "first line"}},
	} {
		for kind, device := range map[string]func(*testing.T) *device{"": newDevice, " without Git": newWriting} {
			t.Run(name+kind, func(t *testing.T) {
				t.Parallel()
				var page, other string
				p := pairOf(t, device, func(sp *space.Space) {
					page = create(t, sp, "Page", text)
					other = create(t, sp, "Other", "other text\n")
				})
				c.do(t, p, page, other)
				p.settle(t)
				for _, l := range c.lines {
					has(t, p.sp.Root, l)
				}
			})
		}
	}
}

// What is written while a sync runs waits for the next one, and is not taken
// for something the server deleted or undid.
func TestWritingDuringASync(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"fetched", "cut", "saved", "staged", "answered", "accepted", "settled"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			var page string
			p := newPair(t, func(sp *space.Space) { page = create(t, sp, "Page", text) })
			p.a.edit(p.ia, page, add("before\n"))
			var made string
			done := false
			p.a.onStep(func(s string) {
				if s == step && !done {
					done = true
					p.a.edit(p.ia, page, add("meanwhile\n"))
					made = p.a.create(p.ia, "Meanwhile", "a page made meanwhile\n")
					edit(t, p.sp.Sp(), page, func(b string) string { return "web\n" + b })
				}
			})
			p.a.sync(p.ia)
			if !done {
				t.Fatal("the step was not reached")
			}
			p.a.onStep(nil)
			p.settle(t)
			if got := p.a.body(p.ia, page); got != "web\n"+text+"before\nmeanwhile\n" {
				t.Errorf("%q", got)
			}
			if p.b.body(p.ib, made) != "a page made meanwhile\n" {
				t.Error("the new page is gone")
			}
		})
	}
}

// A file that another program changed in the folder of a copy goes like
// anything else, also when the server changed it meanwhile.
func TestChangedByAnotherProgram(t *testing.T) {
	t.Parallel()
	var page string
	p := newPair(t, func(sp *space.Space) { page = create(t, sp, "Page", text) })
	file := p.a.svc.Root(p.ia) + "/Page.md"
	b := files(t, p.a.svc.Root(p.ia))["Page.md"]
	write(t, file, b+"by another program\n")
	edit(t, p.sp.Sp(), page, func(b string) string { return strings.Replace(b, "first", "FIRST", 1) })
	p.settle(t)
	has(t, p.sp.Root, "by another program")
	has(t, p.sp.Root, "FIRST line")
}

// The server has a file where a device has a folder, or the other way round:
// nothing of either is lost. The server takes no folder in place of a file, so
// then what is in the folder stays on the device, and is told.
func TestAFileMeetsAFolder(t *testing.T) {
	t.Parallel()
	for _, serverHasFile := range []bool{false, true} {
		p := newPair(t, func(sp *space.Space) { create(t, sp, "Page", text) })
		first, second := "n/in.txt", "n"
		if serverHasFile {
			first, second = second, first
		}
		put := func(d *device, id, rel, content string) {
			d.in(id, func(sp *space.Space) {
				if err := os.MkdirAll(filepath.Dir(filepath.Join(sp.Root(), rel)), 0o755); err != nil {
					t.Fatal(err)
				}
				write(t, filepath.Join(sp.Root(), rel), content)
				git(t, sp.Root(), "add", "-A")
				git(t, sp.Root(), "commit", "-qm", "by hand")
			})
		}
		put(p.a, p.ia, first, "from a\n")
		p.a.sync(p.ia)
		put(p.b, p.ib, second, "from b\n")
		p.b.sync(p.ib)
		if !serverHasFile {
			p.settle(t)
			has(t, p.sp.Root, "from b")
			has(t, p.sp.Root, "from a")
			continue
		}
		p.b.sync(p.ib)
		has(t, p.sp.Root, "from a")
		has(t, p.b.svc.Root(p.ib), "from a")
		has(t, p.b.svc.Root(p.ib), "from b")
		held := false
		for _, h := range p.b.status(p.ib).Held {
			held = held || h.Path == "n/in.txt" && h.Reason == copies.HeldRefused
		}
		if !held {
			t.Errorf("%+v", p.b.status(p.ib))
		}
	}
}

// While a device holds a folder that has the name of a server's file, that file's
// copy is held with it and follows the server's, however often it is edited. What
// the person wrote in the copy goes to the server as any other file.
func TestAFileAsideFollowsTheServers(t *testing.T) {
	t.Parallel()
	p := newPair(t, func(sp *space.Space) { create(t, sp, "Page", text) })
	commit := func(d *device, id string, change func(root string)) {
		d.in(id, func(sp *space.Space) {
			change(sp.Root())
			git(t, sp.Root(), "add", "-A")
			git(t, sp.Root(), "commit", "-qm", "by hand")
		})
	}
	edit := func(content string) {
		commit(p.a, p.ia, func(root string) { write(t, filepath.Join(root, "n"), content) })
		p.a.sync(p.ia)
		p.b.sync(p.ib)
		p.b.sync(p.ib)
	}
	// aside are the copies in a folder, and what each has.
	aside := func(root string) map[string]string {
		got := files(t, root)
		for rel := range got {
			if !strings.HasPrefix(rel, "n (conflict copy") {
				delete(got, rel)
			}
		}
		return got
	}
	only := func(root string, want ...string) {
		t.Helper()
		got := slices.Sorted(maps.Values(aside(root)))
		if !slices.Equal(got, want) {
			t.Errorf("%s has the copies %q, not %q", root, got, want)
		}
	}
	commit(p.b, p.ib, func(root string) {
		if err := os.Mkdir(filepath.Join(root, "n"), 0o755); err != nil {
			t.Fatal(err)
		}
		write(t, filepath.Join(root, "n", "in.txt"), "from b\n")
	})
	here := p.b.svc.Root(p.ib)
	for _, v := range []string{"v0\n", "v1\n", "v2\n", "v1\n", "v3\n"} {
		edit(v)
		only(p.sp.Root)
		only(here, v)
		if got := files(t, p.sp.Root)["n"]; got != v {
			t.Errorf("the server's file is %q", got)
		}
	}
	has(t, here, "from b")

	commit(p.b, p.ib, func(root string) {
		for rel := range aside(root) {
			write(t, filepath.Join(root, rel), "v3 and mine\n")
		}
	})
	edit("v4\n")
	edit("v5\n")
	only(p.sp.Root, "v3 and mine\n")
	only(here, "v3 and mine\n", "v5\n")

	// With another name for the folder all of it goes.
	commit(p.b, p.ib, func(root string) {
		if err := os.Rename(filepath.Join(root, "n"), filepath.Join(root, "m")); err != nil {
			t.Fatal(err)
		}
	})
	p.b.sync(p.ib)
	p.settle(t)
	only(p.sp.Root, "v3 and mine\n", "v5\n")
	has(t, p.sp.Root, "from b")
}

// While somebody writes without a pause a sync still ends, and the rest goes
// with the next one.
func TestASyncEndsWhileSomebodyWrites(t *testing.T) {
	t.Parallel()
	var page string
	p := newPair(t, func(sp *space.Space) { page = create(t, sp, "Page", text) })
	p.a.edit(p.ia, page, add("first\n"))
	n := 0
	p.a.onStep(func(s string) {
		if s == "answered" {
			if n++; n > 5 {
				t.Error("it goes on and on")
				p.a.onStep(nil)
				return
			}
			p.a.edit(p.ia, page, add("again\n"))
		}
	})
	p.a.sync(p.ia)
	p.a.onStep(nil)
	if n != 1 {
		t.Errorf("%d changes were sent", n)
	}
	if s := p.a.status(p.ia); s.State != copies.StateUnsent || s.Unsent != 1 {
		t.Errorf("%+v", s)
	}
	p.a.pass(time.Minute)
	p.a.svc.Poll()
	has(t, p.sp.Root, "again")
	p.settle(t)
}
