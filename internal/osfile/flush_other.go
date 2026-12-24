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
	return flushed(dir, synced(d.Sync()))
}

// WriteOut puts on the disk what the system holds of a file, or of the entries
// of a folder. On macOS the disk itself may still hold it in its cache, where
// each file made to leave it takes milliseconds: a SyncDir (F_FULLFSYNC) after
// many files does it for all of them. Anything else than a file or a folder has
// nothing to write but its name, which is its folder's.
func WriteOut(name string) error {
	fi, err := os.Lstat(name)
	if err != nil || !fi.Mode().IsRegular() && !fi.IsDir() {
		return err
	}
	f, err := os.Open(name)
	if err != nil {
		return err
	}
	defer f.Close()
	for {
		if err = syscall.Fsync(int(f.Fd())); !errors.Is(err, syscall.EINTR) {
			break
		}
	}
	if err = synced(err); err != nil {
		return &os.PathError{Op: "sync", Path: name, Err: err}
	}
	return flushed(name, nil)
}

// synced is the error of a sync, but for a file system that has none (some of
// those over a network, for folders): nothing more can be asked of it.
func synced(err error) error {
	if errors.Is(err, syscall.EINVAL) || errors.Is(err, syscall.ENOTSUP) {
		return nil
	}
	return err
}
