package copies_test

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"slices"
	"strings"
	"testing"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

// The routes of a device without Git, in the words docs/api.md has for them: a
// server is right when it answers these as Core's own does.

// phone speaks to a server as one that knows only the documented form.
type phone struct {
	t   *testing.T
	srv *copiestest.Server
	tok string
}

func (d *phone) do(method, path string, in any) (int, []byte, http.Header) {
	d.t.Helper()
	var body io.Reader
	if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			d.t.Fatal(err)
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, d.srv.URL+path, body)
	if err != nil {
		d.t.Fatal(err)
	}
	req.Header.Set("Authorization", "Bearer "+d.tok)
	if in != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		d.t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body) // what came, when it was cut off
	return resp.StatusCode, b, resp.Header
}

type obj = map[string]any

func (d *phone) apply(sp *copiestest.Space, change string, files ...obj) (int, obj) {
	d.t.Helper()
	code, b, _ := d.do("POST", "/api/app/spaces/"+sp.ID+"/apply", obj{"form": 1, "change": change, "files": files})
	var out obj
	if err := json.Unmarshal(b, &out); err != nil {
		d.t.Fatalf("%d %s", code, b)
	}
	return code, out
}

// listing is what changes answered.
type listing struct {
	start, end obj
	files      map[string]obj // by path
	texts      map[string]string
}

func (d *phone) changes(sp *copiestest.Space, query string) (int, *listing) {
	d.t.Helper()
	code, b, h := d.do("GET", "/api/app/spaces/"+sp.ID+"/changes?"+query, nil)
	l := &listing{files: map[string]obj{}, texts: map[string]string{}}
	if code != 200 {
		if err := json.Unmarshal(b, &l.start); err != nil {
			d.t.Fatalf("%d %s", code, b)
		}
		return code, l
	}
	if ct := h.Get("Content-Type"); ct != "application/x-petalbook-changes" {
		d.t.Errorf("it is %q", ct)
	}
	in := bufio.NewReader(bytes.NewReader(b))
	for l.end == nil {
		line, err := in.ReadBytes('\n')
		if err != nil {
			return code, l // cut off
		}
		var o obj
		if err := json.Unmarshal(line, &o); err != nil {
			d.t.Fatalf("%v: %s", err, line)
		}
		switch {
		case l.start == nil:
			l.start = o
		case o["end"] == true:
			l.end = o
		default:
			p := o["path"].(string)
			l.files[p] = o
			if o["text"] == true {
				size, _ := o["size"].(float64)
				text := make([]byte, int(size))
				if _, err := io.ReadFull(in, text); err != nil {
					return code, l
				}
				if gitstore.BlobID(text) != o["blob"] {
					d.t.Errorf("%s is not what was announced", p)
				}
				l.texts[p] = string(text)
			}
		}
	}
	if rest, _ := io.ReadAll(in); len(rest) > 0 {
		d.t.Errorf("%d bytes after the last line", len(rest))
	}
	return code, l
}

func newPhone(t *testing.T) (*phone, *copiestest.Space) {
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Notes", "bo", false)
	return &phone{t, srv, srv.Token("bo")}, sp
}

func pageOf(id, title, body string) string {
	return fmt.Sprintf("---\nid: %s\ntitle: %s\n---\n%s\n", id, title, body)
}

