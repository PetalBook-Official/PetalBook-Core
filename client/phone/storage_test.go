package phone

import (
	"errors"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/client/localapi"
)

// room asks as a page does, until nothing is being measured.
func room(t *testing.T, ask func(out any) int) localapi.Storage {
	t.Helper()
	for end := time.Now().Add(time.Minute); ; time.Sleep(5 * time.Millisecond) {
		var s localapi.Storage
		if code := ask(&s); code != 200 {
			t.Fatalf("%d", code)
		}
		if !s.Measuring {
			return s
		}
		if time.Now().After(end) {
			t.Fatal("it is measured for ever")
		}
	}
}

func (w *writer) room(t *testing.T) localapi.Storage {
	t.Helper()
	return room(t, func(out any) int { return w.do(t, "GET", "/api/storage", nil, out) })
}

func (o *own) room(t *testing.T) localapi.Storage {
	t.Helper()
	return room(t, func(out any) int { return o.do(t, "GET", "/api/storage", nil, out) })
}

func TestTheRoomOfAnAccount(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	if code, _ := get(t, w.e, w.at+"/files/"+picture); code != 200 {
		t.Fatalf("%d", code)
	}
	w.offline()
	s := w.room(t)
	if s.Device == nil || s.Device.Total <= 0 {
		t.Errorf("%+v", s.Device)
	}
	if len(s.Spaces) != 1 {
		t.Fatalf("%+v", s)
	}
	sp := s.Spaces[0]
	if sp.Space != w.bo.ID || *sp.Bytes < 10_000 || *sp.Attachments != 4096 || *sp.OnlyHere != 0 || sp.Versions != nil || sp.Folder ||
		s.Base == 0 || s.Measured == 0 || *s.Attachments != (localapi.StorageAttachments{Bytes: 4096, Removable: 4096, Limit: DefaultCacheLimit}) {
		t.Errorf("%+v %+v", s, sp)
	}
	var f Freed
	if code := w.do(t, "DELETE", "/api/storage/attachments", nil, &f); code != 200 || f != (Freed{4096, 0}) {
		t.Errorf("%d %+v", code, f)
	}
	if s := w.room(t); s.Attachments.Bytes != 0 || *s.Spaces[0].Attachments != 0 {
		t.Errorf("%+v", s)
	}
	// The numbers are there at once after a start.
	w.restart(t)
	var at localapi.Storage
	if w.do(t, "GET", "/api/storage", nil, &at); len(at.Spaces) != 1 || at.Spaces[0].Bytes == nil || at.Measured == 0 {
		t.Errorf("%+v", at)
	}
}

// How many are kept is chosen for the account, and is known after a start.
func TestTheLimitOfTheAttachments(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	if code, _ := get(t, w.e, w.at+"/files/"+picture); code != 200 {
		t.Fatalf("%d", code)
	}
	w.offline()
	for body, want := range map[string]int{`{"limit":-1}`: 400, `{"limit":104857599}`: 400, `{"limit":1.5}`: 400, `{"keepDays":3651}`: 400, `{"limit":0,"keepDays":-1}`: 400, `[]`: 400, `{"limit":1e30}`: 400} {
		var e struct{ Error string }
		if code := w.do(t, "PUT", "/api/storage/attachments", body, &e, "Content-Type", "application/json"); code != want || e.Error != "invalid" {
			t.Errorf("%s: %d %+v", body, code, e)
		}
	}
	var got Limited
	for _, x := range []struct {
		body obj
		want Limited
	}{
		{obj{"keepDays": 30}, Limited{DefaultCacheLimit, 30, Freed{0, 4096}}},
		{obj{"limit": 0}, Limited{0, 30, Freed{0, 4096}}},
		{obj{"limit": 1 << 30, "keepDays": 0}, Limited{1 << 30, 0, Freed{0, 4096}}},
		{obj{}, Limited{1 << 30, 0, Freed{0, 4096}}},
	} {
		if code := w.do(t, "PUT", "/api/storage/attachments", x.body, &got); code != 200 || got != x.want {
			t.Errorf("%v: %d %+v", x.body, code, got)
		}
	}
	w.restart(t)
	if s := w.room(t); s.Attachments.Limit != 1<<30 || s.Attachments.KeepDays != 0 {
		t.Errorf("%+v", s.Attachments)
	}
	if err := w.e.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	var e struct{ Error string }
	if code := w.do(t, "PUT", "/api/storage/attachments", obj{"limit": 0}, &e); code != http.StatusServiceUnavailable || e.Error != ReasonPaused {
		t.Errorf("%d %+v", code, e)
	}
}

