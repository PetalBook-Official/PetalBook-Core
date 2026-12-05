//go:build !windows

package secretfile

import "os"

// restrict is a no-op on Unix: the mode bits Write and MkdirAll set are the
// protection. (A folder made earlier with wider bits is narrowed here.)
func restrict(path string, dir bool) error {
	if dir {
		return os.Chmod(path, 0o700)
	}
	return nil
}

func windowsChmodUnsupported(error) bool { return false }

func protected(path string) (bool, error) {
	fi, err := os.Stat(path)
	if err != nil {
		return false, err
	}
	return fi.Mode().Perm()&0o077 == 0, nil
}
