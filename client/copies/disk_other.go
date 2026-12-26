//go:build !linux && !darwin && !windows

package copies

import "errors"

// FreeDisk is how many bytes this account may still write where a folder is.
func FreeDisk(string) (int64, error) { return 0, errors.New("not known on this system") }
