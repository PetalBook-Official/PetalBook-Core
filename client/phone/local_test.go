package phone

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"io/fs"
	"log/slog"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localapi"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/todos"
	"petalbook.app/core/client/todos/todostest"
	"petalbook.app/core/internal/convert"
)

// own is a device with pages of its own.
type own struct {
	l    *Local
	dir  string
	free func() (int64, error)
	now  func() time.Time
}

func (o *own) open() (err error) {
	o.l, err = OpenLocal(context.Background(), LocalOptions{Dir: o.dir, Lang: "zh-CN", FreeDisk: o.free, now: o.now, Logger: slog.New(slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: slog.LevelError}))})
	return err
}

func (o *own) start(t *testing.T) {
	t.Helper()
	if err := o.open(); err != nil {
		t.Fatal(err)
	}
	l := o.l
	t.Cleanup(func() { l.Close(context.Background()) })
}

func newOwn(t *testing.T) *own {
	t.Helper()
	o := &own{dir: filepath.Join(t.TempDir(), "Pages")}
	o.start(t)
	return o
}

func (o *own) close(t *testing.T) {
	t.Helper()
	if err := o.l.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
}

func (o *own) restart(t *testing.T) {
	t.Helper()
	o.close(t)
	o.start(t)
}

func (o *own) do(t *testing.T, method, path string, body, out any, header ...string) int {
	t.Helper()
	return ask(t, o.l.Handle, method, path, body, out, header...)
}

func (o *own) ok(t *testing.T, method, path string, body any) obj {
	t.Helper()
	out := obj{}
	var to any = &out
	if method == "DELETE" {
		to = nil
	}
	if code := o.do(t, method, path, body, to); code < 200 || code > 299 {
		t.Fatalf("%s %s: %d %v", method, path, code, out)
	}
	return out
}

func (o *own) refused(t *testing.T, method, path string, body any, status int, code string, header ...string) {
	t.Helper()
	var out localapi.ErrorBody
	if got := o.do(t, method, path, body, &out, header...); got != status || out.Error != code || out.Message == "" {
		t.Errorf("%s %s: %d %+v, not %d %s", method, path, got, out, status, code)
	}
}

// bytes is a GET of what is no JSON.
func (o *own) bytes(t *testing.T, path string) []byte {
	t.Helper()
	r, err := o.l.Handle(t.Context(), Request{Method: "GET", Path: "/device" + path})
	if err != nil {
		t.Fatal(err)
	}
	defer r.Body.Close()
	var b bytes.Buffer
	if _, err := b.ReadFrom(r.Body); err != nil || r.Status != 200 {
		t.Fatalf("%s: %d %v %s", path, r.Status, err, b.Bytes())
	}
	return b.Bytes()
}

// spaces are the names of the spaces, by id.
func (o *own) spaces(t *testing.T) map[string]string {
	t.Helper()
	out := map[string]string{}
	for _, s := range o.list(t) {
		out[s["id"].(string)] = s["name"].(string)
	}
	return out
}

func (o *own) list(t *testing.T) (out []obj) {
	t.Helper()
	for _, s := range o.ok(t, "GET", "/api/spaces", nil)["spaces"].([]any) {
		out = append(out, s.(obj))
	}
	return out
}

// first is the address of the only space.
func (o *own) first(t *testing.T) string {
	t.Helper()
	all := o.spaces(t)
	if len(all) != 1 {
		t.Fatalf("%v", all)
	}
	for id := range all {
		return "/api/spaces/" + id
	}
	return ""
}

func (o *own) make(t *testing.T, at, title, body string) string {
	t.Helper()
	return o.ok(t, "POST", at+"/pages", obj{"folder": "", "meta": obj{"title": title}, "body": body})["id"].(string)
}

// todo makes a to-do of the page of a space with a title.
func (o *own) todo(t *testing.T, at, title string) string {
	t.Helper()
	for _, it := range o.ok(t, "GET", at+"/pages?limit=200", nil)["items"].([]any) {
		if p := it.(obj); p["title"] == title {
			return o.ok(t, "PUT", at+"/pages/"+p["id"].(string)+"/todo", obj{})["id"].(string)
		}
	}
	t.Fatalf("no page %s", title)
	return ""
}

// todos are the open to-dos, by what they say.
func (o *own) todos(t *testing.T) (out []string) {
	t.Helper()
	next := ""
	for {
		l := o.ok(t, "GET", "/api/todos?limit=100&cursor="+next, nil)
		for _, it := range l["items"].([]any) {
			v := it.(obj)
			name := v["title"].(string)
			if s, ok := v["pageTitle"].(string); ok && name == "" {
				name = s
			}
			out = append(out, v["access"].(string)+" "+name)
		}
		var more bool
		if next, more = l["next"].(string); !more {
			slices.Sort(out)
			return out
		}
	}
}

// send sends a file in parts.
func (o *own) send(t *testing.T, at, upload string, data []byte) obj {
	t.Helper()
	for i := 0; i < len(data); i += MaxPart {
		o.ok(t, "PUT", at+"/uploads/"+upload, part(data, i, len(data)))
	}
	return obj{"upload": upload, "size": len(data)}
}

// texts are the bodies of the pages of a space, by title.
func (o *own) texts(t *testing.T, at string) map[string]string {
	t.Helper()
	out := map[string]string{}
	for _, it := range o.ok(t, "GET", at+"/pages?limit=200", nil)["items"].([]any) {
		p := o.ok(t, "GET", at+"/pages/"+it.(obj)["id"].(string), nil)
		out[p["meta"].(obj)["title"].(string)] = p["body"].(string)
	}
	return out
}

// under is every file at or below a folder with its text, without those skip says.
func under(t *testing.T, dir string, skip func(rel string) bool) map[string]string {
	t.Helper()
	out := map[string]string{}
	if err := filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(dir, p)
		if skip != nil && skip(filepath.ToSlash(rel)) {
			if d.IsDir() {
				return fs.SkipDir
			}
			return nil
		}
		if d.IsDir() {
			out[rel+"/"] = ""
			return nil
		}
		b, err := os.ReadFile(p)
		out[rel] = string(b)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return out
}

