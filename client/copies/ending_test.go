package copies_test

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// solo is one device with a copy of one space, reached with the token tok.
type solo struct {
	srv  *copiestest.Server
	sp   *copiestest.Space
	d    *device
	id   string
	tok  string
	page string
}

func newSolo(t *testing.T) *solo {
	t.Helper()
	o := &solo{srv: copiestest.New(t)}
	o.sp = o.srv.AddSpace("SPACE00001", "Work", "bo", false)
	o.page = create(t, o.sp.Sp(), "Page", text)
	o.d, o.tok = newDevice(t), o.srv.Token("bo")
	o.id = o.d.keep(o.srv, o.tok, o.sp.ID)
	return o
}

func (o *solo) draft(t *testing.T, body string) {
	t.Helper()
	if _, err := userstate.PutDraft(t.Context(), o.d.state.Q(), userstate.Draft{SpaceID: o.id, PageID: o.page, UserID: userstate.LocalUserID, BaseRev: "x",
		Meta: `{"title":"Page"}`, Body: body, Updated: time.Now()}, "", time.Hour, time.Hour); err != nil {
		t.Fatal(err)
	}
}

// drafts are the texts of the drafts of a copy.
func (d *device) drafts(id string) (out []string) {
	d.t.Helper()
	ds, err := userstate.SpaceDraftTexts(d.t.Context(), d.state.Q(), id, "", "", 10)
	if err != nil {
		d.t.Fatal(err)
	}
	for _, x := range ds {
		out = append(out, x.Body)
	}
	return out
}

// isGone fails unless nothing of the copy is on the device.
func (o *solo) isGone(t *testing.T) {
	t.Helper()
	if s := o.d.status(o.id); s.ID != "" {
		t.Errorf("still there: %+v", s)
	}
	if _, ok := o.d.reg.Get(o.id); ok {
		t.Error("still registered")
	}
	filepath.WalkDir(o.d.dir, func(p string, e fs.DirEntry, err error) error {
		if err == nil && strings.Contains(p, o.id) {
			t.Errorf("%s is left", p)
			return fs.SkipAll
		}
		return nil
	})
}

var words = map[string]func(t *testing.T, o *solo){
	"nothing": func(*testing.T, *solo) {},
	"an edit": func(t *testing.T, o *solo) { o.d.edit(o.id, o.page, add("only here\n")) },
	"an edit in a commit": func(t *testing.T, o *solo) {
		o.d.edit(o.id, o.page, add("only here\n"))
		o.d.in(o.id, func(sp *space.Space) { sp.Flush() })
	},
	"a draft": func(t *testing.T, o *solo) { o.draft(t, "only here\n") },
	"a file nobody added": func(t *testing.T, o *solo) {
		write(t, o.d.svc.Root(o.id)+"/loose.txt", "only here\n")
	},
	"a file that is ignored": func(t *testing.T, o *solo) {
		write(t, o.d.svc.Root(o.id)+"/.git/info/exclude", "*.log\n")
		write(t, o.d.svc.Root(o.id)+"/notes.log", "only here\n")
	},
	"a file changed outside": func(t *testing.T, o *solo) {
		f := o.d.svc.Root(o.id) + "/Page.md"
		write(t, f, files(t, o.d.svc.Root(o.id))["Page.md"]+"only here\n")
	},
	"an attachment": func(t *testing.T, o *solo) {
		o.d.in(o.id, func(sp *space.Space) {
			if _, err := sp.PutAsset(space.Author{}, o.page, "a.txt", []byte("only here\n")); err != nil {
				t.Fatal(err)
			}
		})
	},
	"a change on its way": func(t *testing.T, o *solo) {
		o.d.edit(o.id, o.page, add("only here\n"))
		o.srv.Next(copiestest.Apply, copiestest.Fault{Drop: "before"})
		o.d.svc.SyncNow(t.Context(), o.id)
		o.d.pass(time.Hour)
	},
}

