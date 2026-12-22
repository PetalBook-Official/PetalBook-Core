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

// A file is saved under the name it came with: the digits the store adds to an
// attachment's name are not part of it. The rest of the headers stays as it is.
func TestAFileIsSentUnderItsOwnName(t *testing.T) {
	l := local(t, LocalOptions{})
	sp := l.opt.Space
	p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Doc"}}, Body: "x\n"})
	if err != nil {
		t.Fatal(err)
	}
	get := func(path string) (*httptest.ResponseRecorder, string) {
		t.Helper()
		r := httptest.NewRequest("GET", "/api/spaces/default/files"+path, nil)
		r.Host = "127.0.0.1:8080"
		w := httptest.NewRecorder()
		l.ServeHTTP(w, r)
		if w.Code != 200 {
			t.Fatalf("GET %s: %d %s", path, w.Code, w.Body.String())
		}
		return w, w.Header().Get("Content-Disposition")
	}
	for _, c := range []struct{ given, want string }{
		{"rich.rtf", "attachment; filename*=UTF-8''rich.rtf"},
		{"Plan.DOCX", "attachment; filename*=UTF-8''Plan.docx"},
		{"notes-deadbeef.zip", "attachment; filename*=UTF-8''notes-deadbeef.zip"},
		{"Makefile", "attachment; filename*=UTF-8''Makefile"},
		{"manual.pdf", "inline; filename*=UTF-8''manual.pdf"},
	} {
		up := upload(t, l, p.ID, c.given, strings.NewReader("content of "+c.given), -1)
		var got struct{ Path string }
		if err := json.Unmarshal(up.Body.Bytes(), &got); err != nil || got.Path == "" {
			t.Fatalf("upload %s: %d %s", c.given, up.Code, up.Body.String())
		}
		w, disposition := get(got.Path)
		if disposition != c.want {
			t.Errorf("%s: Content-Disposition = %q, want %q", c.given, disposition, c.want)
		}
		if strings.HasPrefix(c.want, "attachment") {
			if ct := w.Header().Get("Content-Type"); ct != "application/octet-stream" {
				t.Errorf("%s: Content-Type = %q", c.given, ct)
			}
			if csp := w.Header().Get("Content-Security-Policy"); csp != fileCSP {
				t.Errorf("%s: Content-Security-Policy = %q", c.given, csp)
			}
		}
	}
	// A file the store did not name keeps its whole name, wherever it is.
	for _, rel := range []string{"files/scan-20241225.zip", "assets/loose-20241225.zip", "assets/" + p.ID + "/-0123abcd.zip"} {
		full := filepath.Join(sp.Root(), filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(full), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(full, []byte("z"), 0o644); err != nil {
			t.Fatal(err)
		}
		name := filepath.Base(full)
		if _, disposition := get("/" + rel); disposition != "attachment; filename*=UTF-8''"+name {
			t.Errorf("%s: Content-Disposition = %q", rel, disposition)
		}
	}
}
