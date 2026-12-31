package phone

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"sync"
	"testing"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localapi"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/osfile"
)

// writer is a world whose engine may be written in, with bo's space kept.
type writer struct {
	*world
	e  *Engine
	at string // the address of the space's routes
}

func newWriter(t *testing.T) *writer {
	t.Helper()
	w := &writer{world: newWorld(t)}
	w.writes = true
	w.start(t)
	w.keep(t, w.e, w.bo.ID)
	return w
}

func (w *writer) start(t *testing.T) {
	t.Helper()
	w.e, w.at = w.open(t, "bo"), "/api/spaces/"+w.bo.ID
}

func (w *writer) restart(t *testing.T) {
	t.Helper()
	if err := w.e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	w.start(t)
}

func (w *writer) offline() {
	w.srv.CloseClientConnections()
	w.srv.Close()
}

// do sends a request with a body, which is JSON unless it is a string, and
// decodes the answer into out.
func (w *writer) do(t *testing.T, method, path string, body, out any, header ...string) int {
	t.Helper()
	return ask(t, w.e.Handle, method, path, body, out, header...)
}

func ask(t *testing.T, handle func(context.Context, Request) (*Response, error), method, path string, body, out any, header ...string) int {
	t.Helper()
	b, ok := body.(string)
	if !ok && body != nil {
		j, err := json.Marshal(body)
		if err != nil {
			t.Fatal(err)
		}
		b = string(j)
	}
	h := map[string]string{"content-type": "application/json", "Cookie": "a=b"}
	for i := 0; i < len(header); i += 2 {
		h[header[i]] = header[i+1]
	}
	r, err := handle(t.Context(), Request{Method: method, Path: "/device" + path, Header: h, Body: []byte(b)})
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	defer r.Body.Close()
	got, err := io.ReadAll(r.Body)
	if err != nil {
		t.Fatalf("%s %s: %v", method, path, err)
	}
	if out != nil {
		if err := json.Unmarshal(got, out); err != nil {
			t.Fatalf("%s %s: %d %s", method, path, r.Status, got)
		}
	}
	return r.Status
}

type obj = map[string]any

// ok is do for a request that has to work.
func (w *writer) ok(t *testing.T, method, path string, body any) obj {
	t.Helper()
	out := obj{}
	var to any = &out
	if method == "DELETE" {
		to = nil
	}
	if code := w.do(t, method, path, body, to); code < 200 || code > 299 {
		t.Fatalf("%s %s: %d %v", method, path, code, out)
	}
	return out
}

// refused is do for one that is refused with this code, and changes nothing on
// the disk.
func (w *writer) refused(t *testing.T, method, path string, body any, status int, code string) {
	t.Helper()
	before := w.disk(t)
	var out localapi.ErrorBody
	if got := w.do(t, method, path, body, &out); got != status || out.Error != code || out.Message == "" {
		t.Errorf("%s %s: %d %+v, not %d %s", method, path, got, out, status, code)
	}
	if after := w.disk(t); !maps.Equal(before, after) {
		t.Errorf("%s %s changed what is on the disk:\n%q\n%q", method, path, slices.Sorted(maps.Keys(before)), slices.Sorted(maps.Keys(after)))
	}
}