// Every way a copy can end, with every kind of words in it.
func TestEndings(t *testing.T) {
	t.Parallel()
	str := func(s string) *string { return &s }
	ended := func(f func(*copiestest.Credential)) func(o *solo) {
		return func(o *solo) { o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Ended = true; f(c) }) }
	}
	grant := func(state string) func(o *solo) {
		return func(o *solo) { o.srv.Grant("bo", o.sp.ID, state) }
	}
	unshared := func(o *solo) { o.srv.Unshare("bo", o.sp.ID, copies.UnsharedMembership) }
	const (
		stays    = iota // as it is, and may be written
		readOnly        // kept, whatever is in it
		released        // deleted when there is nothing in it
		deleted         // whatever is in it
		sent            // sent first; what cannot be is kept
	)
	for name, c := range map[string]struct {
		end    func(o *solo)
		want   int
		reason string
	}{
		"no longer shared":          {unshared, released, copies.ReasonUnshared},
		"space not known":           {func(o *solo) { o.srv.Delete(o.sp.ID, true) }, readOnly, copies.ReasonGone},
		"removal asked for":         {func(o *solo) { o.srv.Remove(o.sp.ID, true) }, deleted, ""},
		"copies turned off":         {grant("off"), sent, copies.ReasonOff},
		"space disabled":            {grant("disabled"), readOnly, copies.ReasonDisabled},
		"space restoring":           {grant("restoring"), stays, ""},
		"only reading":              {grant("readonly"), readOnly, copies.ReasonNoPermission},
		"a word nobody knows":       {grant("frozen"), stays, ""},
		"token ended, keep":         {ended(func(c *copiestest.Credential) { c.Copies = str("keep") }), readOnly, copies.ReasonSignedOut},
		"token ended, release":      {ended(func(c *copiestest.Credential) { c.Copies = str("release") }), released, copies.ReasonSignedOut},
		"token ended, remove":       {ended(func(c *copiestest.Credential) { c.Copies = str("remove") }), deleted, ""},
		"token ended, nothing said": {ended(func(c *copiestest.Credential) {}), readOnly, copies.ReasonSignedOut},
		"token ended, a new word":   {ended(func(c *copiestest.Credential) { c.Copies = str("shred") }), readOnly, copies.ReasonSignedOut},
		"token unknown":             {func(o *solo) { o.srv.Forget(o.tok) }, readOnly, copies.ReasonSignedOut},
		"token ended, this removed": {ended(func(c *copiestest.Credential) { c.Copies = str("keep"); c.Remove = []string{o1} }), deleted, ""},
		"token ended, other removed": {ended(func(c *copiestest.Credential) { c.Copies = str("keep"); c.Remove = []string{"OTHER"} }), readOnly,
			copies.ReasonSignedOut},
	} {
		for what, typed := range words {
			t.Run(name+"/"+what, func(t *testing.T) {
				t.Parallel()
				o := newSolo(t)
				typed(t, o)
				o.srv.Reset()
				c.end(o)
				o.d.pass(time.Hour)
				o.d.svc.Poll()
				o.d.pass(time.Hour)
				o.d.svc.Poll()

				want := c.want
				switch {
				case want == released && what == "nothing", want == sent && !slices.Contains([]string{"a draft", "a file nobody added", "a file that is ignored", "a file changed outside"}, what):
					want = deleted
				case want == released || want == sent:
					want = readOnly
				}
				if want == deleted {
					o.isGone(t)
					if c.want == sent && what != "nothing" {
						has(t, o.sp.Root, "only here")
					}
					if got := o.srv.Confirmed(); c.want == deleted && len(got) != 1 {
						t.Errorf("confirmed: %q", got)
					} else if c.want != deleted && len(got) != 0 {
						t.Errorf("confirmed: %q", got)
					}
					return
				}
				s := o.d.status(o.id)
				err := o.d.svc.MayWrite(o.id)
				if want == readOnly && (s.State != copies.StateReadOnly || s.Reason != c.reason || err == nil) {
					t.Errorf("%+v, %v", s, err)
				} else if want == stays && err != nil {
					t.Errorf("%+v, %v", s, err)
				}
				o.stillHas(t, what)
				if want == stays {
					return
				}
				// It is not written in, but what is in it can be read.
				o.d.in(o.id, func(sp *space.Space) {
					if _, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "x"}}}); err == nil {
						t.Error("a page was made in it")
					}
					if _, err := sp.Get(o.page); err != nil {
						t.Error(err)
					}
				})
			})
		}
	}
}

