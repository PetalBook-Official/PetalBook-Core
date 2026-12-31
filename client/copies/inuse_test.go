package copies_test

import (
	"errors"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/space"
)

// Windows deletes no file that another program has open and moves no folder
// with one in it: a virus scanner, a backup, an editor, a Git that was just
// stopped. What is to go then goes later, and is not said to be gone before.

// isGoing fails unless the copy is there, on its way out, and nobody is given
// its space.
func (o *solo) isGoing(t *testing.T, when string) {
	t.Helper()
	if s := o.d.status(o.id); s.State != copies.StateRemoving {
		t.Fatalf("%s: %+v", when, s)
	}
	if _, release, err := o.d.mgr.Acquire(t.Context(), o.id); err == nil {
		release()
		t.Errorf("%s: its space is opened", when)
	} else if !errors.Is(err, spaces.ErrNotFound) {
		t.Errorf("%s: %v", when, err)
	}
	if o.srv.Registered(o.sp.ID) == "" || len(o.srv.Confirmed()) != 0 {
		t.Errorf("%s: the server was told that it is gone", when)
	}
}

func TestACopyInUseGoesLater(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		// whole: it goes only when nothing is lost with it, so nothing of it is
		// deleted before all of it can be.
		whole bool
		typed bool // with something that is only here
		end   func(t *testing.T, o *solo) error
	}{
		"turned off": {true, false, func(t *testing.T, o *solo) error { return o.d.svc.Unkeep(t.Context(), o.id, false) }},
		"given up": {false, true, func(t *testing.T, o *solo) error {
			o.d.svc.AgreeNow(t, o.id)
			return o.d.svc.Unkeep(t.Context(), o.id, true)
		}},
		"the server asks": {false, true, func(t *testing.T, o *solo) error { o.srv.Remove(o.sp.ID, true); return nil }},
		"not shared":      {true, false, func(t *testing.T, o *solo) error { o.srv.Unshare("bo", o.sp.ID, copies.UnsharedMembership); return nil }},
	} {
		for what, file := range map[string]func(o *solo) string{
			"a page":    func(o *solo) string { return filepath.Join(o.d.svc.Root(o.id), "Page.md") },
			"its index": func(o *solo) string { return filepath.Join(spaces.Layout{Dir: o.d.dir}.StateDir(o.id), "index.db") },
		} {
			t.Run(name+", "+what, func(t *testing.T) {
				t.Parallel()
				o := newSolo(t)
				if c.typed {
					o.d.edit(o.id, o.page, add("only here\n"))
				}
				o.d.in(o.id, func(*space.Space) {}) // it has an index from then on
				before := files(t, o.d.svc.Root(o.id))
				letGo := o.d.hold(file(o))
				err := c.end(t, o)
				asked := name == "the server asks" || name == "not shared"
				if !asked && err == nil {
					t.Error("it is said to be gone")
				}
				if asked {
					o.d.pass(time.Hour)
					o.d.svc.Poll()
				}
				o.isGoing(t, "at first")
				o.d.pass(time.Hour)
				o.d.svc.Poll()
				o.isGoing(t, "an hour later")
				if c.whole && what == "a page" {
					if now := files(t, o.d.svc.Root(o.id)); !maps.Equal(now, before) {
						t.Errorf("half of it is deleted: %v", slices.Sorted(maps.Keys(now)))
					}
				}
				o.d.restart()
				o.isGoing(t, "after a restart")
				o.d.svc.Poll()
				o.isGoing(t, "tried after a restart")
				letGo()
				o.d.pass(time.Hour)
				o.d.svc.Poll()
				o.isGone(t)
				if name == "the server asks" {
					o.d.pass(time.Hour)
					o.d.svc.Poll() // it is told with the next question
					if got := o.srv.Confirmed(); !slices.Equal(got, []string{o.sp.ID}) {
						t.Errorf("confirmed %q", got)
					}
				} else if !asked && o.srv.Registered(o.sp.ID) != "" {
					t.Error("the server was not told")
				}
			})
		}
	}
}

// The attachments that are kept beside a copy go with it, or it stays noted.
func TestAnAttachmentInUseGoesLater(t *testing.T) {
	t.Parallel()
	o, rels := apart(t, 2)
	acc := o.d.svc.Accounts()[0].ID
	o.d.in(o.id, func(sp *space.Space) {
		for _, rel := range rels {
			if _, err := read(t, sp, rel); err != nil {
				t.Fatal(err)
			}
		}
	})
	var kept []string
	filepath.WalkDir(filepath.Join(o.d.dir, "accounts", acc, "cache"), func(p string, e fs.DirEntry, err error) error {
		if err == nil && !e.IsDir() {
			kept = append(kept, p)
		}
		return nil
	})
	if len(kept) != 2 {
		t.Fatalf("%q", kept)
	}
	letGo := o.d.hold(kept[1])
	if err := o.d.svc.Unkeep(t.Context(), o.id, false); err == nil {
		t.Error("it is said to be gone")
	}
	o.isGoing(t, "at first")
	letGo()
	o.d.pass(time.Hour)
	o.d.svc.Poll()
	o.isGone(t)
	if n, on := o.d.svc.Cached(acc); n != 0 || on != 0 {
		t.Errorf("%d bytes, %d files", n, on)
	}
}

