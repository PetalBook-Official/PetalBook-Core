package main

import (
	"context"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

// The engine on one space (--space) holds the space's lock, so a lock file
// git left in a crash long ago is removed when it opens the space, as the
// engine on a data directory does, unless a git works in the folder.
func TestServeOnASpaceRemovesStaleGitLocks(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("elsewhere any git on the machine (another test's) keeps the locks")
	}
	dir := filepath.Join(t.TempDir(), "notes")
	c := serveConfig{space: dir, stateDir: t.TempDir(), committer: "Test <t@example.com>"}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	ctx := context.Background()
	b, err := c.openFixed(ctx, log, true)
	if err != nil {
		t.Fatal(err)
	}
	if err := b.shutdown(ctx); err != nil {
		t.Fatal(err)
	}
	lock := filepath.Join(dir, ".git", "index.lock")
	if err := os.WriteFile(lock, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	old := time.Now().Add(-2 * time.Minute)
	if err := os.Chtimes(lock, old, old); err != nil {
		t.Fatal(err)
	}
	if b, err = c.openFixed(ctx, log, true); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { b.shutdown(ctx) })
	if _, err := os.Stat(lock); err == nil {
		t.Fatal("the stale index.lock is still there")
	}
}
