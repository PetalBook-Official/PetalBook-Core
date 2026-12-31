//go:build !darwin && !windows

package osfile

import "os"

// inOrder flushes f before all that is written later.
func inOrder(f *os.File) error { return fsync(f) }
