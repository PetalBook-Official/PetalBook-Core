package localapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/client/unreliable"
)

const jsonType = "application/json"

// writeReq is a write with an id ("" for none).
func writeReq(method, path, id, contentType, body string) *http.Request {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Host = "127.0.0.1:8080"
	r.Header.Set("Content-Type", contentType)
	if id != "" {
		r.Header.Set(RequestHeader, id)
	}
	return r
}

type memory struct {
	*Writes
	by Writer
}

func newMemory(t *testing.T, lim WriteLimits, now func() time.Time) *memory {
	t.Helper()
	m := &memory{Writes: NewWrites(lim, now), by: Writer{Person: "p1", Session: "s1", MaxBody: 1 << 20, MaxUpload: 1 << 20}}
	t.Cleanup(m.Close)
	return m
}

func (m *memory) send(r *http.Request, h http.HandlerFunc) *httptest.ResponseRecorder {
	w := httptest.NewRecorder()
	m.Do(w, r, m.by, h)
	return w
}

func (m *memory) kept() (entries int, bytes int64, people int) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.m), m.total, len(m.people)
}

// code is the error code of an answer.
func code(w *httptest.ResponseRecorder) string {
	var e struct{ Error string }
	_ = json.Unmarshal(w.Body.Bytes(), &e)
	return e.Error
}

func within(t *testing.T, what string, done <-chan struct{}) {
	t.Helper()
	select {
	case <-done:
	case <-time.After(20 * time.Second):
		t.Fatalf("%s: did not happen", what)
	}
}

func TestWriteIsMadeOnce(t *testing.T) {
	t.Parallel()
	m := newMemory(t, WriteLimits{}, nil)
	n := 0
	h := func(w http.ResponseWriter, r *http.Request) {
		n++
		var in struct{ Title string }
		if !ReadJSON(w, r, &in, false, 1<<20) {
			return
		}
		w.Header().Set("Location", "/api/x/1")
		WriteJSON(w, http.StatusCreated, map[string]any{"n": n, "title": in.Title})
	}
	post := func(id, body string) *httptest.ResponseRecorder {
		return m.send(writeReq("POST", "/api/x", id, jsonType, body), h)
	}
	first, again := post("a", `{"title":"T"}`), post("a", `{"title":"T"}`)
	if n != 1 || first.Code != 201 || again.Code != 201 || first.Body.String() != again.Body.String() || again.Header().Get("Location") != "/api/x/1" {
		t.Fatalf("n = %d, first %d %s, again %d %s", n, first.Code, first.Body, again.Code, again.Body)
	}
	if w := post("a", `{"title":"Another"}`); w.Code != 400 || code(w) != "invalid" || n != 1 {
		t.Errorf("the id with another body: %d %s, n = %d", w.Code, w.Body, n)
	}
	post("b", `{"title":"T"}`)
	post("", `{"title":"T"}`)
	post("", `{"title":"T"}`)
	if n != 4 {
		t.Errorf("another id and no id: n = %d, want 4", n)
	}
	// The same id at another address, by another person or in another
	// organization is another write.
	m.send(writeReq("POST", "/api/y", "a", jsonType, `{"title":"T"}`), h)
	m.send(writeReq("PUT", "/api/x", "a", jsonType, `{"title":"T"}`), h)
	m.by.Person = "p2"
	post("a", `{"title":"T"}`)
	m.by.Person, m.by.Tenant = "p1", "o1"
	post("a", `{"title":"T"}`)
	if n != 8 {
		t.Errorf("n = %d, want 8", n)
	}
	for _, id := range []string{"a b", strings.Repeat("a", 65), "é"} {
		if w := post(id, `{}`); w.Code != 400 || code(w) != "invalid" {
			t.Errorf("id %q: %d %s", id, w.Code, w.Body)
		}
	}
	r := writeReq("POST", "/api/x", "a", jsonType, `{}`)
	r.Header.Add(RequestHeader, "b")
	if w := m.send(r, h); w.Code != 400 {
		t.Errorf("two ids: %d", w.Code)
	}
}