const o1 = "SPACE00001"

// stillHas fails unless the words are on the device.
func (o *solo) stillHas(t *testing.T, what string) {
	t.Helper()
	switch what {
	case "nothing":
	case "a draft":
		if ds, err := userstate.SpaceDraftTexts(t.Context(), o.d.state.Q(), o.id, "", "", 10); err != nil || len(ds) != 1 || ds[0].Body != "only here\n" {
			t.Errorf("the draft: %+v, %v", ds, err)
		}
	default:
		has(t, o.d.svc.Root(o.id), "only here")
	}
}

// A copy that was kept is written again once the person has access again, and
// what is in it goes.
func TestAccessComesBack(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	o.d.edit(o.id, o.page, add("only here\n"))
	keep := copies.KeepCopies
	o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &keep })
	o.d.pass(time.Hour)
	o.d.svc.Poll()
	if o.d.svc.MayWrite(o.id) == nil {
		t.Fatal("it can be written")
	}
	// Asked again only once an hour.
	o.srv.Reset()
	for range 30 {
		o.d.pass(time.Minute)
		o.d.svc.Poll()
	}
	if n := o.srv.Count(""); n > 1 {
		t.Errorf("%d requests in half an hour with a token that ended", n)
	}
	o.d.restart()
	if o.d.svc.MayWrite(o.id) == nil {
		t.Fatal("it can be written after a restart")
	}
	o.d.connect(o.srv, o.srv.Token("bo"))
	o.d.pass(time.Hour)
	o.d.svc.Poll()
	has(t, o.sp.Root, "only here")
	if s := o.d.status(o.id); s.State != copies.StateOK || s.Reason != "" || len(o.d.svc.List()) != 1 {
		t.Errorf("%+v", s)
	}
}

// With a second way to the same person's spaces, the end of one is no end; what
// is asked to be removed is, whichever way says it.
func TestTwoWaysToAnAccount(t *testing.T) {
	t.Parallel()
	release := copies.ReleaseCopies
	for name, c := range map[string]struct {
		other func(o *solo, tok string)
		gone  bool
		state string
	}{
		"the other reaches it": {func(*solo, string) {}, false, copies.StateOK},
		"the other does not": {func(o *solo, tok string) {
			o.srv.Credential(tok, func(c *copiestest.Credential) { c.Spaces = []string{"X"} })
		}, true, ""},
		"the other says nothing": {func(o *solo, tok string) {
			o.srv.Next(copiestest.Heads, copiestest.Fault{}, copiestest.Fault{Status: 500})
		}, false, copies.StateReadOnly},
		"the other has ended as well": {func(o *solo, tok string) {
			o.srv.Credential(tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &release })
		}, true, ""},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			tok := o.srv.Token("bo")
			if o.d.connect(o.srv, tok); len(o.d.svc.Accounts()) != 1 {
				t.Fatalf("%+v", o.d.svc.Accounts())
			}
			c.other(o, tok)
			o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &release })
			if err := o.d.svc.SyncNow(t.Context(), o.id); (err == nil) != (c.state == copies.StateOK) {
				t.Errorf("%v", err)
			}
			if c.gone {
				o.isGone(t)
				return
			}
			if s := o.d.status(o.id); s.State != c.state {
				t.Errorf("%+v", s)
			}
			for range 2 {
				o.d.pass(time.Hour)
				o.d.svc.Poll()
			}
			o.d.edit(o.id, o.page, add("on the other way\n"))
			o.d.pass(time.Hour)
			o.d.sync(o.id)
			has(t, o.sp.Root, "on the other way")
		})
	}
}

