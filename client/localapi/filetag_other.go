//go:build !unix

package localapi

import "io/fs"

// inodeOf is not known here: the size and the time of the last write tell one
// file from another.
func inodeOf(fs.FileInfo) uint64 { return 0 }