func TestEqualWritesAtOnce(t *testing.T) {
	t.Parallel()
	for _, tt := range []struct {
		name   string
		end    func(w http.ResponseWriter)
		status int
		code   string
		later  int32 // how often it ran after one more request
	}{
		{"made", func(w http.ResponseWriter) { WriteJSON(w, 201, map[string]string{"id": "1"}) }, 201, "", 1},
		{"failed", func(w http.ResponseWriter) { WriteError(w, 409, "conflict", "No.") }, 409, "conflict", 2},
		{"panicked", func(http.ResponseWriter) { panic("boom") }, 500, "internal", 2},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			m := newMemory(t, WriteLimits{}, nil)
			var ran atomic.Int32
			var waiting atomic.Int32
			m.waits = func() { waiting.Add(1) }
			release := make(chan struct{})
			h := Wrap(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				m.Do(w, r, m.by, func(w http.ResponseWriter, r *http.Request) {
					ran.Add(1)
					<-release
					tt.end(w)
				})
			}), GuardOptions{Log: slog.New(slog.DiscardHandler), BodyType: func(*http.Request) string { return jsonType }})
			const n = 8
			out := make([]*httptest.ResponseRecorder, n)
			var wg sync.WaitGroup
			for i := range out {
				wg.Go(func() {
					out[i] = httptest.NewRecorder()
					h.ServeHTTP(out[i], writeReq("POST", "/api/x", "a", jsonType, `{}`))
				})
			}
			eventually(t, "the others wait", func() bool { return waiting.Load() == n-1 })
			close(release)
			wg.Wait()
			if ran.Load() != 1 {
				t.Fatalf("ran %d times", ran.Load())
			}
			for i, w := range out {
				if w.Code != tt.status || code(w) != tt.code {
					t.Errorf("request %d: %d %s", i, w.Code, w.Body)
				}
			}
			h.ServeHTTP(httptest.NewRecorder(), writeReq("POST", "/api/x", "a", jsonType, `{}`))
			if ran.Load() != tt.later {
				t.Errorf("after one more: ran %d times, want %d", ran.Load(), tt.later)
			}
		})
	}
}

// The connection a write came on may be gone long before the write has ended.
func TestWriteRunsOnWithoutItsCaller(t *testing.T) {
	t.Parallel()
	m := newMemory(t, WriteLimits{}, nil)
	started, release := make(chan struct{}), make(chan struct{})
	var ran atomic.Int32
	h := func(w http.ResponseWriter, r *http.Request) {
		ran.Add(1)
		close(started)
		<-release
		if err := r.Context().Err(); err != nil {
			t.Errorf("the context of the write: %v", err)
		}
		WriteJSON(w, 200, map[string]int{"n": 1})
	}
	ctx, hangUp := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		defer close(done)
		m.send(writeReq("POST", "/api/x", "a", jsonType, `{}`).WithContext(ctx), h)
	}()
	within(t, "the write starts", started)
	hangUp()
	// Someone who waits and leaves is let go of at once.
	gone, leave := context.WithCancel(context.Background())
	leave()
	if w := m.send(writeReq("POST", "/api/x", "a", jsonType, `{}`).WithContext(gone), h); w.Body.Len() != 0 {
		t.Errorf("a caller who left: %s", w.Body)
	}
	close(release)
	within(t, "the write ends", done)
	if w := m.send(writeReq("POST", "/api/x", "a", jsonType, `{}`), h); w.Code != 200 || ran.Load() != 1 {
		t.Errorf("again: %d %s, ran %d times", w.Code, w.Body, ran.Load())
	}
}

func TestWritesClose(t *testing.T) {
	t.Parallel()
	m := newMemory(t, WriteLimits{}, nil)
	started := make(chan struct{})
	var ended atomic.Bool
	go m.send(writeReq("POST", "/api/x", "a", jsonType, `{}`), func(w http.ResponseWriter, r *http.Request) {
		close(started)
		<-r.Context().Done()
		ended.Store(true)
		WriteJSON(w, 200, nil)
	})
	within(t, "the write starts", started)
	m.Close()
	if !ended.Load() {
		t.Error("Close did not wait for the write it ended")
	}
	if n, b, p := m.kept(); b != 0 || p != 0 || n > 1 {
		t.Errorf("after Close: %d entries, %d bytes, %d people", n, b, p)
	}
	ran := false
	m.send(writeReq("POST", "/api/x", "b", jsonType, `{}`), func(http.ResponseWriter, *http.Request) { ran = true })
	if n, b, _ := m.kept(); !ran || b != 0 || n > 1 {
		t.Errorf("a write after Close: ran %v, %d entries, %d bytes", ran, n, b)
	}
}

