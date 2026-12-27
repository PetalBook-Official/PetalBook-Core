package phone

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"maps"
	"net/http/httptest"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/client/localapi"
	"petalbook.app/core/client/localstate"
	"petalbook.app/core/engine/space"
)

// ago is a clock that can be set back: a cleanup takes only files of some age.
type ago struct{ d atomic.Int64 }

func (a *ago) now() time.Time        { return time.Now().Add(-time.Duration(a.d.Load())) }
func (a *ago) set(d time.Duration)   { a.d.Store(int64(d)) }
func (a *ago) own(t *testing.T) *own { return a.at(t, filepath.Join(t.TempDir(), "Pages")) }
func (a *ago) at(t *testing.T, dir string) *own {
	t.Helper()
	o := &own{dir: dir, now: a.now}
	o.start(t)
	return o
}

const days = 24 * time.Hour

// save writes a page over, with another title when that is not "".
func (o *own) save(t *testing.T, at, id, title, body string) {
	t.Helper()
	p := o.ok(t, "GET", at+"/pages/"+id, nil)
	meta := p["meta"].(obj)
	if title != "" {
		meta["title"] = title
	}
	o.ok(t, "PUT", at+"/pages/"+id, obj{"baseRev": p["rev"], "meta": meta, "body": body})
}

// versions are the texts of the versions of a page, the newest first, "-" for one that
// has none.
func (o *own) versions(t *testing.T, at, id string) (out []string) {
	t.Helper()
	next := ""
	for {
		h := o.ok(t, "GET", at+"/pages/"+id+"/history?limit=100&cursor="+next, nil)
		for _, it := range h["items"].([]any) {
			if v := it.(obj); v["change"] == "delete" {
				out = append(out, "-")
			} else {
				out = append(out, o.ok(t, "GET", at+"/pages/"+id+"/versions/"+v["commit"].(string), nil)["body"].(string))
			}
		}
		if next = h["next"].(string); next == "" {
			return out
		}
	}
}

func (o *own) removed(t *testing.T, at string) (paths []string) {
	t.Helper()
	for _, it := range o.ok(t, "GET", at+"/attachments/removed", nil)["items"].([]any) {
		paths = append(paths, it.(obj)["path"].(string))
	}
	slices.Sort(paths)
	return paths
}

