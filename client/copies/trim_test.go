package copies_test

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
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

// choose sets the limit and the days, -1 for as it is, and says what is free by it.
func (d *device) choose(limit int64, days int) (freed int64, now copies.AttachmentRoom) {
	d.t.Helper()
	l, k := &limit, &days
	if limit < 0 {
		l = nil
	}
	if days < 0 {
		k = nil
	}
	freed, now, err := d.svc.ChooseAttachments(d.t.Context(), d.account(), l, k)
	if err != nil {
		d.t.Fatal(err)
	}
	return freed, now
}

// left fails unless so many attachments of 1000 bytes are kept. Two spaces may have the
// same content, which is one file.
func (d *device) left(n int, when string) {
	d.t.Helper()
	if b, f := d.svc.Cached(d.account()); b != int64(n)*1000 || f > n || f < (n+1)/2 {
		d.t.Errorf("%s: %d bytes in %d files, not %d", when, b, f, n)
	}
}

func TestALimitIsChosen(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	srv, ids, pages := twoApart(t, d)
	d.svc.SetCacheLimit(1 << 30)
	d.look(ids[0], 0, 3)
	d.look(ids[1], 3, 10)
	d.edit(ids[0], pages[0], add("typed here\n")) // the oldest three stay
	d.pass(time.Second)
	if freed, r := d.choose(5000, -1); freed != 3*block || r.Limit != 5000 || r.KeepDays != 0 || r.Bytes != 7*block {
		t.Errorf("freed %d, %+v", freed, r)
	}
	d.left(7, "lowered")
	if n := d.here(srv, ids[0], 3); n != 3 {
		t.Errorf("%d of the 3 files the text shows are here", n)
	}
	// Each is chosen by itself.
	if freed, r := d.choose(-1, 30); freed != 0 || r.Limit != 5000 || r.KeepDays != 30 {
		t.Errorf("freed %d, %+v", freed, r)
	}
	// It holds before anything is removed after a start.
	d.choose(0, -1)
	d.look(ids[1], 0, 10)
	d.restart()
	if r := d.room(); r.Limit != 0 || r.KeepDays != 30 || r.Bytes != 13*block-3*block {
		t.Errorf("after a start: %+v", r)
	}
	d.svc.Poll()
	d.left(13, "after a start")
}

// What nobody chose is the app's own, whatever that is then.
func TestADefaultIsNotWrittenDown(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	twoApart(t, d)
	d.choose(-1, 7)
	var raw string
	if err := d.state.Q().QueryRow(t.Context(), `SELECT value FROM meta WHERE key = ?`, "attachments:"+d.account()).Scan(&raw); err != nil || raw != `{"keepDays":7}` {
		t.Errorf("%q %v", raw, err)
	}
	if err := d.svc.SignOut(t.Context(), d.account(), copies.DiscardThem, ""); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := d.state.Q().QueryRow(t.Context(), `SELECT COUNT(*) FROM meta WHERE key LIKE 'attachments%'`).Scan(&n); err != nil || n != 0 {
		t.Errorf("%d left after the sign-out, %v", n, err)
	}
}

func TestOnlySomeLimitsMayBeChosen(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.look(ids[0], 0, 3)
	was := d.room()
	ok, week := int64(copies.MinAttachmentLimit), 7
	for _, limit := range []int64{-1, 1, copies.MinAttachmentLimit - 1} {
		if _, _, err := d.svc.LimitAttachments(t.Context(), d.account(), &limit, &week); !errors.Is(err, copies.ErrAttachmentChoice) {
			t.Errorf("%d bytes: %v", limit, err)
		}
	}
	for _, days := range []int{-1, copies.MaxAttachmentDays + 1} {
		if _, _, err := d.svc.LimitAttachments(t.Context(), d.account(), &ok, &days); !errors.Is(err, copies.ErrAttachmentChoice) {
			t.Errorf("%d days: %v", days, err)
		}
	}
	if r := d.room(); r.Limit != was.Limit || r.KeepDays != 0 || r.Bytes != was.Bytes {
		t.Errorf("%+v", r)
	}
	if _, r, err := d.svc.LimitAttachments(t.Context(), d.account(), &ok, &week); err != nil || r.Limit != ok || r.KeepDays != 7 {
		t.Errorf("%+v %v", r, err)
	}
}

