package localapi

import (
	"archive/zip"
	"bytes"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/client/unreliable"
)

const (
	importTo = "/api/spaces/default/import?folder=From&name=n.md"
	zipTo    = "/api/spaces/default/import?folder=From&name=copy.zip"
	fileType = "application/octet-stream"
)

// An import is made once by its id, as every other write is.
func TestAnImportIsMadeOnce(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	send := func(path, id, body string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		l.ServeHTTP(w, writeReq("POST", path, id, fileType, body))
		return w
	}
	first := send(importTo, "a", "# One\n\nText.\n")
	if first.Code != 200 {
		t.Fatalf("the first: %d %s", first.Code, first.Body)
	}
	if again := send(importTo, "a", "# One\n\nText.\n"); again.Code != 200 || again.Body.String() != first.Body.String() {
		t.Errorf("a repeat: %d %s", again.Code, again.Body)
	}
	if other := send(importTo, "a", "# One\n\nOther.\n"); other.Code != 400 || code(other) != "invalid" {
		t.Errorf("another file with the id: %d %s", other.Code, other.Body)
	}
	if n := pages(t, l, "One"); n != 1 {
		t.Errorf("made %d times", n)
	}
	// Another id is another import.
	if w := send(importTo, "b", "# One\n\nText.\n"); w.Code != 200 || pages(t, l, "One") != 2 {
		t.Errorf("another id: %d, %d pages", w.Code, pages(t, l, "One"))
	}
	// One that failed is not remembered.
	if w := send(importTo, "c", ""); w.Code != 400 {
		t.Errorf("an empty file: %d %s", w.Code, w.Body)
	}
	if w := send(importTo, "c", "# Two\n"); w.Code != 200 || pages(t, l, "Two") != 1 {
		t.Errorf("after a failure: %d %s", w.Code, w.Body)
	}
}

func TestEqualImportsAtOnce(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	srv := httptest.NewServer(l)
	defer srv.Close()
	file := "# One\n\n" + strings.Repeat("All work and no play.\n", 40_000)
	var all sync.WaitGroup
	var mu sync.Mutex
	got := map[string]int{}
	for range 6 {
		all.Go(func() {
			status, body := postImport(srv.URL, "a", strings.NewReader(file))
			mu.Lock()
			defer mu.Unlock()
			got[fmt.Sprint(status, " ", body)]++
		})
	}
	all.Wait()
	if n := pages(t, l, "One"); n != 1 {
		t.Errorf("made %d times: %v", n, got)
	}
	// Who came while the first still read has taken its place, and the first is told so.
	for a := range got {
		if !strings.HasPrefix(a, "200 ") && !strings.HasPrefix(a, "408 ") && !strings.HasPrefix(a, "0 ") {
			t.Errorf("an answer: %s", a)
		}
	}
}

// postImport is an import over the network; the status is 0 when there was no answer.
func postImport(url, id string, body io.Reader) (int, string) {
	return postTo(url+importTo, id, body)
}

func postTo(url, id string, body io.Reader) (int, string) {
	req, _ := http.NewRequest("POST", url, body)
	req.Host = "127.0.0.1:8080"
	req.Header.Set("Content-Type", fileType)
	req.Header.Set(RequestHeader, id)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, err.Error()
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(b)
}

// The connection of the first dies in the middle of the file, and the server does not know.
func TestAnImportCutOffInItsBody(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	srv := httptest.NewServer(l)
	defer srv.Close()
	file := "# One\n\nText that is long enough to be cut.\n"
	conn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	fmt.Fprintf(conn, "POST %s HTTP/1.1\r\nHost: 127.0.0.1:8080\r\nContent-Type: %s\r\n%s: a\r\nContent-Length: %d\r\n\r\n%s",
		importTo, fileType, RequestHeader, len(file), file[:10])
	for l.writes.known() == 0 {
		time.Sleep(time.Millisecond)
	}
	if status, body := postImport(srv.URL, "a", strings.NewReader(file)); status != 200 {
		t.Fatalf("the second: %d %s", status, body)
	}
	_ = conn.SetReadDeadline(time.Now().Add(20 * time.Second))
	line := make([]byte, 12)
	if _, err := io.ReadFull(conn, line); err != nil || string(line) != "HTTP/1.1 408" {
		t.Errorf("the first: %q %v", line, err)
	}
	if n := pages(t, l, "One"); n != 1 {
		t.Errorf("made %d times", n)
	}
}

// known is how many ids are known.
func (m *Writes) known() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.m)
}