// disk is every file and folder of the space, and every record of what is not
// sent, with its text.
func (w *writer) disk(t *testing.T) map[string]string {
	t.Helper()
	out := map[string]string{}
	for _, dir := range []string{"spaces", "unsent"} {
		if err := filepath.WalkDir(filepath.Join(w.e.root, dir), func(p string, d os.DirEntry, err error) error {
			if err != nil {
				return err
			}
			rel, _ := filepath.Rel(w.e.root, p)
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
	}
	return out
}

// root is the folder of the space's pages.
func (w *writer) root(t *testing.T) string {
	t.Helper()
	all, err := filepath.Glob(filepath.Join(w.e.root, "spaces", "*"))
	if err != nil || len(all) != 1 {
		t.Fatalf("%q %v", all, err)
	}
	return all[0]
}

func (w *writer) file(t *testing.T, rel string) string {
	t.Helper()
	b, err := os.ReadFile(filepath.Join(w.root(t), filepath.FromSlash(rel)))
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func (w *writer) page(t *testing.T, id string) obj { return w.ok(t, "GET", w.at+"/pages/"+id, nil) }

// with is a save of a page with a line more, as the editor sends it.
func (w *writer) with(t *testing.T, id, line string) obj {
	t.Helper()
	p := w.page(t, id)
	return obj{"baseRev": p["rev"], "meta": p["meta"], "body": p["body"].(string) + line}
}

// items are what is not sent, by path: the kind.
func (w *writer) items(t *testing.T) map[string]string {
	t.Helper()
	var u copies.Unsent
	if code := w.do(t, "GET", "/api/copies/"+w.bo.ID+"/unsent", nil, &u); code != 200 || u.Conflicts == nil {
		t.Fatalf("%d %+v", code, u)
	}
	out := map[string]string{}
	for _, it := range u.Items {
		out[it.Path] = it.Kind
	}
	return out
}

// A space is written in, moved and deleted in without a network, and all of it
// is there after a start without one.
func TestASpaceIsWrittenInWithoutANetwork(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	w.offline()
	w.restart(t)

	w.ok(t, "PUT", w.at+"/pages/"+w.page1(), w.with(t, w.page1(), "saved\n"))
	made := w.ok(t, "POST", w.at+"/pages", obj{"folder": "", "meta": obj{"title": "New"}, "body": "new\n"})["id"].(string)
	w.ok(t, "PATCH", w.at+"/pages/"+made+"/props", obj{"baseRev": w.page(t, made)["rev"], "set": obj{"mood": "red"}})
	w.ok(t, "POST", w.at+"/folders", obj{"path": "Drawer"})
	w.ok(t, "POST", w.at+"/pages/"+made+"/move", obj{"folder": "Drawer"})
	w.ok(t, "POST", w.at+"/folders/move", obj{"from": "Drawer", "to": "Chest"})
	d := w.with(t, made, "drafted\n")
	d["prev"] = ""
	v := w.ok(t, "PUT", w.at+"/pages/"+made+"/draft", d)["version"]
	w.ok(t, "POST", w.at+"/pages/"+made+"/commit", obj{"version": v})
	d = w.with(t, w.page1(), "only a draft\n")
	d["prev"] = ""
	w.ok(t, "PUT", w.at+"/pages/"+w.page1()+"/draft", d)
	gone := w.ok(t, "POST", w.at+"/pages", obj{"folder": "Attic/Box", "meta": obj{"title": "Gone"}, "body": "x\n"})["id"].(string)
	w.ok(t, "DELETE", w.at+"/folders?path=Attic&recursive=true", nil)
	var two, three string
	for _, it := range w.ok(t, "GET", w.at+"/pages", nil)["items"].([]any) {
		switch p := it.(obj); p["title"] {
		case "Two":
			two = p["id"].(string)
		case "Three":
			three = p["id"].(string)
		}
	}
	w.ok(t, "POST", w.at+"/pages/batch", obj{"op": "move", "ids": []string{two}, "folder": "Chest"})
	w.ok(t, "DELETE", w.at+"/pages/"+three, nil)

	want := map[string]string{"One.md": copies.ItemChanged, "Chest/.gitkeep": copies.ItemNew, "Chest/New.md": copies.ItemNew, "Chest/Two.md": copies.ItemMoved, "Three.md": copies.ItemDeleted}
	for range 2 {
		got := w.items(t)
		if !maps.Equal(got, want) {
			t.Errorf("not sent: %v, not %v", got, want)
		}
		if b := w.file(t, "One.md"); !strings.HasSuffix(b, "saved\n") {
			t.Errorf("%q", b)
		}
		if b := w.file(t, "Chest/New.md"); !strings.Contains(b, "red") || !strings.HasSuffix(b, "new\ndrafted\n") {
			t.Errorf("%q", b)
		}
		if b := w.file(t, "Chest/Two.md"); !strings.Contains(b, "(../One.md ") {
			t.Errorf("the link did not follow: %q", b)
		}
		if p := w.page(t, w.page1()); !strings.HasSuffix(p["draft"].(obj)["body"].(string), "only a draft\n") {
			t.Errorf("the draft: %v", p)
		}
		for _, id := range []string{gone, three} {
			if code := w.do(t, "GET", w.at+"/pages/"+id, nil, nil); code != 404 {
				t.Errorf("a deleted page: %d", code)
			}
		}
		var list Copies
		if code := w.do(t, "GET", "/api/copies", nil, &list); code != 200 || len(list.Copies) != 1 || list.Copies[0].Space != w.bo.ID {
			t.Errorf("%d %+v", code, list)
		}
		w.restart(t)
	}
}

func (w *writer) page1() string { return w.world.page }

// What the table of docs/api.md has is written on the device. Every other
// request that would change something is refused, whatever it is, and leaves
// nothing on the disk: a record of a pin could never be sent.
func TestTheRestIsForTheServer(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	b, err := os.ReadFile("../../docs/api.md")
	if err != nil {
		t.Fatal(err)
	}
	_, doc, _ := strings.Cut(string(b), "| Written on the device |")
	doc, _, _ = strings.Cut(doc, "\n\n")
	said := map[string]bool{}
	for _, m := range regexp.MustCompile("((?:`?[A-Z]+`?(?: and )?)+) ?(/[^`]+)`").FindAllStringSubmatch(doc, -1) {
		for _, method := range regexp.MustCompile("[A-Z]+").FindAllString(m[1], -1) {
			said[method+" /api/spaces/{space}"+m[2]] = true
		}
	}
	if len(said) != 14 {
		t.Fatalf("the document: %q", slices.Sorted(maps.Keys(said)))
	}
	here := map[string]bool{}
	for _, p := range slices.Concat(written, added) {
		here[p] = true
	}
	if !maps.Equal(said, here) {
		t.Errorf("the document says %q, and written are %q", slices.Sorted(maps.Keys(said)), slices.Sorted(maps.Keys(here)))
	}
	fill := strings.NewReplacer("{space}", w.bo.ID, "{id}", w.page1(), "{tag}", "red", "{name}", "book", "{path...}", "x")
	n := 0
	for _, rt := range localapi.LocalRoutes() {
		if rt.Method == "GET" || here[rt.Method+" "+rt.Pattern] {
			continue
		}
		n++
		w.refused(t, rt.Method, fill.Replace(rt.Pattern), obj{"id": w.page1(), "folder": "", "ids": []string{w.page1()}}, 409, localapi.CodeOnlineOnly)
	}
	if n < 30 {
		t.Errorf("only %d routes", n)
	}
	page := w.at + "/pages/" + w.page1()
	w.refused(t, "POST", "/api/something/new", obj{}, 409, localapi.CodeOnlineOnly)
	w.refused(t, "GET", page+"/history", nil, 409, localapi.CodeOnlineOnly)
	w.refused(t, "GET", page+"/versions/abc", nil, 409, localapi.CodeOnlineOnly)
	for _, r := range [][2]string{{"PUT", "/pages/" + w.page1()}, {"POST", "/favorites"}, {"GET", "/tree"}, {"GET", "/pages/" + w.page1() + "/history"}} {
		w.refused(t, r[0], "/api/spaces/"+w.kim.ID+r[1], obj{}, 404, "not_found")
	}
	for _, r := range [][2]string{{"GET", "unsent"}, {"POST", "settle"}, {"POST", "saved"}} {
		w.refused(t, r[0], "/api/copies/"+w.kim.ID+"/"+r[1], obj{}, 404, "not_found")
	}
}

// A folder with settings of its own is not moved or deleted here, nor one with a
// file that is only at the server, and nothing of it is changed by the try.
func TestAFolderWithSettingsStaysAsItIs(t *testing.T) {
	t.Parallel()
	w := &writer{world: newWorld(t)}
	w.writes = true
	sp := w.bo.Sp()
	inPlain := func(folder string) {
		if _, err := sp.Create(space.Author{}, space.CreateInput{Folder: folder, Body: "x\n"}); err != nil {
			t.Fatal(err)
		}
	}
	for _, f := range []string{"Styled/In", "Pictures", "Plain"} {
		inPlain(f)
	}
	if _, err := sp.SetFolderStyle(space.Author{}, "Styled/In", "book", ""); err != nil {
		t.Fatal(err)
	}
	w.bo.Tip()
	commit(t, w.bo, map[string]string{"Pictures/pic.png": "a picture"})
	w.start(t)
	w.keep(t, w.e, w.bo.ID)

	for _, f := range []string{"Styled/In", "Styled"} {
		w.refused(t, "POST", w.at+"/folders/move", obj{"from": f, "to": "New/There"}, 409, localapi.CodeOnlineOnly)
		w.refused(t, "DELETE", w.at+"/folders?recursive=true&path="+f, nil, 409, localapi.CodeOnlineOnly)
	}
	w.refused(t, "POST", w.at+"/folders/move", obj{"from": "Pictures", "to": "New/There"}, 409, localapi.CodeOnlineOnly)
	if got := w.items(t); len(got) != 0 {
		t.Errorf("not sent: %v", got)
	}
	w.ok(t, "POST", w.at+"/folders/move", obj{"from": "Plain", "to": "New/There"})
	w.ok(t, "DELETE", w.at+"/folders?recursive=true&path=New", nil)
	for p := range w.items(t) {
		if strings.HasPrefix(p, ".petalbook") {
			t.Errorf("%s is to be sent", p)
		}
	}
}

// A write is answered when its record and its file are on the disk.
func TestAnAnswerComesAfterTheFlush(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("folders are not flushed there")
	}
	w := newWriter(t)
	var mu sync.Mutex
	var flushed []string
	full := 0 // how many of them were flushed when the last full flush ended
	osfile.Watch(func(name string, how osfile.Flush) {
		mu.Lock()
		defer mu.Unlock()
		defer func() {
			if how == osfile.Full {
				full = len(flushed)
			}
		}()
		if rel, err := filepath.Rel(w.e.root, name); err == nil && filepath.IsLocal(rel) {
			flushed = append(flushed, filepath.ToSlash(rel))
		}
	})
	defer osfile.Watch(nil)
	space := "spaces/" + filepath.Base(w.root(t))
	for what, f := range map[string]func(){
		"a save": func() { w.ok(t, "PUT", w.at+"/pages/"+w.page1(), w.with(t, w.page1(), "saved\n")) },
		"a page": func() { w.ok(t, "POST", w.at+"/pages", obj{"meta": obj{"title": "New"}, "body": "new\n"}) },
	} {
		mu.Lock()
		flushed, full = nil, 0
		mu.Unlock()
		f()
		mu.Lock()
		names, full := slices.Clone(flushed), full
		mu.Unlock()
		// The record, its name, and then the name of the file, whose text is there.
		at := 0
		for _, step := range []func(name string) bool{
			func(name string) bool { return strings.HasPrefix(name, "unsent/"+w.bo.ID+"/") },
			func(name string) bool { return name == "unsent/"+w.bo.ID },
			func(name string) bool { return name == space },
		} {
			i := slices.IndexFunc(names[at:], step)
			if i < 0 {
				t.Fatalf("%s: answered with only %q flushed", what, names)
			}
			at += i
		}
		if full <= at {
			t.Errorf("%s: answered with no full flush after %q", what, names)
		}
		if !slices.ContainsFunc(names[:at], func(name string) bool { return strings.HasPrefix(name, space+"/") }) {
			t.Errorf("%s: the file has a name and no text: %q", what, names)
		}
	}
}

// What cannot be written, for want of room, is refused: the old text is whole,
// also after a start, and the next save works again.
func TestADiskThatTakesNothing(t *testing.T) {
	if runtime.GOOS == "windows" || os.Getuid() == 0 {
		t.Skip("a folder cannot be closed to this user")
	}
	t.Parallel()
	w := newWriter(t)
	for what, dir := range map[string]string{"the record": filepath.Join(w.e.root, "unsent", w.bo.ID), "the file": w.root(t)} {
		p, req, before := w.page(t, w.page1()), w.with(t, w.page1(), "lost "+what+"\n"), w.disk(t)
		if err := os.Chmod(dir, 0o500); err != nil {
			t.Fatal(err)
		}
		var out localapi.ErrorBody
		code := w.do(t, "PUT", w.at+"/pages/"+w.page1(), req, &out)
		if err := os.Chmod(dir, 0o700); err != nil {
			t.Fatal(err)
		}
		if code != 500 || out.Error != "internal" {
			t.Errorf("%s: %d %+v", what, code, out)
		}
		for range 2 {
			if now := w.page(t, w.page1()); now["rev"] != p["rev"] || now["body"] != p["body"] {
				t.Errorf("%s: the page is another: %v", what, now)
			}
			if after := w.disk(t); !maps.Equal(before, after) {
				t.Errorf("%s: on the disk is\n%q, not\n%q", what, after, before)
			}
			w.restart(t)
		}
	}
	w.ok(t, "PUT", w.at+"/pages/"+w.page1(), w.with(t, w.page1(), "saved\n"))
}

// Who may only read by now has nothing written, and the draft stays with its
// text, also through a settle and a start.
func TestAccessIsLostBeforeTheSave(t *testing.T) {
	t.Parallel()
	for name, lose := range map[string]func(w *writer){
		copies.ReasonNoPermission: func(w *writer) { w.srv.Grant("bo", w.bo.ID, copies.HeadReadOnly) },
		copies.ReasonUnshared:     func(w *writer) { w.srv.Unshare("bo", w.bo.ID, copies.ReasonUnshared) },
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w := newWriter(t)
			page := w.at + "/pages/" + w.page1()
			d := w.with(t, w.page1(), "drafted\n")
			d["prev"] = ""
			v := w.ok(t, "PUT", page+"/draft", d)["version"]
			lose(w)
			_ = w.e.SyncNow(t.Context())
			until(t, w.e, "read-only", func(s State) bool { return len(s.Spaces) == 1 && s.Spaces[0].State == copies.StateReadOnly })
			for range 2 {
				w.refused(t, "PUT", page, w.with(t, w.page1(), "late\n"), 403, "no_permission")
				w.refused(t, "PUT", page+"/draft", d, 403, "no_permission")
				w.refused(t, "POST", page+"/commit", obj{"version": v}, 403, "no_permission")
				w.refused(t, "DELETE", page+"/draft", nil, 403, "no_permission")
				var s Settled
				if code := w.do(t, "POST", "/api/copies/"+w.bo.ID+"/settle", obj{}, &s); code != 200 || s.Settled || s.Reason == "" || s.Unsent != 1 {
					t.Errorf("%d %+v", code, s)
				}
				if p := w.page(t, w.page1()); !strings.HasSuffix(p["draft"].(obj)["body"].(string), "drafted\n") {
					t.Errorf("the draft: %v", p)
				}
				w.restart(t)
			}
		})
	}
}

