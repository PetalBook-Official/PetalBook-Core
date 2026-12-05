package gitstore

import (
	"context"
	"reflect"
	"sort"
	"testing"
)

func TestTrackedFiles(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	r := newClone(t, bareRemote(t), nil)

	if got, err := r.TrackedFiles(ctx, ""); err != nil || len(got) != 0 {
		t.Fatalf("an empty repository has %v, %v", got, err)
	}

	write(t, r.Dir(), "a.md", "a\n")
	write(t, r.Dir(), "dir/bü.md", "b\n")
	commit(t, r, "a.md", "dir/bü.md")
	head := r.Head(ctx)

	// A file added to the index but not committed is in the index only.
	write(t, r.Dir(), "staged.md", "s\n")
	sh(t, r.Dir(), "add", "staged.md")

	sorted := func(p []string) []string { sort.Strings(p); return p }
	got, err := r.TrackedFiles(ctx, "")
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"a.md", "dir/bü.md", "staged.md"}; !reflect.DeepEqual(sorted(got), want) {
		t.Fatalf("index: %q, want %q", got, want)
	}
	got, err = r.TrackedFiles(ctx, "HEAD")
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"a.md", "dir/bü.md"}; !reflect.DeepEqual(sorted(got), want) {
		t.Fatalf("HEAD: %q, want %q", got, want)
	}
	if byID, err := r.TrackedFiles(ctx, head); err != nil || len(byID) != 2 {
		t.Fatalf("by id: %v %v", byID, err)
	}
	if _, err := r.TrackedFiles(ctx, "no-such-commit"); err == nil {
		t.Fatal("a commit the repository lacks is an error")
	}
}