func zipOf(t *testing.T, files map[string]string) []byte {
	t.Helper()
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for _, name := range slices.Sorted(maps.Keys(files)) {
		f, err := z.Create(name)
		if err == nil {
			_, err = f.Write([]byte(files[name]))
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func picturePNG(t *testing.T) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 64, 64))); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

// useAll asks the routes that the web app has for the local pages.
func useAll(t *testing.T, o *own) {
	s := o.ok(t, "GET", "/api/session", nil)
	if s["mode"] != "single" || s["user"].(obj)["id"] != "local" || fmt.Sprint(s["local"]) != "map[multiSpace:true todos:true]" {
		t.Errorf("the session: %v", s)
	}
	if m := o.ok(t, "GET", "/api/meta", nil); m["maxUpload"] != 10485760.0 || m["maxImport"] != 104857600.0 {
		t.Errorf("meta: %v", m)
	}
	list := o.list(t)
	if len(list) != 1 || list[0]["name"] != "我的笔记" || list[0]["inbox"] != "收件箱" || list[0]["managed"] != true || list[0]["path"] != nil || list[0]["personal"] != true {
		t.Fatalf("the first space: %v", list)
	}
	at := o.first(t)

	// Pages, drafts, folders, quick notes.
	note := o.ok(t, "POST", at+"/pages", obj{"folder": "收件箱", "meta": obj{"title": "Quick"}, "body": "a thought\n"})
	one := o.make(t, at, "One", "a heliotrope grows #plants\n")
	p := o.ok(t, "GET", at+"/pages/"+one, nil)
	d := o.ok(t, "PUT", at+"/pages/"+one+"/draft", obj{"prev": "", "baseRev": p["rev"], "meta": p["meta"], "body": "a marigold grows\n"})
	o.ok(t, "POST", at+"/pages/"+one+"/commit", obj{"version": d["version"]})
	p = o.ok(t, "GET", at+"/pages/"+one, nil)
	o.ok(t, "PUT", at+"/pages/"+one, obj{"baseRev": p["rev"], "meta": p["meta"], "body": "a marigold and a rose\n"})
	o.ok(t, "POST", at+"/folders", obj{"path": "Garden"})
	o.ok(t, "POST", at+"/pages/"+one+"/move", obj{"folder": "Garden"})
	for _, path := range []string{"/pages", "/pages/groups?key=type&folder=", "/views?folder=", "/tree", "/tags", "/types", "/appearance", "/sources", "/templates", "/checks", "/daily", "/daily/settings", "/favorites", "/pages/" + one + "/links",
		"/pages/" + one + "/backlinks", "/pages/" + one + "/headings", "/attachments/auto-cleanup", "/export/plan?folder=&format=md"} {
		var out any
		if code := o.do(t, "GET", at+path, nil, &out); code != 200 {
			t.Errorf("%s: %d %v", path, code, out)
		}
	}
	if got := o.ok(t, "GET", "/api/search?q=marigold", nil); !strings.Contains(fmt.Sprint(got), one) {
		t.Errorf("the search: %v", got)
	}
	o.ok(t, "POST", at+"/favorites", obj{"kind": "page", "target": one})
	o.ok(t, "PATCH", "/api/prefs", obj{"set": obj{"pb.onboarding.done": true}})
	for _, path := range []string{"/api/notifications", "/api/notifications/unread", "/api/prefs", "/api/ping"} {
		o.do(t, "GET", path, nil, nil)
	}

	// Files come in parts, and only so.
	big := bytes.Repeat([]byte("film "), 900_000)
	got := o.ok(t, "POST", at+"/pages/"+one+"/assets?name=film.mp4", o.send(t, at, "film", big))
	if !bytes.Equal(o.bytes(t, at+"/files"+got["path"].(string)), big) {
		t.Error("the file is another one")
	}
	page := "---\ntitle: Rose\n---\n![](assets/rose.png)\n"
	in := zipOf(t, map[string]string{"Deep/Rose.md": page, "Deep/assets/rose.png": string(picturePNG(t))})
	rep := o.ok(t, "POST", at+"/import?folder=Taken&name=x.zip", o.send(t, at, "zip", in))
	if rep["pages"] != 1.0 || rep["files"] != 1.0 {
		t.Errorf("the import: %v", rep)
	}
	icon := o.ok(t, "PUT", at+"/icon", o.send(t, at, "icon", picturePNG(t)))["icon"].(obj)["url"].(string)
	if b := o.bytes(t, icon); !bytes.HasPrefix(b, []byte("\x89PNG")) {
		t.Errorf("the icon: %q", b[:min(9, len(b))])
	}
	o.ok(t, "PUT", at+"/icon", obj{"emoji": "🌷"})
	for _, r := range [][2]string{{"POST", "/pages/" + one + "/assets?name=a.png"}, {"POST", "/import?folder=&name=a.md"}, {"PUT", "/icon"}} {
		o.refused(t, r[0], at+r[1], strings.Repeat("raw", 1000), 415, "invalid", "content-type", "image/png")
	}

	// Out again.
	z, err := zip.NewReader(bytes.NewReader(o.bytes(t, at+"/export?folder=&format=md&top=0")), int64(len(o.bytes(t, at+"/export?folder=&format=md&top=0"))))
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, f := range z.File {
		names = append(names, f.Name)
	}
	for _, want := range []string{"Garden/One.md", "收件箱/Quick.md", "Taken/Deep/Rose.md"} {
		if !slices.Contains(names, want) {
			t.Errorf("%s is not in the export: %q", want, names)
		}
	}
	o.ok(t, "DELETE", at+"/pages/"+note["id"].(string), nil)

	// Spaces.
	two := o.ok(t, "POST", "/api/spaces", obj{"name": "Two"})
	if two["path"] != nil || two["managed"] != true || two["inbox"] != "收件箱" {
		t.Errorf("a new space: %v", two)
	}
	id := two["id"].(string)
	o.ok(t, "PATCH", "/api/spaces/"+id, obj{"name": "Second"})
	o.do(t, "PUT", "/api/spaces/"+id+"/pin", nil, nil)
	o.make(t, "/api/spaces/"+id, "Else", "elsewhere\n")
	o.refused(t, "POST", "/api/spaces", obj{"path": o.dir}, 400, "invalid")
	o.refused(t, "POST", "/api/spaces", obj{"name": "x", "path": t.TempDir()}, 400, "invalid")
	o.refused(t, "POST", "/api/spaces", obj{"name": "x", "remote": obj{"url": "https://example.com/x.git"}}, 400, "invalid")
	o.refused(t, "GET", at+"/remote", nil, 404, "not_found")
	todo := o.ok(t, "PUT", "/api/spaces/"+id+"/pages/"+o.make(t, "/api/spaces/"+id, "Due", "x\n")+"/todo", obj{"remindAt": time.Now().Add(time.Hour).Format(time.RFC3339), "tz": "Asia/Shanghai"})
	o.ok(t, "PATCH", "/api/todos/"+todo["id"].(string), obj{"done": true})
	o.ok(t, "GET", "/api/todos/due?before=2099-01-01T00:00:00Z", nil)
	if todo["email"] != false || todo["emailAllowed"] != false {
		t.Errorf("a to-do: %v", todo)
	}
	o.refused(t, "GET", "/api/todos?tenant=0123456789", nil, 400, "invalid")
	o.refused(t, "POST", "/api/todos/email", obj{"email": false}, 404, "not_found")
	if len(o.spaces(t)) != 2 {
		t.Errorf("%v", o.spaces(t))
	}
	o.ok(t, "DELETE", "/api/spaces/"+id, nil) // nobody finds its files, so they go
	if left := under(t, o.dir, nil); slices.ContainsFunc(slices.Collect(maps.Keys(left)), func(n string) bool { return strings.Contains(n, id) }) {
		t.Errorf("of a removed space there is %q", slices.Sorted(maps.Keys(left)))
	}
}

