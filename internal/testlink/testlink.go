// Package testlink makes symbolic links for tests, and skips a test, saying
// why, where they cannot be made: on Windows, making one needs a privilege a
// standard user does not hold unless Developer Mode is on. Every test that
// needs a link makes it here, so that none fails there for want of the
// privilege and none is skipped without a word.
package testlink

import (
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"syscall"
	"testing"
)

// errPrivilegeNotHeld is Windows' ERROR_PRIVILEGE_NOT_HELD ("A required
// privilege is not held by the client"), which os.Symlink gives a standard
// user there.
const errPrivilegeNotHeld = syscall.Errno(1314)

const why = "no privilege to make symbolic links: enable Developer Mode or run the tests elevated"

// Symlink makes link a symbolic link to target. Where the privilege is
// missing it skips the test; any other failure fails it.
func Symlink(t testing.TB, target, link string) {
	t.Helper()
	if err := os.Symlink(target, link); err != nil {
		if missingPrivilege(err) {
			t.Skip(why)
		}
		t.Fatal(err)
	}
}

// Require skips the test where symbolic links cannot be made: for a test that
// makes them where it cannot stop (another goroutine) or must not stop half
// way.
func Require(t testing.TB) {
	t.Helper()
	Symlink(t, "target", filepath.Join(t.TempDir(), "link"))
}

func missingPrivilege(err error) bool {
	return runtime.GOOS == "windows" && errors.Is(err, errPrivilegeNotHeld)
}
