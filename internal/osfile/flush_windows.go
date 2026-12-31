package osfile

import (
	"os"
	"syscall"
)

// SyncDir does nothing on Windows. A folder cannot be synced there: Sync on a
// handle to one fails with "Access is denied", and Windows has no call that
// flushes a folder's entries alone. NTFS journals its metadata itself, and
// SQLite, Go's own tools and other storage engines skip the folder sync on
// Windows for the same reason.
func SyncDir(dir string) error { return flushed(dir, Full, nil) }

// WriteOut puts on the disk what the system holds of a file, and does nothing
// for a folder (SyncDir). The call for it (FlushFileBuffers) wants a handle that
// may write, so a file that somebody has open and does not let others write, or
// a read-only one, cannot be flushed: InUse says so of the error.
func WriteOut(name string) error { return out(name, Ordered) }

// HandOver is WriteOut here.
func HandOver(name string) error { return out(name, Handed) }

func out(name string, how Flush) error {
	fi, err := os.Lstat(name)
	if err != nil || !fi.Mode().IsRegular() {
		return err
	}
	f, err := openAs(name, syscall.GENERIC_WRITE, 0)
	if err != nil {
		return err
	}
	defer f.Close()
	return flushed(name, how, f.Sync())
}
