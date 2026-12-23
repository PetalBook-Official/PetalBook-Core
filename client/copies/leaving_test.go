package copies_test

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// tryEdit is an edit that may be refused; it says whether it was taken.
func (d *device) tryEdit(id, pageID, line string) (ok bool) {
	d.t.Helper()
	d.in(id, func(sp *space.Space) {
		p, err := sp.Get(pageID)
		if err != nil {
			d.t.Fatal(err)
		}
		_, err = sp.Save(space.Author{}, pageID, p.Rev, p.Meta, p.Body+line)
		ok = err == nil
	})
	return ok
}

// What is written while an account is signed out with an export, after the
// export of that copy, is in no export: it is refused, or the copy stays.
func TestSignOutLosesNothingWrittenMeanwhile(t *testing.T) {
	t.Parallel()
	const late = "typed at the last moment\n"
	for name, c := range map[string]struct {
		clean bool // the copy has nothing unsent before
		write func(t *testing.T, o *solo) bool
	}{
		"in a copy with nothing unsent": {true, func(_ *testing.T, o *solo) bool { return o.d.tryEdit(o.id, o.page, late) }},
		"in one that was exported":      {false, func(_ *testing.T, o *solo) bool { return o.d.tryEdit(o.id, o.page, late) }},
		"after the server was asked meanwhile": {false, func(_ *testing.T, o *solo) bool {
			o.d.pass(time.Hour)
			o.d.svc.Poll()
			return o.d.tryEdit(o.id, o.page, late)
		}},
		"a new page": {true, func(_ *testing.T, o *solo) (ok bool) {
			o.d.in(o.id, func(sp *space.Space) {
				_, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Late"}}, Body: late})
				ok = err == nil
			})
			return ok
		}},
		"by another program": {false, func(t *testing.T, o *solo) bool { write(t, o.d.svc.Root(o.id)+"/late.txt", late); return true }},
		"by another program, in a clean copy": {true, func(t *testing.T, o *solo) bool {
			write(t, o.d.svc.Root(o.id)+"/late.txt", late)
			return true
		}},
		"as a draft": {false, func(t *testing.T, o *solo) bool { o.draft(t, late); return true }},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			two := o.srv.AddSpace("SPACE00002", "Second", "bo", false)
			second := o.d.keep(o.srv, o.tok, two.ID)
			o.d.create(second, "Mine", "only on this device\n")
			if !c.clean {
				o.d.edit(o.id, o.page, add("only here\n"))
			}
			n, taken := 0, false
			o.d.onStep(func(s string) {
				if s != "exported" {
					return
				}
				// After the last of them.
				if n++; n == 1 && !c.clean {
					return
				}
				o.d.onStep(nil)
				taken = c.write(t, o)
			})
			to := t.TempDir() + "/export"
			err := o.d.svc.SignOut(t.Context(), o.d.svc.Accounts()[0].ID, copies.ExportFirst, to)
			o.d.onStep(nil)
			if !taken {
				if err != nil {
					t.Errorf("refused though nothing was written: %v", err)
				}
				return
			}
			if err == nil {
				// The copy it was written in came after the one just exported.
				has(t, to, strings.TrimSpace(late))
				return
			}
			if !errors.Is(err, copies.ErrUnsent) {
				t.Errorf("%v", err)
			}
			if len(o.d.svc.Accounts()) != 1 {
				t.Error("the account is gone")
			}
			if o.d.status(o.id).ID == "" {
				t.Fatal("the copy is gone, with what was written")
			}
			if name == "as a draft" {
				if ds := o.d.drafts(o.id); len(ds) != 1 || ds[0] != late {
					t.Errorf("the draft: %q", ds)
				}
			} else {
				has(t, o.d.svc.Root(o.id), strings.TrimSpace(late))
			}
			// It was not signed out: it is written in and goes on.
			if err := o.d.svc.MayWrite(o.id); err != nil {
				t.Errorf("%v", err)
			}
			if name != "as a draft" && !strings.Contains(name, "program") {
				o.d.pass(time.Hour)
				o.d.sync(o.id)
				has(t, o.sp.Root, strings.TrimSpace(late))
			}
		})
	}
}

// A repository that somebody made inside the folder of a copy is one name to
// Git. What is in it is exported all the same.
func TestExportOfARepositoryInside(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	inner := o.d.svc.Root(o.id) + "/code"
	if err := os.MkdirAll(inner+"/src", 0o755); err != nil {
		t.Fatal(err)
	}
	git(t, inner, "init", "--quiet")
	write(t, inner+"/src/main.txt", "only here\n")
	to := t.TempDir() + "/export"
	if err := o.d.svc.SignOut(t.Context(), o.d.svc.Accounts()[0].ID, copies.ExportFirst, to); err != nil {
		t.Fatal(err)
	}
	if got := files(t, filepath.Join(to, o.id))["code/src/main.txt"]; got != "only here\n" {
		t.Errorf("%q", got)
	}
}

