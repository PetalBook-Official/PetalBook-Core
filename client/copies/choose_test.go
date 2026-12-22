package copies_test

import (
	"fmt"
	"os"
	"runtime"
	"slices"
	"strings"
	"testing"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// heldAs is what is held of a copy, "path: reason", sorted.
func heldAs(s copies.Status) []string {
	var out []string
	for _, h := range s.Held {
		out = append(out, h.Path+": "+h.Reason)
	}
	slices.Sort(out)
	return out
}

func attach(t *testing.T, sp *space.Space, page, name string, size int) string {
	t.Helper()
	a, err := sp.PutAsset(space.Author{}, page, name, []byte(strings.Repeat("x", size)))
	if err != nil {
		t.Fatal(err)
	}
	return a.Rel
}

// limited is a pair whose server takes files of 4000 bytes, which the device
// knows.
func limited(t *testing.T, fill func(sp *space.Space)) *pair {
	t.Helper()
	p := &pair{srv: copiestest.New(t)}
	p.sp = p.srv.AddSpace("SPACE00001", "Work", "bo", false)
	fill(p.sp.Sp())
	p.sp.MaxFile = 4000
	p.a, p.b = newDevice(t), newDevice(t)
	p.ia = p.a.keep(p.srv, p.srv.Token("bo"), p.sp.ID)
	p.ib = p.b.keep(p.srv, p.srv.Token("bo"), p.sp.ID)
	return p
}

// A page that links to a file that cannot go is held with it when the server
// does not have that file; what links to the page is held too, if it is new.
func TestHeldWithWhatItLinksTo(t *testing.T) {
	t.Parallel()
	var one, two, three string
	p := limited(t, func(sp *space.Space) {
		one = create(t, sp, "One", text)
		two = create(t, sp, "Two", text)
		three = create(t, sp, "Three", text)
	})
	var big, small string
	p.a.in(p.ia, func(sp *space.Space) {
		big = attach(t, sp, one, "big.bin", 5000)
		small = attach(t, sp, one, "small.bin", 50)
		edit(t, sp, one, add("[big](/"+big+")\n"))
		n := create(t, sp, "New", "![](/"+big+")\n")
		create(t, sp, "Newer", "see [New](/New.md \""+n+"\")\n")
		create(t, sp, "Free", "[small](/"+small+") and [One](/One.md)\n")
		edit(t, sp, two, add("[Newer](/Newer.md)\n"))
		edit(t, sp, three, add("[One](/One.md \""+one+"\")\n"))
	})
	p.a.sync(p.ia)
	want := []string{"New.md: with_a_held_file", "Newer.md: with_a_held_file", "One.md: with_a_held_file", "Two.md: with_a_held_file", big + ": too_large"}
	if got := heldAs(p.a.status(p.ia)); !slices.Equal(got, want) {
		t.Errorf("held %q", got)
	}
	got := files(t, p.sp.Root)
	if !strings.Contains(got["Free.md"], "small") || got[small] == "" || !strings.Contains(got["Three.md"], "[One]") || strings.Contains(got["One.md"], "big") || got["New.md"] != "" {
		t.Errorf("on the server: %q", got)
	}
	here := files(t, p.a.svc.Root(p.ia))
	if len(here[big]) != 5000 || !strings.Contains(here["One.md"], "big") || here["Newer.md"] == "" {
		t.Error("what is held is not here any more")
	}
	// A sync that brings something new leaves them alone.
	edit(t, p.sp.Sp(), three, add("written there\n"))
	p.a.sync(p.ia)
	if got := heldAs(p.a.status(p.ia)); !slices.Equal(got, want) {
		t.Errorf("then held %q", got)
	}
	// With a higher limit all of it goes.
	p.sp.MaxFile = 1 << 20
	p.settle(t)
	if got := files(t, p.sp.Root); len(got[big]) != 5000 || !strings.Contains(got["Newer.md"], "New.md") || !strings.Contains(got["Two.md"], "Newer.md") {
		t.Errorf("on the server: %d files", len(got))
	}
}

// A page that links to a file the server has goes, though that file's change
// does not.
func TestHeldChangeOfAKnownFile(t *testing.T) {
	t.Parallel()
	var one, file string
	p := limited(t, func(sp *space.Space) {
		one = create(t, sp, "One", text)
		file = attach(t, sp, one, "a.bin", 100)
	})
	write(t, p.a.svc.Root(p.ia)+"/"+file, strings.Repeat("y", 6000))
	p.a.edit(p.ia, one, add("[a](/"+file+")\n"))
	p.a.sync(p.ia)
	p.a.sync(p.ia) // the file was in no commit before
	if got := heldAs(p.a.status(p.ia)); !slices.Equal(got, []string{file + ": too_large"}) {
		t.Errorf("held %q", got)
	}
	has(t, p.sp.Root, "[a](")
	if len(files(t, p.a.svc.Root(p.ia))[file]) != 6000 {
		t.Error("the change is gone")
	}
}

// What other programs put into the folder and a server does not take.
func TestHeldKinds(t *testing.T) {
	t.Parallel()
	if runtime.GOOS == "windows" {
		t.Skip("such files cannot be made here")
	}
	var one string
	p := newPair(t, func(sp *space.Space) { one = create(t, sp, "One", text) })
	root := p.a.svc.Root(p.ia)
	setting := files(t, root)[".petalbook/space.yml"]
	write(t, root+"/.petalbook/space.yml", setting+"extra: true\n")
	write(t, root+"/a:b.txt", "a name\n")
	write(t, root+"/run.txt", "a program\n")
	if err := os.Chmod(root+"/run.txt", 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("One.md", root+"/link.txt"); err != nil {
		t.Fatal(err)
	}
	write(t, root+"/notes.txt", "plain\n")
	write(t, root+"/bad.md", "---\nid: "+one+"x\n---\nnot an id\n")
	copiestest.Git(t, root, "add", "-A")
	copiestest.Git(t, root, "commit", "-q", "-m", "by hand")
	p.a.edit(p.ia, one, add("typed here\n"))
	p.a.sync(p.ia)
	want := []string{".petalbook/space.yml: copy_setting", "a:b.txt: name", "bad.md: not_a_page", "link.txt: not_an_ordinary_file", "run.txt: not_an_ordinary_file"}
	if got := heldAs(p.a.status(p.ia)); !slices.Equal(got, want) {
		t.Errorf("held %q", got)
	}
	has(t, p.sp.Root, "typed here")
	has(t, p.sp.Root, "plain")
	here := files(t, root)
	for f, b := range map[string]string{"a:b.txt": "a name\n", "run.txt": "a program\n", ".petalbook/space.yml": setting + "extra: true\n"} {
		if here[f] != b {
			t.Errorf("%s has %q", f, here[f])
		}
	}
}

// A large change goes in parts, and a page that moved is never in two of them:
// at every moment the server has each page once.
func TestSplit(t *testing.T) {
	t.Parallel()
	var ids []string
	p := newPair(t, func(sp *space.Space) {
		for i := range 12 {
			ids = append(ids, create(t, sp, fmt.Sprintf("Page %02d", i), text))
		}
	})
	p.a.svc.SetPartFiles(3)
	p.a.in(p.ia, func(sp *space.Space) {
		for i, id := range ids {
			switch {
			case i < 6:
				if _, err := sp.Move(space.Author{}, id, "Moved"); err != nil {
					t.Fatal(err)
				}
			case i < 9:
				edit(t, sp, id, add("typed here\n"))
			default:
				if err := sp.Delete(space.Author{}, id); err != nil {
					t.Fatal(err)
				}
			}
		}
		for i := range 5 {
			create(t, sp, fmt.Sprintf("New %d", i), "new\n")
		}
	})
	p.a.onStep(func(s string) {
		if s != "answered" {
			return
		}
		n := map[string]int{}
		for path := range files(t, p.sp.Root) {
			if i := strings.Index(path, "Page "); i >= 0 {
				n[path[i:]]++
			}
		}
		for i := range 9 {
			if name := fmt.Sprintf("Page %02d.md", i); n[name] != 1 {
				t.Errorf("%s is %d times on the server", name, n[name])
			}
		}
	})
	p.srv.Reset()
	p.a.sync(p.ia)
	// 5 new, 6 moves of two files, 3 edits, 3 deletions.
	if n := p.srv.Count(copiestest.Apply); n < 8 || n > 11 {
		t.Errorf("%d applies", n)
	}
	p.a.onStep(nil)
	p.settle(t)
}
