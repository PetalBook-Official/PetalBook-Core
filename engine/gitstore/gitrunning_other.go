//go:build !linux && !darwin && !windows

package gitstore

import "errors"

func gitWorkingIn([]string) (bool, error) {
	return true, errors.New("the processes running cannot be looked at on this platform")
}