// blocked makes the next request of a route wait until let go.
func blocked(t *testing.T, srv *copiestest.Server, route string) (come chan struct{}, letGo func()) {
	come = make(chan struct{})
	gate := make(chan struct{})
	open := false
	letGo = func() {
		if !open {
			open = true
			close(gate)
		}
	}
	t.Cleanup(letGo)
	srv.Next(route, copiestest.Fault{Before: func() { close(come); <-gate }})
	return come, letGo
}

// A first copy may take hours. Turned off, or signed out, it ends at once.
func TestWorkThatIsNotWantedAnyMoreStops(t *testing.T) {
	t.Parallel()
	type stop func(ctx context.Context, o *solo, id string) error
	unkeep := func(discard bool) stop {
		return func(ctx context.Context, o *solo, id string) error { return o.d.svc.Unkeep(ctx, id, discard) }
	}
	out := func(ctx context.Context, o *solo, _ string) error {
		return o.d.svc.SignOut(ctx, o.d.svc.Accounts()[0].ID, copies.DiscardThem, "")
	}
	for name, c := range map[string]struct {
		first bool
		stop  stop
	}{
		"first copy, turned off":              {true, unkeep(false)},
		"first copy, turned off with a yes":   {true, unkeep(true)},
		"first copy, signed out":              {true, out},
		"while it syncs, turned off":          {false, unkeep(false)},
		"while it syncs, given up":            {false, unkeep(true)},
		"while it syncs, signed out for good": {false, out},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			id := o.id
			come, letGo := blocked(t, o.srv, copiestest.Pack)
			done := make(chan struct{})
			if c.first {
				two := o.srv.AddSpace("SPACE00002", "Second", "bo", false)
				create(t, two.Sp(), "Page", text)
				two.Tip()
				var err error
				if id, err = o.d.svc.Keep(t.Context(), o.d.svc.Accounts()[0].ID, two.ID); err != nil {
					t.Fatal(err)
				}
			} else {
				edit(t, o.sp.Sp(), o.page, add("there\n"))
				o.d.pass(time.Hour)
			}
			go func() { defer close(done); o.d.svc.Poll() }()
			<-come
			ctx, cancel := context.WithTimeout(t.Context(), 20*time.Second)
			defer cancel()
			if err := c.stop(ctx, o, id); err != nil {
				t.Errorf("%v", err)
			}
			letGo()
			<-done
			if s := o.d.status(id); s.ID != "" {
				t.Errorf("still there: %+v", s)
			}
			for range 2 {
				o.d.pass(time.Hour)
				o.d.svc.Poll()
			}
			if _, err := os.Lstat(o.d.svc.Root(id)); !errors.Is(err, fs.ErrNotExist) {
				t.Errorf("its folder: %v", err)
			}
			if s := o.d.status(o.id); id != o.id && len(o.d.svc.Accounts()) == 1 && (s.State != copies.StateOK || s.Error != "") {
				t.Errorf("the other copy: %+v", s)
			}
		})
	}
}

// An attachment on its way when the account is signed out leaves nothing.
func TestAnAttachmentOnItsWayAtASignOut(t *testing.T) {
	t.Parallel()
	o, rels := apart(t, 2)
	acc := o.d.svc.Accounts()[0].ID
	come, letGo := blocked(t, o.srv, copiestest.Files)
	ctx, cancel := context.WithCancel(t.Context())
	read := make(chan struct{})
	o.d.in(o.id, func(sp *space.Space) {
		go func() {
			defer close(read)
			if f, _, _, err := sp.OpenFileTag(ctx, rels[0]); err == nil {
				f.Close()
			}
		}()
		<-come
		cancel() // the page was closed; the request goes on for the next one
		<-read
	})
	if err := o.d.svc.SignOut(t.Context(), acc, copies.DiscardThem, ""); err != nil {
		t.Fatal(err)
	}
	letGo()
	o.d.svc.Poll()
	if _, err := os.Lstat(filepath.Join(o.d.dir, "accounts", acc)); !errors.Is(err, fs.ErrNotExist) {
		t.Errorf("the account's folder: %v", err)
	}
	var n int
	if err := o.d.state.Q().QueryRow(t.Context(), `SELECT count(*) FROM copy_assets`).Scan(&n); err != nil || n != 0 {
		t.Errorf("%d rows of attachments, %v", n, err)
	}
}

// tokens are the files that hold a token.
func (d *device) tokens() (out []string) {
	filepath.WalkDir(filepath.Join(d.dir, "accounts"), func(p string, e fs.DirEntry, err error) error {
		if err == nil && !e.IsDir() && filepath.Base(filepath.Dir(p)) == "credentials" {
			out = append(out, p)
		}
		return nil
	})
	return out
}