// The gate is asked under the space's lock too: what passed the first look is
// refused with the same words, by any engine.
func TestAReadOnlyCopyRefusesInWords(t *testing.T) {
	t.Parallel()
	var ro error = &copies.ReadOnlyError{Reason: copies.ReasonMoving}
	var w interface{ ReadOnly() string }
	if !errors.As(fmt.Errorf("a save: %w", ro), &w) || w.ReadOnly() != copies.ReasonMoving {
		t.Fatal("it does not say that it is one")
	}
}

// The same request, sent again, is one write; and its body is the engine's from
// the moment it was handed over.
func TestAWriteIsMadeOnce(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	req := obj{"meta": obj{"title": "Once"}, "body": "x\n"}
	var a, b obj
	w.do(t, "POST", w.at+"/pages", req, &a, "petalbook-request", "one")
	w.do(t, "POST", w.at+"/pages", req, &b, "PetalBook-Request", "one")
	if a["id"] == nil || a["id"] != b["id"] {
		t.Errorf("%v and %v", a, b)
	}
	if got := w.items(t); len(got) != 1 {
		t.Errorf("%v", got)
	}
	w.refused(t, "POST", w.at+"/pages", "not JSON", 400, "invalid")

	// Given up, it may be made or not, and with what was handed over: the app has
	// its bytes back at once.
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	body := []byte(`{"meta":{"title":"Given up"},"body":"` + strings.Repeat("whole ", 1000) + `"}`)
	if r, err := w.e.Handle(ctx, Request{Method: "POST", Path: "/device" + w.at + "/pages", Header: map[string]string{"Content-Type": "application/json", "PetalBook-Request": "two"}, Body: body}); err == nil {
		r.Body.Close()
	}
	for i := range body {
		body[i] = 'x'
	}
	w.restart(t)
	if _, made := w.items(t)["Given up.md"]; made && !strings.Contains(w.file(t, "Given up.md"), strings.Repeat("whole ", 999)) {
		t.Errorf("%q", w.file(t, "Given up.md"))
	}
}

