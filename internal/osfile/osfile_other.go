//go:build !windows

package osfile

import "os"

// Open opens the named file for reading. Others may rename over it and remove
// it while it is open.
func Open(name string) (*os.File, error) { return os.Open(name) }

// ReadFile reads the named file whole, as os.ReadFile does.
func ReadFile(name string) ([]byte, error) { return os.ReadFile(name) }

// Rename renames from to to, replacing a file at to, as os.Rename does.
func Rename(from, to string) error { return os.Rename(from, to) }
