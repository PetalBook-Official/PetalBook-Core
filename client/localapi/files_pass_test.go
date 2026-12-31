package localapi

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strconv"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

const (
	passBody = "0123456789"
	passID   = "abc123"
	passURL  = "/api/spaces/" + LocalSpaceID + "/files/assets/p/v.mp4"
)

// passFake is an attachment repository that passes its one file through.
type passFake struct {
	mu     sync.Mutex
	opened []space.AssetRange
	stats  int
	closed chan struct{} // gets a value when a body is closed
	live   int           // bodies open now
	held   bool          // a part was opened while another was open
	unsure bool          // the table does not know the file

	openErr error
	// body, when set, makes the Body of a part in place of its bytes.
	body    func(ctx context.Context, p []byte) io.Reader
	backend int // Open calls
	cache   string
}

func newPassFake() *passFake { return &passFake{closed: make(chan struct{}, 16)} }

func (f *passFake) Lookup(rel string) (space.AssetInfo, bool) {
	return space.AssetInfo{ID: passID, Size: -1}, !f.unsure && (rel == "p/v.mp4" || rel == "p/gone.mp4")
}
func (f *passFake) Unknown(string) bool { return f.unsure }
func (f *passFake) Direct() bool        { return true }
func (f *passFake) Put(context.Context, []space.AssetFile, gitstore.Identity, gitstore.Identity) error {
	return errors.New("not here")
}
func (f *passFake) Open(context.Context, string) (*os.File, space.AssetInfo, error) {
	f.mu.Lock()
	f.backend++
	f.mu.Unlock()
	if f.cache == "" {
		return nil, space.AssetInfo{}, errors.New("nothing cached")
	}
	file, err := os.Open(f.cache)
	return file, space.AssetInfo{ID: passID, Size: int64(len(passBody))}, err
}

type fakeBody struct {
	io.Reader
	f *passFake
}

func (b fakeBody) Close() error {
	b.f.mu.Lock()
	b.f.live--
	b.f.mu.Unlock()
	b.f.closed <- struct{}{}
	return nil
}

func (f *passFake) OpenPart(ctx context.Context, rel string, want space.AssetRange) (*space.AssetPart, error) {
	f.mu.Lock()
	f.opened = append(f.opened, want)
	f.held = f.held || f.live > 0
	f.mu.Unlock()
	if f.openErr != nil {
		return nil, f.openErr
	}
	start, length, ok := want.Resolve(int64(len(passBody)))
	if !ok {
		return nil, &space.AssetRangeError{ID: passID, Size: int64(len(passBody))}
	}
	data := []byte(passBody[start : start+length])
	var r io.Reader = bytes.NewReader(data)
	if f.body != nil {
		r = f.body(ctx, data)
	}
	f.mu.Lock()
	f.live++
	f.mu.Unlock()
	return &space.AssetPart{Body: fakeBody{r, f}, ID: passID, Size: int64(len(passBody)), Start: start, Length: length}, nil
}

func (f *passFake) StatPart(context.Context, string) (space.AssetInfo, error) {
	f.mu.Lock()
	f.stats++
	f.mu.Unlock()
	if f.openErr != nil {
		return space.AssetInfo{}, f.openErr
	}
	return space.AssetInfo{ID: passID, Size: int64(len(passBody))}, nil
}

func passWorld(t *testing.T, f *passFake) *Local {
	t.Helper()
	l := local(t, LocalOptions{})
	l.opt.Space.SetAssets(f)
	return l
}

