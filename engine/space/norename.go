package space

import (
	"io/fs"
	"os"

	"petalbook.app/core/internal/osfile"
)

// renameNoReplaceChecked looks whether to exists and renames only if it does
// not. Between the look and the rename another process could make to; what
// stops our own writers from doing that is the space's write lock, which
// every create and move holds. A file made outside PetalBook in that instant
// is the one case this does not cover, which is why the kernel's own
// no-replace rename is used wherever there is one.
func renameNoReplaceChecked(from, to string) error {
	if _, err := os.Lstat(to); err == nil {
		return fs.ErrExist
	}
	return osfile.Rename(from, to)
}