// The app goes to the background and may be ended there: when an attachment was opened is
// on the disk as soon as the engine was told.
func TestWhatWasOpenedIsKnownInTheBackground(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	open := func() (used int64) {
		if code, _ := get(t, w.e, w.at+"/files/"+picture); code != 200 {
			t.Fatalf("%d", code)
		}
		time.Sleep(5 * time.Millisecond)
		if err := w.e.state.Q().QueryRow(t.Context(), `SELECT used FROM copy_assets`).Scan(&used); err != nil {
			t.Fatal(err)
		}
		return used
	}
	open()
	was := open()
	w.e.Event(InBackground)
	var used int64
	if err := w.e.state.Q().QueryRow(t.Context(), `SELECT used FROM copy_assets`).Scan(&used); err != nil || used <= was {
		t.Errorf("used at %d, and %d before: %v", used, was, err)
	}
}

// The disk is what the app says of it, as far as it does, and is not made up.
func TestTheDiskOfTheDevice(t *testing.T) {
	t.Parallel()
	free, err := int64(1000), error(nil)
	dir, says := t.TempDir(), func() (int64, error) { return free, err }
	if d := localapi.DeviceOf(dir, says); d == nil || d.Free != 1000 || d.Total <= 1000 {
		t.Errorf("%+v", d)
	}
	if free = 1 << 62; localapi.DeviceOf(dir, says).Free != localapi.DeviceOf(dir, nil).Total {
		t.Error("more is free than there is")
	}
	err = errors.New("not now")
	if d := localapi.DeviceOf(dir, says); d != nil {
		t.Errorf("%+v", d)
	}
	if d := localapi.DeviceOf(filepath.Join(dir, "none"), nil); d != nil {
		t.Errorf("%+v", d)
	}
}

// What cannot be deleted is said, and is still counted.
func TestAnAttachmentCannotBeDeleted(t *testing.T) {
	t.Parallel()
	if runtime.GOOS == "windows" || os.Getuid() == 0 {
		t.Skip("no folder is closed to this process")
	}
	w := newWriter(t)
	if code, _ := get(t, w.e, w.at+"/files/"+picture); code != 200 {
		t.Fatalf("%d", code)
	}
	var in string
	filepath.WalkDir(w.dir, func(p string, d fs.DirEntry, err error) error {
		if err == nil && d.IsDir() && filepath.Base(filepath.Dir(p)) == "cache" {
			in = p
		}
		return nil
	})
	if err := os.Chmod(in, 0o500); err != nil {
		t.Fatal(err)
	}
	defer os.Chmod(in, 0o700)
	var e struct{ Error string }
	if code := w.do(t, "DELETE", "/api/storage/attachments", nil, &e); code != 500 || e.Error != "internal" {
		t.Errorf("%d %+v", code, e)
	}
	if s := w.room(t); s.Attachments.Bytes != 4096 {
		t.Errorf("%+v", s.Attachments)
	}
}

// A file that waits to be sent is only here: it is counted so, and nothing of this
// route removes it, nor what was fetched for its space.
func TestWhatIsOnlyHereIsCountedAndStays(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	if code, _ := get(t, w.e, w.at+"/files/"+picture); code != 200 {
		t.Fatalf("%d", code)
	}
	w.offline()
	added := w.add(t, w.page1(), "film.bin", []byte(strings.Repeat("x", 100_000)))
	until(t, w.e, "counted", func(s State) bool { return s.Spaces[0].Unsent > 0 })
	before := w.disk(t)
	s := w.room(t)
	if n := *s.Spaces[0].OnlyHere; n < 100_000 || s.Attachments.Removable != 0 || s.Attachments.Bytes != 4096 {
		t.Errorf("%d %+v", n, s.Attachments)
	}
	for range 2 {
		var f Freed
		if code := w.do(t, "DELETE", "/api/storage/attachments", nil, &f); code != 200 || f != (Freed{0, 4096}) {
			t.Errorf("%d %+v", code, f)
		}
		for name, text := range before {
			if now := w.disk(t); now[name] != text {
				t.Errorf("%s is another", name)
			}
		}
		for _, rel := range []string{picture, strings.TrimPrefix(added, "/")} {
			if code, _ := get(t, w.e, w.at+"/files/"+rel); code != 200 {
				t.Errorf("%s: %d", rel, code)
			}
		}
		w.restart(t)
	}
}

