package copies_test

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// once fails unless exactly one file under root has the line, once.
func once(t *testing.T, root, line string) {
	t.Helper()
	n := 0
	for _, b := range files(t, root) {
		n += strings.Count(b, line)
	}
	if n != 1 {
		t.Errorf("%q is %d times in %s", line, n, root)
	}
}

// The server took the change and the answer did not come.
func TestTheAnswerIsLost(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		fault copiestest.Fault
		after func(p *pair)
	}{
		"dropped":         {copiestest.Fault{Drop: "after"}, func(*pair) {}},
		"cut":             {copiestest.Fault{Cut: true}, func(*pair) {}},
		"nine days later": {copiestest.Fault{Drop: "after"}, func(p *pair) { p.srv.ForgetApplies(); p.srv.DropStaged() }},
		"and it is refused then": {copiestest.Fault{Drop: "after"}, func(p *pair) {
			p.srv.Next(copiestest.Apply, copiestest.Fault{Status: 409, Code: "base_unknown"})
		}},
		"and only reading is left for a while": {copiestest.Fault{Drop: "after"}, func(p *pair) {
			p.srv.Grant("bo", p.sp.ID, "readonly")
			p.a.svc.SyncNow(p.a.t.Context(), p.ia)
			if s := p.a.status(p.ia); s.State != copies.StateReadOnly || s.Unsent != 1 || p.a.svc.Pending(p.ia) {
				p.a.t.Errorf("read-only: %+v", s)
			}
			p.srv.Grant("bo", p.sp.ID, "ok")
		}},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			var page string
			p := newPair(t, func(sp *space.Space) { page = create(t, sp, "Page", text) })
			p.a.edit(p.ia, page, add("typed once\n"))
			p.a.in(p.ia, func(sp *space.Space) {
				if _, err := sp.PutAsset(space.Author{}, page, "a.txt", []byte("attached")); err != nil {
					t.Fatal(err)
				}
			})
			made := p.a.create(p.ia, "New", "made once\n")
			p.srv.Next(copiestest.Apply, c.fault)
			if err := p.a.svc.SyncNow(t.Context(), p.ia); err == nil {
				t.Fatal("no error")
			}
			if s := p.a.status(p.ia); s.State != copies.StateOffline || !p.a.svc.Pending(p.ia) {
				t.Errorf("%+v", s)
			}
			// Written on in the meantime, here and there.
			p.a.edit(p.ia, page, add("typed later\n"))
			edit(t, p.sp.Sp(), page, func(b string) string { return "written there\n" + b })
			p.sp.Tip()
			c.after(p)
			p.settle(t)
			for _, l := range []string{"typed once", "typed later", "made once", "written there"} {
				once(t, p.sp.Root, l)
			}
			if p.b.body(p.ib, made) != "made once\n" {
				t.Error("the new page")
			}
		})
	}
}

