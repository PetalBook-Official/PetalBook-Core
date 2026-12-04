package space

import (
	"os"
	"path/filepath"
	"testing"
)

// A folder keeps its identity through a rename, and one made under its old
// name has another: what tells a moved folder from one made by hand (see
// finishFolderMove). On Windows the identity is read through a handle opened
// on the folder itself, so this runs that code there.
func TestAFolderKeepsItsIdentityThroughARenameAndANewOneHasAnother(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	id := func(p string) [2]uint64 {
		t.Helper()
		fi, err := os.Lstat(p)
		if err != nil {
			t.Fatal(err)
		}
		dev, ino, ok := fileID(p, fi)
		if !ok {
			t.Fatalf("%s: no identity", p)
		}
		return [2]uint64{dev, ino}
	}
	old, moved := filepath.Join(root, "Old 文件夹"), filepath.Join(root, "New")
	if err := os.Mkdir(old, 0o755); err != nil {
		t.Fatal(err)
	}
	before := id(old)
	if err := os.Rename(old, moved); err != nil {
		t.Fatal(err)
	}
	if after := id(moved); after != before {
		t.Errorf("the moved folder: %v, before the move %v", after, before)
	}
	if err := os.Mkdir(old, 0o755); err != nil {
		t.Fatal(err)
	}
	if made := id(old); made == before {
		t.Errorf("a folder made under the old name has the moved one's identity %v", made)
	}
}