func TestSignOutWithAFileInUse(t *testing.T) {
	t.Parallel()
	folderGone := func(t *testing.T, o *solo, acc string) {
		t.Helper()
		if _, err := os.Lstat(filepath.Join(o.d.dir, "accounts", acc)); !errors.Is(err, fs.ErrNotExist) {
			t.Errorf("the account's folder is there: %v", err)
		}
	}
	t.Run("of a copy", func(t *testing.T) {
		t.Parallel()
		o := newSolo(t)
		acc := o.d.svc.Accounts()[0].ID
		letGo := o.d.hold(filepath.Join(o.d.svc.Root(o.id), "Page.md"))
		if err := o.d.svc.SignOut(t.Context(), acc, copies.DiscardThem, ""); err == nil {
			t.Error("it is said to be gone")
		}
		if len(o.d.svc.Accounts()) != 1 {
			t.Fatal("the account is gone, its copy is not")
		}
		letGo()
		if err := o.d.svc.SignOut(t.Context(), acc, copies.DiscardThem, ""); err != nil {
			t.Error(err)
		}
		o.isGone(t)
		folderGone(t, o, acc)
	})
	// out signs out while the token is in use.
	out := func(t *testing.T) (o *solo, acc string, letGo func()) {
		o = newSolo(t)
		acc = o.d.svc.Accounts()[0].ID
		letGo = o.d.hold(o.d.tokens()[0])
		if err := o.d.svc.SignOut(t.Context(), acc, copies.DiscardThem, ""); !errors.Is(err, copies.ErrFilesLeft) {
			t.Errorf("%v", err)
		}
		o.isGone(t)
		if len(o.d.svc.Accounts()) != 0 {
			t.Error("the account is there")
		}
		return o, acc, letGo
	}
	t.Run("of the account", func(t *testing.T) {
		t.Parallel()
		o, acc, letGo := out(t)
		o.d.svc.Poll()
		letGo()
		o.d.pass(time.Hour)
		o.d.svc.Poll()
		folderGone(t, o, acc)
	})
	t.Run("of the account, and a restart", func(t *testing.T) {
		t.Parallel()
		o, acc, letGo := out(t)
		o.d.restart()
		letGo()
		o.d.pass(time.Hour)
		o.d.svc.Poll()
		folderGone(t, o, acc)
	})
	t.Run("of the account, and signed in again", func(t *testing.T) {
		t.Parallel()
		o, _, letGo := out(t)
		id := o.d.keep(o.srv, o.srv.Token("bo"), o.sp.ID)
		letGo()
		o.d.pass(time.Hour)
		o.d.svc.Poll()
		o.d.sync(id)
		o.d.same(id, o.sp)
		o.d.restart()
		if l := o.d.tokens(); len(l) != 1 {
			t.Errorf("%q", l)
		}
		o.d.sync(id)
	})
}

// Files of names that this system cannot hold come to a space of which there is
// a copy. The copy stays as it is and can be used, what is written in it goes
// to the server, and it says why it takes nothing in; when they are renamed, it
// goes on.
func TestNamesThatCannotBeStoredComeLater(t *testing.T) {
	t.Parallel()
	for _, names := range [][]string{{"CON.md"}, {"a:b.md"}, {"dot./x.md"}, {"back\\slash.md"}, {"..\\..\\up.md"}, {"Plan.md", "PLAN.md"}} {
		t.Run(names[0], func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			o.d.svc.SetSystem("windows")
			root := o.d.svc.Root(o.id)
			good := git(t, o.sp.Root, "rev-parse", o.sp.Tip()+"^{tree}")
			before := files(t, root)
			commitNames(t, o.sp, names)
			for range 2 {
				o.d.pass(time.Hour)
				o.d.svc.Poll()
				if s := o.d.status(o.id); s.State != copies.StateError || s.Reason != copies.ReasonNames {
					t.Errorf("%+v", s)
				}
				if now := files(t, root); !maps.Equal(now, before) {
					t.Errorf("the copy changed: %q", now)
				}
			}
			if err := o.d.svc.MayWrite(o.id); err != nil {
				t.Errorf("%v", err)
			}
			o.d.edit(o.id, o.page, add("typed here\n"))
			o.srv.Reset()
			err := o.d.svc.SyncNow(t.Context(), o.id)
			var ne *copies.NamesError
			if !errors.As(err, &ne) || !slices.Contains(names, ne.Paths[0]) {
				t.Errorf("%v", err)
			}
			if o.srv.Count("apply") == 0 {
				t.Error("what was written here was not sent")
			}
			// Renamed on the web.
			bad := git(t, o.sp.Root, "rev-parse", "HEAD")
			o.sp.Outside(func(root string) {
				git(t, root, "reset", "-q", "--hard", git(t, root, "commit-tree", "-p", bad, "-m", "renamed", good))
			})
			create(t, o.sp.Sp(), "Web", "from the web\n")
			for range 2 {
				o.d.pass(time.Hour)
				o.d.svc.SyncNow(t.Context(), o.id)
			}
			if s := o.d.status(o.id); s.State != copies.StateOK || s.Error != "" {
				t.Errorf("%+v", s)
			}
			o.d.same(o.id, o.sp)
			has(t, root, "from the web")
		})
	}
}