// One of two spaces is to be removed, and the token that would say so has
// ended, was revoked, or the copies were turned off; or it is said only after a
// new sign-in.
func TestRemovalOfOneSpace(t *testing.T) {
	t.Parallel()
	for name, end := range map[string]func(o *solo){
		"live": func(o *solo) { o.srv.Remove(o.sp.ID, true) },
		"expired": func(o *solo) {
			keep := copies.KeepCopies
			o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Ended, c.Copies, c.Remove = true, &keep, []string{o.sp.ID} })
		},
		"no longer allowed": func(o *solo) {
			o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Ended, c.Status, c.Remove = true, 403, []string{o.sp.ID} })
		},
		"new sign-in": func(o *solo) {
			o.srv.Forget(o.tok)
			o.d.pass(time.Hour)
			o.d.svc.Poll()
			o.srv.Remove(o.sp.ID, true)
			o.d.connect(o.srv, o.srv.Token("bo"))
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			two := o.srv.AddSpace("SPACE00002", "Second", "bo", false)
			other := o.d.keep(o.srv, o.tok, two.ID)
			o.d.edit(o.id, o.page, add("given up\n"))
			o.d.edit(other, o.d.create(other, "Mine", "stays\n"), add("here\n"))
			o.srv.Next(copiestest.Removed, copiestest.Fault{Status: 500}, copiestest.Fault{Drop: "before"})
			end(o)
			for range 6 {
				o.d.pass(time.Hour)
				o.d.svc.Poll()
			}
			o.isGone(t)
			if got := o.srv.Confirmed(); !slices.Equal(got, []string{o.sp.ID}) {
				t.Errorf("confirmed %q", got)
			}
			if s := o.d.status(other); s.ID == "" {
				t.Error("the other copy is gone")
			}
			has(t, o.d.svc.Root(other), "stays")
		})
	}
}

// Killed at any step of a removal, the next start finishes it and tells the
// server.
func TestRemovalKilled(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"removing noted", "retired", "aside", "deleted", "forgotten", "confirmed"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			o.d.edit(o.id, o.page, add("given up\n"))
			o.srv.Remove(o.sp.ID, true)
			next := o.d.killAt(step, 1, func() { o.d.pass(time.Hour); o.d.svc.Poll() })
			if next == nil {
				t.Fatal("not reached")
			}
			o.d = next
			// Asked for no more, it still goes: it had begun.
			o.srv.Remove(o.sp.ID, false)
			for range 3 {
				o.d.pass(time.Hour)
				o.d.svc.Poll()
			}
			o.isGone(t)
			if got := o.srv.Confirmed(); len(got) == 0 || got[0] != o.sp.ID {
				t.Errorf("confirmed %q", got)
			}
		})
	}
	// A release that is killed looks again for what was typed since.
	t.Run("released", func(t *testing.T) {
		t.Parallel()
		o := newSolo(t)
		o.srv.Unshare("bo", o.sp.ID, copies.UnsharedMembership)
		next := o.d.killAt("removing noted", 1, func() { o.d.pass(time.Hour); o.d.svc.Poll() })
		if next == nil {
			t.Fatal("not reached")
		}
		o.d = next
		write(t, o.d.svc.Root(o.id)+"/loose.txt", "only here\n")
		o.d.pass(time.Hour)
		o.d.svc.Poll()
		if s := o.d.status(o.id); s.State != copies.StateReadOnly || s.Reason != copies.ReasonUnshared {
			t.Errorf("%+v", s)
		}
		has(t, o.d.svc.Root(o.id), "only here")
	})
}

