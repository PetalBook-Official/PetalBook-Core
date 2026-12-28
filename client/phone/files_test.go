package phone

import (
	"bytes"
	"encoding/base64"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/client/localapi"
)

// part is a part of data as the web app sends it.
func part(data []byte, at, size int) obj {
	return obj{"at": at, "size": size, "data": base64.StdEncoding.EncodeToString(data[at:min(at+MaxPart, len(data))])}
}

// add adds a file to a page as the web app does, and says where it is.
func (w *writer) add(t *testing.T, page, name string, data []byte) string {
	t.Helper()
	for at := 0; at < len(data); at += MaxPart {
		if got := w.ok(t, "PUT", w.at+"/uploads/one-1", part(data, at, len(data))); got["have"] != float64(min(at+MaxPart, len(data))) {
			t.Fatalf("%v", got)
		}
	}
	got := w.ok(t, "POST", w.at+"/pages/"+page+"/assets?name="+name, obj{"upload": "one-1", "size": len(data)})
	if got["size"] != float64(len(data)) || !strings.HasPrefix(got["path"].(string), "/assets/") {
		t.Fatalf("%v", got)
	}
	return got["path"].(string)
}

// parts are the files of uploads that are not whole.
func (w *writer) parts(t *testing.T) (n int) {
	t.Helper()
	list, _ := os.ReadDir(w.e.uploads())
	for _, f := range list {
		if !strings.HasSuffix(f.Name(), addedExt) {
			n++
		}
	}
	return n
}

var film = bytes.Repeat([]byte("\x00film\xff."), 700_000) // 4.9 MB: three parts

// A file is added to a page, old or new, without a network, is read from the
// device, also in part and after a start, and is at the server once there is one.
func TestAFileIsAddedWithoutANetwork(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	w.sent.off.Store(true)
	made := w.ok(t, "POST", w.at+"/pages", obj{"folder": "", "meta": obj{"title": "New"}, "body": "new\n"})["id"].(string)
	was := map[string][]byte{}
	for _, id := range []string{w.page1(), made} {
		for name, data := range map[string][]byte{"a%20film.mp4": film, "dot.png": []byte("\x89PNG small")} {
			at := w.add(t, id, name, data)
			was[at] = data
			if again := w.add(t, id, name, data); again != at {
				t.Errorf("the same file is at %s and %s", at, again)
			}
			w.ok(t, "PUT", w.at+"/pages/"+id, w.with(t, id, "![]("+at+")\n"))
		}
	}
	if n := w.parts(t); n != 0 {
		t.Errorf("%d uploads left", n)
	}
	reads := func() {
		t.Helper()
		for at, data := range was {
			r, err := w.e.Handle(t.Context(), Request{Method: "GET", Path: "/device" + w.at + "/files" + at, Header: map[string]string{"Range": "bytes=2-5"}})
			if err != nil {
				t.Fatal(err)
			}
			var got bytes.Buffer
			got.ReadFrom(r.Body)
			r.Body.Close()
			if r.Status != http.StatusPartialContent || !bytes.Equal(got.Bytes(), data[2:6]) {
				t.Errorf("%s: %d %q", at, r.Status, got.Bytes())
			}
		}
	}
	reads()
	w.restart(t)
	reads()
	if got := w.items(t); len(got) != 6 {
		t.Errorf("not sent: %v", got)
	}
	w.sent.off.Store(false)
	w.sync(t)
	if s := w.settle(t); !s.Settled {
		t.Errorf("%+v", s)
	}
	w.bo.Tip()
	for at, data := range was {
		if got, err := os.ReadFile(filepath.Join(w.bo.Root, filepath.FromSlash(at))); err != nil || !bytes.Equal(got, data) {
			t.Errorf("the server has %d bytes of %s, %v", len(got), at, err)
		}
	}
	w.sent.off.Store(true)
	reads()
}