func ask(t *testing.T, h http.Handler, method, url string, header map[string]string) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, url, nil)
	r.Host = "127.0.0.1:8080"
	for k, v := range header {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func TestAPassedFile(t *testing.T) {
	t.Parallel()
	whole := space.AssetRange{}
	span := func(a, b int64) space.AssetRange { return space.AssetRange{Kind: space.AssetSpan, From: a, To: b} }
	from := func(a int64) space.AssetRange { return space.AssetRange{Kind: space.AssetFrom, From: a} }
	last := func(n int64) space.AssetRange { return space.AssetRange{Kind: space.AssetSuffix, N: n} }
	for _, c := range []struct {
		name         string
		header       map[string]string
		status       int
		body         string
		contentRange string
		asked        []space.AssetRange
	}{
		{"whole", nil, 200, passBody, "", []space.AssetRange{whole}},
		{"start", map[string]string{"Range": "bytes=0-3"}, 206, "0123", "bytes 0-3/10", []space.AssetRange{span(0, 3)}},
		{"middle", map[string]string{"Range": "bytes=4-6"}, 206, "456", "bytes 4-6/10", []space.AssetRange{span(4, 6)}},
		{"to the end", map[string]string{"Range": "bytes=7-"}, 206, "789", "bytes 7-9/10", []space.AssetRange{from(7)}},
		{"end past the file", map[string]string{"Range": "bytes=8-100"}, 206, "89", "bytes 8-9/10", []space.AssetRange{span(8, 100)}},
		{"suffix", map[string]string{"Range": "bytes=-3"}, 206, "789", "bytes 7-9/10", []space.AssetRange{last(3)}},
		{"long suffix", map[string]string{"Range": "bytes=-30"}, 206, passBody, "bytes 0-9/10", []space.AssetRange{last(30)}},
		{"outside", map[string]string{"Range": "bytes=10-"}, 416, "", "bytes */10", []space.AssetRange{from(10)}},
		{"huge", map[string]string{"Range": "bytes=99999999999999999999-"}, 416, "", "bytes */10", nil},
		{"empty suffix", map[string]string{"Range": "bytes=-0"}, 416, "", "bytes */10", []space.AssetRange{last(0)}},
		{"if-range match", map[string]string{"Range": "bytes=0-1", "If-Range": `"abc123"`}, 206, "01", "bytes 0-1/10", []space.AssetRange{span(0, 1)}},
		{"if-range other", map[string]string{"Range": "bytes=0-1", "If-Range": `"other"`}, 200, passBody, "", []space.AssetRange{whole}},
		{"if-range weak", map[string]string{"Range": "bytes=0-1", "If-Range": `W/"abc123"`}, 200, passBody, "", []space.AssetRange{whole}},
		{"if-range other, outside", map[string]string{"Range": "bytes=20-", "If-Range": `"other"`}, 200, passBody, "", []space.AssetRange{whole}},
		{"several", map[string]string{"Range": "bytes=0-1,3-4"}, 200, passBody, "", []space.AssetRange{whole}},
		{"backwards", map[string]string{"Range": "bytes=5-2"}, 200, passBody, "", []space.AssetRange{whole}},
		{"not bytes", map[string]string{"Range": "pages=1-2"}, 200, passBody, "", []space.AssetRange{whole}},
		{"nonsense", map[string]string{"Range": "bytes=a-b"}, 200, passBody, "", []space.AssetRange{whole}},
		{"signed", map[string]string{"Range": "bytes=+1-2"}, 200, passBody, "", []space.AssetRange{whole}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := newPassFake()
			rec := ask(t, passWorld(t, f), "GET", passURL, c.header)
			if rec.Code != c.status || rec.Body.String() != c.body {
				t.Fatalf("%d %q", rec.Code, rec.Body)
			}
			h := rec.Header()
			if h.Get("Content-Range") != c.contentRange || h.Get("Accept-Ranges") != "bytes" {
				t.Fatalf("headers %v", h)
			}
			if c.status < 300 {
				want := map[string]string{
					"Content-Type": "video/mp4", "Content-Disposition": "inline; filename*=UTF-8''v.mp4",
					"Content-Security-Policy": fileCSP, "Cache-Control": "private, no-cache", "ETag": `"abc123"`,
					"X-Content-Type-Options": "nosniff", "Content-Length": strconv.Itoa(len(c.body)),
				}
				for k, v := range want {
					if got := h.Get(k); got != v {
						t.Errorf("%s: %q, want %q", k, got, v)
					}
				}
				// And no other header but the API's own: the backend has no
				// way to add one.
				h.Del("Petalbook-Api")
				h.Del("Petalbook-Instance")
				n := len(want) + 1 // Accept-Ranges
				if c.status == 206 {
					n++ // Content-Range
				}
				if len(h) != n {
					t.Errorf("headers %v", h)
				}
			}
			if c.asked != nil && !slices.Equal(f.opened, c.asked) {
				t.Errorf("asked %v, want %v", f.opened, c.asked)
			}
			if f.backend != 0 {
				t.Errorf("Open was used")
			}
			if f.held {
				t.Errorf("a part was held while another was opened")
			}
			opened := 1
			if c.status == 416 {
				opened = 0
			}
			if len(f.closed) != opened {
				t.Errorf("%d bodies closed, want %d", len(f.closed), opened)
			}
		})
	}
}

