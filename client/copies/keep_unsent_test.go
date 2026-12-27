package copies_test

import (
	"fmt"
	"os"
	"path/filepath"
	"testing"
	"time"

	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
)

// twoApart is a device with two spaces that keep their attachments apart, a page with
// ten of them in each, 1000 bytes each, and room for five.
func twoApart(t *testing.T, d *device) (srv *copiestest.Server, ids, pages []string) {
	t.Helper()
	srv = copiestest.New(t)
	tok := srv.Token("bo")
	for _, name := range []string{"SPACE00001", "SPACE00002"} {
		sp := srv.AddSpace(name, name, "bo", true)
		body := text
		for i := range 10 {
			sp.PutAsset(fmt.Sprintf("PAGE/f%02d.bin", i), content(i))
			body += fmt.Sprintf("![f](/assets/PAGE/f%02d.bin)\n", i)
		}
		pages = append(pages, create(t, sp.Sp(), "Page", body))
		ids = append(ids, d.keep(srv, tok, sp.ID))
	}
	d.svc.SetCacheLimit(5000)
	return srv, ids, pages
}

// look reads some of the attachments of a copy, each a second after the last.
func (d *device) look(id string, from, to int) {
	d.t.Helper()
	d.in(id, func(sp *space.Space) {
		for i := from; i < to; i++ {
			d.pass(time.Second)
			if _, err := read(d.t, sp, fmt.Sprintf("assets/PAGE/f%02d.bin", i)); err != nil {
				d.t.Fatal(err)
			}
		}
	})
}

// here says how many of the first n attachments are given without the server.
func (d *device) here(srv *copiestest.Server, id string, n int) (got int) {
	d.t.Helper()
	d.in(id, func(sp *space.Space) {
		for i := range n {
			srv.Reset()
			if _, err := read(d.t, sp, fmt.Sprintf("assets/PAGE/f%02d.bin", i)); err != nil {
				d.t.Fatal(err)
			} else if srv.Count(copiestest.Files) == 0 {
				got++
			}
		}
	})
	srv.Reset()
	return got
}

// The files a change that is not sent shows stay, however many others are looked at,
// also after a start, and go as any other once it is sent.
func TestFilesOfUnsentChangesStay(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		device func(*testing.T) *device
		write  func(t *testing.T, d *device, id, page string)
	}{
		"a page":            {newWriting, func(t *testing.T, d *device, id, page string) { d.edit(id, page, add("typed here\n")) }},
		"a draft":           {newWriting, putDraft},
		"a page, with Git":  {newDevice, func(t *testing.T, d *device, id, page string) { d.edit(id, page, add("typed here\n")) }},
		"a draft, with Git": {newDevice, putDraft},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			d := c.device(t)
			srv, ids, pages := twoApart(t, d)
			d.look(ids[0], 0, 3)
			c.write(t, d, ids[0], pages[0])
			d.look(ids[1], 0, 10)
			if n := d.here(srv, ids[0], 3); n != 3 {
				t.Errorf("%d of the 3 files the text shows are here", n)
			}
			// The last sync before the end does not get through.
			srv.Always(copiestest.Apply, copiestest.Fault{Drop: "before"})
			d.restart()
			d.svc.SetCacheLimit(5000)
			d.look(ids[1], 0, 10)
			if n := d.here(srv, ids[0], 3); n != 3 {
				t.Errorf("%d of the 3 files the text shows are here after a start", n)
			}
			if b, _ := d.svc.Cached(d.svc.Accounts()[0].ID); b > 3000+5000 {
				t.Errorf("%d bytes are kept", b)
			}
			if name == "a draft" || name == "a draft, with Git" {
				return
			}
			srv.Always(copiestest.Apply, copiestest.Fault{})
			d.pass(24 * time.Hour)
			d.sync(ids[0])
			d.look(ids[1], 0, 10)
			if n := d.here(srv, ids[0], 3); n != 0 {
				t.Errorf("%d files stay after the change was sent", n)
			}
		})
	}
}

// What cannot be found out is something: the files stay.
func TestFilesStayWhenNothingIsKnown(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	srv, ids, _ := twoApart(t, d)
	d.look(ids[0], 0, 3)
	// The records of what is not sent cannot be listed.
	dir := filepath.Join(d.dir, "unsent", ids[0])
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(dir, 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(dir, 0o700) })
	if _, err := os.ReadDir(dir); err == nil {
		t.Skip("this system lists the folder all the same")
	}
	d.look(ids[1], 0, 10)
	if n := d.here(srv, ids[0], 3); n != 3 {
		t.Errorf("%d of 3 files are here", n)
	}
}

func putDraft(t *testing.T, d *device, id, page string) {
	t.Helper()
	if _, err := userstate.PutDraft(t.Context(), d.state.Q(), userstate.Draft{SpaceID: id, PageID: page, UserID: userstate.LocalUserID, BaseRev: "r", Meta: "{}", Body: "typed here", Updated: d.now()}, "", time.Hour, time.Hour); err != nil {
		t.Fatal(err)
	}
}