func TestTheLocalPages(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	useAll(t, o)
	if _, err := OpenLocal(t.Context(), LocalOptions{Dir: o.dir}); !errors.Is(err, ErrOpen) {
		t.Errorf("opened twice: %v", err)
	}
	at := o.first(t)
	was := o.texts(t, at)
	o.restart(t)
	if now := o.texts(t, at); !maps.Equal(was, now) || len(now) != 2 {
		t.Errorf("after a start: %q, not %q", now, was)
	}
	// Without a space there is none until the person makes one.
	o.ok(t, "DELETE", at+"?files=delete", nil)
	o.restart(t)
	if got := o.spaces(t); len(got) != 0 {
		t.Errorf("a space came back: %v", got)
	}
	o.close(t)
	if _, err := o.l.Handle(t.Context(), Request{Method: "GET", Path: "/device/api/session"}); !errors.Is(err, ErrClosed) {
		t.Error(err)
	}
	if err := o.l.Pause(t.Context()); !errors.Is(err, ErrClosed) {
		t.Error(err)
	}
}

// A file that is too large, or for which there is no room, is refused before it is
// here; an answer that was lost is given again, and nothing is made twice.
func TestAFileForTheLocalPages(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	one := o.make(t, at, "One", "x\n")
	o.refused(t, "PUT", at+"/uploads/a", obj{"at": 0, "size": localapi.DefaultMaxImport + 1, "data": "AAAA"}, 413, "file_too_large")
	o.refused(t, "PUT", "/api/spaces/0000000000/uploads/a", obj{"at": 0, "size": 3, "data": "AAAA"}, 404, "not_found")
	o.refused(t, "POST", at+"/pages/"+one+"/assets?name=a.bin", o.send(t, at, "large", make([]byte, localapi.DefaultMaxUpload+1)), 413, "file_too_large")
	o.refused(t, "POST", at+"/pages/"+one+"/assets?name=a.bin", obj{"upload": "large", "size": localapi.DefaultMaxUpload + 1}, 409, "conflict")

	in := zipOf(t, map[string]string{"Rose.md": "a rose\n"})
	names := o.send(t, at, "zip", in)
	path := at + "/import?folder=Taken&name=x.zip"
	first := o.ok(t, "POST", path, names)
	o.restart(t)
	if again := o.ok(t, "POST", path, names); fmt.Sprint(again) != fmt.Sprint(first) {
		t.Errorf("%v, and then %v", first, again)
	}
	o.refused(t, "POST", at+"/import?folder=Elsewhere&name=x.zip", names, 409, "conflict")
	if got := o.texts(t, at); len(got) != 2 {
		t.Errorf("%q", got)
	}

	// Of an import what it unpacks to counts.
	free := int64(keepFree + 1<<20)
	o.free = func() (int64, error) { return free, nil }
	o.restart(t)
	in = zipOf(t, map[string]string{"Large.md": strings.Repeat("a", 2<<20)})
	o.refused(t, "POST", path, o.send(t, at, "bomb", in), 507, "device_full")
	free = keepFree
	o.refused(t, "PUT", at+"/uploads/b", part([]byte("abc"), 0, 3), 507, "device_full")
	if got := o.texts(t, at); len(got) != 2 {
		t.Errorf("%q", got)
	}
	o.make(t, at, "Text goes on", "y\n")
}

// Pause brings every draft into its page, and all that is written until Resume too.
func TestPauseWritesTheDrafts(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	two := "/api/spaces/" + o.ok(t, "POST", "/api/spaces", obj{"name": "Two"})["id"].(string)
	type pg struct{ at, id string }
	ps := []pg{{at, o.make(t, at, "One", "old\n")}, {two, o.make(t, two, "Other", "old\n")}}
	type1 := func(p pg, text string) {
		t.Helper()
		was := o.ok(t, "GET", p.at+"/pages/"+p.id, nil)
		o.ok(t, "PUT", p.at+"/pages/"+p.id+"/draft", obj{"prev": "", "baseRev": was["rev"], "meta": was["meta"], "body": text})
	}
	inFiles := func(text string) (n int) {
		for name, data := range under(t, filepath.Join(o.dir, "spaces"), nil) {
			if strings.HasSuffix(name, ".md") && strings.Contains(data, text) {
				n++
			}
		}
		return n
	}
	for _, p := range ps {
		type1(p, "typed\n")
	}
	o.ok(t, "POST", "/api/todos", obj{"title": "in the log"})
	if n := inFiles("typed"); n != 0 {
		t.Fatalf("%d drafts are in their pages already", n)
	}
	if err := o.l.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	if n := inFiles("typed"); n != 2 {
		t.Errorf("%d of 2 drafts are in their pages", n)
	}
	// What cannot be made again is whole in its files: no log beside them has more.
	logs := func() {
		t.Helper()
		for name, data := range under(t, o.dir, func(rel string) bool { return rel == "state" }) {
			if strings.HasSuffix(name, "-wal") && data != "" {
				t.Errorf("%s has %d bytes", name, len(data))
			}
		}
	}
	logs()
	type1(ps[0], "the last words\n")
	if n := inFiles("the last words"); n != 1 {
		t.Error("what was typed as the app was left is not in the page")
	}
	o.ok(t, "POST", "/api/todos", obj{"title": "as the app was left"})
	logs()
	o.l.Resume()
	type1(ps[0], "typed after it\n")
	if n := inFiles("typed after it"); n != 0 {
		t.Error("a draft is written at once after Resume")
	}
}