func TestAPassedFileWithoutContents(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name         string
		method       string
		header       map[string]string
		status       int
		length       string
		contentRange string
		stats        int
	}{
		{"head", "HEAD", nil, 200, "10", "", 1},
		{"head of a range", "HEAD", map[string]string{"Range": "bytes=2-4"}, 206, "3", "bytes 2-4/10", 1},
		{"head outside", "HEAD", map[string]string{"Range": "bytes=12-"}, 416, "0", "bytes */10", 1},
		{"head if-range other", "HEAD", map[string]string{"Range": "bytes=2-4", "If-Range": `"x"`}, 200, "10", "", 1},
		{"not modified", "GET", map[string]string{"If-None-Match": `"abc123"`}, 304, "", "", 0},
		{"not modified, head, range", "HEAD", map[string]string{"If-None-Match": `W/"abc123"`, "Range": "bytes=2-4"}, 304, "", "", 0},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := newPassFake()
			rec := ask(t, passWorld(t, f), c.method, passURL, c.header)
			h := rec.Header()
			if rec.Code != c.status || h.Get("Content-Length") != c.length || h.Get("Content-Range") != c.contentRange || rec.Body.Len() != 0 {
				t.Fatalf("%d %v %q", rec.Code, h, rec.Body)
			}
			if f.stats != c.stats || len(f.opened) != 0 || f.backend != 0 {
				t.Errorf("stats %d, opened %v, Open %d", f.stats, f.opened, f.backend)
			}
		})
	}
}

func TestAPassedFileRefused(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name   string
		err    error
		body   func(context.Context, []byte) io.Reader
		status int
		code   string
		retry  string
	}{
		{"not found", space.ErrNotFound, nil, 404, "not_found", ""},
		{"unavailable", &space.UnavailableError{Msg: "The host is down."}, nil, 503, "unavailable", ""},
		{"not cached", &space.NotCachedError{}, nil, 503, "not_cached", "60"},
		{"error before the first byte", nil, func(context.Context, []byte) io.Reader {
			return errReader{&space.UnavailableError{Msg: "Gone."}}
		}, 503, "unavailable", ""},
		{"contents that do not match, small", nil, func(_ context.Context, p []byte) io.Reader {
			return io.MultiReader(bytes.NewReader(p), errReader{&space.UnavailableError{Msg: "Not the file."}})
		}, 503, "unavailable", ""},
		{"short before the first byte", nil, func(context.Context, []byte) io.Reader { return bytes.NewReader(nil) }, 503, "unavailable", ""},
		{"a host's error from opening", &hostError{}, nil, 503, "unavailable", ""},
		{"a host's error inside ours", &space.UnavailableError{Msg: "The host is down.", Err: &hostError{}}, nil, 503, "unavailable", ""},
		{"a host's error inside not cached", &space.NotCachedError{Err: &hostError{}}, nil, 503, "not_cached", "60"},
		{"a host's error from the first read", nil, func(context.Context, []byte) io.Reader {
			return errReader{&space.UnavailableError{Msg: "Gone.", Err: &hostError{}}}
		}, 503, "unavailable", ""},
		{"a plain host error from the first read", nil, func(context.Context, []byte) io.Reader { return errReader{&hostError{}} }, 503, "unavailable", ""},
		{"the host's time", &space.NotCachedError{RetryAfter: 90*time.Second + time.Millisecond, Msg: "The host asks us to wait."}, nil, 503, "not_cached", "91"},
		{"a short wait", &space.NotCachedError{RetryAfter: time.Millisecond}, nil, 503, "not_cached", "1"},
	} {
		for _, method := range []string{"GET", "HEAD"} {
			if method == "HEAD" && c.err == nil {
				continue
			}
			t.Run(c.name+" "+method, func(t *testing.T) {
				t.Parallel()
				f := newPassFake()
				f.openErr, f.body = c.err, c.body
				l := passWorld(t, f)
				l.h.host = hostsOwn{l.h.host}
				rec := ask(t, l, method, passURL, map[string]string{"Range": "bytes=0-"})
				if bytes.Contains(rec.Body.Bytes(), []byte("secret.example")) {
					t.Fatalf("%s", rec.Body)
				}
				h := rec.Header()
				if rec.Code != c.status || h.Get("Retry-After") != c.retry || h.Get("ETag") != "" || h.Get("Content-Range") != "" {
					t.Fatalf("%d %v %s", rec.Code, h, rec.Body)
				}
				if !bytes.Contains(rec.Body.Bytes(), []byte(`"`+c.code+`"`)) {
					t.Fatalf("%s", rec.Body)
				}
				if f.backend != 0 {
					t.Error("Open was used")
				}
			})
		}
	}
}

