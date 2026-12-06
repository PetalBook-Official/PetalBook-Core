package localapi

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// patternReader is n bytes of a repeating pattern, made as they are read: the
// test itself never holds the body.
type patternReader struct{ left int64 }

func (p *patternReader) Read(b []byte) (int, error) {
	if p.left <= 0 {
		return 0, io.EOF
	}
	if int64(len(b)) > p.left {
		b = b[:p.left]
	}
	for i := range b {
		b[i] = byte(p.left + int64(i))
	}
	p.left -= int64(len(b))
	return len(b), nil
}

func upload(t *testing.T, h http.Handler, pageID, name string, body io.Reader, length int64) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest("POST", "/api/spaces/default/pages/"+pageID+"/assets?name="+name, body)
	r.Host = "127.0.0.1:8080"
	r.ContentLength = length
	r.Header.Set("Content-Type", "application/octet-stream")
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

// nothingStored fails the test when the space holds an attachment or an
// upload in progress.
func nothingStored(t *testing.T, sp *space.Space) {
	t.Helper()
	for _, dir := range []string{filepath.Join(sp.Root(), "assets"), filepath.Join(sp.StateDir(), "uploads")} {
		filepath.WalkDir(dir, func(p string, d os.DirEntry, err error) error {
			if err == nil && !d.IsDir() {
				t.Errorf("left behind: %s", p)
			}
			return nil
		})
	}
}

type brokenBody struct{ n int }

func (b *brokenBody) Read(p []byte) (int, error) {
	if b.n <= 0 {
		return 0, io.ErrUnexpectedEOF
	}
	k := min(len(p), b.n)
	b.n -= k
	return k, nil
}

// The limit and the errors are the ones of a body read whole: a body that is
// too large (declared or not), a body that breaks, one that is empty.
func TestUploadRefusalsLeaveNothing(t *testing.T) {
	l := local(t, LocalOptions{MaxUpload: 256 << 10})
	sp := l.opt.Space
	p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Doc"}}, Body: "x\n"})
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		name   string
		body   io.Reader
		length int64
		status int
		code   string
	}{
		{"too large, declared", &patternReader{left: 1 << 20}, 1 << 20, 413, "file_too_large"},
		{"too large, not declared", &patternReader{left: 1 << 20}, -1, 413, "file_too_large"},
		{"too large by one", &patternReader{left: 256<<10 + 1}, -1, 413, "file_too_large"},
		{"broken", &brokenBody{n: 200 << 10}, -1, 400, "invalid"},
		{"empty", &patternReader{}, -1, 400, "invalid"},
	} {
		w := upload(t, l, p.ID, "f.bin", c.body, c.length)
		var got struct{ Error string }
		json.Unmarshal(w.Body.Bytes(), &got)
		if w.Code != c.status || got.Error != c.code {
			t.Errorf("%s: %d %s", c.name, w.Code, w.Body.String())
		}
		nothingStored(t, sp)
	}
	// Exactly the limit goes in.
	if w := upload(t, l, p.ID, "f.bin", &patternReader{left: 256 << 10}, -1); w.Code != http.StatusCreated {
		t.Errorf("a file of the limit: %d %s", w.Code, w.Body.String())
	}
}

// The memory an upload takes does not grow with the file: 64 MiB goes through
// the handler and into the space, and the bytes allocated on the way are a
// small part of that.
func TestAnUploadIsNotReadWholeIntoMemory(t *testing.T) {
	const size = 64 << 20
	l := local(t, LocalOptions{MaxUpload: 256 << 20})
	sp := l.opt.Space
	p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Doc"}}, Body: "x\n"})
	if err != nil {
		t.Fatal(err)
	}
	var before, after runtime.MemStats
	runtime.GC()
	runtime.ReadMemStats(&before)
	w := upload(t, l, p.ID, "big.bin", &patternReader{left: size}, size)
	runtime.ReadMemStats(&after)
	if w.Code != http.StatusCreated {
		t.Fatalf("%d %s", w.Code, w.Body.String())
	}
	var got struct {
		Path string `json:"path"`
		Size int64  `json:"size"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || got.Size != size {
		t.Fatalf("%v %+v", err, got)
	}
	if st, err := os.Stat(filepath.Join(sp.Root(), filepath.FromSlash(strings.TrimPrefix(got.Path, "/")))); err != nil || st.Size() != size {
		t.Fatalf("the stored file: %v %v", st, err)
	}
	if n := after.TotalAlloc - before.TotalAlloc; n > size/4 {
		t.Errorf("a %d MiB upload allocated %d MiB", size>>20, n>>20)
	}
}
