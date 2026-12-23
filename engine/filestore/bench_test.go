package filestore

import (
	"fmt"
	"strings"
	"testing"
)

// BenchmarkSave is a save of a page of 4 KB, from the change to the answer, all
// flushes included, in a space with 1,000 pages.
func BenchmarkSave(b *testing.B) {
	d := newDevice(b)
	for i := range 1000 {
		id := fmt.Sprintf("0A0A0A%04d", i)
		d.put(fmt.Sprintf("Folder %d/Page %d.md", i%20, i), pageText(id, fmt.Sprintf("Page %d", i), strings.Repeat("a line of the page\n", 200)))
	}
	d.open()
	b.ResetTimer()
	for i := range b.N {
		if err := update(d, "0A0A0A0007", body(strings.Repeat("a line of the page\n", 200)+fmt.Sprintf("%d\n", i))); err != nil {
			b.Fatal(err)
		}
	}
}
