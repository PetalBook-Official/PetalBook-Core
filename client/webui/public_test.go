package webui

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/fstest"
)

const page = "<!doctype html><html><head><title>app</title></head><body><div id=\"root\"></div></body></html>"

func pageFS() fstest.MapFS {
	return fstest.MapFS{"index.html": {Data: []byte(page)}, "favicon.svg": {Data: []byte("<svg/>")}}
}

func TestPublicDataGoesIntoThePage(t *testing.T) {
	value := `{"a":"</script><script>alert(1)</script> & \u2028 ` + "\u2029" + `"}`
	h := New(pageFS(), WithPublicData(func(*http.Request) []byte { return []byte(value) }))
	rec := do(h, "GET", "/login")
	body := rec.Body.String()
	start := `<script type="application/json" id="pb-public">`
	i := strings.Index(body, start)
	if rec.Code != 200 || i < 0 || i > strings.Index(body, "</head>") {
		t.Fatalf("%d %q", rec.Code, body)
	}
	data, _, _ := strings.Cut(body[i+len(start):], "</script>")
	if strings.ContainsAny(data, "<>&\u2028\u2029") || strings.Count(body, "<script") != 1 {
		t.Errorf("not escaped: %q", data)
	}
	// The policy is the one of the page without data.
	if got := rec.Header().Get("Content-Security-Policy"); got != indexCSP {
		t.Errorf("policy %q", got)
	}
	// Files are what they were.
	if got := do(h, "GET", "/favicon.svg").Body.String(); got != "<svg/>" {
		t.Errorf("file %q", got)
	}
}

func TestPublicDataIsPartOfTheETag(t *testing.T) {
	value := `{"links":1}`
	h := New(pageFS(), WithPublicData(func(*http.Request) []byte { return []byte(value) }))
	tag := func() string { return do(h, "GET", "/").Header().Get("ETag") }
	first := tag()
	if first == "" || tag() != first {
		t.Fatalf("unstable %q", first)
	}
	req := httptest.NewRequest("GET", "/", nil)
	req.Header.Set("If-None-Match", first)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusNotModified {
		t.Errorf("same value: %d", rec.Code)
	}
	value = `{"links":2}`
	second := tag()
	if second == first {
		t.Error("another value, the same tag")
	}
	value = `{"links":1}`
	if tag() != first {
		t.Error("the value again, another tag")
	}
}

func TestPublicDataPerRequestAndNone(t *testing.T) {
	h := New(pageFS(), WithPublicData(func(r *http.Request) []byte {
		if r.Host == "none.test" {
			return nil
		}
		return []byte(`{"host":"` + r.Host + `"}`)
	}))
	get := func(host string) (string, string) {
		req := httptest.NewRequest("GET", "/", nil)
		req.Host = host
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, req)
		b, _ := io.ReadAll(rec.Body)
		return string(b), rec.Header().Get("ETag")
	}
	a, _ := get("a.test")
	b, _ := get("b.test")
	again, _ := get("a.test")
	if strings.Contains(b, "a.test") || !strings.Contains(b, "b.test") || a != again {
		t.Errorf("a %q\nb %q", a, b)
	}
	// No data: the page byte for byte as without the option, its tag too.
	plain := do(New(pageFS()), "GET", "/")
	none, tag := get("none.test")
	if none != page || plain.Body.String() != page || tag != plain.Header().Get("ETag") {
		t.Errorf("no data: %q %q", none, tag)
	}
	head := do(h, "HEAD", "/")
	if head.Code != 200 || head.Body.Len() != 0 {
		t.Errorf("head %d", head.Code)
	}
}

// A page without a head still has its data; a great many values do not grow what is kept without end.
func TestPublicDataBounds(t *testing.T) {
	n := 0
	h := New(app(), WithPublicData(func(*http.Request) []byte { n++; return []byte(`{"n":` + strings.Repeat("1", 1+n%700) + `}`) })).(*handler)
	for range 2000 {
		if rec := do(h, "GET", "/"); !strings.Contains(rec.Body.String(), `id="pb-public"`) {
			t.Fatal(rec.Body.String())
		}
	}
	if got := len(h.pages); got > maxPages {
		t.Errorf("%d pages kept", got)
	}
}
