package copies_test

import (
	"context"
	"errors"
	"fmt"
	"io"
	"maps"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// block is what one of the attachments of the tests takes: they have 1000 bytes.
const block = 4096

func (d *device) account() string { return d.svc.Accounts()[0].ID }

func (d *device) room() copies.AttachmentRoom {
	d.t.Helper()
	r, ok := d.svc.Attachments(d.account())
	if !ok {
		d.t.Fatal("no account")
	}
	return r
}

// clear removes the downloaded attachments by hand.
func (d *device) clear(freed, kept int64) {
	d.t.Helper()
	f, k, err := d.svc.RemoveAttachments(d.t.Context(), d.account())
	if err != nil || f != freed || k != kept {
		d.t.Errorf("freed %d, kept %d, not %d and %d: %v", f, k, freed, kept, err)
	}
}

// oneCached is the file of a downloaded attachment.
func (d *device) oneCached() string {
	d.t.Helper()
	dir := filepath.Join(d.dir, "accounts", d.account(), "cache")
	names := slices.Sorted(maps.Keys(files(d.t, dir)))
	if len(names) == 0 {
		d.t.Fatal("nothing was downloaded")
	}
	return filepath.Join(dir, filepath.FromSlash(names[0]))
}

// What was downloaded goes at once, whatever the limit, and is had again.
func TestDownloadedAttachmentsAreRemoved(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	srv, ids, _ := twoApart(t, d)
	d.svc.SetCacheLimit(1 << 20)
	d.look(ids[0], 0, 4)
	d.look(ids[1], 0, 3) // the same contents, there once
	if r := d.room(); r.Bytes != 4*block || r.Removable != 4*block || r.Limit != 1<<20 || !maps.Equal(r.Spaces, map[string]int64{"SPACE00001": 4 * block, "SPACE00002": 3 * block}) {
		t.Errorf("%+v", r)
	}
	d.clear(4*block, 0)
	if b, n := d.svc.Cached(d.account()); b != 0 || n != 0 {
		t.Errorf("%d bytes in %d files are left", b, n)
	}
	d.clear(0, 0)
	if n := d.here(srv, ids[0], 4); n != 0 {
		t.Errorf("%d are here", n)
	}
	d.restart()
	if r := d.room(); r.Bytes != 4*block {
		t.Errorf("after a start: %+v", r)
	}
}

func TestAttachmentsThatAreNeededStay(t *testing.T) {
	t.Parallel()
	type use struct {
		device func(*testing.T) *device
		do     func(t *testing.T, d *device, srv *copiestest.Server, id, page string)
	}
	edit := func(t *testing.T, d *device, _ *copiestest.Server, id, page string) {
		d.edit(id, page, add("typed here\n"))
	}
	draft := func(t *testing.T, d *device, _ *copiestest.Server, id, page string) { putDraft(t, d, id, page) }
	for name, c := range map[string]use{
		"a page":            {newWriting, edit},
		"a draft":           {newWriting, draft},
		"a page, with Git":  {newDevice, edit},
		"a draft, with Git": {newDevice, draft},
		"the server does not know the space": {newWriting, func(t *testing.T, d *device, srv *copiestest.Server, id, _ string) {
			srv.Delete("SPACE00001", true)
			d.pass(time.Hour)
			d.svc.Poll()
		}},
		"the space is not shared any more": {newWriting, func(t *testing.T, d *device, srv *copiestest.Server, id, _ string) {
			srv.Unshare("bo", "SPACE00001", copies.UnsharedSpace)
			d.pass(time.Hour)
			d.svc.Poll()
		}},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			d := c.device(t)
			srv, ids, pages := twoApart(t, d)
			d.svc.SetCacheLimit(1 << 20)
			d.look(ids[0], 0, 3)
			d.look(ids[1], 0, 5) // three of them are those of the first
			c.do(t, d, srv, ids[0], pages[0])
			for _, when := range []string{"", " after a start"} {
				freed := int64(2 * block)
				if when != "" {
					// The last sync before the end does not get through.
					srv.Always(copiestest.Apply, copiestest.Fault{Drop: "before"})
					d.restart()
					freed = 0
				}
				d.clear(freed, 3*block)
				if n := d.here(srv, ids[0], 3); n != 3 {
					t.Errorf("%d of 3 are here%s", n, when)
				}
				if r := d.room(); r.Bytes != 3*block || r.Spaces["SPACE00002"] != 0 {
					t.Errorf("%+v%s", r, when)
				}
			}
		})
	}
}

