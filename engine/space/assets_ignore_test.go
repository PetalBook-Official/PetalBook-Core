package space

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestIgnoreAssetsAddsTheLineOnce(t *testing.T) {
	f := newRemoteSpace(t)
	ctx := context.Background()
	mustCreate(t, f.s, "", meta("title", "Doc"), "x\n")
	// A line of the person's, without an end of line.
	if err := os.WriteFile(filepath.Join(f.s.root, ".gitignore"), []byte("*.tmp"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := f.s.IgnoreAssets(ctx); err != nil {
		t.Fatal(err)
	}
	r := f.s.rem.Load().repo
	head := r.Head(ctx)
	if got := gitignoreOf(t, f.s.root); !strings.Contains(got, "*.tmp\n") || !strings.HasSuffix(got, "\n/assets/\n") {
		t.Fatalf("%q", got)
	}
	if r.CommitSubject(ctx, head) != AssetsIgnoredMessage || r.RemoteTip(ctx, "main") != head {
		t.Fatalf("%q, at the remote %s, not %s", r.CommitSubject(ctx, head), r.RemoteTip(ctx, "main"), head)
	}
	if err := f.s.IgnoreAssets(ctx); err != nil || r.Head(ctx) != head {
		t.Fatalf("again: %v", err)
	}
}
