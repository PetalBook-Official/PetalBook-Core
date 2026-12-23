package space

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

func seedPages(t *testing.T, root string, n int, words []string) {
	if n <= 0 {
		t.Fatal("PETALBOOK_MEASURE_PAGES is not set")
	}
	for i := 0; i < n; i++ {
		dir := filepath.Join(root, fmt.Sprintf("folder%02d", i%50), fmt.Sprintf("sub%d", i%7))
		if i < 350 {
			if err := os.MkdirAll(dir, 0o755); err != nil {
				t.Fatal(err)
			}
		}
		var b strings.Builder
		fmt.Fprintf(&b, "---\nid: %010X\ntitle: Page %d %s\ntags: [t%d, %s]\nstatus: s%d\n---\n", 0x300000000+i, i, words[i%len(words)], i%40, words[(i*7)%len(words)], i%5)
		for j := 0; j < 30; j++ {
			b.WriteString(words[(i+j*j)%len(words)])
			b.WriteByte(' ')
			if j%10 == 9 {
				b.WriteString("\n\n")
			}
		}
		b.WriteString(strings.Repeat("夜来风雨声，花落知多少。The quick brown fox jumps over the lazy dog.\n", 15))
		if err := os.WriteFile(filepath.Join(dir, fmt.Sprintf("page%d.md", i)), []byte(b.String()), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func pct(d []time.Duration) string {
	slices.Sort(d)
	q := func(p float64) time.Duration { return d[int(p*float64(len(d)-1))].Round(10 * time.Microsecond) }
	return fmt.Sprintf("p50 %v, p90 %v, p99 %v", q(0.5), q(0.9), q(0.99))
}