func TestWriteAnswersThatAreNotRepeated(t *testing.T) {
	t.Parallel()
	m := newMemory(t, WriteLimits{Answer: 100}, nil)
	n := 0
	do := func(id string, h http.HandlerFunc) *httptest.ResponseRecorder {
		return m.send(writeReq("POST", "/api/x", id, jsonType, `{}`), func(w http.ResponseWriter, r *http.Request) { n++; h(w, r) })
	}
	long := func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Location", "/api/x/1")
		w.WriteHeader(201)
		for range 10 {
			fmt.Fprint(w, strings.Repeat("x", 30))
		}
	}
	if w := do("long", long); w.Code != 201 || w.Body.String() != strings.Repeat("x", 300) || w.Header().Get("Location") != "/api/x/1" {
		t.Errorf("a long answer: %d %q", w.Code, w.Body)
	}
	if w := do("long", long); n != 1 || w.Code != 409 || code(w) != "already_done" || w.Header().Get("Location") != "/api/x/1" {
		t.Errorf("its repeat: %d %s, n = %d", w.Code, w.Body, n)
	}

	n = 0
	cookie := func(w http.ResponseWriter, _ *http.Request) {
		http.SetCookie(w, &http.Cookie{Name: "session", Value: "secret"})
		WriteJSON(w, 200, nil)
	}
	do("cookie", cookie)
	if w := do("cookie", cookie); n != 2 || w.Code != 200 {
		t.Errorf("an answer with a cookie was remembered: n = %d", n)
	}

	// What is shown once is shown to the session that asked for it.
	n = 0
	secret := func(w http.ResponseWriter, _ *http.Request) { WriteJSON(w, 201, map[string]string{"token": "secret"}) }
	do("token", secret)
	m.by.Session = "s2"
	if w := do("token", secret); n != 1 || w.Code != 409 || code(w) != "already_done" || strings.Contains(w.Body.String(), "secret") {
		t.Errorf("another session: %d %s, n = %d", w.Code, w.Body, n)
	}
	m.by.Session = "s1"
	if w := do("token", secret); n != 1 || w.Code != 201 || !strings.Contains(w.Body.String(), "secret") {
		t.Errorf("the same session: %d %s, n = %d", w.Code, w.Body, n)
	}
}

func TestWritesMemoryIsBounded(t *testing.T) {
	t.Parallel()
	var clock atomic.Int64
	now := func() time.Time { return time.Unix(clock.Load(), 0) }
	lim := WriteLimits{Keep: time.Minute, Answer: 10 << 10, Person: 50 << 10, All: 120 << 10}
	m := newMemory(t, lim, now)
	n := 0
	do := func(person, id string, size int) {
		m.by.Person = person
		m.send(writeReq("POST", "/api/x", id, jsonType, `{}`), func(w http.ResponseWriter, _ *http.Request) {
			n++
			_, _ = w.Write(bytes.Repeat([]byte("x"), size))
		})
	}
	for i := range 100 {
		do("p1", fmt.Sprint("a", i), 9<<10)
	}
	if _, b, _ := m.kept(); b > lim.Person {
		t.Errorf("one person: %d bytes", b)
	}
	n = 0
	do("p1", "a99", 9<<10)
	do("p1", "a0", 9<<10)
	if n != 1 {
		t.Errorf("the newest is kept and the oldest goes: ran %d times", n)
	}
	for i := range 1000 {
		do("p1", fmt.Sprint("b", i), 0) // small ones count too
	}
	if e, _, _ := m.kept(); e > int(lim.Person/writeCost) {
		t.Errorf("%d small answers of one person", e)
	}
	for i := range 100 {
		do(fmt.Sprint("q", i), "a", 9<<10)
	}
	if _, b, p := m.kept(); b > lim.All || p > 13 {
		t.Errorf("everyone: %d bytes of %d people", b, p)
	}
	clock.Add(60)
	do("p1", "last", 10)
	if e, _, p := m.kept(); e != 1 || p != 1 {
		t.Errorf("after a minute: %d entries of %d people", e, p)
	}
	clock.Add(60)
	m.sweep()
	if e, b, p := m.kept(); e != 0 || b != 0 || p != 0 {
		t.Errorf("after the sweep: %d entries, %d bytes, %d people", e, b, p)
	}
}