// A part that comes twice, as after a lost answer, is one part; one that does not
// follow is refused, and so is a file that is not whole. An upload that stops is
// let go.
func TestThePartsOfAFile(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	up, add := w.at+"/uploads/x", w.at+"/pages/"+w.page1()+"/assets?name=film.mp4"
	w.refused(t, "PUT", up, part(film, MaxPart, len(film)), 409, "conflict")
	for range 2 {
		w.ok(t, "PUT", up, part(film, 0, len(film)))
	}
	w.refused(t, "PUT", up, part(film, 2*MaxPart, len(film)), 409, "conflict")
	w.refused(t, "PUT", up, obj{"at": 0, "size": len(film), "data": "b3RoZXI="}, 409, "conflict")
	w.ok(t, "PUT", up, part(film, MaxPart, len(film)))
	w.ok(t, "PUT", up, part(film, 0, len(film)))
	w.refused(t, "POST", add, obj{"upload": "x", "size": len(film)}, 409, "conflict")
	if n := w.parts(t); n != 0 {
		t.Errorf("%d uploads left", n)
	}
	for _, bad := range []obj{{"at": -1, "size": 9, "data": "YWI="}, {"at": 0, "size": 1, "data": "YWI="}, {"at": 0, "size": 1, "data": ""}} {
		w.refused(t, "PUT", up, bad, 400, "invalid")
	}
	w.refused(t, "PUT", w.at+"/uploads/A.b", part(film, 0, len(film)), 400, "invalid")
	w.refused(t, "POST", add, obj{"upload": "../x", "size": 1}, 400, "invalid")
	w.refused(t, "PUT", "/api/spaces/OTHER/uploads/x", part(film, 0, len(film)), 404, "not_found")

	w.ok(t, "PUT", up, part(film, 0, len(film)))
	old := time.Now().Add(-2 * uploadAge)
	if err := os.Chtimes(filepath.Join(w.e.uploads(), w.bo.ID+"-x"), old, old); err != nil {
		t.Fatal(err)
	}
	w.ok(t, "PUT", w.at+"/uploads/y", part(film, 0, len(film)))
	if n := w.parts(t); n != 1 {
		t.Errorf("%d uploads left", n)
	}
	w.restart(t)
	if n := w.parts(t); n != 0 {
		t.Errorf("%d uploads left after a start", n)
	}
}

// What the device or the server cannot have is refused before a byte is kept.
func TestAFileIsRefusedHere(t *testing.T) {
	t.Parallel()
	free := int64(1 << 40)
	w := &writer{world: newWorld(t)}
	w.writes, w.freeDisk = true, func() (int64, error) { return free, nil }
	w.start(t)
	w.keep(t, w.e, w.bo.ID)
	up, add := w.at+"/uploads/x", w.at+"/pages/"+w.page1()+"/assets?name=film.mp4"
	var out localapi.ErrorBody
	if code := w.do(t, "PUT", up, part(film, 0, int(w.bo.MaxFile)+1), &out); code != 413 || out.Error != "file_too_large" || out.Limit == nil || *out.Limit != w.bo.MaxFile {
		t.Errorf("%d %+v", code, out)
	}
	free = 70 << 20
	w.refused(t, "PUT", up, part(film, 0, len(film)), 507, localapi.CodeDeviceFull)
	free = 1 << 40
	w.ok(t, "PUT", up, part(film, 0, len(film)))
	free = 60 << 20
	w.refused(t, "POST", add, obj{"upload": "x", "size": len(film)}, 507, localapi.CodeDeviceFull)
	free = 1 << 40
	if n := w.parts(t); n != 0 {
		t.Errorf("%d uploads left", n)
	}
	if err := os.MkdirAll(filepath.Join(w.root(t), "assets", "z"), 0o755); err != nil {
		t.Fatal(err)
	}
	f, err := os.Create(filepath.Join(w.root(t), "assets", "z", "waits.mp4"))
	if err == nil {
		err = f.Truncate(DefaultCacheLimit - 1000)
		f.Close()
	}
	if err != nil {
		t.Skip(fmt.Sprint("no file with a hole: ", err))
	}
	if code := w.do(t, "PUT", up, part(film, 0, len(film)), &out); code != 507 || out.Error != localapi.CodeDeviceFilesFull {
		t.Errorf("%d %+v", code, out)
	}
}