type errReader struct{ err error }

func (r errReader) Read([]byte) (int, error) { return 0, r.err }

func TestAFileNotPassed(t *testing.T) {
	t.Parallel()
	for _, method := range []string{"GET", "HEAD"} {
		t.Run(method, func(t *testing.T) {
			t.Parallel()
			f := newPassFake()
			f.openErr = space.ErrNotPassed
			f.cache = filepath.Join(t.TempDir(), "cached")
			if err := os.WriteFile(f.cache, []byte(passBody), 0o600); err != nil {
				t.Fatal(err)
			}
			rec := ask(t, passWorld(t, f), method, passURL, map[string]string{"Range": "bytes=1-2"})
			if rec.Code != 206 || rec.Header().Get("ETag") != `"abc123"` || rec.Header().Get("Content-Range") != "bytes 1-2/10" || f.backend != 1 {
				t.Fatalf("%d %v %d", rec.Code, rec.Header(), f.backend)
			}
		})
	}
	// A path the repository does not have is not asked for.
	t.Run("unknown path", func(t *testing.T) {
		t.Parallel()
		f := newPassFake()
		rec := ask(t, passWorld(t, f), "GET", "/api/spaces/"+LocalSpaceID+"/files/assets/p/none.mp4", nil)
		if rec.Code != 404 || len(f.opened) != 0 {
			t.Fatalf("%d %v", rec.Code, f.opened)
		}
	})
}

// longWriter counts what goes through the host's writer.
type longWriter struct {
	http.ResponseWriter
	n *int
}

func (w longWriter) Write(p []byte) (int, error) { *w.n += len(p); return w.ResponseWriter.Write(p) }
func (w longWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func TestTheHostsWriterSendsFiles(t *testing.T) {
	t.Parallel()
	for _, passed := range []bool{true, false} {
		f := newPassFake()
		if !passed {
			f.openErr = space.ErrNotPassed
			f.cache = filepath.Join(t.TempDir(), "cached")
			if err := os.WriteFile(f.cache, []byte(passBody), 0o600); err != nil {
				t.Fatal(err)
			}
		}
		l := passWorld(t, f)
		n := 0
		l.h.opt.LongWrite = func(w http.ResponseWriter) http.ResponseWriter { return longWriter{w, &n} }
		if rec := ask(t, l, "GET", passURL, nil); rec.Body.String() != passBody || n != len(passBody) {
			t.Errorf("passed %v: %q, %d", passed, rec.Body, n)
		}
		n = 0
		if rec := ask(t, l, "GET", passURL, map[string]string{"Range": "bytes=4-"}); rec.Code != 206 || rec.Body.String() != "456789" || n != 6 {
			t.Errorf("a range, passed %v: %d %q, %d", passed, rec.Code, rec.Body, n)
		}
	}
}

// takesFrom is a writer whose ReadFrom takes a new buffer for every call.
type takesFrom struct {
	http.ResponseWriter
	n *int
}

func (w takesFrom) ReadFrom(r io.Reader) (int64, error) {
	*w.n++
	return io.Copy(struct{ io.Writer }{w.ResponseWriter}, r)
}

// A file that passes through takes one buffer, whatever its size.
func TestAPassedFileTakesOneBuffer(t *testing.T) {
	t.Parallel()
	f := newPassFake()
	l := passWorld(t, f)
	n := 0
	l.h.opt.LongWrite = func(w http.ResponseWriter) http.ResponseWriter { return takesFrom{w, &n} }
	if rec := ask(t, l, "GET", passURL, nil); rec.Body.String() != passBody || n != 0 {
		t.Fatalf("%q, ReadFrom called %d times", rec.Body, n)
	}
}

// servers runs h behind HTTP/1.1 and behind HTTP/2.
func servers(t *testing.T, h http.Handler, test func(t *testing.T, client *http.Client, url string)) {
	for _, h2 := range []bool{false, true} {
		name := "HTTP/1.1"
		if h2 {
			name = "HTTP/2"
		}
		t.Run(name, func(t *testing.T) {
			s := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				r.Host = "127.0.0.1:8080"
				h.ServeHTTP(w, r)
			}))
			s.EnableHTTP2 = h2
			if h2 {
				s.StartTLS()
			} else {
				s.Start()
			}
			defer s.Close()
			test(t, s.Client(), s.URL+passURL)
		})
	}
}