// Settling writes the drafts to their files and looks at the disk: nothing of a
// person counts as sent that the server does not have.
func TestSettle(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	settle := func() Settled { t.Helper(); return w.settle(t) }
	if s := settle(); !s.Settled || s.Reason != "" || s.Unsent != 0 {
		t.Errorf("nothing was written: %+v", s)
	}
	draft := func(line string) { t.Helper(); w.draft(t, w.page1(), line) }
	draft("drafted\n")
	s := settle()
	if b := w.file(t, "One.md"); !strings.HasSuffix(b, "drafted\n") {
		t.Errorf("the draft is not in the file: %q", b)
	}
	if why, err := w.e.copies.WouldLose(t.Context(), w.bo.ID); err != nil || why != "" || !s.Settled || s.Reason != "" || s.Unsent != 0 {
		t.Errorf("%+v, and would be lost: %q %v", s, why, err)
	}
	if w.bo.Tip(); !strings.HasSuffix(pages(t, w.bo.Root)["One.md"], "drafted\n") {
		t.Error("the server does not have it")
	}
	if err := w.e.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	if s := settle(); s.Settled || s.Reason != ReasonPaused {
		t.Errorf("paused: %+v", s)
	}
	w.e.Resume()
	draft("another\n")
	w.offline()
	if s := settle(); s.Settled || s.Reason != ReasonOffline || s.Unsent != 1 {
		t.Errorf("offline: %+v", s)
	}
	if b := w.file(t, "One.md"); !strings.HasSuffix(b, "another\n") {
		t.Errorf("the draft is not in the file: %q", b)
	}
}

