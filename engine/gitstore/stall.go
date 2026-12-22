package gitstore

import (
	"context"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

// longestFetch bounds a fetch that has something come all the time.
const longestFetch = 24 * time.Hour

// fetchLimits are how long a fetch may take and what git is told about a
// server that goes silent (see Options.StallTimeout).
func (r *Repo) fetchLimits(timeout time.Duration) (time.Duration, []string) {
	if r.opt.StallTimeout <= 0 {
		return timeout, nil
	}
	secs := max(1, int((r.opt.StallTimeout+time.Second-1)/time.Second))
	return longestFetch, []string{"GIT_HTTP_LOW_SPEED_LIMIT=1", "GIT_HTTP_LOW_SPEED_TIME=" + strconv.Itoa(secs)}
}

// fetch runs a git fetch. With a StallTimeout it removes what fetches that did
// not end left, before (a killed run's) and after a failure (its own).
func (r *Repo) fetch(ctx context.Context, timeout time.Duration, stdin []byte, args ...string) error {
	timeout, env := r.fetchLimits(timeout)
	if env != nil {
		r.RemoveTempPacks(ctx)
	}
	_, err := r.netWith(ctx, timeout, env, stdin, append([]string{"fetch"}, args...)...)
	if err != nil && env != nil {
		r.RemoveTempPacks(context.WithoutCancel(ctx))
	}
	return err
}

// packWriters counts, for each folder, the gits of this process at work there
// that write packs.
var packWriters = struct {
	sync.Mutex
	n map[string]int
}{n: map[string]int{}}

var writesPacks = map[string]bool{"fetch": true, "repack": true}

// writingPack counts a git that writes packs in, until done is called.
func (r *Repo) writingPack() (done func()) {
	dir := filepath.Clean(r.opt.Dir)
	packWriters.Lock()
	packWriters.n[dir]++
	packWriters.Unlock()
	return func() {
		packWriters.Lock()
		defer packWriters.Unlock()
		if packWriters.n[dir]--; packWriters.n[dir] <= 0 {
			delete(packWriters.n, dir)
		}
	}
}

// RemoveTempPacks removes the packs that were never finished: git writes a pack
// under a temporary name, and a git that is stopped leaves it, as large as what
// had come. Nothing is done while a git of this process writes one. Only for a
// repository no other process works in.
func (r *Repo) RemoveTempPacks(ctx context.Context) {
	l, err := r.Layout(ctx)
	if err != nil {
		return
	}
	dir := filepath.Join(l.GitDir, "objects", "pack")
	packWriters.Lock()
	defer packWriters.Unlock()
	if packWriters.n[filepath.Clean(r.opt.Dir)] > 0 {
		return
	}
	es, err := os.ReadDir(dir)
	if err != nil {
		return
	}
	for _, e := range es {
		n := e.Name()
		if strings.HasPrefix(n, "tmp_pack_") || strings.HasPrefix(n, "tmp_idx_") || strings.HasPrefix(n, "tmp_rev_") {
			_ = os.Remove(filepath.Join(dir, n)) // what stays is tried again next time
		}
	}
}
