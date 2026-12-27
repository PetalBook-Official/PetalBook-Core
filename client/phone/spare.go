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
)

type spare struct {
	file string
	free func() (int64, error)

	mu    sync.Mutex
	users int // who needs the room now
}

// wanted says whether a request deletes something, on a disk that is about full.
func (s *spare) wanted(r *http.Request) bool {
	if r.Method != http.MethodDelete && !strings.HasSuffix(r.URL.Path, "/pages/batch") && !strings.HasSuffix(r.URL.Path, "/attachments/cleanup") {
		return false
	}
	return s.short()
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

// take takes the room again, once nobody needs it, or what there is of it.
func (s *spare) take() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.users--; s.users > 0 {
		return
	}
	if fi, err := os.Stat(s.file); err == nil && fi.Size() == spareSize {
		return
	}
	if os.MkdirAll(filepath.Dir(s.file), 0o755) != nil {
		return
	}
	f, err := os.Create(s.file)
	if err != nil {
		return
	}
	defer f.Close()
	// Written, and not only made long: a file system may give a hole no room. A write
	// that fails leaves what went in, and that is kept.
	for part, n := make([]byte, 64<<10), 0; n < spareSize && err == nil; n += len(part) {
		_, err = f.Write(part)
	}
}
