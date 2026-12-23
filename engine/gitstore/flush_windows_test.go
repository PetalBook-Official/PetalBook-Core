package gitstore

import (
	"path/filepath"
	"syscall"
	"testing"
	"time"
)

// A file that another program has open for itself cannot be flushed. The flush
// waits a little, passes it over, and does not fail for it.
func TestFlushFilesPassesOverAHeldFile(t *testing.T) {
	t.Parallel()
	r, dir := flushRepo(t)
	name, err := syscall.UTF16PtrFromString(filepath.Join(dir, "a.md"))
	if err != nil {
		t.Fatal(err)
	}
	h, err := syscall.CreateFile(name, syscall.GENERIC_READ, syscall.FILE_SHARE_READ, nil, syscall.OPEN_EXISTING, syscall.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer syscall.CloseHandle(h)
	for _, again := range []bool{false, true} {
		start := time.Now()
		if err := r.FlushFiles(t.Context(), []string{"a.md", "d/e/b.md"}, again); err != nil {
			t.Errorf("again %v: %v", again, err)
		}
		if took := time.Since(start); took < heldLimit || took > 10*heldLimit {
			t.Errorf("again %v: it took %v", again, took)
		}
	}
}
