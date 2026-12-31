package osfile

import (
	"os"
	"sync/atomic"
)

// Flush is what a flush that worked promises.
type Flush int

const (
	Handed  Flush = iota // HandOver: nothing yet
	Ordered              // WriteOut: it and all before it are on the disk before what comes later
	Full                 // Sync, SyncDir: it and all before it are on the disk
)

var watcher atomic.Pointer[func(name string, how Flush)]

// Watch has f told, in a test that imitates a power cut, of every file and
// folder that was flushed here, once it was. There is one watcher; nil ends it.
func Watch(f func(name string, how Flush)) {
	if f == nil {
		watcher.Store(nil)
		return
	}
	watcher.Store(&f)
}

// flushed tells the watcher of a flush that worked.
func flushed(name string, how Flush, err error) error {
	if f := watcher.Load(); f != nil && err == nil {
		(*f)(name, how)
	}
	return err
}

// Sync is f.Sync.
func Sync(f *os.File) error { return flushed(f.Name(), Full, f.Sync()) }