// What the web asks about older versions and removed attachments is answered as the
// local mode of the desktop answers it, whose pages are in Git, but for the author.
func TestVersionsAreAnsweredAsOnTheDesktop(t *testing.T) {
	t.Parallel()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	const picture = "old-92b2fa58.png" // as the phone names what is added as old.png
	type host struct {
		at    string
		do    func(method, path string, body any) (int, []byte)
		old   func(page string) // adds an attachment, a month ago
		flush func()            // the desktop commits later
	}
	root := filepath.Join(t.TempDir(), "space")
	sp, err := space.Open(space.Options{Root: root, Name: "Notes", CommitIdle: time.Hour, CommitMax: 2 * time.Hour})
	if err != nil {
		t.Fatal(err)
	}
	defer sp.Close()
	st, err := localstate.Open(t.Context(), filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer st.Close()
	api, err := localapi.NewLocal(t.Context(), localapi.LocalOptions{Space: sp, State: st})
	if err != nil {
		t.Fatal(err)
	}
	defer api.Close()
	desktop := host{at: "/api/spaces/" + localapi.LocalSpaceID,
		do: func(method, path string, body any) (int, []byte) {
			var in io.Reader
			if body != nil {
				b, _ := json.Marshal(body)
				in = bytes.NewReader(b)
			}
			r := httptest.NewRequest(method, path, in)
			r.Host = "127.0.0.1:8080"
			r.Header.Set("Content-Type", "application/json")
			w := httptest.NewRecorder()
			api.ServeHTTP(w, r)
			return w.Code, w.Body.Bytes()
		},
		flush: func() {
			if err := sp.Flush(); err != nil {
				t.Fatal(err)
			}
		},
		old: func(page string) {
			dir := filepath.Join(root, "assets", page)
			if err := os.MkdirAll(dir, 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(dir, picture), []byte("a picture"), 0o644); err != nil {
				t.Fatal(err)
			}
			day := "--date=" + time.Now().Add(-30*days).UTC().Format(time.RFC3339)
			gitIn(t, root, "add", "-A")
			cmd := exec.Command("git", "-c", "user.name=T", "-c", "user.email=t@example.test", "commit", "-qm", "old", day)
			cmd.Dir, cmd.Env = root, append(os.Environ(), "GIT_COMMITTER_DATE="+strings.TrimPrefix(day, "--date="))
			if out, err := cmd.CombinedOutput(); err != nil {
				t.Fatalf("%v\n%s", err, out)
			}
		}}
	var clock ago
	o := clock.own(t)
	phone := host{at: o.first(t), flush: func() {},
		do: func(method, path string, body any) (int, []byte) {
			var in []byte
			if body != nil {
				in, _ = json.Marshal(body)
			}
			r, err := o.l.Handle(t.Context(), Request{Method: method, Path: "/device" + path, Header: map[string]string{"content-type": "application/json"}, Body: in})
			if err != nil {
				t.Fatal(err)
			}
			defer r.Body.Close()
			b, _ := io.ReadAll(r.Body)
			return r.Status, b
		},
		old: func(page string) {
			clock.set(30 * days)
			at := o.first(t)
			o.ok(t, "POST", at+"/pages/"+page+"/assets?name=old.png", o.send(t, at, "old", []byte("a picture")))
			clock.set(0)
		}}

	// told is what a host answers to the same requests, but for what is its own.
	told := func(h host) (out []string) {
		var last obj
		names := map[string]string{}
		tell := func(what, method, path string, body any) obj {
			code, raw := h.do(method, h.at+path, body)
			last = obj{}
			if len(raw) > 0 {
				if err := json.Unmarshal(raw, &last); err != nil {
					t.Fatalf("%s: %d %s", what, code, raw)
				}
			}
			said := string(raw)
			for _, re := range []string{`"(time|removedAt|since|rev|updated|created|next)":"[^"]+"`, `"(author|removedBy)":"[^"]*"`} {
				said = regexp.MustCompile(re).ReplaceAllStringFunc(said, func(s string) string { return s[:strings.Index(s, ":")] + `:"…"` })
			}
			said = regexp.MustCompile(`[0-9a-f]{40}`).ReplaceAllString(said, "COMMIT")
			for id, name := range names {
				said = strings.ReplaceAll(said, id, name)
			}
			out = append(out, fmt.Sprintf("%s: %d %s", what, code, strings.TrimSpace(said)))
			return last
		}
		quiet := func(method, path string, body any) obj {
			t.Helper()
			code, raw := h.do(method, h.at+path, body)
			if code > 299 {
				t.Fatalf("%s %s: %d %s", method, path, code, raw)
			}
			h.flush()
			got := obj{}
			json.Unmarshal(raw, &got)
			return got
		}
		id := quiet("POST", "/pages", obj{"folder": "", "meta": obj{"title": "One"}, "body": "first\n"})["id"].(string)
		names[id] = "PAGE"
		save := func(title, body string) {
			p := quiet("GET", "/pages/"+id, nil)
			meta := p["meta"].(obj)
			meta["title"] = title
			quiet("PUT", "/pages/"+id, obj{"baseRev": p["rev"], "meta": meta, "body": body})
		}
		save("One", "second\n")
		save("One", "third\n")
		quiet("POST", "/pages/"+id+"/move", obj{"folder": "Garden"})
		at := "/pages/" + id
		items := tell("history", "GET", at+"/history", nil)["items"].([]any)
		first := tell("the first version", "GET", at+"/versions/"+items[len(items)-1].(obj)["commit"].(string), nil)
		next, _ := tell("a part of the history", "GET", at+"/history?limit=2", nil)["next"].(string)
		tell("the next part", "GET", at+"/history?limit=2&cursor="+next, nil)
		tell("no cursor", "GET", at+"/history?cursor=garbage", nil)
		tell("no version", "GET", at+"/versions/"+strings.Repeat("0", 40), nil)
		tell("no commit", "GET", at+"/versions/nothing", nil)
		tell("no page", "GET", "/pages/0123456789/history", nil)
		save("One", first["body"].(string)) // as the page puts an older version back
		tell("after it is back", "GET", at+"/history", nil)

		h.old(id)
		file := "assets/" + id + "/" + picture
		tell("the checks", "GET", "/checks", nil)
		tell("a try", "POST", "/attachments/cleanup", obj{"all": true, "dryRun": true})
		tell("removed", "POST", "/attachments/cleanup", obj{"all": true})
		tell("the removed", "GET", "/attachments/removed", nil)
		tell("its address", "GET", "/files/assets/"+id+"/gone.png", nil)
		tell("back", "POST", "/attachments/restore", obj{"paths": []string{file}})
		tell("back twice", "POST", "/attachments/restore", obj{"paths": []string{file}})
		tell("never removed", "POST", "/attachments/restore", obj{"paths": []string{"assets/x.png"}})
		tell("none removed", "GET", "/attachments/removed", nil)

		quiet("DELETE", at, nil)
		tell("the history of a deleted page", "GET", at+"/history", nil)
		return out
	}
	want, got := told(desktop), told(phone)
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("the desktop: %s\nthe phone:   %s", want[i], got[i])
		}
	}
	// The differences: the desktop's versions have the name in Git, and it commits later,
	// so that a new title and the file's new name are one version there.
	id := o.make(t, phone.at, "Mine", "x\n")
	if v := o.ok(t, "GET", phone.at+"/pages/"+id+"/history", nil)["items"].([]any)[0].(obj); v["author"] != "" || v["via"] != nil {
		t.Errorf("%v", v)
	}
	o.save(t, phone.at, id, "Yours", "x\n")
	var changes []string
	for _, it := range o.ok(t, "GET", phone.at+"/pages/"+id+"/history", nil)["items"].([]any) {
		changes = append(changes, it.(obj)["change"].(string)+" "+it.(obj)["path"].(string))
	}
	if !slices.Equal(changes, []string{"move Yours.md", "edit Mine.md", "add Mine.md"}) {
		t.Errorf("%q", changes)
	}
}

