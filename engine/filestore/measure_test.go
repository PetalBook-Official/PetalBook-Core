//go:build linux

package filestore

import (
	"context"
	"fmt"
	"os"
	"runtime/debug"
	"slices"
	"strconv"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// TestMeasureAFirstCopy prints what the first copy of a space costs on a device:
// how long it takes, how long a save waits meanwhile, and the most memory. It is
// skipped unless PETALBOOK_MEASURE_PAGES says how many pages there are;
// PETALBOOK_MEASURE_BATCH is how many files are placed at a time, without another
// bound. Run it alone, since memory SQLite frees is kept by the process:
//
//	PETALBOOK_MEASURE_PAGES=10000 go test ./engine/filestore -run MeasureAFirstCopy -v -count=1
func TestMeasureAFirstCopy(t *testing.T) {
	n, _ := strconv.Atoi(os.Getenv("PETALBOOK_MEASURE_PAGES"))
	if n == 0 {
		t.Skip("PETALBOOK_MEASURE_PAGES is not set")
	}
	d := newDevice(t)
	if b, _ := strconv.Atoi(os.Getenv("PETALBOOK_MEASURE_BATCH")); b > 0 {
		d.more = append(d.more, func(o *Options) { o.batch = b })
	}
	d.open()
	debug.FreeOSMemory()
	base := anonMB()
	words := strings.Fields("spring river flower moon night garden mountain rain wind autumn cloud snow 春眠 不觉 晓 处处 闻 啼鸟 夜来 风雨 声 花落 知 多少")
	text := func(i int) string {
		var b strings.Builder
		fmt.Fprintf(&b, "---\nid: %010X\ntitle: Page %d %s\ntags: [t%d, %s]\nstatus: s%d\n---\n",
			0x300000000+i, i, words[i%len(words)], i%40, words[i*7%len(words)], i%5)
		for j := range 30 {
			b.WriteString(words[(i+j*j)%len(words)] + " ")
			if j%10 == 9 {
				b.WriteString("\n\n")
			}
		}
		b.WriteString(strings.Repeat("夜来风雨声，花落知多少。The quick brown fox jumps over the lazy dog.\n", 15))
		return b.String()
	}
	start := time.Now()
	err := d.st.Receive(context.Background(), Part{Commit: commit(1), Read: func(put func(File) error) (string, error) {
		for i := range n {
			if err := put(has(fmt.Sprintf("folder%02d/sub%d/page%d.md", i%50, i%7, i), text(i))); err != nil {
				return "", err
			}
		}
		return "", nil
	}})
	if err != nil {
		t.Fatal(err)
	}
	received := time.Since(start)
	debug.FreeOSMemory()
	between := anonMB()

	peak, over := make(chan float64), make(chan struct{})
	go func() {
		m := 0.0
		for {
			select {
			case <-over:
				peak <- m
				return
			case <-time.After(20 * time.Millisecond):
				m = max(m, anonMB())
			}
		}
	}()
	saves := make(chan []time.Duration)
	go func() {
		var took []time.Duration
		at := time.Now() // the first one counts: it comes while the set is planned
		p, err := d.s.Create(space.Author{}, space.CreateInput{Folder: "Mine", Body: "begun\n"})
		took = append(took, time.Since(at))
		for i := 0; err == nil; i++ {
			select {
			case <-over:
				saves <- took
				return
			case <-time.After(20 * time.Millisecond):
			}
			at = time.Now()
			p, err = d.s.Update(space.Author{}, p.ID, p.Rev, func(m page.Meta, _ string) (page.Meta, string, error) {
				return m, fmt.Sprintf("save %d\n", i), nil
			})
			took = append(took, time.Since(at))
		}
		t.Error(err)
		<-over
		saves <- took
	}()
	start = time.Now()
	d.takeIn()
	all := time.Since(start)
	close(over)
	most, took := <-peak, <-saves
	first := all
	if len(took) > 0 {
		first = took[0]
	}
	slices.Sort(took)
	if len(took) == 0 {
		took = append(took, all)
	}
	for _, i := range []int{0, n / 2, n - 1} {
		if _, err := d.s.Get(fmt.Sprintf("%010X", 0x300000000+i)); err != nil {
			t.Errorf("page %d: %v", i, err)
		}
	}
	t.Logf("%d pages: received in %v, placed in %v; %d saves meanwhile, the first %v, p50 %v, p95 %v, longest %v; memory +%.0f MB before, at most +%.0f MB",
		n, received.Round(time.Millisecond), all.Round(time.Millisecond), len(took), first.Round(time.Millisecond), took[len(took)/2].Round(time.Millisecond),
		took[len(took)*95/100].Round(time.Millisecond), took[len(took)-1].Round(time.Millisecond), between-base, most-base)
}

// anonMB is the anonymous memory of the process: SQLite's caches are in it.
func anonMB() float64 {
	data, _ := os.ReadFile("/proc/self/smaps_rollup")
	for line := range strings.Lines(string(data)) {
		if v, ok := strings.CutPrefix(line, "Anonymous:"); ok {
			kb, _ := strconv.Atoi(strings.TrimSpace(strings.TrimSuffix(strings.TrimSpace(v), "kB")))
			return float64(kb) / 1024
		}
	}
	return 0
}
