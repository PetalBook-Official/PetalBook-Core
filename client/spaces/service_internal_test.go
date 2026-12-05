package spaces

import (
	"os"
	"path/filepath"
	"testing"
)

func TestRemoveAllDeletesReadOnlyFilesInReadOnlyFolders(t *testing.T) {
	root := filepath.Join(t.TempDir(), "空间")
	locked := filepath.Join(root, "objects", "pack")
	if err := os.MkdirAll(locked, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(locked, "p.pack"), []byte("x"), 0o400); err != nil {
		t.Fatal(err)
	}
	if err := os.Chmod(locked, 0o500); err != nil {
		t.Fatal(err)
	}
	if err := removeAll(root); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(root); !os.IsNotExist(err) {
		t.Fatalf("%v", err)
	}
	if err := removeAll(root); err != nil {
		t.Fatalf("a folder that is not there: %v", err)
	}
}

func TestWithinComparesPlacesNotSpellings(t *testing.T) {
	base := t.TempDir()
	deep := filepath.Join(base, "a", "b")
	if err := os.MkdirAll(deep, 0o755); err != nil {
		t.Fatal(err)
	}
	if !within(deep, base) || !within(deep, deep) || !within(filepath.Join(deep, "..", "b"), filepath.Join(base, "a")) {
		t.Fatal("below or equal was not found")
	}
	if within(base, deep) || within(base, filepath.Join(base, "a")) {
		t.Fatal("above counted as below")
	}
}

func TestCleanOrphansRemovesOnlyUnregisteredStateFolders(t *testing.T) {
	dir := t.TempDir()
	lay := Layout{Dir: dir}
	for _, id := range []string{"KEEPKEEPKE", "ORPHANORPH"} {
		if err := os.MkdirAll(lay.StateDir(id), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	os.WriteFile(filepath.Join(lay.StateRoot(), "stray-file"), []byte("x"), 0o644)
	reg := &Registry{byID: map[string]Entry{"KEEPKEEPKE": {ID: "KEEPKEEPKE"}}}
	s := &Service{opt: ServiceOptions{Layout: lay}, reg: reg}
	s.log = nil
	n, err := s.CleanOrphans()
	if err != nil || n != 2 {
		t.Fatalf("%d %v", n, err)
	}
	if _, err := os.Stat(lay.StateDir("KEEPKEEPKE")); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(lay.StateDir("ORPHANORPH")); !os.IsNotExist(err) {
		t.Fatal(err)
	}
}
