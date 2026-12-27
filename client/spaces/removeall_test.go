package spaces

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
)

// A link in a space's folder that points outside it must not have its target
// changed when the folder is deleted: only what is inside is touched.
func TestRemoveAllLeavesTheTargetsOfLinksAlone(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("links need a privilege on Windows; the walk is the same code")
	}
	base := t.TempDir()
	outside := filepath.Join(base, "outside.txt")
	if err := os.WriteFile(outside, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(outside, 0o644); err != nil { // whatever the umask is
		t.Fatal(err)
	}
	tree := filepath.Join(base, "space")
	locked := filepath.Join(tree, "locked")
	if err := os.MkdirAll(locked, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(locked, "f"), []byte("y"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(outside, filepath.Join(locked, "link")); err != nil {
		t.Fatal(err)
	}
	// A folder without write access makes the first RemoveAll fail.
	if err := os.Chmod(locked, 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(locked, 0o700) })
	if err := RemoveAll(tree); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(tree); !os.IsNotExist(err) {
		t.Fatalf("the folder is still there: %v", err)
	}
	fi, err := os.Stat(outside)
	if err != nil {
		t.Fatal(err)
	}
	if fi.Mode().Perm() != 0o644 {
		t.Fatalf("the link's target changed mode: %v", fi.Mode().Perm())
	}
}

// A file that somebody has open for a moment more, as Windows lets most open
// one, only makes the deletion take that much longer.
func TestRemoveAllWaitsForAFileInUse(t *testing.T) {
	t.Parallel()
	tree := filepath.Join(t.TempDir(), "space")
	file := filepath.Join(tree, "folder", "f")
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	f, err := os.Open(file)
	if err != nil {
		t.Fatal(err)
	}
	time.AfterFunc(300*time.Millisecond, func() { f.Close() })
	if err := RemoveAll(tree); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(tree); !os.IsNotExist(err) {
		t.Fatalf("the folder is still there: %v", err)
	}
}
