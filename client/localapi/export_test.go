package localapi

import (
	"archive/zip"
	"bytes"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// fetch is a GET whose body is kept (a view as a person and the like come as headers).
func fetch(t *testing.T, h http.Handler, path string, headers ...string) (int, string, http.Header) {
	t.Helper()
	r := httptest.NewRequest("GET", path, nil)
	r.Host = "127.0.0.1:8080"
	for i := 0; i+1 < len(headers); i += 2 {
		r.Header.Set(headers[i], headers[i+1])
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w.Code, w.Body.String(), w.Header()
}

func TestTheEngineExportsAPageAFolderAndASpace(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	sp := l.opt.Space
	a, err := sp.Create(space.Author{}, space.CreateInput{Folder: "Tang", Meta: page.Meta{{Key: "title", Value: "暮雪 snow"}}, Body: "plain text\n"})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Root"}}, Body: "x"}); err != nil {
		t.Fatal(err)
	}
	base := "/api/spaces/default/export"

	// The plan, then the file: a page as Markdown is the file itself.
	code, body, _ := fetch(t, l, base+"/plan?page="+a.ID+"&format=md")
	if code != 200 || !strings.Contains(body, `"mode":"stream"`) || !strings.Contains(body, `"type":"text/markdown"`) || !strings.Contains(body, `"files":1`) {
		t.Fatalf("plan: %d %s", code, body)
	}
	code, body, h := fetch(t, l, base+"?page="+a.ID+"&format=md")
	if code != 200 || !strings.Contains(body, "plain text") {
		t.Fatalf("page: %d %s", code, body)
	}
	cd := h.Get("Content-Disposition")
	if !strings.HasPrefix(cd, "attachment; ") || !strings.Contains(cd, `filename="__ snow.md"`) || !strings.Contains(cd, "filename*=UTF-8''"+url.PathEscape("暮雪")+"%20snow.md") {
		t.Errorf("Content-Disposition = %q", cd)
	}
	if h.Get("Content-Type") != "text/markdown; charset=utf-8" || h.Get("X-Content-Type-Options") != "nosniff" {
		t.Errorf("headers = %v", h)
	}

	// A folder and the whole space are zips.
	for _, q := range []string{"?folder=Tang&format=md", "?folder=&format=md", "?folder=&format=site"} {
		code, body, h = fetch(t, l, base+q)
		if code != 200 || h.Get("Content-Type") != "application/zip" {
			t.Fatalf("%s: %d %s", q, code, h)
		}
		if _, err := zip.NewReader(bytes.NewReader([]byte(body)), int64(len(body))); err != nil {
			t.Errorf("%s: not a zip: %v", q, err)
		}
	}

	// What is not asked rightly or is not there.
	for q, want := range map[string]int{
		"?format=md":                           400,
		"?page=" + a.ID:                        400,
		"?page=" + a.ID + "&folder=&format=md": 400,
		"?page=" + a.ID + "&format=site":       400,
		"?folder=&format=html":                 400,
		"?page=01ZZZZZZZZ&format=md":           404,
		"?folder=Missing&format=md":            404,
	} {
		if code, body, _ := fetch(t, l, base+q); code != want {
			t.Errorf("%s: %d %s, want %d", q, code, body, want)
		}
	}
	// A view as a person is the server's: the engine refuses it, as it does for every route that is not viewable.
	if code, _, _ := fetch(t, l, base+"?folder=&format=md", ViewAsHeader, "x"); code != 403 {
		t.Errorf("view as: %d", code)
	}
}