// A token does not stay on the disk without an account that uses it, wherever
// the process ended.
func TestNoTokenIsLeftBehind(t *testing.T) {
	t.Parallel()
	t.Run("killed while signing out", func(t *testing.T) {
		t.Parallel()
		o := newSolo(t)
		acc := o.d.svc.Accounts()[0].ID
		next := o.d.killAt("signed out", 1, func() { o.d.svc.SignOut(t.Context(), acc, copies.DiscardThem, "") })
		if next == nil {
			t.Fatal("not reached")
		}
		if l := next.tokens(); len(l) != 0 {
			t.Errorf("left: %v", l)
		}
	})
	t.Run("killed while connecting", func(t *testing.T) {
		t.Parallel()
		o := newSolo(t)
		next := o.d.killAt("token written", 1, func() { o.d.svc.Connect(t.Context(), o.srv.URL, o.srv.Token("bo")) })
		if next == nil {
			t.Fatal("not reached")
		}
		if l := next.tokens(); len(l) != 1 {
			t.Errorf("%v", l)
		}
		next.pass(time.Hour)
		next.sync(o.id) // with the one there was
	})
}

// A move of the files that failed half way, and cannot be taken back either:
// nobody writes over a page that may be half of one, and it is put right as soon
// as it can be, without the server.
func TestNobodyWritesOverAHalfMovedPage(t *testing.T) {
	t.Parallel()
	var page, other string
	p := newPair(t, func(sp *space.Space) {
		page = create(t, sp, "Page", text)
		other = create(t, sp, "Other", text)
	})
	edit(t, p.sp.Sp(), page, add("there\n"))
	gitDir := filepath.Join(p.a.svc.Root(p.ia), ".git")
	attributes := filepath.Join(gitDir, "info", "attributes")
	p.a.onStep(func(s string) {
		if s != "move noted" {
			return
		}
		// git takes the page away, and then cannot write one.
		conf, err := os.OpenFile(filepath.Join(gitDir, "config"), os.O_APPEND|os.O_WRONLY, 0)
		if err == nil {
			_, err = conf.WriteString("[filter \"bad\"]\n\tclean = cat\n\tsmudge = false\n\trequired = true\n")
			err = errors.Join(err, conf.Close(), os.MkdirAll(filepath.Dir(attributes), 0o755), os.WriteFile(attributes, []byte("Page.md filter=bad\n"), 0o644))
		}
		if err != nil {
			t.Error(err)
		}
	})
	if err := p.a.svc.SyncNow(t.Context(), p.ia); err == nil {
		t.Fatal("no error")
	}
	p.a.onStep(nil)
	if err := p.a.svc.MayWrite(p.ia); err == nil {
		t.Error("it can be written")
	}
	if p.a.tryEdit(p.ia, other, "over it\n") {
		t.Error("it was written")
	}
	if err := os.Remove(attributes); err != nil {
		t.Fatal(err)
	}
	p.typeOffline(t, page)
}

// typeOffline has the first device put its copy right without the server, and
// type in it.
func (p *pair) typeOffline(t *testing.T, page string) {
	t.Helper()
	p.srv.Next(copiestest.Heads, copiestest.Fault{Drop: "before"})
	p.a.pass(time.Hour)
	p.a.svc.Poll()
	if err := p.a.svc.MayWrite(p.ia); err != nil {
		t.Errorf("offline: %v", err)
	}
	p.a.edit(p.ia, page, add("typed after\n"))
	p.a.pass(time.Hour)
	p.settle(t)
	once(t, p.sp.Root, "typed after")
}

// A move that fails and can be taken back: the copy is as it was, and is written
// in at once.
func TestAMoveThatIsTakenBackDoesNotStopWriting(t *testing.T) {
	t.Parallel()
	if runtime.GOOS != "windows" && os.Getuid() == 0 {
		t.Skip("a folder that cannot be written is needed")
	}
	var page, inner string
	p := newPair(t, func(sp *space.Space) {
		page = create(t, sp, "Page", text)
		inner = create(t, sp, "Inner", text)
		if _, err := sp.Move(space.Author{}, inner, "Folder"); err != nil {
			t.Fatal(err)
		}
	})
	edit(t, p.sp.Sp(), page, add("there\n"))
	edit(t, p.sp.Sp(), inner, add("there\n"))
	folder := p.a.svc.Root(p.ia) + "/Folder"
	letGo := func() { os.Chmod(folder, 0o755) }
	t.Cleanup(func() { letGo() })
	p.a.onStep(func(s string) {
		switch {
		case s != "move noted":
		case runtime.GOOS == "windows": // a folder has no such mode; an open file does it
			letGo = p.a.hold(folder + "/Inner.md")
		default:
			os.Chmod(folder, 0o555)
		}
	})
	if err := p.a.svc.SyncNow(t.Context(), p.ia); err == nil {
		t.Fatal("no error")
	}
	p.a.onStep(nil)
	if err := p.a.svc.MayWrite(p.ia); err != nil {
		t.Errorf("it cannot be written: %v", err)
	}
	letGo()
	p.typeOffline(t, page)
}