func TestAPassedFileThatBreaksOff(t *testing.T) {
	t.Parallel()
	broken := errors.New("the host went away")
	for _, c := range []struct {
		name string
		body func(context.Context, []byte) io.Reader
	}{
		{"error in the middle", func(_ context.Context, p []byte) io.Reader {
			return io.MultiReader(bytes.NewReader(p[:4]), errReader{broken})
		}},
		{"ends too soon", func(_ context.Context, p []byte) io.Reader { return bytes.NewReader(p[:4]) }},
		{"contents do not match", func(_ context.Context, p []byte) io.Reader {
			return io.MultiReader(bytes.NewReader(p[:5]), bytes.NewReader(p[5:]), errReader{broken})
		}},
		{"too long", func(_ context.Context, p []byte) io.Reader {
			return io.MultiReader(bytes.NewReader(p[:5]), bytes.NewReader(p[5:]), bytes.NewReader([]byte("x")))
		}},
	} {
		t.Run(c.name, func(t *testing.T) {
			f := newPassFake()
			f.body = c.body
			l := passWorld(t, f)
			cut := make(chan any, 2)
			recording := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				defer func() {
					v := recover()
					cut <- v
					if v != nil {
						panic(v)
					}
				}()
				l.ServeHTTP(w, r)
			})
			servers(t, recording, func(t *testing.T, client *http.Client, url string) {
				res, err := client.Get(url)
				if err == nil {
					defer res.Body.Close()
					var got []byte
					got, err = io.ReadAll(res.Body)
					if len(got) >= len(passBody) {
						t.Errorf("the whole file arrived: %q", got)
					}
				}
				if err == nil {
					t.Error("the client got no error")
				}
				wait(t, f.closed)
				select {
				case v := <-cut:
					if v != http.ErrAbortHandler {
						t.Errorf("the connection was not cut: %v", v)
					}
				case <-time.After(20 * time.Second):
					t.Error("the handler did not end")
				}
			})
		})
	}
}

func wait(t *testing.T, c <-chan struct{}) {
	t.Helper()
	select {
	case <-c:
	case <-time.After(20 * time.Second):
		t.Fatal("the body was not closed")
	}
}

// stalled gives the first bytes and then waits for its context.
type stalled struct {
	ctx   context.Context
	first io.Reader
	ended chan struct{}
}

func (s *stalled) Read(p []byte) (int, error) {
	if n, err := s.first.Read(p); err == nil {
		return n, nil
	}
	<-s.ctx.Done()
	s.ended <- struct{}{}
	return 0, s.ctx.Err()
}

func TestAReaderThatLeaves(t *testing.T) {
	t.Parallel()
	f := newPassFake()
	ended := make(chan struct{}, 2)
	f.body = func(ctx context.Context, p []byte) io.Reader {
		return &stalled{ctx, bytes.NewReader(p[:4]), ended}
	}
	servers(t, passWorld(t, f), func(t *testing.T, client *http.Client, url string) {
		f.mu.Lock()
		f.opened = nil
		f.mu.Unlock()
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		req, _ := http.NewRequestWithContext(ctx, "GET", url, nil)
		done := make(chan struct{})
		go func() {
			defer close(done)
			if res, err := client.Do(req); err == nil {
				io.Copy(io.Discard, res.Body)
				res.Body.Close()
			}
		}()
		// The first bytes are smaller than the server's buffer, so the client
		// may see nothing of them; it leaves once the file has been asked for.
		for until := time.Now().Add(20 * time.Second); ; {
			if time.Now().After(until) {
				t.Fatal("the file was not asked for")
			}
			f.mu.Lock()
			n := len(f.opened)
			f.mu.Unlock()
			if n > 0 {
				break
			}
			runtime.Gosched()
		}
		cancel()
		wait(t, ended)
		wait(t, f.closed)
		<-done
	})
}