// A phone from its first copy on: it takes the space in, writes, is answered,
// and reads what others wrote.
func TestContractAPhoneFromItsFirstCopy(t *testing.T) {
	t.Parallel()
	d, sp := newPhone(t)
	old := pageOf("AAAAAAAAA1", "Alpha", "a")
	code, a := d.apply(sp, "chg-1", obj{"page": "AAAAAAAAA1", "path": "Alpha.md", "content": old})
	if code != 200 {
		t.Fatalf("%d %v", code, a)
	}
	_, all := d.changes(sp, "")
	if all.end == nil || all.start["tip"] != a["commit"] || all.start["follows"] != false || all.texts["Alpha.md"] != old || all.files["Alpha.md"]["page"] != "AAAAAAAAA1" {
		t.Fatalf("%+v", all)
	}
	tip := all.start["tip"].(string)
	base := obj{"commit": tip, "path": "Alpha.md", "blob": all.files["Alpha.md"]["blob"]}

	// Another person's page has the name the phone gives a new one, and the
	// phone's edit is on what it had.
	theirs := pageOf("AAAAAAAAA2", "Beta", "theirs")
	if _, err := sp.Sp().Apply(t.Context(), space.Author{Name: "x", Email: "x@example.test"}, "web-1", []space.ApplyFile{{Page: "AAAAAAAAA2", Path: "Beta.md", Data: []byte(theirs)}}); err != nil {
		t.Fatal(err)
	}
	edit := pageOf("AAAAAAAAA1", "Alpha", "a\n\nfrom the phone")
	files := []obj{{"page": "AAAAAAAAA1", "path": "Alpha.md", "content": edit, "base": base},
		{"page": "AAAAAAAAA3", "path": "Beta.md", "content": pageOf("AAAAAAAAA3", "Beta", "mine")}}
	code, a = d.apply(sp, "chg-2", files...)
	if code != 200 || a["written"] != 2.0 {
		t.Fatalf("%d %v", code, a)
	}
	named := a["files"].([]any)
	if f := named[1].(obj); f["page"] != "AAAAAAAAA3" || f["path"] != "Beta 2.md" {
		t.Errorf("the taken name: %v", named)
	}
	// Sent again, with the record there and without: the same answer.
	for range 2 {
		if _, again := d.apply(sp, "chg-2", files...); fmt.Sprint(again["files"], again["commit"], again["written"]) != fmt.Sprint(a["files"], a["commit"], a["written"]) {
			t.Errorf("%v\nand then %v", a, again)
		}
		d.srv.ForgetApplies()
	}
	_, l := d.changes(sp, "since="+tip+"&change=chg-2&ask="+tip+","+strings.Repeat("b", 40))
	if l.start["follows"] != true || l.start["change"] != a["commit"] || fmt.Sprint(l.start["asked"]) != "["+tip+"]" {
		t.Errorf("%v", l.start)
	}
	if len(l.files) != 3 || l.texts["Beta.md"] != theirs || l.texts["Alpha.md"] != edit || !strings.Contains(l.texts["Beta 2.md"], "mine") {
		t.Errorf("%v", l.files)
	}
	if _, l := d.changes(sp, "contents=none"); len(l.texts) != 0 || l.files["Beta 2.md"]["blob"] == nil || l.end["bytes"] != 0.0 {
		t.Errorf("%+v", l)
	}
	if _, l := d.changes(sp, "since="+l.start["tip"].(string)+"&also=AAAAAAAAA1,AAAAAAAAA9"); l.texts["Alpha.md"] != edit || l.files[""]["page"] != "AAAAAAAAA9" || l.files[""]["deleted"] != true {
		t.Errorf("%+v", l.files)
	}
}

// The server was put back to an older state: it says so, and a change whose
// commit went with it is not said to be there, not even by the record of its
// answer.
func TestContractAServerThatWentBack(t *testing.T) {
	t.Parallel()
	d, sp := newPhone(t)
	old := sp.Tip()
	text := pageOf("AAAAAAAAA1", "Alpha", "written once")
	file := obj{"page": "AAAAAAAAA1", "path": "Alpha.md", "content": text}
	_, a := d.apply(sp, "chg-1", file)
	gone := a["commit"].(string)
	sp.Rewind(old)
	if _, err := sp.Sp().Apply(t.Context(), space.Author{Name: "x", Email: "x@example.test"}, "web-1", []space.ApplyFile{{Page: "AAAAAAAAA8", Path: "Other.md", Data: []byte(pageOf("AAAAAAAAA8", "Other", "o"))}}); err != nil {
		t.Fatal(err)
	}
	_, l := d.changes(sp, "since="+gone+"&change=chg-1&ask="+gone+","+old)
	if l.start["follows"] != false || l.start["change"] != nil || fmt.Sprint(l.start["asked"]) != "["+old+"]" || len(l.files) != 0 || l.end == nil {
		t.Errorf("%+v", l)
	}
	if code, l := d.changes(sp, "at="+gone); code != 409 || l.start["error"] != "at_unknown" {
		t.Errorf("%d %v", code, l.start)
	}
	// Sent again, it is written again.
	if code, b := d.apply(sp, "chg-1", file); code != 200 || b["commit"] == gone {
		t.Errorf("%d %v", code, b)
	}
	if _, l := d.changes(sp, ""); l.texts["Alpha.md"] != text {
		t.Errorf("the text is not on the server: %v", l.files)
	}
	// A base that went is named, and nothing is written.
	tip := sp.Tip()
	code, b := d.apply(sp, "chg-2",
		obj{"page": "AAAAAAAAA1", "path": "Alpha.md", "content": text + "x\n", "base": obj{"commit": gone, "path": "Alpha.md", "blob": gitstore.BlobID([]byte(text))}},
		obj{"page": "AAAAAAAAA2", "path": "New.md", "content": pageOf("AAAAAAAAA2", "New", "n")})
	if code != 409 || b["error"] != "base_unknown" || fmt.Sprint(b["files"]) != "[map[page:AAAAAAAAA1 path:Alpha.md]]" || sp.Tip() != tip {
		t.Errorf("%d %v", code, b)
	}
}

