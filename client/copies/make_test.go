package copies_test

import (
	"errors"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

func TestFirstCopy(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", false)
	p := create(t, sp.Sp(), "Hello", "one\n")
	if _, err := sp.Sp().PutAsset(space.Author{}, p, "a.txt", []byte("attached")); err != nil {
		t.Fatal(err)
	}
	sp.Tip()
	edit(t, sp.Sp(), p, add("two\n"))
	tok := srv.Token("bo")
	d := newDevice(t)
	id := d.keep(srv, tok, sp.ID)
	d.same(id, sp)
	if s := d.status(id); s.State != copies.StateOK || s.Name != "Work" || s.Unsent != 0 || s.Error != "" {
		t.Errorf("%+v", s)
	}
	if d.body(id, p) != "one\ntwo\n" || d.svc.Shared(id) != sp.Tip() {
		t.Errorf("the page: %q", d.body(id, p))
	}
	if e, ok := d.reg.Get(id); !ok || !e.IsCopy() || e.Name != "Work" {
		t.Errorf("registered as %+v", e)
	}
	if srv.Registered(sp.ID) == "" {
		t.Error("the server was not told of the copy")
	}
	// Asked for again, it is the same copy.
	if again := d.keep(srv, tok, sp.ID); again != id || len(d.svc.List()) != 1 {
		t.Errorf("a second copy %s of %s", again, id)
	}
	// Contents of old versions come when they are asked for.
	d.in(id, func(dev *space.Space) {
		h, _, err := dev.History(t.Context(), p, 10, "")
		if err != nil || len(h) != 2 {
			t.Fatalf("history: %+v, %v", h, err)
		}
		if v, err := dev.Version(t.Context(), p, h[1].Commit); err != nil || v.Body != "one\n" {
			t.Errorf("an old version: %+v, %v", v, err)
		}
	})
	// The token is in its own file, which only this account reads, and nowhere
	// else: not in Git's settings, not in an address.
	if err := filepath.WalkDir(d.dir, func(p string, e fs.DirEntry, err error) error {
		if err != nil || e.IsDir() {
			return err
		}
		b, err := os.ReadFile(p)
		if err == nil && strings.Contains(string(b), tok) != strings.Contains(p, string(filepath.Separator)+"credentials"+string(filepath.Separator)) {
			t.Errorf("the token and %s", p)
		}
		return err
	}); err != nil {
		t.Fatal(err)
	}
	for _, u := range srv.Seen() {
		if strings.Contains(u, tok) {
			t.Errorf("the token is in an address: %s", u)
		}
	}
	// And after a restart it is there, with nothing to do.
	d.restart()
	srv.Reset()
	d.svc.Poll()
	if s := d.status(id); s.State != copies.StateOK || srv.Count("") != 1 || srv.Count(copiestest.Heads) != 1 || len(d.mgr.OpenIDs()) != 0 {
		t.Errorf("after a restart: %+v, %d requests, open: %v", s, srv.Count(""), d.mgr.OpenIDs())
	}
}

// The person's own space is kept by itself, once: turned off, it stays off.
// Nothing is copied before the person has said so, and they are asked once.
func TestThePersonalSpaceIsAChoice(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	own := srv.AddSpace("PERSONAL01", "Mine", "bo", false)
	srv.AddSpace("SPACE00001", "Work", "bo", false)
	d := newDevice(t)
	acc := d.connect(srv, srv.Token("bo"))
	d.svc.Poll()
	d.restart()
	d.svc.Poll()
	if l := d.svc.List(); len(l) != 0 || srv.Registered(own.ID) != "" {
		t.Fatalf("kept unasked: %+v", l)
	}
	d.setFree(1 << 20)
	if err := d.svc.ChoosePersonal(t.Context(), acc, true); !errors.Is(err, copies.ErrDiskFull) {
		t.Fatalf("without room for it: %v", err)
	}
	if d.svc.Accounts()[0].PersonalChosen {
		t.Error("what could not be done is taken for chosen")
	}
	d.setFree(1 << 40)
	if err := d.svc.ChoosePersonal(t.Context(), acc, true); err != nil {
		t.Fatal(err)
	}
	d.svc.Poll()
	l := d.svc.List()
	if len(l) != 1 || l[0].Space != own.ID || !l[0].Personal || l[0].State != copies.StateOK || !d.svc.Accounts()[0].PersonalChosen {
		t.Fatalf("%+v", l)
	}
	if err := d.svc.Unkeep(t.Context(), l[0].ID, false); err != nil {
		t.Fatal(err)
	}
	d.connect(srv, srv.Token("bo"))
	d.restart()
	d.svc.Poll()
	if l := d.svc.List(); len(l) != 0 || srv.Registered(own.ID) != "" || !d.svc.Accounts()[0].PersonalChosen {
		t.Errorf("kept again, or to be asked again: %+v", l)
	}

	// No is an answer too.
	no := newDevice(t)
	acc = no.connect(srv, srv.Token("bo"))
	if err := no.svc.ChoosePersonal(t.Context(), acc, false); err != nil {
		t.Fatal(err)
	}
	no.restart()
	no.svc.Poll()
	if len(no.svc.List()) != 0 || !no.svc.Accounts()[0].PersonalChosen {
		t.Error("the no was forgotten")
	}
}

func TestFirstCopyWithoutRoom(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", false)
	d := newDevice(t)
	acc := d.connect(srv, srv.Token("bo"))
	d.setFree(1 << 30)
	if _, err := d.svc.Keep(t.Context(), acc, sp.ID); !errors.Is(err, copies.ErrDiskFull) {
		t.Fatalf("%v", err)
	}
	d.setFree(2 << 30)
	id, err := d.svc.Keep(t.Context(), acc, sp.ID)
	if err != nil {
		t.Fatal(err)
	}
	d.setFree(1 << 20) // meanwhile something else took it
	d.svc.Poll()
	if s := d.status(id); s.State != copies.StateError || s.Reason != copies.ReasonSpace {
		t.Errorf("%+v", s)
	}
	d.setFree(2 << 30)
	d.pass(time.Hour)
	d.svc.Poll()
	if s := d.status(id); s.State != copies.StateOK || s.Reason != "" {
		t.Errorf("with room again: %+v", s)
	}
	d.same(id, sp)
}

// commitNames commits files of these names to the server's space. The trees are
// made one by one: a git on Windows puts no such name in its index.
func commitNames(t *testing.T, sp *copiestest.Space, names []string) {
	t.Helper()
	tip := sp.Tip()
	blob := git(t, sp.Root, "rev-parse", tip+":.petalbook/space.yml")
	mktree := func(entries []string) string {
		cmd := exec.Command("git", "mktree")
		cmd.Dir, cmd.Stdin = sp.Root, strings.NewReader(strings.Join(entries, "\n")+"\n")
		out, err := cmd.Output()
		if err != nil {
			t.Fatalf("mktree: %v", err)
		}
		return strings.TrimSpace(string(out))
	}
	top := strings.Split(git(t, sp.Root, "ls-tree", tip), "\n")
	for _, n := range names {
		if dir, file, ok := strings.Cut(n, "/"); ok {
			top = append(top, "040000 tree "+mktree([]string{"100644 blob " + blob + "\t" + file})+"\t"+dir)
		} else {
			top = append(top, "100644 blob "+blob+"\t"+n)
		}
	}
	git(t, sp.Root, "update-ref", "refs/heads/main", git(t, sp.Root, "commit-tree", "-p", tip, "-m", "x", mktree(top)))
}

// A space with names that some systems cannot store is not copied, nothing of
// it stays on the disk, and once they are gone it is.
func TestFirstCopyOfNamesThatCannotBeStored(t *testing.T) {
	t.Parallel()
	for _, names := range [][]string{{"CON.md"}, {"a:b.md"}, {"Notes/Plan.md", "notes/Plan.md"}, {"Plan.md", "PLAN.md"}, {"e\u0301.md", "\u00e9.md"}, {"dot./x.md"}} {
		t.Run(strings.Join(names, " "), func(t *testing.T) {
			t.Parallel()
			srv := copiestest.New(t)
			sp := srv.AddSpace("SPACE00001", "Work", "bo", false)
			good := sp.Tip()
			// Straight into the repository: this system's disk may refuse them too.
			commitNames(t, sp, names)

			d := newDevice(t)
			acc := d.connect(srv, srv.Token("bo"))
			id, err := d.svc.Keep(t.Context(), acc, sp.ID)
			if err != nil {
				t.Fatal(err)
			}
			d.svc.Poll()
			s := d.status(id)
			var held []string
			for _, h := range s.Held {
				held = append(held, h.Path)
			}
			if s.State != copies.StateError || s.Reason != copies.ReasonNames || len(held) == 0 || !slices.Contains(names, held[0]) {
				t.Errorf("%+v", s)
			}
			if _, err := os.Lstat(d.svc.Root(id)); !errors.Is(err, fs.ErrNotExist) {
				t.Errorf("a folder stayed: %v", err)
			}
			if _, ok := d.reg.Get(id); ok {
				t.Error("registered")
			}
			srv.Reset()
			d.pass(time.Hour)
			d.svc.Poll()
			if srv.Count("") != 0 {
				t.Error("tried again by itself")
			}
			sp.Rewind(good)
			d.sync(id)
			d.same(id, sp)
		})
	}
}

// A copy that the server does not allow leaves nothing behind.
func TestFirstCopyRefused(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", false)
	d := newDevice(t)
	acc := d.connect(srv, srv.Token("bo"))
	id, err := d.svc.Keep(t.Context(), acc, sp.ID)
	if err != nil {
		t.Fatal(err)
	}
	srv.Grant("bo", sp.ID, "off")
	d.svc.Poll()
	if l := d.svc.List(); len(l) != 0 {
		t.Errorf("%+v", l)
	}
	// Refused while Git fetches, the answer is asked for in words.
	srv.Grant("bo", sp.ID, "ok")
	if id, err = d.svc.Keep(t.Context(), acc, sp.ID); err != nil {
		t.Fatal(err)
	}
	srv.Next(copiestest.Pack, copiestest.Fault{}, copiestest.Fault{Before: func() { srv.Grant("bo", sp.ID, "") }})
	srv.Next(copiestest.Refs, copiestest.Fault{Before: func() { srv.Grant("bo", sp.ID, "") }})
	d.svc.Poll()
	if l := d.svc.List(); len(l) != 0 {
		t.Errorf("%+v", l)
	}
	if _, err := os.Lstat(d.svc.Root(id)); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("a folder stayed: %v", err)
	}
	// A credential that ends meanwhile ends no more than that.
	srv.Grant("bo", sp.ID, "ok")
	tok := srv.Token("bo")
	acc = d.connect(srv, tok)
	if id, err = d.svc.Keep(t.Context(), acc, sp.ID); err != nil {
		t.Fatal(err)
	}
	remove := copies.RemoveCopies
	srv.Next(copiestest.Register, copiestest.Fault{Drop: "before"})
	d.svc.Poll()
	if s := d.status(id); s.State != copies.StateMaking {
		t.Errorf("offline: %+v", s)
	}
	for _, tk := range []string{tok, "pbt_bo_0_secret"} {
		srv.Credential(tk, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &remove })
	}
	d.pass(time.Hour)
	d.svc.Poll()
	if l := d.svc.List(); len(l) != 0 {
		t.Errorf("after a removal of all: %+v", l)
	}
}

// Killed at any point, the first copy is made by the next start, once.
func TestFirstCopyKilled(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"make:row", "make:registered", "make:init", "make:fetched", "make:contents", "make:filled", "make:done"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			srv := copiestest.New(t)
			sp := srv.AddSpace("PERSONAL01", "Mine", "bo", false)
			p := create(t, sp.Sp(), "Hello", "one\n")
			d := newDevice(t)
			if err := d.svc.ChoosePersonal(t.Context(), d.connect(srv, srv.Token("bo")), true); err != nil {
				t.Fatal(err)
			}
			id := d.svc.List()[0].ID
			next := d.killAt(step, 1, func() { d.svc.SyncNow(t.Context(), id) })
			if next == nil {
				t.Fatal("the step was not reached")
			}
			next.svc.Poll()
			next.svc.Poll()
			l := next.svc.List()
			if len(l) != 1 || l[0].State != copies.StateOK || l[0].ID != id || len(next.reg.List()) != 1 {
				t.Fatalf("%+v, registered %+v", l, next.reg.List())
			}
			next.same(id, sp)
			next.edit(id, p, add("two\n"))
			next.sync(id)
			next.same(id, sp)
		})
	}
}
