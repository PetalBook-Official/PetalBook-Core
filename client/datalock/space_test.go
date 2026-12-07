package datalock

import (
	"os"
	"path/filepath"
	"testing"
)

func TestSpaceDir(t *testing.T) {
	root := filepath.Join(t.TempDir(), "notes")
	// Not a repository yet, no state directory: the caller locks later.
	if d, err := SpaceDir(root, ""); err != nil || d != "" {
		t.Fatalf("%q %v", d, err)
	}
	state := filepath.Join(t.TempDir(), "state")
	if d, err := SpaceDir(root, state); err != nil || d != state {
		t.Fatalf("%q %v", d, err)
	}
	// A repository: its .git, never the work tree.
	os.MkdirAll(filepath.Join(root, ".git"), 0o755)
	if d, err := SpaceDir(root, state); err != nil || d != filepath.Join(root, ".git") {
		t.Fatalf("%q %v", d, err)
	}
	// A .git file that names the folder.
	linked := filepath.Join(t.TempDir(), "linked")
	os.MkdirAll(filepath.Join(linked, "real"), 0o755)
	os.WriteFile(filepath.Join(linked, ".git"), []byte("gitdir: real\n"), 0o644)
	if d, err := SpaceDir(linked, ""); err != nil || d != filepath.Join(linked, "real") {
		t.Fatalf("%q %v", d, err)
	}
}
