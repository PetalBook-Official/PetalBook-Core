//go:build !windows

package osfile

import (
	"errors"
	"os"
	"syscall"
)

// SyncDir makes the entries of dir durable: a file renamed into it is still
// there under its new name after a power cut.
func SyncDir(dir string) error {
	d, err := os.Open(dir)
	if err != nil {
		return err
	}
	defer d.Close()
	if err = d.Sync(); unknown(err) { // macOS: no F_FULLFSYNC there
		err = fsync(d)
	}
	return flushed(dir, Full, synced(err))
}

// WriteOut puts on the disk what the system holds of a file, or of the entries
// of a folder: before anything that is written after it, but on macOS not at
// once. There the disk itself may still hold it in its cache, where each file
// made to leave it takes milliseconds: a SyncDir (F_FULLFSYNC) after many files
// does it for all of them. Anything else than a file or a folder has nothing to
// write but its name, which is its folder's.
func WriteOut(name string) error { return out(name, Ordered, inOrder) }

// HandOver is WriteOut for one of many, where nothing that is written before the
// next WriteOut or SyncDir, of whatever, needs it: on macOS the disk may write
// what comes later first. That next one puts all of them before what follows it.
func HandOver(name string) error { return out(name, Handed, fsync) }

func out(name string, how Flush, flush func(f *os.File) error) error {
	fi, err := os.Lstat(name)
	if err != nil || !fi.Mode().IsRegular() && !fi.IsDir() {
		return err
	}
	f, err := os.Open(name)
	if err != nil {
		return err
	}
	defer f.Close()
	if err = synced(flush(f)); err != nil {
		return &os.PathError{Op: "sync", Path: name, Err: err}
	}
	return flushed(name, how, nil)
}

func fsync(f *os.File) error {
	for {
		if err := syscall.Fsync(int(f.Fd())); !errors.Is(err, syscall.EINTR) {
			return err
		}
	}
}

// unknown says that a file system does not know a way to flush.
func unknown(err error) bool {
	return errors.Is(err, syscall.ENOTSUP) || errors.Is(err, syscall.EINVAL) || errors.Is(err, syscall.ENOTTY)
}

// synced is the error of a sync, but for a file system that has none (some of
// those over a network, for folders): nothing more can be asked of it.
func synced(err error) error {
	if errors.Is(err, syscall.EINVAL) || errors.Is(err, syscall.ENOTSUP) {
		return nil
	}
	return err
}
