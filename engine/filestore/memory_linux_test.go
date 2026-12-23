package filestore

import (
	"fmt"
	"os"
	"runtime/debug"
	"strings"
	"testing"

	"petalbook.app/core/engine/index"
)

// rss is what the process has in memory (VmRSS) or had at most (VmHWM), in MB.
func rss(b *testing.B, name string) float64 {
	data, err := os.ReadFile("/proc/self/status")
	if err != nil {
		b.Skip(err)
	}
	var kb float64
	_, rest, _ := strings.Cut(string(data), name+":")
	fmt.Sscan(rest, &kb)
	return kb / 1024
}

// BenchmarkMemoryOfTheFirstOpening is how much more memory the first opening of
// 10,000 pages takes at most than the process had before: copy.db and the index
// are built. One process for each number: -bench 'First/phone$' -benchtime 1x.
func BenchmarkMemoryOfTheFirstOpening(b *testing.B) {
	for _, c := range []struct {
		name string
		l    index.Limits
	}{
		{"computer", index.Limits{}},
		{"cache8MB", index.Limits{BulkCacheKiB: 8 << 10}},
		{"readers2", index.Limits{Readers: 2}},
		{"phone", PhoneIndex},
		{"cache2MB,reader1", index.Limits{BulkCacheKiB: 2 << 10, Readers: 1}},
	} {
		b.Run(c.name, func(b *testing.B) {
			d := newDevice(b)
			d.index = c.l
			for i := range 10000 {
				var text strings.Builder
				for l := range 60 {
					fmt.Fprintf(&text, "Line %d of page %d, with word%d and word%d in it.\n", l, i, i*l%7919, (i+l)%10007)
				}
				d.put(fmt.Sprintf("Folder %d/Page %d.md", i%100, i), pageText(fmt.Sprintf("0A0A0%05d", i), fmt.Sprintf("Page %d", i), text.String()))
			}
			debug.FreeOSMemory()
			before := rss(b, "VmRSS")
			if err := os.WriteFile("/proc/self/clear_refs", []byte("5"), 0); err != nil {
				b.Skip(err)
			}
			b.ResetTimer()
			if err := d.st0().ready(b.Context()); err != nil {
				b.Fatal(err)
			}
			store := rss(b, "VmHWM") - before
			d.st.Close()
			d.open()
			b.StopTimer()
			b.ReportMetric(store, "store-MB")
			b.ReportMetric(rss(b, "VmHWM")-before, "peak-MB")
			b.ReportMetric(before, "before-MB")
		})
	}
}

// st0 is the store alone, for the part it has in the memory.
func (d *device) st0() *Store {
	d.st = New(d.options())
	return d.st
}
