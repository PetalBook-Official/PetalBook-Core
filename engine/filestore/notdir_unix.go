//go:build !windows

package filestore

import (
	"errors"
	"syscall"
)

func notDir(err error) bool { return errors.Is(err, syscall.ENOTDIR) }