// One that nobody opened for so long goes at a start and once a day, without anything
// being fetched; one that was opened meanwhile, or that a text needs, does not.
func TestOldAttachmentsGo(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	srv, ids, pages := twoApart(t, d)
	d.look(ids[0], 0, 2)
	d.look(ids[1], 5, 8)
	d.choose(1<<20, 7)
	srv.Always(copiestest.Apply, copiestest.Fault{Drop: "before"})
	d.edit(ids[0], pages[0], add("typed here\n"))
	d.pass(4 * 24 * time.Hour)
	d.look(ids[1], 5, 6)
	d.svc.Poll()
	d.left(5, "after four days")
	d.pass(4 * 24 * time.Hour)
	d.svc.Poll()
	d.left(3, "after eight days")
	d.pass(4 * 24 * time.Hour)
	d.restart()
	d.left(3, "before the first look")
	d.svc.Poll()
	d.left(2, "at a start")
	// Seen at once when it is chosen.
	d.choose(-1, 0)
	d.look(ids[1], 0, 1)
	d.look(ids[1], 6, 9)
	d.pass(10 * 24 * time.Hour)
	d.svc.Poll()
	d.left(6, "with no days")
	if freed, _ := d.choose(-1, 7); freed != 3*block {
		t.Errorf("freed %d", freed)
	}
}

// A date that was wrong for a while does not keep files for as long as it was wrong by.
func TestAttachmentsUsedInTheFuture(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.jump(1000 * 24 * time.Hour)
	d.look(ids[0], 0, 3)
	d.jump(-1000 * 24 * time.Hour)
	d.choose(1<<20, 7)
	d.left(3, "back")
	for range 2 { // the first start puts it right for the second
		d.restart()
		d.svc.Poll()
		d.pass(4 * 24 * time.Hour)
	}
	d.svc.Poll()
	d.left(0, "after eight days")
}

// The system may end the app after a pause without a word: what was opened is known then.
func TestAPauseWritesDownWhatWasOpened(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.look(ids[0], 0, 1)
	d.pass(time.Hour)
	d.look(ids[0], 0, 1)
	if err := d.svc.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	var used int64
	if err := d.state.Q().QueryRow(t.Context(), `SELECT used FROM copy_assets`).Scan(&used); err != nil || used != d.now().UnixMilli() {
		t.Errorf("used at %d, now %d: %v", used, d.now().UnixMilli(), err)
	}
}

// many is a device with n attachments of one space.
func many(t *testing.T, n int) (d *device, id string) {
	t.Helper()
	d = newWriting(t)
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", true)
	for i := range n {
		sp.PutAsset(fmt.Sprintf("PAGE/f%02d.bin", i), content(i))
	}
	create(t, sp.Sp(), "Page", text)
	id = d.keep(srv, srv.Token("bo"), sp.ID)
	d.look(id, 0, n)
	return d, id
}

// Nothing begins while the app is in the background. What a pause cuts off goes on after
// it, and what was chosen holds.
func TestAPauseDuringTheTrimming(t *testing.T) {
	t.Parallel()
	d, _ := many(t, 450)
	n := 0
	d.onStep(func(name string) {
		if name == "attachments: rows gone" {
			if n++; n == 1 {
				go d.svc.Pause(context.Background())
				for !d.svc.Paused() {
					time.Sleep(time.Millisecond)
				}
			}
		}
	})
	limit, days := int64(20_000), 7
	if _, _, err := d.svc.ChooseAttachments(t.Context(), d.account(), &limit, nil); !errors.Is(err, copies.ErrPaused) {
		t.Fatalf("%v", err)
	}
	d.onStep(nil)
	d.left(250, "cut off")
	if _, _, err := d.svc.ChooseAttachments(t.Context(), d.account(), nil, &days); !errors.Is(err, copies.ErrPaused) {
		t.Errorf("%v", err)
	}
	d.svc.Poll()
	d.left(250, "paused")
	d.svc.Resume()
	d.svc.Poll()
	d.left(18, "after the pause")
	if r := d.room(); r.Limit != limit || r.KeepDays != 0 {
		t.Errorf("%+v", r)
	}
}

// Old ones that are many take no others with them.
func TestManyOldAttachments(t *testing.T) {
	t.Parallel()
	d, id := many(t, 300)
	d.pass(8 * 24 * time.Hour)
	d.look(id, 210, 300)
	d.choose(1<<20, 7)
	d.left(90, "the old ones gone")
}

// Two windows choose at once: both are told what holds in the end of theirs, and one of
// the two holds, here and after a start.
func TestTwoWindowsChooseALimit(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.look(ids[0], 0, 9)
	acc := d.account()
	var wg sync.WaitGroup
	for _, x := range []struct {
		limit int64
		days  int
	}{{3000, 7}, {8000, 30}} {
		wg.Go(func() {
			for range 10 {
				if _, _, err := d.svc.ChooseAttachments(context.Background(), acc, &x.limit, &x.days); err != nil {
					t.Error(err)
				}
			}
		})
	}
	wg.Go(func() {
		for range 5 {
			d.in(ids[1], func(sp *space.Space) {
				for i := range 10 {
					if b, err := read(t, sp, fmt.Sprintf("assets/PAGE/f%02d.bin", i)); err != nil || b != content(i) {
						t.Errorf("%d: %v", i, err)
					}
				}
			})
		}
	})
	wg.Wait()
	r := d.room()
	if (r.Limit != 3000 || r.KeepDays != 7) && (r.Limit != 8000 || r.KeepDays != 30) {
		t.Errorf("%+v", r)
	}
	d.restart()
	if now := d.room(); now.Limit != r.Limit || now.KeepDays != r.KeepDays {
		t.Errorf("%+v, and after a start %+v", r, now)
	}
}