// The answer to the last request is lost, and there is no room for the file a second
// time: it is there, and that is the answer again, also after a start.
func TestAnAddedFileIsAskedForAgain(t *testing.T) {
	t.Parallel()
	w := &writer{world: newWorld(t)}
	w.writes, w.cacheLimit = true, int64(len(film))+1000
	w.start(t)
	w.keep(t, w.e, w.bo.ID)
	w.sent.off.Store(true)
	at := w.add(t, w.page1(), "film.mp4", film)
	again := func() {
		t.Helper()
		got := w.ok(t, "POST", w.at+"/pages/"+w.page1()+"/assets?name=film.mp4", obj{"upload": "one-1", "size": len(film)})
		if got["path"] != at || got["size"] != float64(len(film)) {
			t.Errorf("%v", got)
		}
	}
	again()
	w.restart(t)
	again()
	w.refused(t, "PUT", w.at+"/uploads/two", part(film, 0, len(film)), 507, localapi.CodeDeviceFilesFull)
	if got := w.items(t); len(got) != 1 {
		t.Errorf("not sent: %v", got)
	}
}

// A file the server refuses keeps the space with the device while something shows it,
// here or in a window, and not after that.
func TestARefusedFileLetsTheSpaceGo(t *testing.T) {
	t.Parallel()
	for _, how := range []string{"taken out", "page deleted"} {
		t.Run(how, func(t *testing.T) {
			t.Parallel()
			w := newWriter(t)
			at := w.add(t, w.page1(), "film.mp4", film)
			was := w.page(t, w.page1())["body"]
			w.ok(t, "PUT", w.at+"/pages/"+w.page1(), w.with(t, w.page1(), "![]("+at+")\n"))
			w.world.srv.RefuseApply(func(files []copiestest.Sent) *copiestest.Fault {
				for _, f := range files {
					if "/"+f.Path == at {
						return &copiestest.Fault{Status: 400, Code: "invalid", Path: f.Path}
					}
				}
				return nil
			})
			for range 2 {
				if s := w.settle(t); s.Settled || s.Reason != ReasonHeld || s.Unsent != 2 {
					t.Fatalf("%+v", s)
				}
			}
			if how == "taken out" {
				now := w.page(t, w.page1())
				w.ok(t, "PUT", w.at+"/pages/"+w.page1(), obj{"baseRev": now["rev"], "meta": now["meta"], "body": was})
			} else {
				w.ok(t, "DELETE", w.at+"/pages/"+w.page1(), nil)
			}
			var s Settled
			if w.do(t, "POST", "/api/copies/"+w.bo.ID+"/settle", obj{"shown": []string{at}}, &s); s.Settled || s.Reason != ReasonHeld || s.Unsent != 1 {
				t.Errorf("a window shows it: %+v", s)
			}
			if s := w.settle(t); !s.Settled {
				t.Errorf("%+v", s)
			}
		})
	}
}

// A type the space does not take is refused with the first part, also without a
// connection, and again when the file is added; what is allowed goes.
func TestATypeIsRefusedWithTheFirstPart(t *testing.T) {
	t.Parallel()
	w := &writer{world: newWorld(t)}
	w.writes = true
	w.bo.SetTypes("@shown")
	w.start(t)
	w.keep(t, w.e, w.bo.ID)
	w.sent.off.Store(true)
	named := part([]byte("abc"), 0, 3)
	named["name"] = "report.docx"
	var out localapi.ErrorBody
	if code := w.do(t, "PUT", w.at+"/uploads/x", named, &out); code != 415 || out.Error != "file_type_not_allowed" || out.Type == nil || *out.Type != "docx" || out.Name != "report.docx" || len(out.Allowed) != 18 {
		t.Fatalf("%d %+v", code, out)
	}
	if n := w.parts(t); n != 0 {
		t.Errorf("%d uploads kept", n)
	}
	// Also without the name, when the file is added.
	w.ok(t, "PUT", w.at+"/uploads/y", part([]byte("abc"), 0, 3))
	w.refused(t, "POST", w.at+"/pages/"+w.page1()+"/assets?name=report.docx", obj{"upload": "y", "size": 3}, 415, "file_type_not_allowed")
	named["name"] = "a.png"
	w.ok(t, "PUT", w.at+"/uploads/z", named)
	w.ok(t, "POST", w.at+"/pages/"+w.page1()+"/assets?name=a.png", obj{"upload": "z", "size": 3})
}