// The server goes back to an earlier state at each point of a change.
func TestTheServerGoesBack(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"fetched", "saved", "answered", "accepted"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			var page string
			p := newPair(t, func(sp *space.Space) { page = create(t, sp, "Page", text) })
			old := p.sp.Tip()
			edit(t, p.sp.Sp(), page, add("lost by the server\n"))
			p.sp.Tip()
			p.a.sync(p.ia)
			edit(t, p.sp.Sp(), page, add("lost as well\n")) // so that there is something to fetch first
			p.sp.Tip()
			p.a.edit(p.ia, page, func(b string) string { return "typed here\n" + b })
			done := false
			p.a.onStep(func(s string) {
				if s == step && !done {
					done = true
					p.sp.Rewind(old)
					p.srv.ForgetApplies()
				}
			})
			p.a.svc.SyncNow(t.Context(), p.ia)
			p.a.onStep(nil)
			if !done {
				t.Fatal("not reached")
			}
			p.settle(t)
			has(t, p.sp.Root, "typed here")
		})
	}
	// After it was settled the device follows, and what it had can be found.
	t.Run("settled", func(t *testing.T) {
		t.Parallel()
		var page string
		p := newPair(t, func(sp *space.Space) { page = create(t, sp, "Page", text) })
		old := p.sp.Tip()
		p.a.edit(p.ia, page, add("typed here\n"))
		p.a.sync(p.ia)
		p.sp.Rewind(old)
		p.a.edit(p.ia, page, func(b string) string { return "typed after\n" + b })
		p.settle(t)
		has(t, p.sp.Root, "typed after")
		if refs := git(t, p.a.svc.Root(p.ia), "for-each-ref", "--format=%(objectname)", "refs/petalbook"); refs == "" {
			t.Error("the commits from before are under no ref")
		} else {
			found := false
			for _, r := range strings.Fields(refs) {
				found = found || strings.Contains(git(t, p.a.svc.Root(p.ia), "show", r+":Page.md"), "typed here")
			}
			if !found {
				t.Error("what was typed is under no ref")
			}
		}
	})
}

// Whatever comes instead of an answer changes nothing.
func TestAnswersThatAreNone(t *testing.T) {
	t.Parallel()
	for _, route := range []string{copiestest.Heads, copiestest.Refs, copiestest.Pack, copiestest.StageHead, copiestest.Apply} {
		t.Run(route, func(t *testing.T) {
			t.Parallel()
			var page string
			p := newPair(t, func(sp *space.Space) { page = create(t, sp, "Page", text) })
			for i, f := range []copiestest.Fault{{Status: 500}, {HTML: true}, {HTML: true, Status: 401}, {HTML: true, Status: 403}, {HTML: true, Status: 404}, {Redirect: "http://127.0.0.1:1/login"},
				{Drop: "before"}, {Status: 503, RetryAfter: 40}, {Status: 429, RetryAfter: 40}, {Status: 404, Code: "not_found"}} {
				name := fmt.Sprintf("%+v", f)
				p.a.edit(p.ia, page, add(fmt.Sprintf("typed %d\n", i)))
				p.a.in(p.ia, func(sp *space.Space) {
					if _, err := sp.PutAsset(space.Author{}, page, "a.txt", []byte(name)); err != nil {
						t.Fatal(err)
					}
				})
				edit(t, p.sp.Sp(), page, func(b string) string { return "there " + fmt.Sprint(i) + "\n" + b })
				p.srv.Next(route, f)
				if err := p.a.svc.SyncNow(t.Context(), p.ia); err == nil {
					// Git asks a second time after a 401 or a connection that was closed,
					// and a file whose HEAD fails is sent.
					if p.a.status(p.ia).State != copies.StateOK || route != copiestest.StageHead && f.Status != 401 && f.Drop == "" {
						t.Errorf("%s: no error", name)
					}
				} else if s := p.a.status(p.ia); s.State != copies.StateError && s.State != copies.StateOffline && s.State != copies.StateUnsent {
					t.Fatalf("%s: %+v", name, s)
				}
				// What the server asked to wait for is waited for, also by hand. Git
				// does not tell it.
				if f.RetryAfter > 0 && route != copiestest.Refs && route != copiestest.Pack && route != copiestest.StageHead {
					p.srv.Reset()
					if err := p.a.svc.SyncNow(t.Context(), p.ia); err == nil || p.srv.Count("") != 0 {
						t.Errorf("%s: asked again at once by hand: %v", name, err)
					}
				}
				p.a.pass(time.Hour)
				p.a.sync(p.ia)
			}
			p.settle(t)
			for i := range 10 {
				once(t, p.sp.Root, fmt.Sprintf("typed %d\n", i))
			}
		})
	}
}