// Above the app's own limit the cache leaves the device its room.
func TestALargeLimitLeavesTheDeviceItsRoom(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.svc.SetOwnLimit(4000)
	for _, limit := range []int64{0, 1 << 20} {
		d.setFree(1 << 40)
		d.choose(limit, -1)
		d.look(ids[0], 0, 9)
		d.left(9, "room enough")
		d.setFree(1<<30 - 3000)
		d.pass(25 * time.Hour)
		d.svc.Poll()
		if b, _ := d.svc.Cached(d.account()); b > 6000 || b < 5000 {
			t.Errorf("limit %d: %d bytes with 3000 too few", limit, b)
		}
		d.setFree(100 << 20)
		d.pass(25 * time.Hour)
		d.svc.Poll()
		if b, _ := d.svc.Cached(d.account()); b > 4000 || b < 3000 {
			t.Errorf("limit %d: %d bytes on a device that is nearly full", limit, b)
		}
	}
}

// One that is larger than what was chosen is shown all the same, and goes with the next.
func TestAnAttachmentAboveTheChosenLimit(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", true)
	large := strings.Repeat("x", 9000)
	sp.PutAsset("PAGE/f00.bin", large)
	sp.PutAsset("PAGE/f01.bin", content(1))
	create(t, sp.Sp(), "Page", text)
	id := d.keep(srv, srv.Token("bo"), sp.ID)
	d.choose(5000, -1)
	d.in(id, func(sp *space.Space) {
		if b, err := read(t, sp, "assets/PAGE/f00.bin"); err != nil || b != large {
			t.Errorf("%d bytes, %v", len(b), err)
		}
	})
	d.look(id, 1, 2)
	d.left(1, "after the next")
}

// A full disk is when somebody lowers it.
func TestALimitIsLoweredOnAFullDisk(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.look(ids[0], 0, 5)
	dir := filepath.Join(d.dir, "accounts", d.account(), "cache")
	d.svc.FullDisk(func() bool { return len(files(t, dir)) > 4 })
	d.choose(4500, -1)
	d.left(4, "lowered")
	d.svc.FullDisk(func() bool { return true })
	limit := int64(4400)
	if _, r, err := d.svc.ChooseAttachments(t.Context(), d.account(), &limit, nil); err == nil || r.Limit != 4500 {
		t.Errorf("%+v %v", r, err)
	}
	d.restart()
	if r := d.room(); r.Limit != 4500 {
		t.Errorf("%+v", r)
	}
}

// One that cannot be deleted is no reason to say that nothing was chosen.
func TestALimitIsLoweredOverAFileInUse(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.look(ids[0], 0, 5)
	free := d.hold(d.oneCached())
	d.choose(0, 7)
	d.pass(8 * 24 * time.Hour)
	d.svc.Poll()
	d.left(1, "in use")
	d.choose(1000, -1)
	free()
	d.pass(2 * time.Hour)
	d.svc.Poll()
	d.left(0, "let go")
}

// A date that jumps ahead, or was lost at a start and is put right, is no time in which
// nobody opened a file.
func TestAWrongDateMakesNoAttachmentOld(t *testing.T) {
	t.Parallel()
	const far = 1000 * 24 * time.Hour
	for name, wrong := range map[string]func(d *device){
		"ahead for a moment": func(d *device) {
			d.jump(far)
			d.svc.Poll()
			d.left(5, "ahead")
			d.jump(-far)
		},
		"ahead at a start": func(d *device) {
			d.jump(far)
			d.restart()
			d.svc.Poll()
			d.left(5, "ahead")
			d.jump(-far)
			d.restart()
		},
		"behind at a start": func(d *device) {
			d.jump(-far)
			d.restart()
			d.svc.Poll()
			d.left(5, "behind")
			d.jump(far)
		},
		"to and fro": func(d *device) {
			for range 20 {
				d.jump(far)
				d.svc.Poll()
				d.jump(-far)
				d.svc.Poll()
			}
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			d := newWriting(t)
			_, ids, _ := twoApart(t, d)
			d.choose(1<<20, 30)
			d.look(ids[0], 0, 5)
			wrong(d)
			d.pass(25 * time.Hour)
			d.svc.Poll()
			d.left(5, "right again")
			d.pass(31 * 24 * time.Hour)
			d.svc.Poll()
			d.left(0, "after a month")
		})
	}
}

