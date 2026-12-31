package export

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

// afar keeps attachments outside the space: what each try to open one answers
// is set by the test.
type afar struct {
	dir   string
	files map[string]string // by the path below assets/
	size  map[string]int64  // what Lookup says; len(files) when absent
	fail  map[string]int    // the tries that fail first; -1: all
	blind map[string]bool   // not in the table, though there
	tries map[string]int
	asked int
}

func (a *afar) Lookup(rel string) (space.AssetInfo, bool) {
	b, ok := a.files[rel]
	if !ok || a.blind[rel] {
		return space.AssetInfo{}, false
	}
	n := int64(len(b))
	if v, ok := a.size[rel]; ok {
		n = v
	}
	return space.AssetInfo{ID: gitstore.BlobID([]byte(b)), Size: n}, true
}
func (a *afar) Unknown(rel string) bool { return a.blind[rel] }
func (a *afar) Open(_ context.Context, rel string) (*os.File, space.AssetInfo, error) {
	b, ok := a.files[rel]
	if !ok {
		return nil, space.AssetInfo{}, space.ErrNotFound
	}
	a.tries[rel]++
	if n := a.fail[rel]; n < 0 || a.tries[rel] <= n {
		return nil, space.AssetInfo{}, &space.NotCachedError{Fetching: true}
	}
	p := filepath.Join(a.dir, strings.ReplaceAll(rel, "/", "_"))
	if err := os.WriteFile(p, []byte(b), 0o600); err != nil {
		return nil, space.AssetInfo{}, err
	}
	f, err := os.Open(p)
	return f, space.AssetInfo{ID: gitstore.BlobID([]byte(b)), Size: int64(len(b))}, err
}
func (a *afar) Direct() bool { return true }
func (a *afar) Put(context.Context, []space.AssetFile, gitstore.Identity, gitstore.Identity) error {
	return errors.New("not here")
}
func (a *afar) OpenPart(context.Context, string, space.AssetRange) (*space.AssetPart, error) {
	return nil, space.ErrNotPassed
}
func (a *afar) StatPart(_ context.Context, rel string) (space.AssetInfo, error) {
	a.asked++
	return space.AssetInfo{ID: gitstore.BlobID([]byte(a.files[rel])), Size: int64(len(a.files[rel]))}, nil
}

// farSpace has a page with a picture and a film, both kept elsewhere.
func farSpace(t *testing.T) (*space.Space, *space.Page, *afar) {
	t.Helper()
	sp := openSpace(t)
	p := newPage(t, sp, "", "Trip", "x")
	a := &afar{dir: t.TempDir(), files: map[string]string{p.ID + "/a.png": "PICTURE", p.ID + "/b.mp4": "FILM"},
		size: map[string]int64{}, fail: map[string]int{}, blind: map[string]bool{}, tries: map[string]int{}}
	sp.SetAssets(a)
	p = withBody(t, sp, p, "![a](/assets/"+p.ID+"/a.png)\n\n[b](/assets/"+p.ID+"/b.mp4)\n")
	return sp, p, a
}

func quick() *space.Retry {
	return &space.Retry{Pauses: []time.Duration{time.Millisecond, time.Millisecond}}
}

func holds(files map[string]string, content string) bool {
	for _, b := range files {
		if b == content {
			return true
		}
	}
	return false
}

var direct = Limits{MaxFiles: 2000, MaxBytes: 64 << 20}

func farRequests(p *space.Page) map[string]Request {
	return map[string]Request{
		"folder md": {Format: Markdown}, "site": {Format: Site},
		"page md": {Page: p.ID, Format: Markdown}, "page html": {Page: p.ID, Format: HTML},
	}
}

func TestAttachmentsKeptElsewhereAreInEveryExport(t *testing.T) {
	sp, p, a := farSpace(t)
	for name, req := range farRequests(p) {
		for _, lim := range []Limits{{}, direct} {
			// The first two tries for each fail.
			a.tries, a.fail = map[string]int{}, map[string]int{p.ID + "/a.png": 2, p.ID + "/b.mp4": 2}
			req.Retry = quick()
			ex, data := run(t, sp, req, lim)
			if ex.Mode != ModeStream {
				t.Errorf("%s: mode %s", name, ex.Mode)
				continue
			}
			files, names, _ := unzip(t, data)
			if !holds(files, "PICTURE") || !holds(files, "FILM") || len(ex.Missing()) != 0 {
				t.Errorf("%s: %v, missing %v", name, names, ex.Missing())
			}
		}
	}
}

