//go:build !windows

package gitstore

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"testing"
)

// This test is not run on Windows, which has no named pipes in the file
// system and no permission bits that keep a file or folder from its owner.

// One entry that cannot be kept does not stop the others: the rest is kept and
// it is reported, every time.
func TestKeepTreeKeepsTheRestAndReportsWhatItCannotKeep(t *testing.T) {
	t.Parallel()
	if os.Geteuid() == 0 {
		t.Skip("a file cannot be made unreadable to root")
	}
	ctx := context.Background()
	f := newKeepFixture(t, false)
	f.like(t)
	write(t, f.src, "new.md", "kept\n")
	write(t, f.src, "locked.md", "cannot be read\n")
	write(t, f.src, "shut/inside.md", "cannot be listed\n")
	if err := syscall.Mkfifo(filepath.Join(f.src, "pipe"), 0o644); err != nil {
		t.Fatal(err)
	}
	// d is a folder of the tip, so the file d goes under the rescued folder; a
	// file the tree has at that place itself has no place left.
	os.RemoveAll(filepath.Join(f.src, "d"))
	write(t, f.src, "d", "a file where the tip has a folder\n")
	write(t, f.src, RescuedDir+"/d/x.md", "inside a file that is kept\n")
	os.Chmod(filepath.Join(f.src, "locked.md"), 0)
	os.Chmod(filepath.Join(f.src, "shut"), 0)
	t.Cleanup(func() {
		os.Chmod(filepath.Join(f.src, "locked.md"), 0o644)
		os.Chmod(filepath.Join(f.src, "shut"), 0o755)
	})
	want := []string{RescuedDir + "/d/x.md", "locked.md", "pipe", "shut"}
	for i := 0; i < 2; i++ {
		k, err := f.r.KeepTree(ctx, f.src, f.tip, "", "20261201-100000-666666")
		if err != nil || k.Ref == "" || k.Files != 2 {
			t.Fatalf("%+v %v", k, err)
		}
		if got := UnkeptPaths(k.Unkept, 10); fmt.Sprint(got) != fmt.Sprint(want) {
			t.Fatalf("not kept: %q, want %q", got, want)
		}
		if f.show(t, k.Ref, "new.md") != "kept" || !strings.Contains(f.show(t, k.Ref, RescuedDir+"/d"), "a file where") {
			t.Fatal("what could be kept was not")
		}
		if !strings.Contains(f.show(t, k.Ref, "d/c.md"), "charlie") {
			t.Fatal("something the tip has was replaced")
		}
	}
}
