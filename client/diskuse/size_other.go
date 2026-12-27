//go:build !unix

package diskuse

import "io/fs"

// occupied is what a file takes, by its length: asking for more would open every
// file.
func occupied(fi fs.FileInfo) (int64, inode) {
	if !fi.Mode().IsRegular() {
		return 0, inode{}
	}
	return RoundUp(fi.Size()), inode{}
}