// The server was put back to an older state: the page is told once how many texts are
// kept beside the space, and says when the person was.
func TestWhatIsKeptBesideASpaceIsTold(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	before := w.bo.Tip()
	w.ok(t, "PUT", w.at+"/pages/"+w.page1(), w.with(t, w.page1(), "saved\n"))
	w.sync(t)
	w.bo.Rewind(before)
	w.sync(t)
	aside := func(n int) {
		t.Helper()
		if u := w.unsent(t); u.Aside != n {
			t.Errorf("%d are told of, not %d", u.Aside, n)
		}
		for _, c := range w.e.State().View().Copies {
			if c.Space == w.bo.ID && c.Aside != n {
				t.Errorf("%+v", c)
			}
		}
	}
	aside(1)
	route := "/api/copies/" + w.bo.ID + "/aside"
	if got := w.ok(t, "POST", route, obj{"shown": 7}); got["aside"] != 1.0 { // of another time
		t.Errorf("%v", got)
	}
	aside(1)
	if got := w.ok(t, "POST", route, obj{"shown": 1}); got["aside"] != 0.0 {
		t.Errorf("%v", got)
	}
	aside(0)
	w.refused(t, "POST", route, obj{"shown": -1}, 400, "invalid")
	w.refused(t, "POST", "/api/copies/"+w.kim.ID+"/aside", obj{"shown": 1}, 404, "not_found")
}

