//go:build linux

package copies_test

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"

	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/space"
)

// The measurements of a large copy. They run only when asked for:
//
//	PETALBOOK_COPIES_MEASURE=50000 go test ./client/copies -run '^TestMeasure$' -v -timeout 60m
//
// The server is another process, so that the numbers are the device's.

// TestMeasureServer is the server's process.
func TestMeasureServer(t *testing.T) {
	n, _ := strconv.Atoi(os.Getenv("PETALBOOK_COPIES_MEASURE_SERVER"))
	if n == 0 {
		t.Skip("part of TestMeasure")
	}
	srv := copiestest.New(t)
	big := srv.AddSpace("BIG0000001", "Big", "bo", false)
	big.Outside(func(root string) {
		text := strings.Repeat("A sentence of a page that is about as long as pages are, with [a link](/Folder%2000/Page%2000001.md) in it.\n\n", 12)
		for i := range n {
			f := filepath.Join(root, fmt.Sprintf("Folder %02d", i%100), fmt.Sprintf("Page %05d.md", i))
			if i < 100 {
				os.MkdirAll(filepath.Dir(f), 0o755)
			}
			os.WriteFile(f, fmt.Appendf(nil, "---\nid: %s\ntitle: Page %05d\n---\n%s%d\n", fmt.Sprintf("7%09d", i), i, text, i), 0o644)
		}
		git(t, root, "add", "-A")
		git(t, root, "-c", "gc.auto=0", "-c", "maintenance.auto=false", "commit", "-q", "-m", "pages")
		git(t, root, "gc", "-q")
	})
	var small []string
	for i := range 20 {
		id := fmt.Sprintf("SMALL%05d", i)
		create(t, srv.AddSpace(id, "Small", "bo", false).Sp(), "Page", text)
		small = append(small, id)
	}
	fmt.Printf("ready %s %s\n", srv.URL, srv.Token("bo"))
	in := bufio.NewScanner(os.Stdin)
	for in.Scan() {
		switch cmd, arg, _ := strings.Cut(in.Text(), " "); cmd {
		case "edit":
			edit(t, big.Sp(), arg, add("written there\n"))
			big.Tip()
		case "reset":
			srv.Reset()
		}
		got, sent := srv.Bytes()
		json.NewEncoder(os.Stdout).Encode(map[string]any{"requests": srv.Count(""), "in": got, "out": sent})
	}
}

type serverProc struct {
	t        *testing.T
	in       io.Writer
	out      *bufio.Scanner
	url, tok string
}

func (s *serverProc) do(cmd string) (r struct{ Requests, In, Out int64 }) {
	fmt.Fprintln(s.in, cmd)
	if !s.out.Scan() || json.Unmarshal(s.out.Bytes(), &r) != nil {
		s.t.Fatalf("the server said %q", s.out.Text())
	}
	return r
}

func startServer(t *testing.T, n int) *serverProc {
	cmd := exec.Command(os.Args[0], "-test.run", "^TestMeasureServer$", "-test.timeout", "0")
	cmd.Env = append(os.Environ(), "PETALBOOK_COPIES_MEASURE_SERVER="+strconv.Itoa(n))
	in, _ := cmd.StdinPipe()
	out, _ := cmd.StdoutPipe()
	cmd.Stderr = os.Stderr
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { in.Close(); io.Copy(io.Discard, out); cmd.Wait() })
	s := &serverProc{t: t, in: in, out: bufio.NewScanner(out)}
	for s.out.Scan() {
		if f := strings.Fields(s.out.Text()); len(f) == 3 && f[0] == "ready" {
			s.url, s.tok = f[1], f[2]
			return s
		}
		t.Log(s.out.Text())
	}
	t.Fatal("no server")
	return nil
}

func rss(field string) string {
	b, _ := os.ReadFile("/proc/self/status")
	for l := range strings.Lines(string(b)) {
		if v, ok := strings.CutPrefix(l, field+":"); ok {
			return strings.TrimSpace(v)
		}
	}
	return ""
}

