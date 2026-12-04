//go:build !windows

package space

import "os"

// syncDir makes the entries of dir durable: a file renamed into it is still
// there under its new name after a power cut.
func syncDir(dir string) error {
	d, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer d.Close()
	return d.Sync()
}