func TestAnAttachmentThatCannotBeHadIsListed(t *testing.T) {
	sp, p, a := farSpace(t)
	a.fail[p.ID+"/b.mp4"] = -1
	for name, req := range farRequests(p) {
		a.tries = map[string]int{}
		req.Retry = quick()
		ex, data := run(t, sp, req, direct)
		files, names, _ := unzip(t, data)
		want := p.Path + ": assets/" + p.ID + "/b.mp4"
		if m := ex.Missing(); len(m) != 1 || m[0] != want {
			t.Errorf("%s: missing %q", name, m)
		}
		if a.tries[p.ID+"/b.mp4"] != 3 {
			t.Errorf("%s: %d tries", name, a.tries[p.ID+"/b.mp4"])
		}
		list := ""
		for n, b := range files {
			if strings.HasSuffix(n, "/"+MissingFile) {
				list = b
			}
		}
		if !strings.Contains(list, want+"\n") || !strings.Contains(list, "未能包含") || !holds(files, "PICTURE") {
			t.Errorf("%s: %v %q", name, names, list)
		}
	}
}

// A link to a file that does not exist is no file that is missing.
func TestALinkToNothingIsNotListed(t *testing.T) {
	sp, p, a := farSpace(t)
	delete(a.files, p.ID+"/b.mp4")
	a.blind[p.ID+"/b.mp4"] = true // and the backend cannot say so
	for name, req := range farRequests(p) {
		req.Retry = quick()
		ex, data := run(t, sp, req, Limits{})
		files, _, _ := unzip(t, data)
		if len(ex.Missing()) != 0 || !holds(files, "PICTURE") {
			t.Errorf("%s: missing %q", name, ex.Missing())
		}
	}
}

// A backend that does not have its whole table is asked for the file.
func TestAFileTheTableLacksIsExported(t *testing.T) {
	sp, p, a := farSpace(t)
	a.blind[p.ID+"/a.png"], a.blind[p.ID+"/b.mp4"] = true, true
	for name, req := range farRequests(p) {
		req.Retry = quick()
		_, data := run(t, sp, req, direct)
		if files, names, _ := unzip(t, data); !holds(files, "PICTURE") || !holds(files, "FILM") {
			t.Errorf("%s: %v", name, names)
		}
	}
}

func TestLimitsCountAttachmentsKeptElsewhere(t *testing.T) {
	sp, p, a := farSpace(t)
	film := p.ID + "/b.mp4"
	req := Request{Page: p.ID, Format: Markdown, Retry: quick()}
	lim := Limits{MaxFiles: 100, MaxBytes: 1000}
	// Known to be too large.
	a.files[film], a.size[film] = strings.Repeat("F", 5000), 5000
	if ex, _ := run(t, sp, req, lim); ex.Mode != ModeJob {
		t.Fatalf("mode %s", ex.Mode)
	}
	// Not known: asked for.
	a.size[film], a.asked = -1, 0
	if ex, _ := run(t, sp, req, lim); ex.Mode != ModeJob || a.asked != 1 {
		t.Fatalf("mode %s, asked %d", ex.Mode, a.asked)
	}
	// Nobody can say: found out on the way, and listed.
	a.blind[film] = true
	x, err := Prepare(context.Background(), sp, req, lim)
	if err != nil {
		t.Fatal(err)
	}
	if x.Mode == ModeStream { // StatPart answered nothing
		t.Fatalf("mode %s", x.Mode)
	}
}

func TestAFileThatProvesTooLargeIsListed(t *testing.T) {
	sp, p, a := farSpace(t)
	film := p.ID + "/b.mp4"
	a.files[film], a.size[film] = strings.Repeat("F", 5000), -1
	sp.SetAssets(noPass{a})
	ex, data := run(t, sp, Request{Page: p.ID, Format: Markdown, Retry: quick()}, Limits{MaxFiles: 100, MaxBytes: 1000})
	if ex.Mode != ModeStream || len(ex.Missing()) != 1 {
		t.Fatalf("mode %s, missing %v", ex.Mode, ex.Missing())
	}
	files, _, _ := unzip(t, data)
	if !holds(files, "PICTURE") || !strings.Contains(files["Trip/"+MissingFile], "过大") {
		t.Fatalf("%v", files)
	}
}

// noPass is a backend that passes nothing through.
type noPass struct{ a *afar }

func (n noPass) Lookup(rel string) (space.AssetInfo, bool) { return n.a.Lookup(rel) }
func (n noPass) Open(ctx context.Context, rel string) (*os.File, space.AssetInfo, error) {
	return n.a.Open(ctx, rel)
}
func (n noPass) Direct() bool { return true }
func (n noPass) Put(context.Context, []space.AssetFile, gitstore.Identity, gitstore.Identity) error {
	return errors.New("not here")
}

func TestManyAttachmentsKeptElsewhereAreAJob(t *testing.T) {
	sp, p, a := farSpace(t)
	var b strings.Builder
	for i := 0; i <= maxFetched; i++ {
		rel := p.ID + "/f" + strconv.Itoa(i) + ".png"
		a.files[rel] = "x"
		b.WriteString("![](/assets/" + rel + ")\n")
	}
	p = withBody(t, sp, p, b.String())
	req := Request{Page: p.ID, Format: Markdown, Retry: quick()}
	if ex, _ := run(t, sp, req, direct); ex.Mode != ModeJob {
		t.Fatalf("mode %s", ex.Mode)
	}
	if ex, _ := run(t, sp, req, Limits{}); ex.Mode != ModeStream {
		t.Fatal("no limits, no job")
	}
}
