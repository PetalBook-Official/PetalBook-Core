package copies_test

import (
	"errors"
	"slices"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/filetypes"
	"petalbook.app/core/engine/space"
)

var bothWays = map[string]func(*testing.T) *device{"with Git": newDevice, "without": newWriting}

// attachType attaches a file of a name to a page of a copy and links it.
func attachType(t *testing.T, d *device, id, pageID, name string) (rel string) {
	t.Helper()
	d.in(id, func(sp *space.Space) {
		a, err := sp.PutAsset(space.Author{}, pageID, name, []byte("the content of "+name))
		if err != nil {
			t.Fatal(err)
		}
		rel = a.Rel
	})
	d.edit(id, pageID, add("["+name+"](/"+rel+")\n"))
	return rel
}

func heldBy(s copies.Status) (out []string) {
	for _, h := range s.Held {
		out = append(out, h.Reason)
	}
	slices.Sort(out)
	return out
}

// The copy refuses by the rule of its last contact, also without a connection,
// and asks again before it refuses, so that a rule that was lifted counts at once.
func TestATypeIsRefusedOnTheDevice(t *testing.T) {
	t.Parallel()
	p := &pair{srv: copiestest.New(t)}
	p.sp = p.srv.AddSpace("SPACE00001", "Work", "bo", false)
	p.sp.SetTypes(filetypes.AtShown)
	p.a = newWriting(t)
	p.ia = p.a.keep(p.srv, p.srv.Token("bo"), p.sp.ID)
	if got := p.a.svc.KnownTypes(p.ia); len(got) != 18 {
		t.Fatalf("known %q", got)
	}
	refused := func() error { return p.a.svc.MayAdd(t.Context(), p.ia, "report.docx", 10, 10) }
	var no *filetypes.NotAllowedError
	if err := refused(); !errors.As(err, &no) || no.Type != "docx" || no.Name != "report.docx" {
		t.Fatal(err)
	}
	if err := p.a.svc.MayAdd(t.Context(), p.ia, "a.png", 10, 10); err != nil {
		t.Fatal(err)
	}
	p.srv.Always(copiestest.Info, copiestest.Fault{Drop: "before"})
	p.a.restart()
	if err := refused(); !errors.As(err, &no) {
		t.Fatal(err) // kept with the copy
	}
	p.sp.SetTypes(filetypes.All)
	if err := refused(); !errors.As(err, &no) {
		t.Fatal(err) // the server cannot be asked
	}
	p.srv.Always(copiestest.Info, copiestest.Fault{})
	if err := refused(); err != nil {
		t.Fatal(err)
	}
	if got := p.a.svc.KnownTypes(p.ia); !slices.Equal(got, []string{"*"}) {
		t.Errorf("known %q", got)
	}
}