// Who may not read gets no line of it.
func TestContractChangesRefused(t *testing.T) {
	t.Parallel()
	d, sp := newPhone(t)
	for state, want := range map[string]string{"off": "403 feature_off", "": "404 not_found", "disabled": "403 space_disabled", "restoring": "503 restoring", "readonly": "200", "ok": "200"} {
		d.srv.Grant("bo", sp.ID, state)
		code, l := d.changes(sp, "")
		got := fmt.Sprint(code)
		if code != 200 {
			got += " " + l.start["error"].(string)
		}
		if got != want {
			t.Errorf("%q: %s, want %s", state, got, want)
		}
	}
	d.srv.Grant("bo", sp.ID, "ok")
	for _, q := range []string{"since=HEAD", "at=x", "contents=some", "also=..", "ask=abc", "change=" + url.QueryEscape("a b")} {
		if code, l := d.changes(sp, q); code != 400 || l.start["error"] != "invalid" {
			t.Errorf("%s: %d %v", q, code, l.start)
		}
	}
	d.srv.Next(copiestest.Changes, copiestest.Fault{Cut: true})
	if _, l := d.changes(sp, ""); l.end != nil {
		t.Error("cut off, and it has its last line")
	}
	if !slices.Contains(d.srv.Seen(), "GET /api/app/spaces/"+sp.ID+"/changes?") {
		t.Error(d.srv.Seen())
	}
}

// Heads says how the access was lost, where the server knows it, and nothing to
// somebody who never had a copy.
func TestContractHeadsSayWhy(t *testing.T) {
	t.Parallel()
	d, sp := newPhone(t)
	ask := func() (obj, copies.Head) {
		t.Helper()
		code, b, _ := d.do("POST", "/api/app/copies/heads", obj{"spaces": []obj{{"id": sp.ID, "unsent": 0}}})
		var out struct{ Spaces []obj }
		if err := json.Unmarshal(b, &out); err != nil || code != 200 {
			t.Fatalf("%d %s", code, b)
		}
		h, err := copies.NewUpstream(d.srv.URL, &secret{[]string{d.tok}}).Heads(t.Context(), []copies.Ask{{Space: sp.ID}})
		if err != nil {
			t.Fatal(err)
		}
		return out.Spaces[0], h[0]
	}
	if o, h := ask(); o["state"] != "ok" || o["reason"] != nil || h.Reason != "" {
		t.Errorf("%v %+v", o, h)
	}
	d.srv.Unshare("bo", sp.ID, copies.UnsharedMembership)
	if o, h := ask(); o["state"] != "gone" || o["reason"] != nil || h.Reason != "" {
		t.Errorf("a stranger: %v %+v", o, h)
	}
	d.srv.Grant("bo", sp.ID, "ok")
	if code, b, _ := d.do("PUT", "/api/app/copies/"+sp.ID, obj{"install": "i1", "deviceName": "phone"}); code/100 != 2 {
		t.Fatalf("%d %s", code, b)
	}
	for _, reason := range []string{copies.UnsharedMembership, copies.UnsharedSpace, ""} {
		d.srv.Unshare("bo", sp.ID, reason)
		o, h := ask()
		if said, _ := o["reason"].(string); o["state"] != "unshared" || said != reason || h != (copies.Head{Space: sp.ID, State: copies.HeadUnshared, Reason: reason}) {
			t.Errorf("%q: %v %+v", reason, o, h)
		}
	}
}

// The form of apply has a number, and one that a server does not know changes
// nothing there.
func TestContractTheFormOfApply(t *testing.T) {
	t.Parallel()
	d, sp := newPhone(t)
	tip := sp.Tip()
	for _, form := range []any{nil, 0, copies.ApplyForm + 1} {
		code, b, _ := d.do("POST", "/api/app/spaces/"+sp.ID+"/apply", obj{"form": form, "change": "chg-1", "files": []obj{{"page": "AAAAAAAAA1", "path": "A.md", "content": pageOf("AAAAAAAAA1", "A", "a")}}})
		if code != 400 || !strings.Contains(string(b), `"form_unknown"`) || sp.Tip() != tip {
			t.Errorf("%v: %d %s", form, code, b)
		}
	}
}