// What the server refuses of a change stays here and says why; the rest goes.
func TestRefusedFiles(t *testing.T) {
	t.Parallel()
	var page, other string
	p := newPair(t, func(sp *space.Space) {
		page = create(t, sp, "Page", text)
		other = create(t, sp, "Other", text)
	})
	p.a.edit(p.ia, page, add("typed here\n"))
	p.a.edit(p.ia, other, add("not taken\n"))
	p.srv.Next(copiestest.Apply, copiestest.Fault{Status: 400, Code: "invalid", Path: "Other.md"})
	p.a.sync(p.ia)
	has(t, p.sp.Root, "typed here")
	s := p.a.status(p.ia)
	if s.Unsent != 1 || len(s.Held) != 1 || s.Held[0].Path != "Other.md" || s.Held[0].Reason != copies.HeldRefused {
		t.Errorf("%+v", s)
	}
	// The same is not tried again by itself.
	p.srv.Reset()
	p.a.edit(p.ia, page, add("more\n"))
	p.a.in(p.ia, func(sp *space.Space) { sp.Flush() })
	p.a.pass(time.Hour)
	p.a.svc.Poll()
	if n := p.srv.Count(copiestest.Apply); n != 1 {
		t.Errorf("%d applies", n)
	}
	if s := p.a.status(p.ia); len(s.Held) != 1 {
		t.Errorf("%+v", s)
	}
	// Changed, it is.
	p.a.edit(p.ia, other, add("taken now\n"))
	p.settle(t)
	has(t, p.sp.Root, "taken now")

	// Refused as a whole for its size, a change goes in halves.
	for i := range 5 {
		p.a.create(p.ia, fmt.Sprintf("Part %d", i), "part\n")
	}
	p.srv.Reset()
	p.srv.Next(copiestest.Apply, copiestest.Fault{Status: 413, Code: "change_too_large"})
	p.a.sync(p.ia)
	if n := p.srv.Count(copiestest.Apply); n < 3 || n > 4 {
		t.Errorf("%d applies", n)
	}
	p.settle(t)

	// Staged files that the server dropped are sent again.
	p.a.in(p.ia, func(sp *space.Space) {
		if _, err := sp.PutAsset(space.Author{}, page, "a.txt", []byte("attached")); err != nil {
			t.Fatal(err)
		}
	})
	p.srv.Next(copiestest.Apply, copiestest.Fault{Before: p.srv.DropStaged})
	p.settle(t)
	once(t, p.sp.Root, "attached")
}

// A server without room is not asked again until there is something else to
// send, or by hand.
func TestTheServerIsFull(t *testing.T) {
	t.Parallel()
	var page string
	p := newPair(t, func(sp *space.Space) { page = create(t, sp, "Page", text) })
	p.a.edit(p.ia, page, add("typed here\n"))
	p.srv.Next(copiestest.Apply, copiestest.Fault{Status: 507, Code: "quota"})
	if err := p.a.svc.SyncNow(t.Context(), p.ia); err == nil {
		t.Error("no error")
	}
	if s := p.a.status(p.ia); s.Error == "" || s.Unsent != 1 {
		t.Errorf("%+v", s)
	}
	p.srv.Reset()
	for range 3 {
		p.a.pass(time.Hour)
		p.a.svc.Poll()
	}
	if n := p.srv.Count(copiestest.Apply); n != 0 {
		t.Errorf("%d applies", n)
	}
	p.a.edit(p.ia, page, add("less\n"))
	p.a.in(p.ia, func(sp *space.Space) { sp.Flush() })
	p.a.pass(time.Hour)
	p.a.svc.Poll()
	has(t, p.sp.Root, "less")
	p.settle(t)
}

