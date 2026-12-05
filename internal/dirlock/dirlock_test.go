package dirlock

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

func TestSecondAcquireFailsUntilReleased(t *testing.T) {
	// Non-ASCII on purpose: the path is passed to the system as it is.
	dir := filepath.Join(t.TempDir(), "数据 目录")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "engine.lock")
	first, err := Acquire(path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Acquire(path); !errors.Is(err, ErrLocked) {
		t.Fatalf("second acquire: %v", err)
	}
	if err := first.Release(); err != nil {
		t.Fatal(err)
	}
	if err := first.Release(); err != nil {
		t.Fatalf("a second release: %v", err)
	}
	again, err := Acquire(path)
	if err != nil {
		t.Fatalf("after release: %v", err)
	}
	defer again.Release()
	if again.Path() != path {
		t.Fatal(again.Path())
	}
}

func TestAcquireInAMissingDirectoryIsAnErrorNotALock(t *testing.T) {
	_, err := Acquire(filepath.Join(t.TempDir(), "missing", "engine.lock"))
	if err == nil || errors.Is(err, ErrLocked) {
		t.Fatalf("%v", err)
	}
}
