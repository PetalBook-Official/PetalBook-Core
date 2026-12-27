package diskuse_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"petalbook.app/core/client/diskuse"
)

func put(t *testing.T, path string, n int) {
	t.Helper()
	if err := errors.Join(os.MkdirAll(filepath.Dir(path), 0o755), os.WriteFile(path, make([]byte, n), 0o644)); err != nil {
		t.Fatal(err)
	}
	f, err := os.OpenFile(path, os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err := f.Sync(); err != nil { // the blocks are given out with that
		t.Fatal(err)
	}
}

// files is what the files alone take.
func files(t *testing.T, path string, skip ...string) int64 {
	t.Helper()
	n, err := diskuse.Measure(t.Context(), []diskuse.Folder{{Path: path, Skip: skip, FilesOnly: true}})
	if err != nil {
		t.Fatal(err)
	}
	return n
}

func TestTheRoomOnTheDiskIsMeasured(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	put(t, filepath.Join(dir, "small"), 1000)
	small := files(t, dir)
	if small < 1000 || small > 64<<10 {
		t.Errorf("a file of 1000 bytes takes %d", small)
	}
	put(t, filepath.Join(dir, "sub", "more"), 1000)
	if n := files(t, dir); n != 2*small {
		t.Errorf("two of them take %d, one %d", n, small)
	}
	if n := files(t, dir, "sub"); n != small {
		t.Errorf("without the folder: %d, not %d", n, small)
	}
	if n := files(t, filepath.Join(dir, "small")); n != small {
		t.Errorf("a file by its name: %d, not %d", n, small)
	}
	if n := files(t, filepath.Join(dir, "none")); n != 0 {
		t.Errorf("what is not there takes %d", n)
	}
	all, err := diskuse.Measure(t.Context(), []diskuse.Folder{{Path: dir}})
	if err != nil || all < 2*small {
		t.Errorf("with the folders: %d %v", all, err)
	}
}

func TestSparseAndLinkedFiles(t *testing.T) {
	t.Parallel()
	if runtime.GOOS == "windows" {
		t.Skip("lengths are counted there")
	}
	dir, out := t.TempDir(), t.TempDir()
	put(t, filepath.Join(out, "outside"), 1<<20)
	if err := errors.Join(os.Symlink(out, filepath.Join(dir, "folder")), os.Symlink(filepath.Join(out, "outside"), filepath.Join(dir, "file"))); err != nil {
		t.Fatal(err)
	}
	if n := files(t, dir); n > 64<<10 {
		t.Errorf("links are followed: %d", n)
	}
	if err := errors.Join(os.Remove(filepath.Join(dir, "folder")), os.Remove(filepath.Join(dir, "file"))); err != nil {
		t.Fatal(err)
	}
	f, err := os.Create(filepath.Join(dir, "sparse"))
	if err != nil {
		t.Fatal(err)
	}
	if err := errors.Join(f.Truncate(1<<30), f.Close()); err != nil {
		t.Fatal(err)
	}
	if n := files(t, dir); n > 1<<20 {
		t.Errorf("a file with nothing in it takes %d", n)
	}
	put(t, filepath.Join(dir, "one"), 100_000)
	before := files(t, dir)
	if err := os.Link(filepath.Join(dir, "one"), filepath.Join(dir, "two")); err != nil {
		t.Skip(err)
	}
	if n := files(t, dir); n != before {
		t.Errorf("a file with two names is counted twice: %d, not %d", n, before)
	}
}

func TestAMeasurementEnds(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	dir := t.TempDir()
	put(t, filepath.Join(dir, "a"), 10)
	if _, err := diskuse.Measure(ctx, []diskuse.Folder{{Path: dir}}); !errors.Is(err, context.Canceled) {
		t.Errorf("%v", err)
	}
}

func BenchmarkMeasure(b *testing.B) {
	dir := b.TempDir()
	for i := range 10_000 {
		p := filepath.Join(dir, fmt.Sprint(i/100), fmt.Sprint(i))
		if err := errors.Join(os.MkdirAll(filepath.Dir(p), 0o755), os.WriteFile(p, make([]byte, 1500), 0o644)); err != nil {
			b.Fatal(err)
		}
	}
	for b.Loop() {
		if _, err := diskuse.Measure(b.Context(), []diskuse.Folder{{Path: dir}}); err != nil {
			b.Fatal(err)
		}
	}
}