func TestMeasure(t *testing.T) {
	n, _ := strconv.Atoi(os.Getenv("PETALBOOK_COPIES_MEASURE"))
	if n == 0 {
		t.Skip("set PETALBOOK_COPIES_MEASURE to the number of pages, 2000 or more")
	}
	srv := startServer(t, n)
	// Every git is counted by a git in front of it.
	real, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	bin, log := t.TempDir(), filepath.Join(t.TempDir(), "log")
	if err := os.WriteFile(bin+"/git", fmt.Appendf(nil, "#!/bin/sh\necho x >>%q\nexec %q \"$@\"\n", log, real), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+":"+os.Getenv("PATH"))
	procs := func() int { b, _ := os.ReadFile(log); return len(b) / 2 }

	d := newDevice(t)
	measure := func(name string, f func()) {
		t.Helper()
		runtime.GC()
		os.WriteFile("/proc/self/clear_refs", []byte("5"), 0o200) // VmHWM starts again
		srv.do("reset")
		p, start := procs(), time.Now()
		var a, b syscall.Rusage
		syscall.Getrusage(syscall.RUSAGE_SELF, &a)
		f()
		took := time.Since(start)
		syscall.Getrusage(syscall.RUSAGE_SELF, &b)
		var kids syscall.Rusage
		syscall.Getrusage(syscall.RUSAGE_CHILDREN, &kids)
		c := srv.do("count")
		t.Logf("%-34s %8.2fs, engine CPU %6.2fs, engine peak %s, largest git so far %d MB, %d gits, %d requests, %.1f KB sent, %.1f KB received", name, took.Seconds(),
			time.Duration(b.Utime.Nano()+b.Stime.Nano()-a.Utime.Nano()-a.Stime.Nano()).Seconds(), rss("VmHWM"), kids.Maxrss/1024, procs()-p, c.Requests, float64(c.In)/1024, float64(c.Out)/1024)
	}

	acc, err := d.svc.Connect(t.Context(), srv.url, srv.tok)
	if err != nil {
		t.Fatal(err)
	}
	var id string
	step := time.Now()
	steps := func(s string) { t.Logf("    %-16s after %6.2fs", s, time.Since(step).Seconds()); step = time.Now() }
	d.onStep(steps)
	measure("first copy", func() {
		step = time.Now()
		if id, err = d.svc.Keep(t.Context(), acc.ID, "BIG0000001"); err != nil {
			t.Fatal(err)
		}
		d.sync(id)
	})
	d.onStep(nil)
	var git, work int64
	filepath.WalkDir(d.svc.Root(id), func(p string, e fs.DirEntry, _ error) error {
		if fi, err := e.Info(); err == nil && !e.IsDir() {
			if b := fi.Sys().(*syscall.Stat_t).Blocks * 512; strings.Contains(p, "/.git/") {
				git += b
			} else {
				work += b
			}
		}
		return nil
	})
	t.Logf("on the disk: %d MB of files, %d MB of Git", work>>20, git>>20)

	var pages []index.Summary
	measure("first opening (index)", func() {
		d.in(id, func(sp *space.Space) {
			for cur := ""; ; {
				r, err := sp.List(index.Query{Limit: 200, Sort: "title", Cursor: cur})
				if err != nil {
					t.Fatal(err)
				}
				pages = append(pages, r.Items...)
				if cur = r.Next; cur == "" {
					return
				}
			}
		})
	})
	d.sync(id)
	one := pages[100].ID
	d.edit(id, one, add("typed here\n"))
	d.onStep(steps)
	measure("one page sent", func() { step = time.Now(); d.sync(id) })
	d.onStep(nil)
	srv.do("edit " + pages[200].ID)
	var longest time.Duration
	stop, done := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(done)
		for i := 0; ; i++ {
			select {
			case <-stop:
				return
			case <-time.After(20 * time.Millisecond):
			}
			start := time.Now()
			d.edit(id, pages[300].ID, add("."))
			longest = max(longest, time.Since(start))
		}
	}()
	measure("one page received, while writing", func() { d.sync(id) })
	close(stop)
	<-done
	t.Logf("a save waited at most %v meanwhile", longest)
	d.sync(id)
	measure("nothing, by hand", func() { d.sync(id) })

	many := min(10_000, n/2)
	d.in(id, func(sp *space.Space) {
		start := time.Now()
		for _, p := range pages[1000 : 1000+many] {
			edit(t, sp, p.ID, add("typed here\n"))
		}
		t.Logf("%d edits made in %v", many, time.Since(start))
	})
	d.onStep(steps)
	measure(fmt.Sprintf("%d pages sent", many), func() { step = time.Now(); d.sync(id) })
	d.onStep(nil)

	idle := func(name string) {
		d.restart()
		d.svc.Poll()
		runtime.GC()
		t.Logf("%s: %s in memory, %d goroutines", name, rss("VmRSS"), runtime.NumGoroutine())
		wakes := 0
		measure(name+", an hour", func() {
			for at := time.Duration(0); at < time.Hour; wakes++ {
				d.svc.Poll()
				wait := d.svc.Poll().Sub(d.now())
				d.pass(wait)
				at += wait
			}
		})
		t.Logf("%s: woken %d times in an hour", name, wakes)
	}
	idle("idle with 1 copy")
	for i := range 19 {
		c, err := d.svc.Keep(t.Context(), acc.ID, fmt.Sprintf("SMALL%05d", i))
		if err != nil {
			t.Fatal(err)
		}
		d.sync(c)
	}
	idle("idle with 20 copies")
	d.restart()
	start := time.Now()
	d.in(id, func(*space.Space) {})
	t.Logf("the large one opened alone: %v", time.Since(start))
	d.close()
	d.gone = false
	start = time.Now()
	d.open()
	t.Logf("start with 20 copies: %v", time.Since(start))
	d.in(id, func(sp *space.Space) {
		t.Logf("the large one open after %v", time.Since(start))
		edit(t, sp, one, add("again\n"))
	})
	t.Logf("a page of it changed after %v", time.Since(start))
}
