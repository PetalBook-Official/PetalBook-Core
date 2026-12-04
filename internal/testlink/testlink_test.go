package testlink

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

// A link is made, and is a link to its target.
func TestSymlinkMakesALink(t *testing.T) {
	dir := t.TempDir()
	Symlink(t, "target", filepath.Join(dir, "link"))
	if to, err := os.Readlink(filepath.Join(dir, "link")); err != nil || to != "target" {
		t.Fatalf("%q %v", to, err)
	}
}

// Only the missing privilege, and only on Windows, is a reason to skip.
func TestOnlyTheMissingPrivilegeOnWindowsSkips(t *testing.T) {
	wrapped := &os.LinkError{Op: "symlink", Old: "a", New: "b", Err: errPrivilegeNotHeld}
	if got := missingPrivilege(wrapped); got != (runtime.GOOS == "windows") {
		t.Errorf("the missing privilege on %s: %v", runtime.GOOS, got)
	}
	if missingPrivilege(&os.LinkError{Op: "symlink", Old: "a", New: "b", Err: errors.New("other")}) {
		t.Error("another error is taken for the missing privilege")
	}
}