// withoutShared is a folder without the shared memory of its databases (-shm), which
// Windows does not let another read while they are open. It holds nothing of its own:
// SQLite makes it again from the log (-wal), which is there.
type withoutShared struct{ fs.FS }

func (w withoutShared) ReadDir(name string) ([]fs.DirEntry, error) {
	all, err := fs.ReadDir(w.FS, name)
	return slices.DeleteFunc(all, func(e fs.DirEntry) bool {
		return strings.HasSuffix(e.Name(), ".db-shm")
	}), err
}

// What was opened is known after the app was ended in the background, also when nobody
// waits for the pause, as when the system says that it goes there, and while something is
// still being done.
func TestWhatWasOpenedOutlivesTheApp(t *testing.T) {
	t.Parallel()
	for _, busy := range []bool{false, true} {
		t.Run(fmt.Sprint("something being done ", busy), func(t *testing.T) {
			t.Parallel()
			d := newWriting(t)
			_, ids, _ := twoApart(t, d)
			d.choose(1<<20, 7)
			d.look(ids[0], 0, 3)
			d.pass(6 * 24 * time.Hour)
			d.look(ids[0], 0, 3)
			ctx, cancel := context.WithCancel(t.Context())
			cancel()
			pause := func() {
				// (Something of its own may still be on its way in the other case too.)
				if err := d.svc.Pause(ctx); busy && err == nil || err != nil && !errors.Is(err, context.Canceled) {
					t.Errorf("%v", err)
				}
			}
			if busy {
				n := 0
				d.onStep(func(string) {
					if n++; n == 1 {
						pause()
					}
				})
				d.svc.SyncNow(t.Context(), ids[1])
				d.onStep(nil)
				if n == 0 {
					t.Fatal("nothing was being done")
				}
			} else {
				pause()
			}
			dir := filepath.Join(t.TempDir(), "copy")
			// (What was cut off puts its files away in its own time: one is gone, or on
			// Windows refused while it goes.)
			err := os.CopyFS(dir, withoutShared{os.DirFS(d.dir)})
			for range 20 {
				if !errors.Is(err, fs.ErrNotExist) && !errors.Is(err, fs.ErrPermission) {
					break
				}
				time.Sleep(20 * time.Millisecond)
				if err = os.RemoveAll(dir); err == nil {
					err = os.CopyFS(dir, withoutShared{os.DirFS(d.dir)})
				}
			}
			if err != nil {
				t.Fatal(err)
			}
			now := d.now().Add(2 * 24 * time.Hour)
			next := openDevice(t, dir, func(n *device) { n.phone, n.writes, n.clock = d.phone, true, now })
			next.svc.Poll()
			next.left(3, "after a start")
		})
	}
}

// A write that fails loses nothing: the next one has it.
func TestWhatWasOpenedIsWrittenLater(t *testing.T) {
	t.Parallel()
	d := newWriting(t)
	_, ids, _ := twoApart(t, d)
	d.look(ids[0], 0, 1)
	full := true
	d.svc.FullDisk(func() bool { return full })
	d.pass(time.Hour)
	d.look(ids[0], 0, 1)
	for range 2 {
		if err := d.svc.Pause(t.Context()); err != nil {
			t.Fatal(err)
		}
		full = false
	}
	var used int64
	if err := d.state.Q().QueryRow(t.Context(), `SELECT used FROM copy_assets`).Scan(&used); err != nil || used != d.now().UnixMilli() {
		t.Errorf("used at %d, now %d: %v", used, d.now().UnixMilli(), err)
	}
}

// Files that wait to be sent take room from the downloads, but not all of it: a page
// that is looked at again has its pictures still.
func TestFilesThatWaitLeaveRoomForDownloads(t *testing.T) {
	t.Parallel()
	a := newAdder(t, true, 6000)
	a.srv.Always(copiestest.Apply, copiestest.Fault{Drop: "before"})
	a.add(t, a.page)
	sp := a.srv.AddSpace("SPACE00002", "Other", "bo", true)
	for i := range 10 {
		sp.PutAsset(fmt.Sprintf("PAGE/f%02d.bin", i), content(i))
	}
	create(t, sp.Sp(), "Page", text)
	id := a.d.keep(a.srv, a.tok, sp.ID)
	a.d.choose(5000, -1)
	a.d.look(id, 0, 4)
	if n := a.d.here(a.srv, id, 4); n != 4 {
		t.Errorf("%d of 4 are here", n)
	}
	a.d.look(id, 4, 10)
	if b, _ := a.d.svc.Cached(a.d.account()); b > 4000 {
		t.Errorf("%d bytes are kept", b)
	}
	a.shown(t)
}
