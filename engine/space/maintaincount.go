package space

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync/atomic"
)

// maintainCountFile, in the state directory, holds how many commits (or pushed
// changes, for a space that follows a remote) there have been since the last
// packing. A space that is closed and opened again often never reaches the
// threshold in one session; with the count kept, the open that finds it at the
// threshold starts the packing. It is a hint: a lost or stale file costs one
// early or one late packing, so it is written without fsync.
const maintainCountFile = "maintain.count"

// countSaveEvery is how much the count has to move from what is stored before
// it is written again (a reset and Close always write).
const countSaveEvery = 10

// countStore is where the count is kept; the zero value keeps nothing.
type countStore struct {
	path  string
	saved atomic.Int64
}

// load reads the stored count: 0 when there is none or it is unreadable.
func (c *countStore) load(stateDir string) int64 {
	c.path = filepath.Join(stateDir, maintainCountFile)
	b, err := os.ReadFile(c.path)
	if err != nil {
		return 0
	}
	n, err := strconv.ParseInt(strings.TrimSpace(string(b)), 10, 64)
	if err != nil || n < 0 {
		return 0
	}
	c.saved.Store(n)
	return n
}

// save stores n if it is countSaveEvery or more away from what is stored, or
// if force. The file is replaced atomically; a failure is ignored.
func (c *countStore) save(n int64, force bool) {
	if c.path == "" {
		return
	}
	if d := n - c.saved.Load(); !force && d < countSaveEvery && -d < countSaveEvery {
		return
	}
	if n == c.saved.Load() {
		return
	}
	tmp := c.path + ".tmp"
	if os.WriteFile(tmp, []byte(strconv.FormatInt(n, 10)+"\n"), 0o644) != nil {
		return
	}
	if os.Rename(tmp, c.path) != nil {
		os.Remove(tmp)
		return
	}
	c.saved.Store(n)
}