// The import arrives and its answer does not, several times, as when a web view sends it again by itself.
func TestAnImportWhoseAnswerIsLost(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	srv := httptest.NewServer(l)
	defer srv.Close()
	bad, err := unreliable.New(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	front := httptest.NewServer(bad)
	defer front.Close()
	defer bad.Close()
	bad.Set(unreliable.Fault{Kind: unreliable.Reset, Method: "POST", Deliver: true, Times: 3})
	for i := range 3 {
		if status, _ := postImport(front.URL, "a", strings.NewReader("# One\n")); status != 0 {
			t.Fatalf("request %d: answered %d", i, status)
		}
	}
	if status, body := postImport(front.URL, "a", strings.NewReader("# One\n")); status != 200 || !strings.Contains(body, `"pages":1`) {
		t.Errorf("the last: %d %s", status, body)
	}
	if n := pages(t, l, "One"); n != 1 {
		t.Errorf("made %d times", n)
	}
}

func TestAnImportOfAnotherPersonWithTheSameId(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	m := newMemory(t, WriteLimits{}, nil)
	for i, person := range []string{"p1", "p2", "p1"} {
		m.by.Person = person
		w := m.send(writeReq("POST", importTo, "a", fileType, "# One\n"), func(w http.ResponseWriter, r *http.Request) {
			r.Header.Del(RequestHeader)
			l.ServeHTTP(w, r)
		})
		if w.Code != 200 {
			t.Errorf("%s: %d %s", person, w.Code, w.Body)
		}
		if n := pages(t, l, "One"); n != min(i+1, 2) {
			t.Errorf("after %d imports: %d pages", i+1, n)
		}
	}
}

// One that waits for its turn when the server stops was not made, and is not answered as if it was.
func TestAnImportThatWaitsWhenTheServerStops(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	l.h.importing <- struct{}{}
	defer func() { <-l.h.importing }()
	w, done := httptest.NewRecorder(), make(chan struct{})
	go func() {
		defer close(done)
		l.ServeHTTP(w, writeReq("POST", importTo, "a", fileType, "# One\n"))
	}()
	for l.writes.known() == 0 {
		time.Sleep(time.Millisecond)
	}
	l.writes.cancel()
	within(t, "the answer", done)
	if w.Code != 503 || code(w) != "unavailable" {
		t.Errorf("%d %s", w.Code, w.Body)
	}
}

// What a copy from a device asks after it was interrupted: the id with a body that is no
// import. It is answered once the import with the id has ended, and makes nothing.
func TestAskingWhetherAnImportHasEnded(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	ask := func(id string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		l.ServeHTTP(w, writeReq("POST", zipTo, id, fileType, "?"))
		return w
	}
	folder := func() int {
		w := send(t, l, "GET", "/api/spaces/default/pages?folder=From&limit=200", "", nil)
		return strings.Count(w.Body.String(), `"id":`)
	}
	// Why it was refused tells whether the id was known.
	known := func(w *httptest.ResponseRecorder) bool {
		return strings.Contains(w.Body.String(), "used for a write with another body")
	}
	// Of an id that nobody knows.
	if w := ask("a"); w.Code != 400 || known(w) {
		t.Errorf("an unknown id: %d %s", w.Code, w.Body)
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for i := range 150 {
		fw, _ := zw.Create(fmt.Sprintf("p%d.md", i))
		fmt.Fprintf(fw, "# Page %d\n", i)
	}
	zw.Close()
	done := make(chan struct{})
	first := httptest.NewRecorder()
	go func() {
		defer close(done)
		l.ServeHTTP(first, writeReq("POST", zipTo, "a", fileType, buf.String()))
	}()
	// While it is at work, with some of the pages there.
	for n := 0; n == 0; n = folder() {
		time.Sleep(time.Millisecond)
	}
	if w := ask("a"); w.Code != 400 || !known(w) {
		t.Errorf("a running one: %d %s", w.Code, w.Body)
	}
	if n := folder(); n != 150 {
		t.Errorf("answered with %d pages there", n)
	}
	within(t, "the import", done)
	if w := ask("a"); w.Code != 400 || !known(w) || first.Code != 200 || folder() != 150 {
		t.Errorf("after it: %d %s; the import %d; %d pages", w.Code, w.Body, first.Code, folder())
	}
}

// Asked while the import's file is still on its way: the import ends, and is not made.
func TestAskingEndsAnImportThatStillArrives(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	srv := httptest.NewServer(l)
	defer srv.Close()
	const file = "# One\n\nText that is long enough to be cut.\n"
	conn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	fmt.Fprintf(conn, "POST %s HTTP/1.1\r\nHost: 127.0.0.1:8080\r\nContent-Type: %s\r\n%s: a\r\nContent-Length: %d\r\n\r\n%s",
		zipTo, fileType, RequestHeader, len(file), file[:10])
	for l.writes.known() == 0 {
		time.Sleep(time.Millisecond)
	}
	if status, body := postTo(srv.URL+zipTo, "a", strings.NewReader("?")); status != 400 {
		t.Errorf("the question: %d %s", status, body)
	}
	_, _ = io.WriteString(conn, file[10:])
	_ = conn.SetReadDeadline(time.Now().Add(20 * time.Second))
	line := make([]byte, 12)
	if _, err := io.ReadFull(conn, line); err != nil || string(line) != "HTTP/1.1 408" {
		t.Errorf("the import: %q %v", line, err)
	}
	if n := pages(t, l, "One"); n != 0 {
		t.Errorf("made %d times", n)
	}
}
