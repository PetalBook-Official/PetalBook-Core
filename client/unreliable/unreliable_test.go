package unreliable

import (
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strings"
	"sync/atomic"
	"syscall"
	"testing"
	"time"
)

func TestFaults(t *testing.T) {
	t.Parallel()
	var arrived atomic.Int32
	target := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		arrived.Add(1)
		w.Header().Set("PetalBook-API", "1")
		_, _ = io.WriteString(w, "hello "+string(b))
	}))
	defer target.Close()
	s, err := New(target.URL)
	if err != nil {
		t.Fatal(err)
	}
	front := httptest.NewServer(s)
	defer front.Close()
	defer s.Close()
	c := &http.Client{Timeout: 500 * time.Millisecond, Transport: &http.Transport{DisableKeepAlives: true}, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	ask := func() (int, http.Header, string, error) {
		resp, err := c.Post(front.URL+"/api/x", "text/plain", strings.NewReader("you"))
		if err != nil {
			return 0, nil, "", err
		}
		defer resp.Body.Close()
		b, err := io.ReadAll(resp.Body)
		return resp.StatusCode, resp.Header, string(b), err
	}
	for _, tt := range []struct {
		name    string
		f       Fault
		status  int
		body    string
		fails   bool
		arrives int32
	}{
		{"none", Fault{Kind: Reset, Path: "/other"}, 200, "hello you", false, 1},
		{"another method", Fault{Kind: Reset, Method: "GET"}, 200, "hello you", false, 1},
		{"hang", Fault{Kind: Hang}, 0, "", true, 0},
		{"hang after it arrived", Fault{Kind: Hang, Deliver: true}, 0, "", true, 1},
		{"stall", Fault{Kind: Stall, Bytes: 5}, 200, "hello", true, 1},
		{"trickle", Fault{Kind: Trickle, EveryMS: 1}, 200, "hello you", false, 1},
		{"cut", Fault{Kind: Cut, Bytes: 5}, 200, "hello", true, 1},
		{"reset", Fault{Kind: Reset}, 0, "", true, 0},
		{"reset after it arrived", Fault{Kind: Reset, Deliver: true}, 0, "", true, 1},
		{"redirect", Fault{Kind: Redirect}, 302, "", false, 0},
		{"portal", Fault{Kind: Portal}, 200, "<!doctype html><title>Welcome</title><p>Sign in to use this network.</p>", false, 0},
		{"empty object", Fault{Kind: Answer, Body: "{}"}, 200, "{}", false, 0},
		{"empty", Fault{Kind: Answer}, 200, "", false, 0},
		{"204", Fault{Kind: Answer, Status: 204}, 204, "", false, 0},
		{"502 after it arrived", Fault{Kind: Answer, Status: 502, Deliver: true}, 502, "", false, 1},
	} {
		arrived.Store(0)
		s.Set(tt.f)
		status, h, body, err := ask()
		if status != tt.status || body != tt.body || (err != nil) != tt.fails || arrived.Load() != tt.arrives {
			t.Errorf("%s: %d %q %v, arrived %d", tt.name, status, body, err, arrived.Load())
		}
		if ours := h.Get("PetalBook-API") != ""; status != 0 && ours != (tt.arrives == 1 && tt.f.Kind != Answer) {
			t.Errorf("%s: headers %v", tt.name, h)
		}
	}

	s.Set(Fault{Kind: Reset, Times: 1})
	if _, _, _, err := ask(); !isReset(err) {
		t.Errorf("reset: %v", err)
	}
	if status, _, _, _ := ask(); status != 200 {
		t.Errorf("after the one time: %d", status)
	}

	arrived.Store(0)
	s.Set(Fault{Kind: Late, DelayMS: 50, Times: 1})
	if _, _, _, err := ask(); err == nil || arrived.Load() != 0 {
		t.Errorf("late: %v, arrived %d", err, arrived.Load())
	}
	for end := time.Now().Add(20 * time.Second); arrived.Load() == 0; time.Sleep(time.Millisecond) {
		if time.Now().After(end) {
			t.Fatal("the late request never arrived")
		}
	}
}

func TestControl(t *testing.T) {
	t.Parallel()
	s, err := New("http://127.0.0.1:1")
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	ask := func(method, path, body string) string {
		w := httptest.NewRecorder()
		s.ServeHTTP(w, httptest.NewRequest(method, path, strings.NewReader(body)))
		return w.Body.String()
	}
	ask("PUT", ControlPath, `[{"kind":"answer","method":"GET","path":"/api/","times":2,"status":429}]`)
	ask("GET", "/api/x?a=1", "")
	if got, want := ask("GET", ControlPath, ""), `{"faults":[{"kind":"answer","method":"GET","path":"/api/","times":1,"status":429}],"requests":[{"method":"GET","path":"/api/x?a=1","fault":"answer"}]}`; got != want {
		t.Errorf("got  %s\nwant %s", got, want)
	}
	if got, want := ask("DELETE", ControlPath, ""), `{"faults":[],"requests":[]}`; got != want {
		t.Errorf("got %s", got)
	}
}

// Windows has a number of its own for it (WSAECONNRESET), which is not syscall.ECONNRESET there.
func isReset(err error) bool {
	var no syscall.Errno
	return errors.As(err, &no) && (no == syscall.ECONNRESET || runtime.GOOS == "windows" && no == 10054)
}