// A copy the person turns off goes when all of it is on the server, or when
// they said that the rest may go.
func TestUnkeep(t *testing.T) {
	t.Parallel()
	for what, typed := range words {
		t.Run(what, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			typed(t, o)
			err := o.d.svc.Unkeep(t.Context(), o.id, false)
			if what != "nothing" {
				if !errors.Is(err, copies.ErrUnsent) {
					t.Errorf("%v", err)
				}
				o.stillHas(t, what)
				if o.d.svc.MayWrite(o.id) != nil {
					t.Error("refused, it became read-only")
				}
				o.d.svc.AgreeNow(t, o.id)
				err = o.d.svc.Unkeep(t.Context(), o.id, true)
			}
			if err != nil {
				t.Fatal(err)
			}
			o.isGone(t)
			if o.srv.Registered(o.sp.ID) != "" || len(o.srv.Confirmed()) != 0 {
				t.Error("the server was not told")
			}
		})
	}
}

func TestSignOut(t *testing.T) {
	t.Parallel()
	type world struct {
		*solo
		acc string
	}
	setup := func(t *testing.T) world {
		o := newSolo(t)
		o.d.edit(o.id, o.page, add("only here\n"))
		return world{o, o.d.svc.Accounts()[0].ID}
	}
	out := func(t *testing.T, w world) {
		t.Helper()
		w.isGone(t)
		if len(w.d.svc.Accounts()) != 0 {
			t.Error("the account is there")
		}
		if _, err := os.Lstat(filepath.Join(w.d.dir, "accounts", w.acc)); !errors.Is(err, fs.ErrNotExist) {
			t.Errorf("its folder is there: %v", err)
		}
		w.d.restart()
		if len(w.d.svc.Accounts()) != 0 {
			t.Error("the account comes back")
		}
	}
	t.Run("send", func(t *testing.T) {
		t.Parallel()
		w := setup(t)
		w.srv.Next(copiestest.Apply, copiestest.Fault{Drop: "before"})
		if err := w.d.svc.SignOut(t.Context(), w.acc, copies.SendFirst, ""); err == nil {
			t.Fatal("signed out with changes that were not sent")
		}
		w.stillHas(t, "an edit")
		w.d.pass(time.Hour)
		if err := w.d.svc.SignOut(t.Context(), w.acc, copies.SendFirst, ""); err != nil {
			t.Fatal(err)
		}
		has(t, w.sp.Root, "only here")
		out(t, w)
	})
	t.Run("export", func(t *testing.T) {
		t.Parallel()
		w := setup(t)
		w.draft(t, "a draft only here\n")
		write(t, w.d.svc.Root(w.id)+"/loose.txt", "loose only here\n")
		w.d.in(w.id, func(sp *space.Space) { attach(t, sp, w.page, "a.txt", 10) })
		to := t.TempDir() + "/export"
		if err := w.d.svc.SignOut(t.Context(), w.acc, copies.ExportFirst, to); err != nil {
			t.Fatal(err)
		}
		root := filepath.Join(to, w.id)
		// It opens as a space, with the page, and the draft beside it.
		sp, err := space.Open(space.Options{Root: root, StateDir: t.TempDir(), Name: "Export"})
		if err != nil {
			t.Fatal(err)
		}
		defer sp.Close()
		if got := bodyOf(t, sp, w.page); got != text+"only here\n" {
			t.Errorf("%q", got)
		}
		got := files(t, root)
		if !strings.Contains(got["Page (draft).md"], "a draft only here") || got["loose.txt"] != "loose only here\n" {
			t.Errorf("%q", got)
		}
		if n := len(got); n != 6 && n != 5 {
			t.Errorf("%d files: %v", n, got)
		}
		out(t, w)
	})
	t.Run("discard", func(t *testing.T) {
		t.Parallel()
		w := setup(t)
		w.d.svc.AgreeNow(t, w.id)
		if err := w.d.svc.SignOut(t.Context(), w.acc, copies.DiscardThem, ""); err != nil {
			t.Fatal(err)
		}
		if strings.Contains(files(t, w.sp.Root)["Page.md"], "only here") {
			t.Error("it was sent")
		}
		out(t, w)
	})
}
