package copies_test

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

// The power goes when Git had moved the files of a copy, and the note of the
// move is still there. The branch and the index may be on the disk and the files
// not: what is not as the server sent it is put right, and nothing of it goes to
// the server as the person's. What the person did beside it does.
func TestAPowerCutAfterTheMove(t *testing.T) {
	t.Parallel()
	pic := strings.Repeat("new picture ", 40)
	for _, state := range []string{"missing", "empty", "zeros", "partial", "old"} {
		for _, index := range []string{"new", "old", "zeros"} {
			for _, both := range []bool{false, true} {
				name := state + ", index " + index
				if both {
					name += ", both changed"
				}
				t.Run(name, func(t *testing.T) {
					t.Parallel()
					var page, asset string
					p := newPair(t, func(sp *space.Space) {
						page = create(t, sp, "Page", text)
						create(t, sp, "Other", "other\n")
						create(t, sp, "Extra", "extra\n")
						a, err := sp.PutAsset(space.Author{}, page, "pic.bin", []byte(strings.Repeat("old picture ", 40)))
						if err != nil {
							t.Fatal(err)
						}
						asset = a.Rel
					})
					root := p.a.svc.Root(p.ia)
					before := files(t, root)
					oldIndex, err := os.ReadFile(filepath.Join(root, ".git", "index"))
					if err != nil {
						t.Fatal(err)
					}
					edit(t, p.sp.Sp(), page, add("written on the web\n"))
					create(t, p.sp.Sp(), "Web page", "made on the web\n")
					if err := p.sp.Sp().SetName(space.Author{}, "Renamed"); err != nil {
						t.Fatal(err)
					}
					if err := p.sp.Sp().Flush(); err != nil {
						t.Fatal(err)
					}
					write(t, filepath.Join(p.sp.Root, asset), pic)
					if err := p.sp.Sp().CommitOutside(t.Context(), []string{asset}); err != nil {
						t.Fatal(err)
					}
					p.sp.Tip()
					want := files(t, p.sp.Root)
					if both {
						p.a.create(p.ia, "Device page", "made on the device\n")
					}
					d := p.a.killAt("moved", 1, func() { p.a.svc.SyncNow(t.Context(), p.ia) })
					if d == nil {
						t.Fatal("not reached")
					}
					root = d.svc.Root(p.ia)
					moved := []string{"Page.md", "Web page.md", ".petalbook/space.yml", asset}
					for _, f := range moved {
						name := filepath.Join(root, filepath.FromSlash(f))
						switch _, had := before[f]; {
						case state == "missing" || state == "old" && !had:
							remove(t, name)
						case state == "empty":
							write(t, name, "")
						case state == "zeros":
							write(t, name, strings.Repeat("\x00", len(want[f])))
						case state == "partial":
							write(t, name, want[f][:len(want[f])/2])
						default:
							write(t, name, before[f])
						}
					}
					switch index {
					case "old":
						write(t, filepath.Join(root, ".git", "index"), string(oldIndex))
					case "zeros":
						write(t, filepath.Join(root, ".git", "index"), strings.Repeat("\x00", len(oldIndex)))
					}
					// The person's own, made before the engine runs again.
					write(t, filepath.Join(root, "Other.md"), want["Other.md"]+"by hand\n")
					remove(t, filepath.Join(root, "Extra.md"))
					want["Other.md"] += "by hand\n"
					delete(want, "Extra.md")
					if index != "zeros" {
						write(t, filepath.Join(root, "staged.txt"), "staged\n")
						git(t, root, "add", "staged.txt")
						want["staged.txt"] = "staged\n"
					}

					p.a = d
					d.in(p.ia, func(sp *space.Space) {})
					for _, f := range moved {
						if got := files(t, root)[f]; got != want[f] {
							t.Errorf("%s in the copy: %q", f, got)
						}
					}
					for range 2 {
						d.pass(time.Hour)
						d.sync(p.ia)
					}
					p.settle(t)
					got := files(t, p.sp.Root)
					for f, c := range want {
						if got[f] != c {
							t.Errorf("%s on the server: %q", f, got[f])
						}
					}
					for f := range got {
						if _, ok := want[f]; !ok && !(both && f == "Device page.md") {
							t.Errorf("%s is on the server", f)
						}
					}
				})
			}
		}
	}
}