// A removed attachment is offered for 30 days. Its file goes after them, once changes on
// three later days say so too: the clock of one start can be ahead.
func TestARemovedAttachmentExpires(t *testing.T) {
	t.Parallel()
	var clock ago
	clock.set(60 * days)
	o := clock.own(t)
	at := o.first(t)
	id := o.make(t, at, "One", "x\n")
	add := func(name string) string {
		return o.ok(t, "POST", at+"/pages/"+id+"/assets?name="+name+".png", o.send(t, at, name, []byte("picture "+name)))["path"].(string)[1:]
	}
	early, late := add("early"), add("late")
	clock.set(40 * days)
	o.ok(t, "POST", at+"/attachments/cleanup", obj{"paths": []string{early}})
	clock.set(29 * days)
	o.ok(t, "POST", at+"/attachments/cleanup", obj{"paths": []string{late}})
	kept := func() (out []string) {
		for name, text := range under(t, filepath.Join(o.dir, "kept", filepath.Base(at), "removed"), nil) {
			if !strings.HasSuffix(name, "/") {
				out = append(out, text)
			}
		}
		slices.Sort(out)
		return out
	}
	clock.set(0)
	o.restart(t)
	if got := o.removed(t, at); !slices.Equal(got, []string{late}) {
		t.Errorf("%q", got)
	}
	o.refused(t, "POST", at+"/attachments/restore", obj{"paths": []string{early}}, 404, "not_found")
	if got := kept(); !slices.Equal(got, []string{"picture early", "picture late"}) {
		t.Errorf("kept with nothing changed since: %q", got)
	}
	for _, d := range []time.Duration{8, 5, 2} {
		clock.set(d * days)
		o.make(t, at, fmt.Sprint("Later ", int(d)), "x\n")
	}
	clock.set(0)
	o.restart(t)
	if got := o.removed(t, at); !slices.Equal(got, []string{late}) {
		t.Errorf("%q", got)
	}
	if got := kept(); !slices.Equal(got, []string{"picture late"}) {
		t.Errorf("kept: %q", got)
	}
	o.ok(t, "POST", at+"/attachments/restore", obj{"paths": []string{late}})
	if got := o.bytes(t, at+"/files/"+late); string(got) != "picture late" {
		t.Errorf("%q", got)
	}
}

