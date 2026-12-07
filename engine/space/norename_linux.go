//go:build linux

package space

import (
	"errors"
	"io/fs"

	"golang.org/x/sys/unix"
)

// renameNoReplace renames from to to, and fails with fs.ErrExist, leaving
// both as they were, if to exists. The kernel decides it in one step
// (renameat2 with RENAME_NOREPLACE). Where the kernel or the file system does
// not support that, it is the check of renameNoReplaceChecked.
func renameNoReplace(from, to string) error {
	err := unix.Renameat2(unix.AT_FDCWD, from, unix.AT_FDCWD, to, unix.RENAME_NOREPLACE)
	switch {
	case err == nil:
		return nil
	case errors.Is(err, unix.EEXIST):
		return fs.ErrExist
	case errors.Is(err, unix.ENOSYS), errors.Is(err, unix.EINVAL), errors.Is(err, unix.ENOTSUP), errors.Is(err, unix.EOPNOTSUPP):
		return renameNoReplaceChecked(from, to)
	}
	return err
}