// The app that is left and the account place that reads the pages each pause them.
func TestPausesAreCounted(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	id := o.make(t, at, "One", "old\n")
	n := 0
	atOnce := func() bool {
		t.Helper()
		n++
		text := fmt.Sprintf("text %d\n", n)
		p := o.ok(t, "GET", at+"/pages/"+id, nil)
		o.ok(t, "PUT", at+"/pages/"+id+"/draft", obj{"prev": "", "baseRev": p["rev"], "meta": p["meta"], "body": text})
		data, err := os.ReadFile(filepath.Join(o.dir, "spaces", filepath.Base(at), "One.md"))
		if err != nil {
			t.Fatal(err)
		}
		return strings.HasSuffix(string(data), text)
	}
	o.l.Resume() // one too many counts for nothing
	for range 2 {
		if err := o.l.Pause(t.Context()); err != nil {
			t.Fatal(err)
		}
	}
	if !atOnce() {
		t.Error("paused twice, a draft waits")
	}
	o.l.Resume()
	if !atOnce() {
		t.Error("one of two has ended its pause, and a draft waits")
	}
	o.l.Resume()
	if atOnce() {
		t.Error("nobody pauses, and a draft is written at once")
	}
}

// A folder with a space that is still in use at the end of Close is not given free
// before that has ended, for either engine.
func TestAFolderIsKeptUntilItsSpacesAreClosed(t *testing.T) {
	t.Parallel()
	over, cancel := context.WithCancel(t.Context())
	cancel()
	check := func(mgr *spaces.Manager, id string, end func(context.Context) error, open func() error) {
		t.Helper()
		_, done, err := mgr.Acquire(t.Context(), id)
		if err != nil {
			t.Fatal(err)
		}
		if err := end(over); !errors.Is(err, context.Canceled) {
			t.Errorf("closed with a space in use: %v", err)
		}
		if err := open(); !errors.Is(err, ErrOpen) {
			t.Errorf("opened beside a space in use: %v", err)
		}
		done()
		for until := time.Now().Add(20 * time.Second); ; time.Sleep(5 * time.Millisecond) {
			if err := open(); err == nil {
				return
			} else if !errors.Is(err, ErrOpen) || time.Now().After(until) {
				t.Fatal(err)
			}
		}
	}
	o := newOwn(t)
	check(o.l.mgr, filepath.Base(o.first(t)), o.l.Close, o.open)
	o.close(t)

	w := newWriter(t)
	var again *Engine
	check(w.e.mgr, w.e.mgr.Registry().List()[0].ID, w.e.Close, func() (err error) {
		again, err = Open(t.Context(), w.e.opt)
		return err
	})
	if err := again.Close(t.Context()); err != nil {
		t.Error(err)
	}
}

// The removal of a space that is killed anywhere is not begun, or finished by the next
// start: the space is whole, or nothing of it is left. Another one is as it was.
func TestARemovalIsKilled(t *testing.T) {
	o := newOwn(t)
	keep := o.first(t)
	o.make(t, keep, "Stay", "here\n")
	gone := o.ok(t, "POST", "/api/spaces", obj{"name": "Gone"})["id"].(string)
	o.make(t, "/api/spaces/"+gone, "Go", "away\n")
	o.todo(t, keep, "Stay")
	o.todo(t, "/api/spaces/"+gone, "Go")
	kept := filepath.Join(o.dir, "kept", gone)
	if err := errors.Join(os.MkdirAll(kept, 0o755), os.WriteFile(filepath.Join(kept, "older"), []byte("away"), 0o600)); err != nil {
		t.Fatal(err)
	}
	stops := map[string]string{}
	localStep = func(dir, step string) {
		to := filepath.Join(t.TempDir(), "Pages")
		if err := os.CopyFS(to, os.DirFS(dir)); err != nil {
			t.Error(err)
		}
		stops[step] = to
	}
	defer func() { localStep = nil }()
	o.restart(t)
	o.ok(t, "DELETE", "/api/spaces/"+gone, nil)
	localStep = nil
	if got := slices.Sorted(maps.Keys(stops)); !slices.Equal(got, []string{"all gone", "forgotten", "renamed", "state gone"}) {
		t.Fatalf("%q", got)
	}
	stops["done"] = o.dir
	o.close(t)
	for step, dir := range stops {
		for _, lost := range []bool{false, true} { // and local.db is lost besides
			if lost {
				for _, end := range []string{"", "-wal", "-shm"} {
					os.Remove(filepath.Join(dir, "local.db"+end))
				}
			}
			at := &own{dir: dir}
			at.start(t)
			if got := at.first(t); got != keep {
				t.Errorf("%s: %s", step, got)
			}
			if got := at.texts(t, keep); got["Stay"] != "here\n" {
				t.Errorf("%s: %q", step, got)
			}
			if got := at.todos(t); !slices.Equal(got, []string{"ok Stay"}) {
				t.Errorf("%s: the to-dos are %q", step, got)
			}
			at.close(t)
			for name := range under(t, dir, nil) {
				if strings.Contains(name, gone) {
					t.Errorf("%s: there still is %s", step, name)
				}
			}
		}
	}
}

