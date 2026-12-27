//go:build unix

package localapi

import (
	"io/fs"
	"syscall"
)

// inodeOf is the file's inode, 0 where the system does not give one: a file
// put in another's place has another, also with the same size and date.
func inodeOf(st fs.FileInfo) uint64 {
	if s, ok := st.Sys().(*syscall.Stat_t); ok {
		return uint64(s.Ino)
	}
	return 0
}