// The web app takes nothing for an answer that does not say whose it is: something
// else in the app may answer where there is no engine (docs/api.md, "Answers that never
// came").
func TestEveryAnswerSaysThatItIsTheEngines(t *testing.T) {
	t.Parallel()
	w := newWriter(t)
	says := func(method, path string, status int) {
		t.Helper()
		r, err := w.e.Handle(t.Context(), Request{Method: method, Path: path, Header: map[string]string{"Content-Type": "application/json"}, Body: []byte("{}")})
		if err != nil {
			t.Fatal(err)
		}
		defer r.Body.Close()
		if r.Status != status || r.Header[http.CanonicalHeaderKey(localapi.APIHeader)] != "1" {
			t.Errorf("%s %s: %d %v", method, path, r.Status, r.Header)
		}
	}
	of := "/device/api/copies/" + w.bo.ID
	says("GET", "/device"+w.at+"/pages", 200)
	says("GET", "/device/api/copies", 200)
	says("GET", of+"/unsent", 200)
	says("GET", "/device/api/copies/ANOTHER/unsent", 404)
	says("GET", of+"/unsent/item?page="+w.page1(), 404)
	says("POST", of+"/aside", 200)
	says("POST", of+"/settle", 200)
	says("POST", of+"/saved", 200)
	says("POST", "/device"+w.at+"/favorites", 409)
	says("GET", "/elsewhere", 404)
	w.srv.Grant("bo", w.bo.ID, copies.HeadReadOnly)
	if err := w.e.SyncNow(t.Context()); err != nil {
		t.Fatal(err)
	}
	says("DELETE", "/device"+w.at+"/pages/"+w.page1(), 403)
	if err := w.e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	w.writes = false
	w.start(t)
	says("PUT", "/device"+w.at+"/pages/"+w.page1(), 403)
	says("GET", "/device/api/copies", 404)
}
