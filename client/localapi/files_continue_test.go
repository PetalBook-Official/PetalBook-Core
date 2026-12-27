package localapi

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// A download that was cut goes on where it stopped, also of a file made a
// moment ago: a client trusts a date for that only when it is a minute old.
func TestACutDownloadOfAJustMadeFileGoesOn(t *testing.T) {
	l := local(t, LocalOptions{})
	sp := l.opt.Space
	p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Doc"}}, Body: "x\n"})
	if err != nil {
		t.Fatal(err)
	}
	up := upload(t, l, p.ID, "data.bin", strings.NewReader("0123456789"), -1)
	var made struct{ Path string }
	if err := json.Unmarshal(up.Body.Bytes(), &made); err != nil || made.Path == "" {
		t.Fatalf("upload: %d %s", up.Code, up.Body.String())
	}
	get := func(headers ...string) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest("GET", "/api/spaces/default/files"+made.Path, nil)
		r.Host = "127.0.0.1:8080"
		for i := 0; i < len(headers); i += 2 {
			r.Header.Set(headers[i], headers[i+1])
		}
		w := httptest.NewRecorder()
		l.ServeHTTP(w, r)
		return w
	}
	want := func(what string, w *httptest.ResponseRecorder, code int, body string) {
		t.Helper()
		if w.Code != code || w.Body.String() != body {
			t.Errorf("%s: %d %q, want %d %q", what, w.Code, w.Body.String(), code, body)
		}
	}
	first := get()
	want("whole", first, 200, "0123456789")
	tag := first.Header().Get("ETag")
	if len(tag) < 3 || !strings.HasPrefix(tag, `"`) {
		t.Fatalf("ETag = %q, want a strong one", tag)
	}
	if first.Header().Get("Last-Modified") == "" {
		t.Error("no Last-Modified")
	}
	want("the rest", get("Range", "bytes=4-", "If-Range", tag), 206, "456789")
	want("not modified", get("If-None-Match", tag), 304, "")

	// Another file in its place, of the same size and date: the rest of it is
	// not the rest of the first.
	full := filepath.Join(sp.Root(), filepath.FromSlash(made.Path))
	st, err := os.Stat(full)
	if err != nil {
		t.Fatal(err)
	}
	put := func(content string) {
		t.Helper()
		if err := os.WriteFile(full+".new", []byte(content), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Rename(full+".new", full); err != nil {
			t.Fatal(err)
		}
	}
	put("abcdefghij")
	if err := os.Chtimes(full, st.ModTime(), st.ModTime()); err != nil {
		t.Fatal(err)
	}
	if knowsInode(st) {
		want("replaced, same date", get("Range", "bytes=4-", "If-Range", tag), 200, "abcdefghij")
	}
	put("ABCDEFGHIJKL")
	want("replaced", get("Range", "bytes=4-", "If-Range", tag), 200, "ABCDEFGHIJKL")
}

func knowsInode(st os.FileInfo) bool { return inodeOf(st) != 0 }
