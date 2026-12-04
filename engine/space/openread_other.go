//go:build !windows

package space

import "os"

// openRead opens the file at name for reading. Others may rename over it and
// remove it while it is open.
func openRead(name string) (*os.File, error) { return os.Open(name) }