func TestResolveAnEmptyFile(t *testing.T) {
	t.Parallel()
	start, n, ok := space.AssetRange{Kind: space.AssetFrom, From: 3}.Resolve(0)
	if start != 0 || n != 0 || !ok {
		t.Fatal(start, n, ok)
	}
}

// hostError is an error of the host's own kind, as a server's Host answers it.
type hostError struct{}

func (*hostError) Error() string { return "https://secret.example refused" }

type hostsOwn struct{ Host }

func (h hostsOwn) Fail(w http.ResponseWriter, err error) bool {
	var he *hostError
	if errors.As(err, &he) {
		WriteError(w, http.StatusForbidden, "provider_refused", he.Error())
		return true
	}
	return h.Host.Fail(w, err)
}

// A table that does not know the id: the preconditions and If-Range are judged
// once the backend has said what the contents are.
func TestAPassedFilesPreconditions(t *testing.T) {
	t.Parallel()
	for _, known := range []bool{true, false} {
		for _, c := range []struct {
			name   string
			header map[string]string
			status int
		}{
			{"if-match other", map[string]string{"If-Match": `"old"`}, 412},
			{"if-match other, range", map[string]string{"If-Match": `"old"`, "Range": "bytes=4-6"}, 412},
			{"if-match other, outside", map[string]string{"If-Match": `"old"`, "Range": "bytes=50-"}, 412},
			{"if-match weak", map[string]string{"If-Match": `W/"abc123"`}, 412},
			{"if-match other, stale if-range", map[string]string{"If-Match": `"old"`, "Range": "bytes=4-6", "If-Range": `"old"`}, 412},
			{"if-match", map[string]string{"If-Match": `"old", "abc123"`, "Range": "bytes=4-6"}, 206},
			{"if-match any", map[string]string{"If-Match": `*`}, 200},
			{"not modified, outside", map[string]string{"If-None-Match": `"abc123"`, "Range": "bytes=50-"}, 304},
			{"not modified, stale if-range", map[string]string{"If-None-Match": `"abc123"`, "Range": "bytes=1-2", "If-Range": `"old"`}, 304},
		} {
			for _, method := range []string{"GET", "HEAD"} {
				t.Run(fmt.Sprintf("%s %s, known %v", method, c.name, known), func(t *testing.T) {
					t.Parallel()
					f := newPassFake()
					f.unsure = !known
					rec := ask(t, passWorld(t, f), method, passURL, c.header)
					if rec.Code != c.status {
						t.Fatalf("%d %v %s", rec.Code, rec.Header(), rec.Body)
					}
					if c.status >= 300 {
						h := rec.Header()
						if h.Get("ETag") != `"abc123"` || h.Get("Content-Disposition") != "" || h.Get("Cache-Control") != "private, no-cache" || rec.Body.Len() != 0 {
							t.Errorf("%v %q", h, rec.Body)
						}
						if known && (len(f.opened) != 0 || f.stats != 0) {
							t.Errorf("asked: %v, %d", f.opened, f.stats)
						}
						if len(f.opened) > 1 || f.live != 0 {
							t.Errorf("opened %v, %d left open", f.opened, f.live)
						}
					}
				})
			}
		}
	}
	t.Run("stale if-range, id not known", func(t *testing.T) {
		t.Parallel()
		f := newPassFake()
		f.unsure = true
		rec := ask(t, passWorld(t, f), "GET", passURL, map[string]string{"Range": "bytes=0-1", "If-Range": `"old"`})
		if rec.Code != 200 || rec.Body.String() != passBody || len(f.opened) != 2 || f.held || f.live != 0 {
			t.Fatalf("%d %q %v %v %d", rec.Code, rec.Body, f.opened, f.held, f.live)
		}
	})
}

