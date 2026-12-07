package datalock

import (
	"errors"
	"os"

	"golang.org/x/sys/windows"
)

// The locked byte is far past the end of the file, so that the process id at
// the start of it can still be read by the process that is waiting.
const lockOffsetHigh = 1

// tryLock opens the lock file and tries to take it without blocking. held is
// true, with no file, when another process (or another Acquire of this one)
// has it.
func tryLock(path string) (f *os.File, held bool, err error) {
	f, err = os.OpenFile(path, os.O_RDWR|os.O_CREATE, 0o600)
	if err != nil {
		return nil, false, err
	}
	ol := &windows.Overlapped{OffsetHigh: lockOffsetHigh}
	err = windows.LockFileEx(windows.Handle(f.Fd()), windows.LOCKFILE_EXCLUSIVE_LOCK|windows.LOCKFILE_FAIL_IMMEDIATELY, 0, 1, 0, ol)
	if err != nil {
		f.Close()
		if errors.Is(err, windows.ERROR_LOCK_VIOLATION) || errors.Is(err, windows.ERROR_IO_PENDING) {
			return nil, true, nil
		}
		return nil, false, err
	}
	writePID(f)
	return f, false, nil
}
