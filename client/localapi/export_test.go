package localapi

import (
	"archive/zip"
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"petalbook.app/core/engine/export"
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

	// Without the top folder, for an import into a folder that is chosen.
	for q, want := range map[string]string{
		"?folder=&format=md":           "Notes/Root.md Notes/Tang/暮雪 snow.md",
		"?folder=&format=md&top=0":     "Root.md Tang/暮雪 snow.md",
		"?folder=Tang&format=md&top=0": "暮雪 snow.md",
	} {
		_, body, _ = fetch(t, l, base+q)
		z, err := zip.NewReader(strings.NewReader(body), int64(len(body)))
		if err != nil {
			t.Fatalf("%s: %v", q, err)
		}
		var names []string
		for _, f := range z.File {
			names = append(names, f.Name)
		}
		slices.Sort(names)
		if got := strings.Join(names, " "); got != want {
			t.Errorf("%s: %q, want %q", q, got, want)
		}
	}

	// What is not asked rightly or is not there.
	for q, want := range map[string]int{
		"?folder=&format=md&top=1":             400,
		"?folder=&format=site&top=0":           400,
		"?page=" + a.ID + "&format=md&top=0":   400,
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

// exportHost is a host with limits, places that can be taken, and a record of
// what it was told, in order.
type exportHost struct {
	localHost
	lim export.Limits

	mu       sync.Mutex
	log      []string
	deny     map[bool]bool // plan -> no place
	released int
	events   []ExportEvent
}

func (h *exportHost) note(s string) {
	h.mu.Lock()
	h.log = append(h.log, s)
	h.mu.Unlock()
}

func (h *exportHost) ExportAllowed(*Call) (export.Limits, error) {
	h.note("allowed")
	return h.lim, nil
}

func (h *exportHost) ExportSlot(_ *Call, plan bool) (func(), bool) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if plan {
		h.log = append(h.log, "slot:plan")
	} else {
		h.log = append(h.log, "slot:stream")
	}
	if h.deny[plan] {
		return nil, false
	}
	return func() {
		h.mu.Lock()
		h.released++
		h.mu.Unlock()
	}, true
}

func (h *exportHost) Exported(_ *Call, ev ExportEvent) {
	h.mu.Lock()
	h.events = append(h.events, ev)
	h.mu.Unlock()
}

func (h *exportHost) releasedN() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.released
}

func (h *exportHost) eventsN() []ExportEvent {
	h.mu.Lock()
	defer h.mu.Unlock()
	return append([]ExportEvent(nil), h.events...)
}

func localWith(t *testing.T, h *exportHost) *Local {
	t.Helper()
	l := local(t, LocalOptions{})
	h.localHost = localHost{l}
	l.h.host = h
	return l
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for i := 0; i < 200; i++ {
		if ok() {
			return
		}
		time.Sleep(25 * time.Millisecond)
	}
	t.Fatalf("never: %s", what)
}

// The place among the exports is taken before a page is read or a folder looked
// for: a caller with none gets 429 whatever they asked, and a plan has a place of
// its own, apart from the downloads.
func TestAnExportTakesItsPlaceBeforeAnyWork(t *testing.T) {
	t.Parallel()
	h := &exportHost{deny: map[bool]bool{true: true, false: true}}
	l := localWith(t, h)
	base := "/api/spaces/default/export"
	for _, path := range []string{base + "/plan?folder=Missing&format=md", base + "?folder=Missing&format=md"} {
		code, _, hd := fetch(t, l, path)
		if code != 429 || hd.Get("Retry-After") == "" {
			t.Errorf("%s: %d, Retry-After %q (the folder was looked for first)", path, code, hd.Get("Retry-After"))
		}
	}
	if got := strings.Join(h.log, " "); got != "allowed slot:plan allowed slot:stream" {
		t.Errorf("order of calls: %s", got)
	}
	// With places, the same questions are answered, and each place is given back.
	h.deny = nil
	if code, _, _ := fetch(t, l, base+"/plan?folder=Missing&format=md"); code != 404 {
		t.Errorf("plan: %d", code)
	}
	if code, _, _ := fetch(t, l, base+"?folder=Missing&format=md"); code != 404 {
		t.Errorf("download: %d", code)
	}
	if h.releasedN() != 2 {
		t.Errorf("released %d places", h.releasedN())
	}
}

