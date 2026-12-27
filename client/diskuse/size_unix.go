//go:build unix

package diskuse

import (
	"io/fs"
	"syscall"
)

// occupied is what a file takes, and which one it is when it has several names.
func occupied(fi fs.FileInfo) (int64, inode) {
	st, ok := fi.Sys().(*syscall.Stat_t)
	if !ok {
		return RoundUp(fi.Size()), inode{}
	}
	var id inode
	if !fi.IsDir() && st.Nlink > 1 {
		id = inode{uint64(st.Dev), uint64(st.Ino)}
	}
	return int64(st.Blocks) * 512, id // (512 whatever the file system's blocks are)
}