// A rule that became stricter after a file was added: the file is held, its page
// with it, both stay and open, also after a restart, and go by themselves once
// the type is allowed. Nothing else waits for them.
func TestARefusedAttachmentIsHeld(t *testing.T) {
	t.Parallel()
	for name, device := range bothWays {
		// Whether the copy hears of the rule first, or meets the refusal.
		for _, heard := range []bool{false, true} {
			t.Run(name+map[bool]string{false: ", refused on sending", true: ", heard first"}[heard], func(t *testing.T) {
				t.Parallel()
				var page, other string
				p := pairOf(t, device, func(sp *space.Space) {
					page = create(t, sp, "Page", text)
					other = create(t, sp, "Other", text)
				})
				p.sp.SetTypes(filetypes.All)
				p.a.sync(p.ia)
				rel := attachType(t, p.a, p.ia, page, "Report.docx")
				p.a.edit(p.ia, other, add("goes all the same\n"))
				p.sp.SetTypes(filetypes.AtShown)
				p.srv.Reset()
				if heard {
					p.a.pass(time.Hour)
					p.a.svc.Poll()
				}
				p.a.sync(p.ia)
				p.a.sync(p.ia)
				has(t, p.sp.Root, "goes all the same")
				s := p.a.status(p.ia)
				if got := heldBy(s); !slices.Equal(got, []string{copies.HeldType, copies.HeldWith}) || s.Unsent != 2 {
					t.Fatalf("%+v", s)
				}
				if heard && p.srv.Count(copiestest.Apply) != 1 {
					t.Errorf("%d applies", p.srv.Count(copiestest.Apply))
				}
				if name == "without" {
					unsent, err := p.a.svc.Unsent(t.Context(), p.ia)
					if err != nil {
						t.Fatal(err)
					}
					i := slices.IndexFunc(unsent.Items, func(i copies.Item) bool { return i.Path == rel })
					if i < 0 || unsent.Items[i].Held != copies.HeldType || len(unsent.Items[i].Allowed) != 18 {
						t.Errorf("%+v", unsent.Items)
					}
				}
				p.a.restart()
				p.a.in(p.ia, func(sp *space.Space) {
					if _, err := sp.Get(page); err != nil {
						t.Error(err)
					}
					f, _, err := sp.OpenFile(rel)
					if err != nil {
						t.Fatal(err)
					}
					f.Close()
				})
				p.a.sync(p.ia)
				if got := heldBy(p.a.status(p.ia)); len(got) != 2 {
					t.Fatalf("held %q", got)
				}
				// Allowed again: it goes by itself.
				p.sp.SetTypes(filetypes.AtShown, "docx")
				p.a.pass(time.Hour)
				p.a.svc.Poll()
				s = p.a.status(p.ia)
				if len(s.Held) != 0 || s.Unsent != 0 {
					t.Fatalf("%+v", s)
				}
				has(t, p.sp.Root, "[Report.docx]")
			})
		}
	}
}

// A file whose content is not what its name says is held in the same way, is not
// sent again and again, and goes by itself once every type is taken.
func TestContentThatIsRefusedIsHeld(t *testing.T) {
	t.Parallel()
	for name, device := range bothWays {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			var page string
			p := pairOf(t, device, func(sp *space.Space) { page = create(t, sp, "Page", text) })
			p.sp.SetTypes(filetypes.All)
			p.a.sync(p.ia)
			p.a.in(p.ia, func(sp *space.Space) {
				a, err := sp.PutAsset(space.Author{}, page, "photo.png", []byte("PK\x03\x04 an archive"))
				if err != nil {
					t.Fatal(err)
				}
				defer p.a.edit(p.ia, page, add("[photo](/"+a.Rel+")\n"))
			})
			p.sp.SetTypes(filetypes.AtShown)
			p.a.sync(p.ia)
			p.a.sync(p.ia)
			p.srv.Reset()
			for range 3 {
				p.a.pass(time.Hour)
				p.a.svc.Poll()
			}
			if got := heldBy(p.a.status(p.ia)); !slices.Equal(got, []string{copies.HeldContent, copies.HeldWith}) {
				t.Fatalf("held %q", got)
			}
			if n := p.srv.Count(copiestest.Apply); n != 0 {
				t.Errorf("sent %d times more", n)
			}
			p.sp.SetTypes(filetypes.All)
			p.a.pass(time.Hour)
			p.a.svc.Poll()
			if s := p.a.status(p.ia); len(s.Held) != 0 || s.Unsent != 0 {
				t.Fatalf("%+v", s)
			}
			has(t, p.sp.Root, "[photo]")
		})
	}
}

// The same content in another place is not a new attachment, and what keeps a
// folder is none at all.
func TestWhatIsNotJudged(t *testing.T) {
	t.Parallel()
	for name, device := range bothWays {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			var page string
			p := pairOf(t, device, func(sp *space.Space) {
				page = create(t, sp, "Page", text)
				if _, err := sp.PutAsset(space.Author{}, page, "old.docx", []byte("was there")); err != nil {
					t.Fatal(err)
				}
			})
			p.sp.SetTypes(filetypes.AtShown)
			p.a.sync(p.ia)
			p.a.edit(p.ia, page, add("more\n"))
			p.a.sync(p.ia)
			if s := p.a.status(p.ia); len(s.Held) != 0 || s.Unsent != 0 {
				t.Fatalf("%+v", s)
			}
		})
	}
}