// Without local.db, and with a damaged one, every space is there with its pages, its
// name, its inbox and its icon. What was damaged is kept.
func TestTheListIsLost(t *testing.T) {
	t.Parallel()
	for how, lose := range map[string]func(t *testing.T, db string){
		"gone": func(t *testing.T, db string) {
			for _, end := range []string{"", "-wal", "-shm"} {
				os.Remove(db + end)
			}
		},
		"gone but for its log": func(t *testing.T, db string) {
			os.Remove(db)
			if err := os.WriteFile(db+"-wal", bytes.Repeat([]byte("log"), 5000), 0o600); err != nil {
				t.Fatal(err)
			}
		},
		"no database": func(t *testing.T, db string) {
			if err := os.WriteFile(db, bytes.Repeat([]byte("nonsense"), 5000), 0o600); err != nil {
				t.Fatal(err)
			}
		},
		"damaged inside": func(t *testing.T, db string) {
			data, err := os.ReadFile(db)
			if err != nil {
				t.Fatal(err)
			}
			for i := 4096; i < len(data); i += 512 {
				copy(data[i:], "damage")
			}
			if err := os.WriteFile(db, data, 0o600); err != nil {
				t.Fatal(err)
			}
		},
		"cut": func(t *testing.T, db string) {
			if err := os.Truncate(db, 9000); err != nil {
				t.Fatal(err)
			}
		},
	} {
		t.Run(how, func(t *testing.T) {
			t.Parallel()
			o := newOwn(t)
			at := o.first(t)
			o.make(t, at, "One", "one\n")
			film := o.ok(t, "POST", at+"/pages/"+o.make(t, at, "Two", "two\n")+"/assets?name=a.bin", o.send(t, at, "x", []byte("a film")))["path"].(string)
			o.ok(t, "PUT", at+"/icon", obj{"emoji": "🌷"})
			o.ok(t, "PATCH", "/api/prefs", obj{"set": obj{"pb.onboarding.done": true}})
			work := "/api/spaces/" + o.ok(t, "POST", "/api/spaces", obj{"name": "Work", "inbox": "In"})["id"].(string)
			o.make(t, work, "Three", "three\n")
			was := o.list(t)
			o.todo(t, at, "Two")
			o.todo(t, work, "Three")
			o.ok(t, "POST", "/api/todos", obj{"title": "Alone"})
			o.close(t)
			// One whose making was cut short is no space, but for one with a page.
			half := filepath.Join(o.dir, "spaces", "0123456789", ".petalbook")
			if err := errors.Join(os.MkdirAll(half, 0o755), os.WriteFile(filepath.Join(half, "space.yml"), []byte("name: Half\n"), 0o644),
				os.WriteFile(filepath.Join(o.dir, "spaces", ".making-0123456789"), nil, 0o600),
				os.WriteFile(filepath.Join(o.dir, "spaces", ".making-"+filepath.Base(work)), nil, 0o600)); err != nil {
				t.Fatal(err)
			}
			lose(t, filepath.Join(o.dir, "local.db"))
			for range 2 {
				o.start(t)
				now := o.list(t)
				if len(now) != 2 {
					t.Fatalf("%v", now)
				}
				for i := range now {
					for _, k := range []string{"id", "name", "inbox", "icon", "personal"} {
						if fmt.Sprint(now[i][k]) != fmt.Sprint(was[i][k]) {
							t.Errorf("%s: %v, not %v", k, now[i][k], was[i][k])
						}
					}
				}
				if a, b := o.texts(t, at), o.texts(t, work); a["One"] != "one\n" || a["Two"] != "two\n" || b["Three"] != "three\n" {
					t.Errorf("%q %q", a, b)
				}
				if got := o.bytes(t, at+"/files"+film); string(got) != "a film" {
					t.Errorf("%q", got)
				}
				if got := o.todos(t); !slices.Equal(got, []string{"ok Alone", "ok Three", "ok Two"}) {
					t.Errorf("the to-dos are %q", got)
				}
				o.close(t)
			}
			aside, _ := filepath.Glob(filepath.Join(o.dir, "local.db.damaged-1*"))
			if (len(aside) > 0) != (how != "gone") {
				t.Errorf("set aside: %q", aside)
			}
		})
	}
}

// A finished space whose mark is still there, and whose last page was removed, has what
// is kept of it, and stays when the list is lost.
func TestAMarkedSpaceWithoutPagesStays(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	id := filepath.Base(at)
	o.close(t)
	kept := filepath.Join(o.dir, "kept", id)
	if err := errors.Join(os.MkdirAll(kept, 0o755), os.WriteFile(filepath.Join(kept, "older"), []byte("older"), 0o600),
		os.WriteFile(filepath.Join(o.dir, "spaces", ".making-"+id), nil, 0o600)); err != nil {
		t.Fatal(err)
	}
	for _, end := range []string{"", "-wal", "-shm"} {
		os.Remove(filepath.Join(o.dir, "local.db"+end))
	}
	o.start(t)
	if got := o.first(t); got != at {
		t.Errorf("another space: %s", got)
	}
	if b, err := os.ReadFile(filepath.Join(kept, "older")); string(b) != "older" {
		t.Errorf("what was kept: %q %v", b, err)
	}
}

// A space that is complete has no mark before the list has it: killed there, with the
// list lost or not, it is a space.
func TestACompleteSpaceHasNoMark(t *testing.T) {
	o := newOwn(t)
	o.close(t)
	at := ""
	localStep = func(dir, step string) {
		if step == "made" {
			at = filepath.Join(t.TempDir(), "Pages")
			if err := os.CopyFS(at, os.DirFS(dir)); err != nil {
				t.Error(err)
			}
		}
	}
	defer func() { localStep = nil }()
	o.start(t)
	id := o.ok(t, "POST", "/api/spaces", obj{"name": "Two", "inbox": "In"})["id"].(string)
	localStep = nil
	o.close(t)
	if at == "" {
		t.Fatal("no step was told")
	}
	cut := &own{dir: at}
	cut.start(t)
	for _, s := range cut.list(t) {
		if s["id"] == id && s["name"] == "Two" && s["inbox"] == "In" {
			return
		}
	}
	t.Errorf("%v", cut.list(t))
}

