// Package dirlock keeps two processes from using one data directory: the
// engine holds a lock file in it for as long as it runs. The system releases
// the lock when the process ends however it ends, so no stale lock is ever
// left behind to be cleaned up.
package dirlock

import "errors"

// ErrLocked: another process holds the lock.
var ErrLocked = errors.New("another process holds the lock")

// Lock is a lock held by this process.
type Lock struct {
	path    string
	release func() error
}

// Path is the lock file.
func (l *Lock) Path() string { return l.path }

// Release gives the lock up. It is safe to call more than once. The file is
// left in place: removing it would let a second process lock a file the first
// has just unlinked.
func (l *Lock) Release() error {
	if l == nil || l.release == nil {
		return nil
	}
	err := l.release()
	l.release = nil
	return err
}