// uploads serves h behind the memory on a real connection.
func uploads(t *testing.T, m *memory, h http.HandlerFunc) *httptest.Server {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { m.Do(w, r, m.by, h) }))
	t.Cleanup(srv.Close)
	return srv
}

func sendFile(t *testing.T, url, id string, body io.Reader) (int, string) {
	t.Helper()
	req, _ := http.NewRequest("POST", url+"/api/file", body)
	req.Header.Set("Content-Type", "application/octet-stream")
	req.Header.Set(RequestHeader, id)
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, err.Error()
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(b)
}

// The first upload gives way before its handler has given the body its time: it is answered at once all the same.
func TestAnUploadThatGaveWayEarlyIsAnswered(t *testing.T) {
	t.Parallel()
	m := newMemory(t, WriteLimits{}, nil)
	begun, repeated := make(chan struct{}), make(chan struct{})
	var once, second sync.Once
	m.waits = func() { second.Do(func() { close(repeated) }) }
	srv := uploads(t, m, func(w http.ResponseWriter, r *http.Request) {
		once.Do(func() { close(begun); <-repeated })
		_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(time.Minute))
		if _, err := io.Copy(io.Discard, r.Body); err != nil {
			w.WriteHeader(http.StatusRequestTimeout)
		}
	})
	conn, err := net.Dial("tcp", srv.Listener.Addr().String())
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	fmt.Fprintf(conn, "POST /api/file HTTP/1.1\r\nHost: x\r\nContent-Type: application/octet-stream\r\n%s: a\r\nContent-Length: 9\r\n\r\nabc", RequestHeader)
	<-begun
	if status, body := sendFile(t, srv.URL, "a", strings.NewReader("abcdefghi")); status != 200 {
		t.Fatalf("the second: %d %s", status, body)
	}
	_ = conn.SetReadDeadline(time.Now().Add(10 * time.Second))
	line := make([]byte, 12)
	if _, err := io.ReadFull(conn, line); err != nil || string(line) != "HTTP/1.1 408" {
		t.Errorf("the first: %q %v", line, err)
	}
}

func TestUploadIsMadeOnce(t *testing.T) {
	t.Parallel()
	m := newMemory(t, WriteLimits{}, nil)
	var made atomic.Int32
	reading := make(chan struct{}, 10)
	srv := uploads(t, m, func(w http.ResponseWriter, r *http.Request) {
		reading <- struct{}{}
		b, err := io.ReadAll(r.Body)
		if err != nil {
			BodyFailed(w, err)
			return
		}
		WriteJSON(w, 201, map[string]int{"n": int(made.Add(1)), "size": len(b)})
	})
	file := strings.Repeat("x", 300<<10)

	// The first request stands still in the middle, as on a dead connection:
	// the second does not wait for it.
	pr, pw := io.Pipe()
	defer pw.Close()
	first := make(chan int, 1)
	go func() {
		status, _ := sendFile(t, srv.URL, "a", pr)
		first <- status
	}()
	_, _ = io.WriteString(pw, file[:1000])
	<-reading
	status, body := sendFile(t, srv.URL, "a", strings.NewReader(file))
	if status != 201 || made.Load() != 1 || !strings.Contains(body, fmt.Sprint(len(file))) {
		t.Fatalf("the second: %d %s, made %d", status, body, made.Load())
	}
	pw.Close()
	if s := <-first; s == 201 {
		t.Errorf("the first: %d", s)
	}
	if status, again := sendFile(t, srv.URL, "a", strings.NewReader(file)); status != 201 || again != body || made.Load() != 1 {
		t.Errorf("a repeat: %d %s, made %d", status, again, made.Load())
	}
	if status, _ := sendFile(t, srv.URL, "a", strings.NewReader(file+"y")); status != 400 || made.Load() != 1 {
		t.Errorf("another file with the id: %d, made %d", status, made.Load())
	}
}

