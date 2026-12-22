package gitstore

import (
	"context"
	"math/rand"
	"net/http"
	"net/http/httptest"
	"net/http/httputil"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// slowly is a server in front of the one at to that hands on what is fetched
// piece by piece, each after a pause. From stop bytes on (0: never) nothing
// more comes and the connection stays open.
func slowly(t testing.TB, to string, piece int, pause time.Duration, stop *atomic.Int64) string {
	t.Helper()
	u, err := url.Parse(to)
	if err != nil {
		t.Fatal(err)
	}
	p := httputil.NewSingleHostReverseProxy(&url.URL{Scheme: u.Scheme, Host: u.Host})
	p.FlushInterval = -1
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		if q.Method == "POST" {
			w = &slowWriter{ResponseWriter: w, piece: piece, pause: pause, stop: stop, ctx: q.Context()}
		}
		p.ServeHTTP(w, q)
	}))
	t.Cleanup(srv.Close)
	return srv.URL + u.Path
}

type slowWriter struct {
	http.ResponseWriter
	piece int
	pause time.Duration
	stop  *atomic.Int64
	ctx   context.Context
	n     int64
}

func (w *slowWriter) Unwrap() http.ResponseWriter { return w.ResponseWriter }

func (w *slowWriter) Write(p []byte) (int, error) {
	done := 0
	for done < len(p) {
		if s := w.stop.Load(); s > 0 && w.n >= s {
			<-w.ctx.Done()
			return done, w.ctx.Err()
		}
		n, err := w.ResponseWriter.Write(p[done:min(len(p), done+w.piece)])
		done += n
		w.n += int64(n)
		if err != nil {
			return done, err
		}
		_ = http.NewResponseController(w.ResponseWriter).Flush()
		time.Sleep(w.pause)
	}
	return done, nil
}

// noise is content that does not compress.
func noise(n int) string {
	b := make([]byte, n)
	rand.New(rand.NewSource(int64(n))).Read(b)
	return string(b)
}

// tempPacks are the files a fetch that did not end left.
func tempPacks(t testing.TB, r *Repo) []string {
	t.Helper()
	found, err := filepath.Glob(filepath.Join(r.Dir(), ".git", "objects", "pack", "tmp_*"))
	if err != nil {
		t.Fatal(err)
	}
	return found
}

// With a time for a stall, a fetch may take as long as it needs while anything
// comes, and ends soon after nothing does. What a stopped one wrote is removed.
func TestAFetchEndsWhenNothingComesNotWhenItIsLong(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	remote := filterRemote(t)
	o := other(t, remote)
	write(t, o, "big.bin", noise(400<<10))
	sh(t, o, "add", ".")
	sh(t, o, "commit", "-qm", "1")
	sh(t, o, "push", "-q", "origin", "HEAD:main")
	from := New(Options{Dir: remote, AllowUnsafe: true})
	var stop atomic.Int64
	addr := slowly(t, serveHTTP(t, from, nil), 20<<10, 200*time.Millisecond, &stop)
	r := New(Options{Dir: filepath.Join(t.TempDir(), "clone"), AllowUnsafe: true, NetTimeout: 2 * time.Second, StallTimeout: 2 * time.Second})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	if err := r.SetRemote(ctx, addr); err != nil {
		t.Fatal(err)
	}
	if err := r.FetchFiltered(ctx, "main", true); err != nil {
		t.Fatal(err)
	}
	tip := r.RemoteTip(ctx, "main")

	stop.Store(200 << 10)
	begun := time.Now()
	err := r.PrefetchMove(ctx, "", tip)
	if KindOf(err) != KindOffline {
		t.Errorf("a server that went silent: %v", err)
	}
	if d := time.Since(begun); d > 20*time.Second {
		t.Errorf("it took %v to see it", d)
	}
	if left := tempPacks(t, r); len(left) > 0 {
		t.Errorf("left behind: %v", left)
	}

	stop.Store(0)
	// Of a run before this one that was killed.
	crashed := filepath.Join(r.Dir(), ".git", "objects", "pack", "tmp_pack_x1y2z3")
	if err := os.WriteFile(crashed, []byte(noise(100)), 0o444); err != nil {
		t.Fatal(err)
	}
	begun = time.Now()
	if err := r.PrefetchMove(ctx, "", tip); err != nil {
		t.Fatalf("a slow line: %v", err)
	}
	if d := time.Since(begun); d < 3*time.Second {
		t.Fatalf("too fast to say anything: %v", d)
	}
	if left := tempPacks(t, r); len(left) > 0 {
		t.Errorf("left behind: %v", strings.Join(left, " "))
	}
}
