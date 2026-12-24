package osfile

import (
	"os"
	"sync/atomic"
)

var watcher atomic.Pointer[func(name string)]

// Watch has f told, in a test that imitates a power cut, of every file and
// folder that Sync, WriteOut and SyncDir have put on the disk, once it is there.
// There is one watcher; nil ends it.
func Watch(f func(name string)) {
	if f == nil {
		watcher.Store(nil)
		return
	}
	watcher.Store(&f)
}

// flushed tells the watcher of a flush that worked.
func flushed(name string, err error) error {
	if f := watcher.Load(); f != nil && err == nil {
		(*f)(name)
	}
	return err
}

// Sync is f.Sync.
func Sync(f *os.File) error { return flushed(f.Name(), f.Sync()) }