// A route may take larger files than MaxUpload, as the drop area does: the file
// sent again is read to its end before the answer, or its sender never sees it.
func TestAnUploadLargerThanMaxUploadIsReadWholeWhenSentAgain(t *testing.T) {
	t.Parallel()
	m := newMemory(t, WriteLimits{}, nil)
	made := 0
	send := func(file string) (w *httptest.ResponseRecorder, unread int) {
		body := strings.NewReader(file)
		r := writeReq("POST", "/api/file", "a", "application/octet-stream", "")
		r.Body, r.ContentLength = io.NopCloser(body), int64(len(file))
		w = m.send(r, func(w http.ResponseWriter, r *http.Request) {
			if _, err := io.Copy(io.Discard, http.MaxBytesReader(w, r.Body, 8<<20)); err != nil {
				BodyFailed(w, err)
				return
			}
			made++
			WriteJSON(w, 201, map[string]int{"n": made})
		})
		return w, body.Len()
	}
	file := strings.Repeat("x", 3<<20) // MaxUpload is 1 MiB
	first, _ := send(file)
	if first.Code != 201 {
		t.Fatalf("the first: %d %s", first.Code, first.Body)
	}
	if again, unread := send(file); again.Code != 201 || again.Body.String() != first.Body.String() || unread != 0 {
		t.Errorf("a repeat: %d %s, %d bytes not read", again.Code, again.Body, unread)
	}
	for what, other := range map[string]string{"another end": file[1:] + "y", "a longer file": file + "y"} {
		if w, _ := send(other); w.Code != 400 || code(w) != "invalid" {
			t.Errorf("%s: %d %s", what, w.Code, w.Body)
		}
	}
	// What is no file the first request could have sent is not read without end.
	if w, unread := send(strings.Repeat("x", 6<<20)); w.Code != 400 || unread == 0 {
		t.Errorf("a much longer file: %d, %d bytes not read", w.Code, unread)
	}
	if made != 1 {
		t.Errorf("made %d", made)
	}
}

// slowBody sends body in pieces of n bytes, one each wait.
func slowBody(t *testing.T, addr, head, body string, n int, wait time.Duration) string {
	t.Helper()
	conn, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	fmt.Fprintf(conn, "%sContent-Length: %d\r\nConnection: close\r\n\r\n", head, len(body))
	answered := make(chan string, 1)
	go func() {
		b, _ := io.ReadAll(conn)
		answered <- string(b)
	}()
	for len(body) > 0 {
		k := min(n, len(body))
		if _, err := io.WriteString(conn, body[:k]); err != nil {
			break
		}
		body = body[k:]
		select {
		case a := <-answered:
			return a
		case <-time.After(wait):
		}
	}
	select {
	case a := <-answered:
		return a
	case <-time.After(20 * time.Second):
		t.Fatal("no answer")
		return ""
	}
}

func TestPatientBody(t *testing.T) {
	t.Parallel()
	serve := func(times BodyTimes, after time.Duration) *httptest.Server {
		srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			PatientBody(w, r, times)
			var in struct{ Text string }
			if !ReadJSON(w, r, &in, false, 1<<20) {
				return
			}
			select {
			case <-time.After(after):
				WriteJSON(w, 200, map[string]int{"len": len(in.Text)})
			case <-r.Context().Done():
				t.Error("the request was ended while its handler ran")
			}
		}))
		srv.Config.ReadTimeout = 300 * time.Millisecond
		srv.Start()
		t.Cleanup(srv.Close)
		return srv
	}
	head := "POST /api/x HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\n"
	body := `{"text":"` + strings.Repeat("x", 1000) + `"}`

	// Longer than the server's own timeout, and a handler that takes longer than
	// the time between two bytes.
	srv := serve(BodyTimes{Idle: 2 * time.Second, Total: time.Minute}, 2500*time.Millisecond)
	if a := slowBody(t, srv.Listener.Addr().String(), head, body, 100, 100*time.Millisecond); !strings.HasPrefix(a, "HTTP/1.1 200") || !strings.Contains(a, "1000") {
		t.Errorf("a slow body: %s", a)
	}
	srv = serve(BodyTimes{Idle: 100 * time.Millisecond, Total: time.Minute}, 0)
	if a := slowBody(t, srv.Listener.Addr().String(), head, body, 100, time.Second); !strings.HasPrefix(a, "HTTP/1.1 408") || !strings.Contains(a, `"timeout"`) {
		t.Errorf("a body that stands still: %s", a)
	}
	srv = serve(BodyTimes{Idle: time.Minute, Total: 300 * time.Millisecond}, 0)
	if a := slowBody(t, srv.Listener.Addr().String(), head, body, 10, 50*time.Millisecond); !strings.HasPrefix(a, "HTTP/1.1 408") {
		t.Errorf("a body that takes too long in all: %s", a)
	}
}