// A file that is on its way as all are removed is given to who waits for it.
func TestAttachmentsAreRemovedDuringADownload(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.svc.SetCacheLimit(1 << 20)
	for _, step := range []string{"attachment coming", "attachment here"} {
		n := 0
		d.onStep(func(name string) {
			if name == step {
				if n++; n <= 2 {
					if _, _, err := d.svc.RemoveAttachments(context.Background(), d.account()); err != nil {
						t.Error(err)
					}
				}
			}
		})
		d.look(ids[0], 0, 5)
		d.onStep(nil)
		if n == 0 {
			t.Errorf("no step %q", step)
		}
		d.svc.RemoveAttachments(t.Context(), d.account())
	}
	// Whatever comes together.
	var wg sync.WaitGroup
	stop := make(chan struct{})
	wg.Go(func() {
		for {
			select {
			case <-stop:
				return
			default:
				d.svc.RemoveAttachments(context.Background(), d.account())
			}
		}
	})
	d.in(ids[1], func(sp *space.Space) {
		for i := range 30 {
			// It may be told to try again, but never gets another file or half of one.
			b, err := read(t, sp, fmt.Sprintf("assets/PAGE/f%02d.bin", i%10))
			if nc := (*space.NotCachedError)(nil); err != nil && !errors.As(err, &nc) || err == nil && b != content(i%10) {
				t.Errorf("%d: %d bytes, %v", i, len(b), err)
			}
		}
	})
	close(stop)
	wg.Wait()
}

func TestAnAttachmentIsRemovedWhileItIsRead(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.look(ids[0], 0, 1)
	d.in(ids[0], func(sp *space.Space) {
		f, _, _, err := sp.OpenFileTag(t.Context(), "assets/PAGE/f00.bin")
		if err != nil {
			t.Fatal(err)
		}
		defer f.Close()
		d.pass(time.Second)
		d.clear(block, 0)
		if b, err := io.ReadAll(f); err != nil || string(b) != content(0) {
			t.Errorf("%d bytes, %v", len(b), err)
		}
	})
}

// Killed between the rows and the files, the files go with the next start.
func TestARemovalOfAttachmentsIsKilled(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	srv, ids, pages := twoApart(t, d)
	d.svc.SetCacheLimit(1 << 20)
	d.look(ids[0], 0, 5)
	d.look(ids[1], 5, 10)
	d.edit(ids[0], pages[0], add("typed here\n"))
	next := d.killAt("attachments: rows gone", 1, func() { d.svc.RemoveAttachments(context.Background(), d.account()) })
	if next == nil {
		t.Fatal("it was not killed")
	}
	if b, n := next.svc.Cached(next.account()); b != 5000 || n != 5 {
		t.Errorf("%d bytes in %d files", b, n)
	}
	if n := next.here(srv, ids[0], 5); n != 5 {
		t.Errorf("%d of the 5 files the text shows are here", n)
	}
	next.look(ids[1], 5, 10)
}

// On a full disk not even a row can be deleted before a file is.
func TestAttachmentsAreRemovedFromAFullDisk(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.look(ids[0], 0, 4)
	dir := filepath.Join(d.dir, "accounts", d.account(), "cache")
	d.svc.FullDisk(func() bool { return len(files(t, dir)) > 0 })
	d.clear(4*block, 0)
	if b, n := d.svc.Cached(d.account()); b != 0 || n != 0 {
		t.Errorf("%d bytes in %d files are left", b, n)
	}
	d.restart()
	if b, _ := d.svc.Cached(d.account()); b != 0 {
		t.Errorf("%d bytes are back", b)
	}
}

// The server was put back to before a file that was added here, and the text that shows
// it is kept beside the space: the downloaded file is the last there is of it.
func TestTheLastCopyOfAnAttachmentStays(t *testing.T) {
	t.Parallel()
	for name, remove := range map[string]func(t *testing.T, a *adder){
		"by hand": func(t *testing.T, a *adder) {
			if r := a.d.room(); r.Removable != 0 {
				t.Errorf("said to be removable: %+v", r)
			}
			a.d.clear(0, block)
		},
		"by the limit": func(t *testing.T, a *adder) {
			a.d.svc.SetCacheLimit(1500)
			sp := a.srv.AddSpace("SPACE00002", "Other", "bo", true)
			body := text
			for i := range 3 {
				sp.PutAsset(fmt.Sprintf("PAGE/f%02d.bin", i), content(i))
				body += fmt.Sprintf("![f](/assets/PAGE/f%02d.bin)\n", i)
			}
			create(t, sp.Sp(), "Page", body)
			a.d.look(a.d.keep(a.srv, a.tok, sp.ID), 0, 3)
			if _, n := a.d.svc.Cached(a.d.account()); n > 2 {
				t.Errorf("%d files: the limit does nothing", n)
			}
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			a := newAdder(t, true, 1000)
			before := a.sp.Tip()
			a.add(t, a.page)
			a.d.sync(a.id)
			a.there(t, a.page)
			a.sp.Rewind(before)
			a.sp.LoseAsset(strings.TrimPrefix(a.rel, "assets/"))
			a.srv.ForgetApplies()
			a.later()
			a.d.sync(a.id)
			a.keptOnce(t, a.rel)
			if s := a.d.status(a.id); s.Aside != 1 || s.Unsent != 0 || a.server() != nil {
				t.Fatalf("%+v", s)
			}
			a.d.pass(time.Second)
			remove(t, a)
			a.shown(t)
		})
	}
}

