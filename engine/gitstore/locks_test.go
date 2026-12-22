package gitstore

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

// A write of the index or a ref is not stopped by canceling. Without a
// deadline of the caller's it ends after writeCap; a caller's deadline, later
// or earlier (a restore of a large space has a long one), is kept as it is.
func TestUncanceledWritesAreCapped(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	c, done := notCanceled(ctx)
	defer done()
	if c.Err() != nil {
		t.Fatal("canceling stops the write")
	}
	if d, ok := c.Deadline(); !ok || time.Until(d) > writeCap {
		t.Errorf("no cap: %v %v", d, ok)
	}
	for _, within := range []time.Duration{time.Second, writeCap + 3*time.Minute} {
		parent, cancel := context.WithTimeout(context.Background(), within)
		want, _ := parent.Deadline()
		cancel() // canceled, deadline still there
		c, done := notCanceled(parent)
		if c.Err() != nil {
			t.Errorf("%v: canceling stops the write", within)
		}
		if d, ok := c.Deadline(); !ok || !d.Equal(want) {
			t.Errorf("%v: deadline %v, the caller's %v", within, d, want)
		}
		done()
	}
}

// The lock of a commit-graph write (Maintain) that was killed is removed with
// the others; nothing else under objects/ is touched.
func TestRemoveStaleLocksTakesTheCommitGraphChainLock(t *testing.T) {
	t.Parallel()
	gd := t.TempDir()
	old := time.Now().Add(-2 * time.Minute)
	put := func(rel string) string {
		p := filepath.Join(gd, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, nil, 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(p, old, old); err != nil {
			t.Fatal(err)
		}
		return p
	}
	chain := put("objects/info/commit-graphs/commit-graph-chain.lock")
	other := put("objects/pack/tmp.lock")
	if _, err := RemoveStaleLocks(gd, StaleLockAge, time.Now()); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(chain); err == nil {
		t.Error("commit-graph-chain.lock is still there")
	}
	if _, err := os.Stat(other); err != nil {
		t.Errorf("a file under objects/ was removed: %v", err)
	}
}

// A lock from a time that is still to come was made under a wrong clock: by
// its age it would never be old enough.
func TestRemoveStaleLocksFromTheFuture(t *testing.T) {
	t.Parallel()
	gd := t.TempDir()
	now := time.Now()
	for name, at := range map[string]time.Duration{"index.lock": 365 * 24 * time.Hour, "HEAD.lock": 5 * time.Second} {
		p := filepath.Join(gd, name)
		if err := os.WriteFile(p, nil, 0o644); err != nil {
			t.Fatal(err)
		}
		if err := os.Chtimes(p, now.Add(at), now.Add(at)); err != nil {
			t.Fatal(err)
		}
	}
	got, err := RemoveStaleLocks(gd, StaleLockAge, now)
	if err != nil || len(got) != 1 || got[0].Path != "index.lock" {
		t.Errorf("%+v %v", got, err)
	}
}