// A backup is a copy of the folder of a paused app, without state/. On Android the one in
// the cloud is without the versions too: then they begin with the pages.
func TestABackup(t *testing.T) {
	t.Parallel()
	var clock ago
	clock.set(20 * days)
	o := clock.own(t)
	at := o.first(t)
	id := o.make(t, at, "One", "first\n")
	file := o.ok(t, "POST", at+"/pages/"+id+"/assets?name=a.png", o.send(t, at, "a", []byte("a picture")))["path"].(string)[1:]
	stays := o.ok(t, "POST", at+"/pages/"+id+"/assets?name=b.png", o.send(t, at, "b", []byte("another")))["path"].(string)[1:]
	o.save(t, at, id, "", "second ![b]("+stays+")\n")
	clock.set(0)
	o.ok(t, "POST", at+"/attachments/cleanup", obj{"all": true})
	p := o.ok(t, "GET", at+"/pages/"+id, nil)
	o.ok(t, "PUT", at+"/pages/"+id+"/draft", obj{"prev": "", "baseRev": p["rev"], "meta": p["meta"], "body": "typed last\n"})
	if err := o.l.Pause(t.Context()); err != nil {
		t.Fatal(err)
	}
	want := o.versions(t, at, id)
	if len(want) != 3 || want[0] != "typed last\n" {
		t.Fatalf("%q", want)
	}
	for _, versions := range []bool{true, false} {
		dir := filepath.Join(t.TempDir(), "Restored")
		if err := os.CopyFS(dir, os.DirFS(o.dir)); err != nil {
			t.Fatal(err)
		}
		if err := os.RemoveAll(filepath.Join(dir, "state")); err != nil {
			t.Fatal(err)
		}
		if !versions {
			if err := os.Remove(filepath.Join(dir, "kept", filepath.Base(at), "versions.db")); err != nil {
				t.Fatal(err)
			}
		}
		b := clock.at(t, dir)
		if got := b.texts(t, at); !maps.Equal(got, o.texts(t, at)) {
			t.Errorf("%v: %q", versions, got)
		}
		if got := b.bytes(t, at+"/files/"+stays); string(got) != "another" {
			t.Errorf("%v: %q", versions, got)
		}
		got := b.versions(t, at, id)
		if versions && !slices.Equal(got, want) || !versions && !slices.Equal(got, want[:1]) {
			t.Errorf("%v: the versions are %q", versions, got)
		}
		if versions {
			if got := b.removed(t, at); !slices.Equal(got, []string{file}) {
				t.Errorf("removed: %q", got)
			}
			b.ok(t, "POST", at+"/attachments/restore", obj{"paths": []string{file}})
			if got := b.bytes(t, at+"/files/"+file); string(got) != "a picture" {
				t.Errorf("%q", got)
			}
		}
		b.save(t, at, id, "", "goes on\n")
		if got := b.versions(t, at, id); got[0] != "goes on\n" || got[1] != want[0] {
			t.Errorf("%v: after a change: %q", versions, got)
		}
		b.close(t)
	}
}

// Versions of a later app are left alone, and so is their space: the answer says to
// update. The other spaces open.
func TestTheVersionsOfALaterApp(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	id := o.make(t, at, "One", "one\n")
	other := "/api/spaces/" + o.ok(t, "POST", "/api/spaces", obj{"name": "Other"})["id"].(string)
	o.make(t, other, "Else", "else\n")
	o.close(t)
	name := filepath.Join(o.dir, "kept", filepath.Base(at), "versions.db")
	was, err := os.ReadFile(name)
	if err != nil {
		t.Fatal(err)
	}
	later := bytes.Clone(was)
	later[63] = 99 // PRAGMA user_version, in the header
	if err := os.WriteFile(name, later, 0o600); err != nil {
		t.Fatal(err)
	}
	pages := func() map[string]string { return under(t, filepath.Join(o.dir, "spaces"), nil) }
	before := pages()
	o.start(t)
	for range 2 {
		var out localapi.ErrorBody
		if code := o.do(t, "GET", at+"/pages", nil, &out); code != 503 || out.Error != "unavailable" || !strings.Contains(out.Message, "Update the app") {
			t.Errorf("%d %+v", code, out)
		}
	}
	o.refused(t, "GET", at+"/pages/"+id, nil, 503, "unavailable")
	if got := o.texts(t, other); got["Else"] != "else\n" || len(o.list(t)) != 2 {
		t.Errorf("the other space: %q", got)
	}
	if err := o.l.Pause(context.Background()); err != nil {
		t.Error(err)
	}
	o.close(t)
	if b, err := os.ReadFile(name); err != nil || !bytes.Equal(b, later) || !maps.Equal(pages(), before) {
		t.Errorf("something was changed: %v", err)
	}
	if err := os.WriteFile(name, was, 0o600); err != nil { // the app is updated
		t.Fatal(err)
	}
	o.start(t)
	if got := o.versions(t, at, id); !slices.Equal(got, []string{"one\n"}) {
		t.Errorf("%q", got)
	}
}