// A file that cannot be deleted is still in the list, before and after a start, and the
// removal says so. The others go.
func TestAnAttachmentThatCannotBeDeletedIsNotForgotten(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.look(ids[0], 0, 4)
	d.pass(time.Second)
	free := d.hold(d.oneCached())
	freed, kept, err := d.svc.RemoveAttachments(t.Context(), d.account())
	if err == nil || freed != 3*block || kept != block {
		t.Errorf("freed %d, kept %d: %v", freed, kept, err)
	}
	for _, when := range []string{"", " after a start"} {
		if b, n := d.svc.Cached(d.account()); b != 1000 || n != 1 {
			t.Errorf("%d bytes in the list, %d files on the disk%s", b, n, when)
		}
		if when == "" {
			d.restart()
		}
	}
	free()
	d.clear(block, 0)
}

// Nor does it keep one that is fetched from being shown, or an old one in its place.
func TestAnAttachmentThatCannotBeDeletedIsInNobodysWay(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.svc.SetCacheLimit(2000)
	d.look(ids[0], 0, 2)
	defer d.hold(d.oneCached())()
	d.look(ids[0], 2, 6)
}

// What somebody opens while the removal goes on stays.
func TestAnAttachmentOpenedDuringTheRemovalStays(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.look(ids[0], 0, 4)
	d.pass(time.Second)
	n := 0
	d.onStep(func(name string) {
		if name == "attachments: asked" {
			if n++; n == 1 {
				d.look(ids[0], 1, 2)
			}
		}
	})
	d.clear(3*block, block)
	d.onStep(nil)
	if n == 0 {
		t.Error("nothing was opened")
	}
	d.pass(time.Second)
	d.clear(block, 0)
}

func TestNothingIsRemovedWhilePausedOrSignedOut(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.look(ids[0], 0, 4)
	acc := d.account()
	if err := d.svc.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	if _, _, err := d.svc.RemoveAttachments(t.Context(), acc); !errors.Is(err, copies.ErrPaused) {
		t.Errorf("%v", err)
	}
	if b, _ := d.svc.Cached(acc); b != 4000 {
		t.Errorf("%d bytes", b)
	}
	d.svc.Resume()
	var wg sync.WaitGroup
	wg.Go(func() {
		for range 20 {
			d.svc.RemoveAttachments(context.Background(), acc)
		}
	})
	if err := d.svc.SignOut(t.Context(), acc, copies.DiscardThem, ""); err != nil {
		t.Error(err)
	}
	wg.Wait()
	if _, _, err := d.svc.RemoveAttachments(t.Context(), acc); !errors.Is(err, copies.ErrNoAccount) {
		t.Errorf("%v", err)
	}
	if _, ok := d.svc.Attachments(acc); ok {
		t.Error("there are numbers of an account that is gone")
	}
}

// Who measures is told which space is another, and when one goes.
func TestChangesOfASpaceAreTold(t *testing.T) {
	t.Parallel()
	var mu sync.Mutex
	var told []string
	take := func() []string {
		mu.Lock()
		defer mu.Unlock()
		out := told
		told = nil
		return slices.Compact(out)
	}
	note := func(what string) func(string) {
		return func(id string) { mu.Lock(); defer mu.Unlock(); told = append(told, what+" "+id) }
	}
	d := newWriting(t)
	d.tell = copies.Watcher{Changed: note("changed"), Going: note("going"), Gone: note("gone")}
	d.restart()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", true)
	pg := create(t, sp.Sp(), "Page", text)
	id := d.keep(srv, srv.Token("bo"), sp.ID)
	if got := take(); !slices.Contains(got, "changed "+id) {
		t.Errorf("made: %q", got)
	}
	d.edit(id, pg, add("typed here\n"))
	if got := take(); !slices.Contains(got, "changed "+id) {
		t.Errorf("written: %q", got)
	}
	d.sync(id)
	d.sync(id)
	take()
	d.sync(id)
	if got := take(); len(got) != 0 {
		t.Errorf("a sync that brings nothing: %q", got)
	}
	create(t, sp.Sp(), "Web", "from the web\n")
	sp.Tip()
	d.sync(id)
	if got := take(); !slices.Contains(got, "changed "+id) {
		t.Errorf("fetched: %q", got)
	}
	if err := d.svc.Unkeep(t.Context(), id, false); err != nil {
		t.Fatal(err)
	}
	if got := take(); len(got) < 2 || got[len(got)-1] != "gone "+id || !slices.Contains(got, "going "+id) {
		t.Errorf("removed: %q", got)
	}
}