// pages are how many pages the space has whose title is title.
func pages(t *testing.T, l *Local, title string) int {
	t.Helper()
	w := send(t, l, "GET", "/api/spaces/default/pages", "", nil)
	if w.Code != 200 {
		t.Fatalf("pages: %d %s", w.Code, w.Body)
	}
	return strings.Count(w.Body.String(), `"title":"`+title+`"`)
}

// A browser sends a request again on its own when the connection it went out on
// is reset, up to six times, and tells nobody.
func TestResetAfterThePost(t *testing.T) {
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
	post := func(id, body string) (*http.Response, error) {
		req, _ := http.NewRequest("POST", front.URL+"/api/spaces/default/pages", strings.NewReader(body))
		req.Host = "127.0.0.1:8080"
		req.Header.Set("Content-Type", jsonType)
		if id != "" {
			req.Header.Set(RequestHeader, id)
		}
		return http.DefaultClient.Do(req)
	}
	for _, tt := range []struct {
		name, id, title, content string
		status                   int
	}{
		{"a page", "one", "Once", "Text.\n", 201},
		{"a page over 1 MB", "large", "Large", strings.Repeat("All work and no play.\n", 60_000), 409},
	} {
		body, _ := json.Marshal(map[string]any{"meta": map[string]string{"title": tt.title}, "body": tt.content})
		bad.Set(unreliable.Fault{Kind: unreliable.Reset, Method: "POST", Deliver: true, Times: 5})
		for i := range 5 {
			if resp, err := post(tt.id, string(body)); err == nil {
				t.Fatalf("%s, request %d: answered %d", tt.name, i, resp.StatusCode)
			}
		}
		resp, err := post(tt.id, string(body))
		if err != nil {
			t.Fatal(err)
		}
		b, _ := io.ReadAll(resp.Body)
		resp.Body.Close()
		if n := pages(t, l, tt.title); n != 1 {
			t.Errorf("%s: made %d times", tt.name, n)
		}
		if resp.StatusCode != tt.status || !strings.HasPrefix(resp.Header.Get("Location"), "/api/spaces/default/pages/") {
			t.Errorf("%s: %d, Location %q, %.200s", tt.name, resp.StatusCode, resp.Header.Get("Location"), b)
		}
	}
}

func TestEngineMarksItsAnswers(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{}, localRoute{"GET", "/api/crash", localPublic, true, false, false, func(*Handlers, *Call) { panic("boom") }})
	instance := ""
	for _, tt := range []struct {
		host, path string
		status     int
	}{
		{"127.0.0.1:8080", "/api/session", 200},
		{"127.0.0.1:8080", "/api/nothing", 404},
		{"127.0.0.1:8080", "/api/crash", 500},
		{"evil.example", "/api/session", 0},
	} {
		r := httptest.NewRequest("GET", tt.path, nil)
		r.Host = tt.host
		w := httptest.NewRecorder()
		l.ServeHTTP(w, r)
		got := w.Header().Get(InstanceHeader)
		if instance == "" {
			instance = got
		}
		if tt.status != 0 && w.Code != tt.status || tt.status == 0 && w.Code < 400 || w.Header().Get(APIHeader) != "1" || got == "" || got != instance {
			t.Errorf("%s%s: %d, %v", tt.host, tt.path, w.Code, w.Header())
		}
	}
	status, _, h := get(t, l, "/api/ping?n=abc-1")
	if status != 204 || h.Get(PingHeader) != "abc-1" || h.Get("Cache-Control") != "no-store" || h.Get(APIHeader) != "1" {
		t.Errorf("ping: %d %v", status, h)
	}
	for _, q := range []string{"", "?n=", "?n=a%0d%0ab", "?n=" + strings.Repeat("a", 65)} {
		if status, _, _ := get(t, l, "/api/ping"+q); status != 400 {
			t.Errorf("ping%s: %d", q, status)
		}
	}
}