// A mark without the id of a space says nothing, and nothing is deleted for it.
func TestAMarkOfNoSpace(t *testing.T) {
	t.Parallel()
	for _, mark := range []string{".removed-", ".making-", ".removed-x", ".making-x"} {
		o := newOwn(t)
		at := o.first(t)
		o.close(t)
		older := filepath.Join(o.dir, "kept", filepath.Base(at), "older")
		if err := errors.Join(os.MkdirAll(filepath.Join(o.dir, "spaces", mark), 0o755), os.MkdirAll(filepath.Dir(older), 0o755), os.WriteFile(older, nil, 0o600)); err != nil {
			t.Fatal(err)
		}
		if err := o.open(); err != nil {
			t.Errorf("%q: %v", mark, err)
			continue
		}
		if got := o.first(t); got != at {
			t.Errorf("%q: another space", mark)
		}
		o.close(t)
		for _, name := range []string{older, filepath.Join(o.dir, "spaces", filepath.Base(at)), filepath.Join(o.dir, "state", filepath.Base(at))} {
			if _, err := os.Stat(name); err != nil {
				t.Errorf("%q: %v", mark, err)
			}
		}
	}
}

// A backup has the folder without state/: the spaces, their names and pages are there.
func TestTheLocalPagesFromABackup(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	o.ok(t, "PATCH", at, obj{"name": "Mine"})
	o.make(t, at, "One", "one\n")
	if err := o.l.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	o.close(t)
	if err := os.RemoveAll(filepath.Join(o.dir, "state")); err != nil {
		t.Fatal(err)
	}
	o.start(t)
	if got := o.spaces(t); !maps.Equal(got, map[string]string{filepath.Base(at): "Mine"}) {
		t.Errorf("%v", got)
	}
	if got := o.texts(t, at); !maps.Equal(got, map[string]string{"One": "one\n"}) {
		t.Errorf("%q", got)
	}
}