// A destination written over two lines is still the page's picture: the plan and
// the limit see what the renderer sees.
func TestThePlanSeesAnImageWrittenOverTwoLines(t *testing.T) {
	t.Parallel()
	h := &exportHost{lim: export.Limits{MaxFiles: 100, MaxBytes: 200 << 10}}
	l := localWith(t, h)
	sp := l.opt.Space
	p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Wide"}}, Body: "x"})
	if err != nil {
		t.Fatal(err)
	}
	big := make([]byte, 1<<20)
	a, err := sp.PutAsset(space.Author{}, p.ID, "big.png", big)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := sp.Save(space.Author{}, p.ID, p.Rev, p.Meta, "![a](\n/"+a.Rel+")\n"); err != nil {
		t.Fatal(err)
	}
	base := "/api/spaces/default/export"
	code, body, _ := fetch(t, l, base+"/plan?page="+p.ID+"&format=md")
	if code != 200 || !strings.Contains(body, `"mode":"job"`) {
		t.Errorf("plan: %d %s", code, body)
	}
	if code, body, _ := fetch(t, l, base+"?page="+p.ID+"&format=md"); code != 413 || !strings.Contains(body, "export_too_large") {
		t.Errorf("download: %d %.200s", code, body)
	}
}

// bigExport makes a space with pages that hold some 24 MB of pictures nobody
// compresses: more than the sockets of a test hold, so that a reader who does
// not read stalls the server's writes.
func bigExport(t *testing.T, l *Local) {
	t.Helper()
	sp := l.opt.Space
	p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Big"}}, Body: "x"})
	if err != nil {
		t.Fatal(err)
	}
	body := ""
	for _, n := range []string{"a.png", "b.png", "c.png"} {
		data := make([]byte, 8<<20)
		_, _ = rand.Read(data)
		a, err := sp.PutAsset(space.Author{MaxFile: 16 << 20}, p.ID, n, data)
		if err != nil {
			t.Fatal(err)
		}
		body += "![](/" + a.Rel + ")\n"
	}
	if _, err := sp.Save(space.Author{}, p.ID, p.Rev, p.Meta, body); err != nil {
		t.Fatal(err)
	}
}

func serve(t *testing.T, l *Local) string {
	t.Helper()
	srv := httptest.NewServer(l)
	t.Cleanup(srv.Close)
	return srv.URL
}

// A reader who stops reading does not hold the place: the stream is cut when
// no write goes through for the idle time, the place is given back, and the
// audit is told it was cut.
func TestAStalledReaderIsCutAndItsPlaceFreed(t *testing.T) {
	t.Parallel()
	h := &exportHost{}
	l := localWith(t, h)
	bigExport(t, l)
	l.h.exportGuard = exportGuard{Idle: 300 * time.Millisecond}
	resp, err := http.Get(serve(t, l) + "/api/spaces/default/export?folder=&format=md")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		t.Fatalf("status %d", resp.StatusCode)
	}
	buf := make([]byte, 10)
	_, _ = io.ReadFull(resp.Body, buf)
	// ... and no more.
	eventually(t, "the place is given back", func() bool { return h.releasedN() == 1 })
	ev := h.eventsN()
	if len(ev) != 1 || ev[0].Outcome != ExportCut || ev[0].Sent <= 0 || ev[0].Sent >= ev[0].Bytes {
		t.Errorf("events: %+v", ev)
	}
}

