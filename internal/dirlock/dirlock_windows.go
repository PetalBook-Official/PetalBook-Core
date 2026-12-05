package dirlock

import (
	"errors"
	"os"
	"syscall"
)

// The system errors of a file that is open without sharing (ERROR_SHARING_VIOLATION
// and ERROR_LOCK_VIOLATION); package syscall does not name them.
var (
	errSharingViolation error = syscall.Errno(32)
	errLockViolation    error = syscall.Errno(33)
)

// Acquire takes the lock on the file at path, making the file when it is not
// there. The lock is the file being open with no sharing at all: a second
// open, by this process or another, fails with a sharing violation, which is
// ErrLocked. It does not wait.
func Acquire(path string) (*Lock, error) {
	p, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return nil, &os.PathError{Op: "open", Path: path, Err: err}
	}
	h, err := syscall.CreateFile(p, syscall.GENERIC_READ|syscall.GENERIC_WRITE, 0, nil,
		syscall.OPEN_ALWAYS, syscall.FILE_ATTRIBUTE_NORMAL, 0)
	if err != nil {
		if errors.Is(err, errSharingViolation) || errors.Is(err, errLockViolation) {
			return nil, ErrLocked
		}
		return nil, &os.PathError{Op: "open", Path: path, Err: err}
	}
	f := os.NewFile(uintptr(h), path)
	return &Lock{path: path, release: f.Close}, nil
}
