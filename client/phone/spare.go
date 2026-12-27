package phone

import (
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

// On a disk that takes nothing a deletion has to be written down too before it makes
// room, and the databases need a little to be opened. A file of no use is kept for
// that, and given up for as long as it takes.

const (
	spareName = "spare"
	spareSize = 4 << 20
	// spareLeft is what stays free beside it, for what the person writes.
	spareLeft = 2 << 20
)

type spare struct {
	file string
	free func() (int64, error)

	mu    sync.Mutex
	users int // who needs the room now
}

// wanted says whether a request deletes something or may finish a to-do, on a disk that is
// about full.
func (s *spare) wanted(r *http.Request) bool {
	p := r.URL.Path
	if r.Method == http.MethodDelete || strings.HasSuffix(p, "/pages/batch") || strings.HasSuffix(p, "/attachments/cleanup") ||
		r.Method == http.MethodPatch && strings.HasPrefix(p, "/api/todos/") || r.Method == http.MethodPut && strings.HasSuffix(p, "/todo") {
		return s.short()
	}
	return false
}

func (s *spare) short() bool {
	free, err := s.free()
	return err == nil && free < 2*spareSize
}

// give gives the room up, until take. While there is enough it does nothing.
func (s *spare) give() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.users++
	if s.short() {
		os.Remove(s.file)
	}
}

// take takes the room again, once nobody needs it, or what there is of it beyond
// spareLeft.
func (s *spare) take() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.users--; s.users > 0 {
		return
	}
	if fi, err := os.Stat(s.file); err == nil && fi.Size() == spareSize {
		return
	}
	os.Remove(s.file)
	free, err := s.free()
	size := min(spareSize, free-spareLeft)
	if err != nil || size <= 0 || os.MkdirAll(filepath.Dir(s.file), 0o755) != nil {
		return
	}
	// Written, and not only made long: a file system may give a hole no room.
	if os.WriteFile(s.file, make([]byte, size), 0o600) != nil {
		os.Remove(s.file)
	}
}