// The note of a move is there until all that it wrote has been flushed, and no
// longer: when a flush fails the copy has not taken the change in, and does so
// with the next sync.
func TestTheNoteOfACopyGoesAfterTheFlush(t *testing.T) {
	t.Parallel()
	for _, both := range []bool{false, true} {
		name := "only the server's"
		if both {
			name = "both changed"
		}
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			var page string
			p := newPair(t, func(sp *space.Space) { page = create(t, sp, "Page", text) })
			edit(t, p.sp.Sp(), page, add("written on the web\n"))
			create(t, p.sp.Sp(), "Web page", "made on the web\n")
			p.sp.Tip()
			if both {
				p.a.create(p.ia, "Device page", "made on the device\n")
			}
			root := p.a.svc.Root(p.ia)
			var steps []string // the watcher and the steps are of one goroutine or wait for each other
			p.a.onStep(func(s string) { steps = append(steps, s) })
			w := make(chan string, 1000)
			fail := true
			defer gitstore.WatchFlush(root, func(name string) error {
				rel, _ := filepath.Rel(root, name)
				w <- filepath.ToSlash(rel)
				if fail && rel == "Page.md" {
					return errors.New("the disk is broken")
				}
				return nil
			})()
			if err := p.a.svc.SyncNow(t.Context(), p.ia); err == nil {
				t.Fatal("no error")
			}
			if !slices.Contains(steps, "move noted") || slices.Contains(steps, "moved") || slices.Contains(steps, "joined") || slices.Contains(steps, "move finished") {
				t.Errorf("steps: %q", steps)
			}
			fail, steps = false, nil
			for len(w) > 0 {
				<-w
			}
			p.a.onStep(func(s string) {
				if s == "move finished" || s == "moved" {
					var flushed []string
					for len(w) > 0 {
						flushed = append(flushed, <-w)
					}
					if s == "moved" {
						return
					}
					for _, f := range []string{"Page.md", "Web page.md", ".", ".git/refs/heads", ".git"} {
						if !slices.Contains(flushed, f) {
							t.Errorf("%s was not flushed: %q", f, flushed)
						}
					}
				}
				steps = append(steps, s)
			})
			p.a.pass(time.Hour)
			p.a.sync(p.ia)
			p.a.onStep(nil)
			if !slices.Contains(steps, "move finished") {
				t.Errorf("steps: %q", steps)
			}
			for len(w) > 0 {
				<-w
			}
			fail = false
			p.settle(t)
			has(t, p.sp.Root, "written on the web")
		})
	}
}

// The first copy has no note: it is not a space before all its files have been
// flushed.
func TestTheFirstCopyIsFlushed(t *testing.T) {
	t.Parallel()
	p := newPair(t, func(sp *space.Space) { create(t, sp, "Page", text) })
	d := newDevice(t)
	d.connect(p.srv, p.srv.Token("bo"))
	var flushed []string
	setup := map[string]string{} // what git does not flush, as it was then
	d.onStep(func(s string) {
		switch s {
		case "make:registered":
			id := d.svc.List()[0].ID
			root := d.svc.Root(id)
			t.Cleanup(gitstore.WatchFlush(root, func(name string) error {
				d.mu.Lock()
				defer d.mu.Unlock()
				rel, _ := filepath.Rel(root, name)
				rel = filepath.ToSlash(rel)
				flushed = append(flushed, rel)
				if rel == ".git/HEAD" || rel == ".git/config" {
					b, _ := os.ReadFile(name)
					setup[rel] = string(b)
				}
				return nil
			}))
		case "make:filled":
			root := d.svc.Root(d.svc.List()[0].ID)
			d.mu.Lock()
			defer d.mu.Unlock()
			for _, f := range []string{".git/HEAD", ".git/config"} {
				if b, err := os.ReadFile(filepath.Join(root, f)); err != nil || setup[f] != string(b) {
					t.Errorf("%s was flushed with %q, and has %q %v", f, setup[f], b, err)
				}
			}
			for _, f := range []string{"Page.md", ".petalbook/space.yml", ".petalbook", ".", ".git"} {
				if !slices.Contains(flushed, f) {
					t.Errorf("%s was not flushed: %q", f, flushed)
				}
			}
			flushed = nil
		}
	})
	d.keep(p.srv, p.srv.Token("bo"), p.sp.ID)
	if flushed != nil {
		t.Errorf("not reached: %q", flushed)
	}
}