// A reader who reads, but slower than the minimum, is cut after the grace time.
func TestAReaderBelowTheMinimumRateIsCut(t *testing.T) {
	t.Parallel()
	h := &exportHost{}
	l := localWith(t, h)
	bigExport(t, l)
	l.h.exportGuard = exportGuard{Idle: 10 * time.Second, Grace: 100 * time.Millisecond, MinRate: 20 << 20}
	resp, err := http.Get(serve(t, l) + "/api/spaces/default/export?folder=&format=md")
	if err != nil {
		t.Fatal(err)
	}
	defer resp.Body.Close()
	go func() {
		buf := make([]byte, 256<<10)
		for {
			if _, err := resp.Body.Read(buf); err != nil {
				return
			}
			time.Sleep(100 * time.Millisecond)
		}
	}()
	eventually(t, "the place is given back", func() bool { return h.releasedN() == 1 })
	if ev := h.eventsN(); len(ev) != 1 || ev[0].Outcome != ExportCut {
		t.Errorf("events: %+v", ev)
	}
}

// A download that ends is audited with what was sent, and a cancelled one too.
func TestEveryOutcomeOfADownloadIsReported(t *testing.T) {
	t.Parallel()
	h := &exportHost{}
	l := localWith(t, h)
	sp := l.opt.Space
	if _, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Small"}}, Body: "hello"}); err != nil {
		t.Fatal(err)
	}
	code, body, _ := fetch(t, l, "/api/spaces/default/export?folder=&format=md")
	ev := h.eventsN()
	if code != 200 || len(ev) != 1 || ev[0].Outcome != ExportComplete || ev[0].Sent != int64(len(body)) || ev[0].Scope != "space" {
		t.Fatalf("complete: %d %+v (%d bytes)", code, ev, len(body))
	}
	bigExport(t, l)
	resp, err := http.Get(serve(t, l) + "/api/spaces/default/export?folder=&format=md")
	if err != nil {
		t.Fatal(err)
	}
	buf := make([]byte, 10)
	_, _ = io.ReadFull(resp.Body, buf)
	resp.Body.Close() // the reader goes away
	eventually(t, "the cut is reported", func() bool { return len(h.eventsN()) == 2 })
	if ev := h.eventsN(); ev[1].Outcome != ExportCut || ev[1].Sent <= 0 {
		t.Errorf("cut: %+v", ev[1])
	}
	// (The place is given back after the report.)
	eventually(t, "both places are given back", func() bool { return h.releasedN() == 2 })
}

// A download that began and failed before its first byte went out is still reported, with nothing sent.
func TestADownloadThatFailsBeforeAByteIsReported(t *testing.T) {
	t.Parallel()
	h := &exportHost{}
	l := localWith(t, h)
	sp := l.opt.Space
	p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Locked"}}, Body: "hello"})
	if err != nil {
		t.Fatal(err)
	}
	// The plan is measured (and kept) while the file can be read.
	if code, _, _ := fetch(t, l, "/api/spaces/default/export/plan?folder=&format=md"); code != 200 {
		t.Fatalf("plan: %d", code)
	}
	file := filepath.Join(sp.Root(), filepath.FromSlash(p.Path))
	if err := os.Chmod(file, 0); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(file, 0o644) })
	// The failure is a read that is refused after the plan was made. A mode refuses it only where a mode is enforced:
	// not for root, and not on Windows, where it is only the read-only flag and the file stays readable (the stream
	// then completes, as it should). The path under test does not depend on the system, so it is checked where a
	// refusal can be made.
	if f, err := os.Open(file); err == nil {
		f.Close()
		t.Skip("a file mode does not refuse a read here (root, or Windows)")
	}
	code, _, _ := fetch(t, l, "/api/spaces/default/export?folder=&format=md")
	ev := h.eventsN()
	if code < 400 || len(ev) != 1 || ev[0].Outcome != ExportFailed || ev[0].Sent != 0 {
		t.Fatalf("%d %+v", code, ev)
	}
}

// keptHost is a host that keeps the exports it makes in the background.
type keptHost struct {
	*exportHost
	days int
}

