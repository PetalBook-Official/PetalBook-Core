package localapi

import (
	"fmt"
	"io/fs"
	"net/http"
	"net/http/httptest"
	"strings"
	"syscall"
	"testing"
)

// A device with no room left is said by a code of its own, not as a fault.
func TestFullDisk(t *testing.T) {
	err := fmt.Errorf("storing the draft: %w", &fs.PathError{Op: "write", Path: "x", Err: syscall.ENOSPC})
	w := httptest.NewRecorder()
	(&Handlers{host: localHost{}}).fail(w, err)
	if w.Code != http.StatusInsufficientStorage || !strings.Contains(w.Body.String(), `"error":"device_full"`) {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
}