// A copy whose folder came back from a backup, older than what the engine noted
// of it, goes on from what it has in common with the server.
func TestTheFolderIsOlder(t *testing.T) {
	t.Parallel()
	needsKill(t)
	var page string
	p := newPair(t, func(sp *space.Space) { page = create(t, sp, "Page", text) })
	p.a.close()
	backup := t.TempDir() + "/folder"
	copyTree(t, p.a.svc.Root(p.ia), backup)
	p.a.gone = false
	p.a.open()
	edit(t, p.sp.Sp(), page, add("written there\n"))
	p.a.sync(p.ia)
	p.a.edit(p.ia, page, func(b string) string { return "sent from here\n" + b })
	p.a.sync(p.ia)
	p.a.close()
	root := p.a.svc.Root(p.ia)
	removeAll(t, root)
	copyTree(t, backup, root)
	p.a.gone = false
	p.a.open()
	p.a.create(p.ia, "New", "typed after the restore\n")
	if d := p.a.killAt("fetched", 1, func() { p.a.svc.SyncNow(t.Context(), p.ia) }); d != nil {
		p.a = d
	}
	p.settle(t)
	for _, l := range []string{"written there", "sent from here", "typed after the restore"} {
		once(t, p.sp.Root, l)
	}
}

// Without any history in common the copy can only be read and exported.
func TestNoCommonHistory(t *testing.T) {
	t.Parallel()
	var page string
	p := newPair(t, func(sp *space.Space) { page = create(t, sp, "Page", text) })
	p.a.edit(p.ia, page, add("typed here\n"))
	p.a.in(p.ia, func(sp *space.Space) { sp.Flush() })
	p.srv.Next(copiestest.Heads, copiestest.Fault{Drop: "before"}) // not sent with the closing
	p.a.close()
	root := p.a.svc.Root(p.ia)
	tree := git(t, root, "rev-parse", "HEAD^{tree}")
	git(t, root, "update-ref", "refs/heads/main", git(t, root, "commit-tree", "-m", "alone", tree))
	p.a.svc.SetShared(p.ia, strings.Repeat("1", 40))
	p.a.gone = false
	p.a.open()
	if err := p.a.svc.SyncNow(t.Context(), p.ia); err == nil {
		t.Error("no error")
	}
	if s := p.a.status(p.ia); s.State != copies.StateReadOnly || s.Reason != copies.ReasonRestored {
		t.Errorf("%+v", s)
	}
	p.a.pass(time.Hour)
	p.a.svc.Poll()
	if s := p.a.status(p.ia); s.State != copies.StateReadOnly || s.Reason != copies.ReasonRestored {
		t.Errorf("a minute later: %+v", s)
	}
	var ro *copies.ReadOnlyError
	if !errors.As(p.a.svc.MayWrite(p.ia), &ro) {
		t.Error("it can be written")
	}
	out := t.TempDir() + "/out"
	if err := p.a.svc.ExportUnsent(t.Context(), p.ia, out); err != nil {
		t.Fatal(err)
	}
	has(t, out, "typed here")
	if p.sp.Tip() == "" || strings.Contains(fmt.Sprint(files(t, p.sp.Root)), "typed here") {
		t.Error("something was sent")
	}
}

// Even a word for word right answer that says to remove every copy removes
// nothing when it does not carry the mark of the server's answers.
func TestAnAnswerWithoutTheMarkRemovesNothing(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", false)
	create(t, sp.Sp(), "Page", text)
	d := newDevice(t)
	tok := srv.Token("bo")
	id := d.keep(srv, tok, sp.ID)
	all := copies.RemoveCopies
	srv.Credential(tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &all })
	srv.Next(copiestest.Heads, copiestest.Fault{Foreign: true})
	if err := d.svc.SyncNow(t.Context(), id); err == nil {
		t.Error("no error")
	}
	if s := d.status(id); s.State != copies.StateOffline {
		t.Errorf("%+v", s)
	}
	has(t, d.svc.Root(id), "first line")
	d.pass(time.Hour)
	d.svc.SyncNow(t.Context(), id)
	d.svc.Poll()
	if l := d.svc.List(); len(l) != 0 {
		t.Errorf("the server's own answer: %+v", l)
	}
}
