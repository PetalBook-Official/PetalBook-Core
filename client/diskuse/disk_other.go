//go:build !linux && !darwin && !windows

package diskuse

import "errors"

// Device is the size of the disk that a folder is on, and how many bytes this account may
// still write there.
func Device(string) (total, free int64, err error) {
	return 0, 0, errors.New("not known on this system")
}
