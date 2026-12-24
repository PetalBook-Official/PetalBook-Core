package copies_test

import (
	"archive/tar"
	"bytes"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/client/localapi"
)

// slowServer takes what is sent, and sends files, a piece at a time with
// pauses. least is the shortest such transfer.
type slowServer struct {
	url   string
	stall atomic.Bool // in the middle of each, nothing more comes or goes
	mu    sync.Mutex
	least time.Duration
}

const slowPause = 300 * time.Millisecond

func newSlowServer(t *testing.T) *slowServer {
	s := &slowServer{least: time.Hour}
	end := make(chan struct{})
	srv := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set(localapi.APIHeader, "1")
		if r.Method == "HEAD" {
			w.WriteHeader(404)
			return
		}
		begun := time.Now()
		wait := func(i int) bool {
			if i == 5 && s.stall.Load() {
				<-end
				return false
			}
			time.Sleep(slowPause)
			return true
		}
		done := func() {
			s.mu.Lock()
			s.least = min(s.least, time.Since(begun))
			s.mu.Unlock()
		}
		if strings.HasSuffix(r.URL.Path, "/files") {
			io.Copy(io.Discard, r.Body)
			w.Header().Set("Content-Type", "application/x-tar")
			tw := tar.NewWriter(w)
			tw.WriteHeader(&tar.Header{Typeflag: tar.TypeReg, Name: "f", Size: 4000, Mode: 0o644})
			for i := range 10 {
				if !wait(i) {
					return
				}
				tw.Write(make([]byte, 400))
				tw.Flush()
				http.NewResponseController(w).Flush()
			}
			tw.Close()
			done()
			return
		}
		for i := 0; ; i++ {
			if _, err := io.CopyN(io.Discard, r.Body, 512<<10); err == io.EOF {
				break
			} else if err != nil || !wait(i) {
				return
			}
		}
		done()
		w.Header().Set("Content-Type", "application/json")
		io.WriteString(w, `{"commit":"`+strings.Repeat("a", 40)+`"}`)
	}))
	srv.Config.ConnState = func(c net.Conn, st http.ConnState) {
		if st == http.StateNew {
			c.(*net.TCPConn).SetReadBuffer(64 << 10)
		}
	}
	srv.Start()
	t.Cleanup(func() { close(end); srv.CloseClientConnections(); srv.Close() })
	s.url = srv.URL
	return s
}

func bytesOf(b []byte) func() (io.ReadCloser, error) {
	return func() (io.ReadCloser, error) { return io.NopCloser(bytes.NewReader(b)), nil }
}

func countInto(n *int) func(string, int64, io.Reader) error {
	*n = 0
	return func(_ string, _ int64, r io.Reader) error {
		c, err := io.Copy(io.Discard, r)
		*n += int(c)
		return err
	}
}