// A reader that leaves before the first byte is not a fault of the server.
func TestLeavingBeforeTheFirstByte(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name    string
		method  string
		opening bool // the error is from OpenPart or StatPart, not from Read
	}{{"opening", "GET", true}, {"reading", "GET", false}, {"asking the size", "HEAD", true}} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := newPassFake()
			if c.opening {
				f.openErr = context.Canceled
			} else {
				f.body = func(context.Context, []byte) io.Reader { return errReader{context.Canceled} }
			}
			l := passWorld(t, f)
			var log bytes.Buffer
			l.h.log = slog.New(slog.NewTextHandler(&log, nil))
			ctx, cancel := context.WithCancel(context.Background())
			cancel()
			r := httptest.NewRequestWithContext(ctx, c.method, passURL, nil)
			r.Host = "127.0.0.1:8080"
			var v any
			func() {
				defer func() { v = recover() }()
				l.ServeHTTP(httptest.NewRecorder(), r)
			}()
			if v != http.ErrAbortHandler {
				t.Errorf("recovered %v", v)
			}
			if log.Len() != 0 {
				t.Errorf("logged: %s", &log)
			}
			if f.live != 0 {
				t.Errorf("%d bodies left open", f.live)
			}
		})
	}
}

// A backend's error is logged as it was, though the answer does not say it.
func TestAPassingErrorIsLogged(t *testing.T) {
	t.Parallel()
	f := newPassFake()
	f.openErr = &space.UnavailableError{Msg: "The host is down.", Err: &hostError{}}
	l := passWorld(t, f)
	var log bytes.Buffer
	l.h.log = slog.New(slog.NewTextHandler(&log, nil))
	ask(t, l, "GET", passURL, nil)
	for _, want := range []string{"level=WARN", "The host is down.", (&hostError{}).Error()} {
		if !bytes.Contains(log.Bytes(), []byte(want)) {
			t.Errorf("no %q in %s", want, &log)
		}
	}
	// A file that is not there is no failure.
	log.Reset()
	f.openErr = space.ErrNotFound
	if w := ask(t, l, "GET", passURL, nil); w.Code != http.StatusNotFound || log.Len() != 0 {
		t.Errorf("%d, logged: %s", w.Code, &log)
	}
}

// The exported function as a caller without a space uses it.
func TestServePassedWithoutASpace(t *testing.T) {
	t.Parallel()
	serve := func(f *passFake, header map[string]string) (*httptest.ResponseRecorder, []int, error) {
		r := httptest.NewRequest("GET", "/assets/p/v.mp4", nil)
		for k, v := range header {
			r.Header.Set(k, v)
		}
		w := httptest.NewRecorder()
		var statuses []int
		err := ServePassed(w, r, Passing{From: f, Rel: "p/v.mp4", ID: passID, Headers: func(h http.Header, status int) {
			statuses = append(statuses, status)
			h.Set("Cache-Control", "public, max-age=60")
		}})
		return w, statuses, err
	}
	for _, c := range []struct {
		header map[string]string
		status int
	}{
		{nil, 200},
		{map[string]string{"Range": "bytes=1-2"}, 206},
		{map[string]string{"Range": "bytes=20-"}, 416},
		{map[string]string{"If-Match": `"old"`}, 412},
		{map[string]string{"If-None-Match": `"abc123"`}, 304},
	} {
		w, statuses, err := serve(newPassFake(), c.header)
		if err != nil || w.Code != c.status || !slices.Equal(statuses, []int{c.status}) || w.Header().Get("Cache-Control") != "public, max-age=60" {
			t.Errorf("%v: %d %v %v %v", c.header, w.Code, statuses, w.Header(), err)
		}
	}
	// An error before the first byte leaves the answer to the caller.
	for _, want := range []error{space.ErrNotPassed, space.ErrNotFound, &space.UnavailableError{Msg: "Down.", Err: &hostError{}}} {
		f := newPassFake()
		f.openErr = want
		w, statuses, err := serve(f, nil)
		var he *hostError
		if err == nil || errors.As(err, &he) || err.Error() != want.Error() || len(w.Header()) != 0 || w.Body.Len() != 0 || len(statuses) != 0 {
			t.Errorf("%v: %v %v %q %v", want, err, w.Header(), w.Body, statuses)
		}
	}
}