func (h keptHost) ExportDays(*Call) int { return h.days }

// The plan of an export that is made in the background says how many days the
// file is kept, when the host keeps one; a download sent now has no such thing,
// and the engine, which has no jobs, never says it.
func TestThePlanOfAJobSaysHowLongTheFileIsKept(t *testing.T) {
	t.Parallel()
	h := &exportHost{}
	l := localWith(t, h)
	for _, title := range []string{"One", "Two"} {
		if _, err := l.opt.Space.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: title}}, Body: "hello"}); err != nil {
			t.Fatal(err)
		}
	}
	plan := func() map[string]any {
		t.Helper()
		code, body, _ := fetch(t, l, "/api/spaces/default/export/plan?folder=&format=md")
		var out map[string]any
		if err := json.Unmarshal([]byte(body), &out); code != 200 || err != nil {
			t.Fatalf("plan: %d %s %v", code, body, err)
		}
		return out
	}
	l.h.host = keptHost{h, 3}
	if p := plan(); p["mode"] != "stream" || p["days"] != nil {
		t.Errorf("a download sent now: %v", p)
	}
	h.lim = export.Limits{MaxFiles: 1}
	if p := plan(); p["mode"] != "job" || p["days"] != float64(3) || p["files"] != float64(2) || p["type"] != "application/zip" {
		t.Errorf("a job: %v", p)
	}
	l.h.host = keptHost{h, 0}
	if p := plan(); p["mode"] != "job" || p["days"] != nil {
		t.Errorf("a host that does not say: %v", p)
	}
	l.h.host = h
	if p := plan(); p["mode"] != "job" || p["days"] != nil {
		t.Errorf("a host that keeps none: %v", p)
	}
}

// slowReader takes its time for each write.
type slowReader struct {
	*httptest.ResponseRecorder
	takes time.Duration
}

func (r slowReader) Write(p []byte) (int, error) {
	time.Sleep(r.takes)
	return r.ResponseRecorder.Write(p)
}

// The time an export takes for its files is not the reader's: only a slow
// reader is cut. The clock is the test's own, as on a busy machine a write to
// a quick reader can take longer than the guard allows.
func TestTheRateOfADownloadIsTheReaders(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name          string
		fetch, reader time.Duration
		want          error
	}{
		{"slow files", 50 * time.Millisecond, 0, nil},
		{"a slow reader", 0, 50 * time.Millisecond, errTooSlow},
	} {
		t.Run(c.name, func(t *testing.T) {
			synctest.Test(t, func(t *testing.T) {
				w := slowReader{httptest.NewRecorder(), c.reader}
				g := &guardWriter{w: w, rc: http.NewResponseController(w), g: exportGuard{Grace: 20 * time.Millisecond, MinRate: 1 << 30}}
				var err error
				for range 2 {
					time.Sleep(c.fetch) // an attachment is fetched
					if _, err = g.Write([]byte("x")); err != nil {
						break
					}
				}
				if !errors.Is(err, c.want) {
					t.Errorf("the download ended with %v, not %v", err, c.want)
				}
			})
		})
	}
}

func TestTheRefusalOfALargeExportSaysWhy(t *testing.T) {
	t.Parallel()
	lim := export.Limits{MaxFiles: 10, MaxBytes: 100}
	for _, c := range []struct {
		req          export.Request
		files        int
		bytes        int64
		want, wanted string
	}{
		{export.Request{}, 11, 1, "too large", "Prepare it in the background"},
		{export.Request{Page: "P"}, 2, 101, "too large", "Export the folder of the page"},
		{export.Request{Page: "P"}, 2, 10, "outside the server", "Export the folder of the page"},
	} {
		got := tooLargeText(c.req, &export.Export{Plan: export.Plan{Files: c.files, Bytes: c.bytes}}, lim)
		if !strings.Contains(got, c.want) || !strings.Contains(got, c.wanted) {
			t.Errorf("%+v: %s", c, got)
		}
	}
}