// A database that only a newer version reads is no damage: nothing is made anew.
func TestANewerListIsLeftAlone(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	if _, err := o.l.state.Q().Exec(t.Context(), `PRAGMA user_version = 999`); err != nil {
		t.Fatal(err)
	}
	o.close(t)
	was, err := os.ReadFile(filepath.Join(o.dir, "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	if err := o.open(); err == nil {
		o.l.Close(t.Context())
		t.Fatal("it was opened")
	} else if !errors.Is(err, convert.ErrNewer) {
		t.Errorf("%v", err)
	}
	if now, err := os.ReadFile(filepath.Join(o.dir, "local.db")); err != nil || !bytes.Equal(was, now) {
		t.Errorf("it is another file: %v", err)
	}
}

// What is said without room, and that a missing list is then no first start.
func TestTheLocalPagesWithoutRoom(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	o.free = func() (int64, error) { return 0, nil }
	o.restart(t)
	o.make(t, at, "One", "x\n") // as long as the disk takes it
	o.close(t)
	if err := os.WriteFile(filepath.Join(o.dir, "local.db"), nil, 0o600); err != nil {
		t.Fatal(err)
	}
	o.start(t)
	if o.first(t) != at {
		t.Error("another space")
	}
}

// Whatever becomes of an account beside them, the local pages stay byte for byte,
// open or closed.
func TestAnAccountIsSignedOutBesideTheLocalPages(t *testing.T) {
	t.Parallel()
	w := newWorld(t)
	for _, open := range []bool{false, true} {
		o := &own{dir: filepath.Join(filepath.Dir(w.dir), filepath.Base(w.dir)+fmt.Sprint("-pages-", open))}
		o.start(t)
		at := o.first(t)
		o.make(t, at, "Mine", "mine\n")
		o.ok(t, "PUT", "/api/handover/bo", obj{"asked": true, "spaces": obj{}})
		if err := o.l.Pause(t.Context()); err != nil {
			t.Fatal(err)
		}
		if !open {
			o.close(t)
		}
		was := under(t, o.dir, nil)
		for _, person := range []string{"bo", "kim"} {
			e := w.open(t, person)
			if err := e.SignOut(t.Context(), copies.DiscardThem, ""); err != nil {
				t.Fatal(err)
			}
		}
		if err := Forget(t.Context(), w.dir, w.srv.URL, "bo", copies.DiscardThem, ""); err != nil {
			t.Fatal(err)
		}
		if now := under(t, o.dir, nil); !maps.Equal(was, now) {
			t.Errorf("open %v: the folder is another one:\n%q\n%q", open, slices.Sorted(maps.Keys(was)), slices.Sorted(maps.Keys(now)))
		}
		if !open {
			o.start(t)
		}
		if got := o.texts(t, at); got["Mine"] != "mine\n" {
			t.Errorf("open %v: %q", open, got)
		}
		if got := o.ok(t, "GET", "/api/handover/bo", nil); got["asked"] != true {
			t.Errorf("open %v: %v", open, got)
		}
		o.close(t)
	}
}

func TestTheRecordOfACopy(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	const none = "map[asked:false spaces:map[]]"
	at, file := "/api/handover/person_1-A", filepath.Join(o.dir, "handover.json")
	if got := o.ok(t, "GET", at, nil); fmt.Sprint(got) != none {
		t.Errorf("%v", got)
	}
	if _, err := os.Stat(file); !errors.Is(err, fs.ErrNotExist) {
		t.Error("asking made a file")
	}
	todos := obj{"state": "done", "at": "2026-12-27T08:31:00Z", "copied": 12.0, "pages": obj{"0198f3a1b2c2a1b2c2": "0198f3a1b2c3000001"}}
	sending := obj{"state": "sending", "folder": "From this device/A", "request": "8c1f", "pages": 3.0, "at": "2026-12-27T08:30:00Z", "used": []any{"From this device/A"}}
	done := maps.Clone(sending)
	delete(done, "request")
	done["state"], done["copied"], done["skipped"] = "done", 3.0, 0.0
	doc := obj{"asked": true, "spaces": obj{"6J9W429GQW": sending, "6J9W429GQX": done}, "todos": todos,
		"chosen": obj{"spaces": []any{"6J9W429GQW"}, "todos": true, "stopped": true}}
	if got := o.ok(t, "PUT", at, doc); fmt.Sprint(got) != fmt.Sprint(doc) {
		t.Errorf("%v, not %v", got, doc)
	}
	o.ok(t, "PUT", "/api/handover/other", obj{"asked": false, "spaces": obj{}})
	bad := maps.Clone(sending)
	bad["state"] = "lost"
	for _, b := range []obj{{}, {"asked": true}, {"spaces": obj{}}, {"asked": true, "spaces": nil}, {"asked": true, "spaces": obj{"x": sending}}, {"asked": true, "spaces": obj{"6J9W429GQW": bad}}, {"asked": true, "spaces": obj{}, "todos": obj{"state": "partial"}}, {"asked": true, "spaces": obj{}, "todos": obj{}}, {"asked": true, "spaces": obj{}, "chosen": obj{"spaces": []any{"x"}, "todos": true}}} {
		o.refused(t, "PUT", at, b, 400, "invalid")
	}
	o.refused(t, "PUT", at, obj{"asked": true, "spaces": obj{}, "x": strings.Repeat("x", maxHandover)}, 413, "invalid")
	for _, id := range []string{"a.b", "a%20b", strings.Repeat("a", 65)} {
		o.refused(t, "GET", "/api/handover/"+id, nil, 400, "invalid")
		o.refused(t, "PUT", "/api/handover/"+id, doc, 400, "invalid")
	}
	// A write that was cut short is none.
	if err := os.WriteFile(file+".new", []byte(`{"form":1,"acc`), 0o600); err != nil {
		t.Fatal(err)
	}
	o.restart(t)
	if got := o.ok(t, "GET", at, nil); fmt.Sprint(got) != fmt.Sprint(doc) {
		t.Errorf("after a start: %v", got)
	}
	// A damaged one is kept, and is as none.
	if err := os.WriteFile(file, []byte(`{"form":1,"acc`), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := o.ok(t, "GET", at, nil); fmt.Sprint(got) != none {
		t.Errorf("%v", got)
	}
	if b, err := os.ReadFile(file + ".damaged-1"); err != nil || string(b) != `{"form":1,"acc` {
		t.Errorf("%q %v", b, err)
	}
	// One of a newer version is neither read nor written over.
	if err := os.WriteFile(file, []byte(`{"form":2}`), 0o600); err != nil {
		t.Fatal(err)
	}
	o.refused(t, "GET", at, nil, http.StatusServiceUnavailable, "newer")
	o.refused(t, "PUT", at, doc, http.StatusServiceUnavailable, "newer")
	if b, err := os.ReadFile(file); err != nil || string(b) != `{"form":2}` {
		t.Errorf("%q %v", b, err)
	}

	// The account's engine has none of it.
	w := newWriter(t)
	w.refused(t, "GET", at, nil, 404, "not_found")
}

// A copy has no text that is still a draft: the record names those that Pause could not
// write, for every account.
func TestTheRecordNamesUnsavedTexts(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	id := o.make(t, at, "Marigold", "old\n")
	was := o.ok(t, "GET", at+"/pages/"+id, nil)
	unsaved := func() any { return o.ok(t, "GET", "/api/handover/ann", nil)["unsaved"] }
	if got := unsaved(); got != nil {
		t.Errorf("%v", got)
	}
	o.ok(t, "PUT", at+"/pages/"+id+"/draft", obj{"prev": "", "baseRev": was["rev"], "meta": was["meta"], "body": "typed\n"})
	want := fmt.Sprint([]any{obj{"space": filepath.Base(at), "page": id, "title": "Marigold"}})
	if got := unsaved(); fmt.Sprint(got) != want {
		t.Errorf("%v, not %v", got, want)
	}
	// It is no part of the record.
	o.ok(t, "PUT", "/api/handover/ann", obj{"asked": true, "spaces": obj{}, "unsaved": []any{}})
	if got := unsaved(); fmt.Sprint(got) != want {
		t.Errorf("%v, not %v", got, want)
	}
	if err := o.l.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	if got := unsaved(); got != nil {
		t.Errorf("after Pause: %v", got)
	}
}

// The records of all accounts have a limit together: what is finished goes first, of
// the account that was noted longest ago, and what is not finished never.
func TestTheRecordsOfCopiesHaveALimit(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	const done, sending = "6J9W429GQW", "6J9W429GQX"
	entry := func(state string, n int) obj {
		return obj{"state": state, "folder": strings.Repeat("x", n), "pages": 1, "at": "2026-12-27T08:30:00Z", "used": []string{}}
	}
	put := func(spaces obj) obj { return obj{"asked": true, "spaces": spaces} }
	has := func(account string) string {
		t.Helper()
		got := o.ok(t, "GET", "/api/handover/"+account, nil)
		return fmt.Sprint(got["asked"], slices.Sorted(maps.Keys(got["spaces"].(obj))))
	}
	size := func() int64 {
		t.Helper()
		fi, err := os.Stat(filepath.Join(o.dir, "handover.json"))
		if err != nil {
			t.Fatal(err)
		}
		return fi.Size()
	}
	const both, open = "true [" + done + " " + sending + "]", "true [" + sending + "]"
	accounts := []string{"d", "c", "b", "a", "e", "f"} // not in the order of their names
	for _, id := range accounts {
		o.ok(t, "PUT", "/api/handover/"+id, put(obj{done: entry("done", 100_000), sending: entry("sending", 100_000)}))
	}
	if n := size(); n > maxHandovers {
		t.Errorf("the file has %d bytes", n)
	}
	for i, id := range accounts {
		want := both
		if i < 2 {
			want = open
		}
		if got := has(id); got != want {
			t.Errorf("%s: %s, not %s", id, got, want)
		}
	}
	// With nothing finished left to go, a record is refused, and all stays.
	full := obj{sending: entry("sending", 240_000)}
	o.ok(t, "PUT", "/api/handover/g", put(full))
	was := size()
	o.refused(t, "PUT", "/api/handover/i", put(full), 413, "invalid")
	if size() != was || has("i") != "false []" || has("g") != open || has("a") != open || has("e") != both {
		t.Error("a refused record changed something")
	}
}

func TestTheTodosOfTheDevice(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	id := o.make(t, at, "Water bill", "x\n")
	gone := map[string]bool{}
	todostest.Run(t, todostest.Host{Space: filepath.Base(at), Page: id, Title: "Water bill",
		Do: func(t *testing.T, method, path string, body any) (int, []byte) {
			var answer json.RawMessage
			var to any = &answer
			if method == "DELETE" && !strings.HasSuffix(path, "/0123456789/todo") && !gone[path] {
				gone[path], to = true, nil // 204, without a body; the next is refused
			}
			return o.do(t, method, path, body, to), answer
		}})
	for i := 3; i < todos.MaxOpen; i++ {
		if _, _, err := o.l.todos.Add(t.Context(), todos.Todo{ID: fmt.Sprintf("%018x", i), Title: "x", Rev: 1, Created: time.Now(), Updated: time.Now()}); err != nil {
			t.Fatal(err)
		}
	}
	var full localapi.ErrorBody
	if code := o.do(t, "POST", "/api/todos", obj{"title": "one more"}, &full); code != 409 || full.Error != "todos_full" || full.Limit == nil || *full.Limit != todos.MaxOpen {
		t.Errorf("past the limit: %d %+v", code, full)
	}
	o.refused(t, "PUT", at+"/pages/"+id+"/todo", obj{}, 409, "todos_full")
}

// A to-do follows its page: moved, deleted, restored; and its space, which may be missing
// for a time.
func TestATodoFollowsItsPage(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	id := o.make(t, at, "One", "x\n")
	o.todo(t, at, "One")
	is := func(want ...string) {
		t.Helper()
		if got := o.todos(t); !slices.Equal(got, want) {
			t.Errorf("%q, not %q", got, want)
		}
	}
	p := o.ok(t, "GET", at+"/pages/"+id, nil)
	meta := p["meta"].(obj)
	meta["title"] = "Two"
	o.ok(t, "PUT", at+"/pages/"+id, obj{"baseRev": p["rev"], "meta": meta, "body": "x\n"})
	o.ok(t, "POST", at+"/pages/"+id+"/move", obj{"folder": "Garden"})
	is("ok Two")
	o.restart(t)
	is("ok Two") // the space is closed
	o.close(t)
	folder, was := filepath.Join(o.dir, "spaces", filepath.Base(at)), filepath.Join(t.TempDir(), "was")
	if err := os.CopyFS(was, os.DirFS(o.dir)); err != nil {
		t.Fatal(err)
	}
	o.start(t)
	o.ok(t, "DELETE", at+"/pages/"+id, nil)
	is("gone Two")
	if got := o.ok(t, "GET", "/api/todos/due?before=2099-01-01T00:00:00Z", nil); got["count"] != 0.0 {
		t.Errorf("due: %v", got) // it has no time
	}
	o.close(t)
	// The page is there again, as a restored one is: all but the to-dos is as it was.
	for _, name := range []string{"spaces", "kept", "state"} {
		to := filepath.Join(o.dir, name)
		if err := os.RemoveAll(to); err != nil {
			t.Fatal(err)
		}
		if err := os.CopyFS(to, os.DirFS(filepath.Join(was, name))); err != nil && !errors.Is(err, os.ErrNotExist) {
			t.Fatal(err)
		}
	}
	o.start(t)
	o.texts(t, at)
	is("ok Two")

	// The folder is away, with the list, and comes back.
	o.close(t)
	if err := os.Rename(folder, o.dir+"-away"); err != nil {
		t.Fatal(err)
	}
	for _, end := range []string{"", "-wal", "-shm"} {
		os.Remove(filepath.Join(o.dir, "local.db"+end))
	}
	o.start(t)
	is("lost ")
	o.restart(t)
	is("lost ")
	o.close(t)
	if err := os.Rename(o.dir+"-away", folder); err != nil {
		t.Fatal(err)
	}
	for _, end := range []string{"", "-wal", "-shm"} {
		os.Remove(filepath.Join(o.dir, "local.db"+end))
	}
	o.start(t)
	is("ok Two")
}

// Without its file, or with one of a later version, the pages are there all the same.
// What was just typed is not the file yet: a to-do names its page as the lists do, by the draft.
func TestATodoNamesItsPageByItsDraft(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	id := o.make(t, at, "", "First line\n")
	p := o.ok(t, "PUT", at+"/pages/"+id+"/todo", obj{"tz": "UTC"})
	if p["pageTitle"] != "First line" {
		t.Fatalf("%v", p)
	}
	d := o.ok(t, "GET", at+"/pages/"+id, nil)
	meta := d["meta"].(obj)
	meta["title"] = "Just typed"
	o.ok(t, "PUT", at+"/pages/"+id+"/draft", obj{"baseRev": d["rev"], "meta": meta, "body": "First line\n"})
	if got := o.todos(t); !slices.Equal(got, []string{"ok Just typed"}) {
		t.Errorf("%q", got)
	}
}

func TestTheFileOfTheTodosCannotBeRead(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	o.make(t, at, "One", "one\n")
	o.ok(t, "POST", "/api/todos", obj{"title": "Alone"})
	if err := o.l.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	o.close(t)
	name := filepath.Join(o.dir, "todos.db")
	good, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	bad := bytes.Repeat([]byte("nonsense"), 5000)
	if err := os.WriteFile(name, bad, 0o600); err != nil {
		t.Fatal(err)
	}
	o.start(t)
	if got := o.texts(t, at); got["One"] != "one\n" {
		t.Errorf("%q", got)
	}
	if got := o.todos(t); len(got) != 0 {
		t.Errorf("%q", got)
	}
	if b, err := os.ReadFile(name + ".damaged-1"); err != nil || !bytes.Equal(b, bad) {
		t.Errorf("the damaged file is not kept: %v", err)
	}
	o.ok(t, "POST", "/api/todos", obj{"title": "Another"})
	o.close(t)

	later := bytes.Clone(good)
	later[63] = 99 // PRAGMA user_version, in the header
	for _, end := range []string{"-wal", "-shm"} {
		os.Remove(name + end)
	}
	if err := os.WriteFile(name, later, 0o600); err != nil {
		t.Fatal(err)
	}
	o.start(t)
	if got := o.texts(t, at); got["One"] != "one\n" {
		t.Errorf("%q", got)
	}
	o.refused(t, "GET", "/api/todos", nil, 500, "internal")
	gone := o.ok(t, "POST", "/api/spaces", obj{"name": "Gone"})["id"].(string)
	o.ok(t, "DELETE", "/api/spaces/"+gone, nil)
	if _, err := os.Stat(filepath.Join(o.dir, "spaces", ".removed-"+gone)); err != nil {
		t.Errorf("the removal does not wait for the to-dos: %v", err)
	}
	o.close(t)
	if b, err := os.ReadFile(name); err != nil || !bytes.Equal(b, later) {
		t.Errorf("the file of a later version was changed: %v", err)
	}
}
