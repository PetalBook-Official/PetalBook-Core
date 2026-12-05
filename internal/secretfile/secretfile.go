// Package secretfile writes the files that hold a secret (a private key, an
// access token) so that no other account on the machine can read them.
//
// On Unix a file is made with mode 0600 and its folder with 0700. On Windows
// the mode bits mean little, so the folder and the file get an access control
// list of their own that names only the account that runs the program (see
// restrict_windows.go). A secret is written to a temporary file next to its
// place with that protection already on, then renamed over the old one, so
// there is no moment when it is readable by others and no half-written file.
package secretfile

import (
	"os"
	"path/filepath"

	"petalbook.app/core/internal/osfile"
)

// MkdirAll makes dir and its parents; dir itself, where the secrets go, is
// readable by this account only.
func MkdirAll(dir string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	return restrict(dir, true)
}

// Write replaces the file at path with data, readable by this account only.
// The folder must exist (MkdirAll).
func Write(path string, data []byte) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".secret-*")
	if err != nil {
		return err
	}
	tmp := f.Name()
	ok := false
	defer func() {
		if !ok {
			f.Close()
			os.Remove(tmp)
		}
	}()
	if err := f.Chmod(0o600); err != nil && !windowsChmodUnsupported(err) {
		return err
	}
	if err := restrict(tmp, false); err != nil {
		return err
	}
	if _, err := f.Write(data); err != nil {
		return err
	}
	if err := f.Sync(); err != nil {
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	if err := osfile.Rename(tmp, path); err != nil {
		return err
	}
	ok = true
	return nil
}

// Protected reports whether the file or folder at path is readable by this
// account only: no group or other bit on Unix, an access list of this account
// alone on Windows.
func Protected(path string) (bool, error) { return protected(path) }