func TestTheRoomWhilePausedAndAfterARemoval(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	was := w.room(t)
	w.e.Event(InBackground)
	if err := w.e.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	var s localapi.Storage
	if code := w.do(t, "GET", "/api/storage", nil, &s); code != 200 || *s.Spaces[0].Bytes != *was.Spaces[0].Bytes {
		t.Errorf("%d %+v", code, s)
	}
	var e localapi.ErrorBody
	if code := w.do(t, "DELETE", "/api/storage/attachments", nil, &e); code != http.StatusServiceUnavailable || e.Error != ReasonPaused {
		t.Errorf("%d %+v", code, e)
	}
	w.e.Event(InFront)
	if err := w.e.Drop(t.Context(), w.bo.ID, false); err != nil {
		t.Fatal(err)
	}
	if s := w.room(t); len(s.Spaces) != 0 {
		t.Errorf("%+v", s)
	}
	w.keep(t, w.e, w.bo.ID)
	if s := w.room(t); len(s.Spaces) != 1 || s.Spaces[0].Bytes == nil {
		t.Errorf("kept again: %+v", s)
	}
}

// A sign-out waits for no walk, and leaves nothing.
func TestSignOutWhileItIsMeasured(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	var s localapi.Storage
	w.do(t, "GET", "/api/storage", nil, &s)
	if err := w.e.SignOut(t.Context(), copies.DiscardThem, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(w.e.root); !os.IsNotExist(err) {
		t.Errorf("%v", err)
	}
}

// While the first copy of a space is made nothing is walked.
func TestAFirstCopyIsNotDisturbed(t *testing.T) {
	t.Parallel()
	w := &writer{world: newWorld(t)}
	w.writes = true
	w.start(t)
	hold := make(chan struct{})
	w.srv.Always(copiestest.Changes, copiestest.Fault{Before: func() { <-hold }})
	if _, err := w.e.Keep(t.Context(), w.bo.ID); err != nil {
		t.Fatal(err)
	}
	for end := time.Now().Add(time.Minute); !w.e.copies.Making(); time.Sleep(time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("it does not begin")
		}
	}
	var s localapi.Storage
	w.do(t, "GET", "/api/storage", nil, &s)
	time.Sleep(20 * time.Millisecond)
	if w.do(t, "GET", "/api/storage", nil, &s); !s.Measuring || len(s.Spaces) != 1 || s.Spaces[0].Bytes != nil || s.Measured != 0 {
		t.Errorf("%+v", s)
	}
	close(hold)
	until(t, w.e, "a whole copy", done)
}

func TestTheRoomOfTheLocalPages(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	id := o.list(t)[0]["id"].(string)
	s := o.room(t)
	if len(s.Spaces) != 1 || s.Attachments != nil || s.Base == 0 {
		t.Fatalf("%+v", s)
	}
	sp := s.Spaces[0]
	if sp.Space != id || *sp.Bytes == 0 || *sp.Attachments != 0 || *sp.Versions == 0 || sp.OnlyHere != nil || sp.Folder {
		t.Errorf("%+v", sp)
	}
	o.refused(t, "DELETE", "/api/storage/attachments", nil, 404, "not_found")
	o.refused(t, "PUT", "/api/storage/attachments", obj{"limit": 0}, 404, "not_found")
	if s.Device == nil || s.Device.Total <= 0 || s.Device.Free > s.Device.Total {
		t.Errorf("%+v", s.Device)
	}
	if err := o.l.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	o.l.Resume()
	other := o.ok(t, "POST", "/api/spaces", obj{"name": "Other"})["id"].(string)
	o.ok(t, "DELETE", "/api/spaces/"+other, nil)
	if s := o.room(t); len(s.Spaces) != 1 {
		t.Errorf("%+v", s)
	}
	o.restart(t)
	if s := o.room(t); len(s.Spaces) != 1 || *s.Spaces[0].Bytes == 0 {
		t.Errorf("%+v", s)
	}
}
