//go:build unix

// Package notemp has SQLite find no folder for temporary files, as in an app
// on Android: whatever still needs one there fails in a test, with the error it
// has there (6410, SQLITE_IOERR_GETTEMPPATH).
package notemp

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"unsafe"

	"modernc.org/libc"
	sqlite3 "modernc.org/sqlite/lib"
)

// mayWriteIn is what SQLite asks of a folder for temporary files: W_OK and X_OK.
// It asks that of nothing else.
const mayWriteIn = 3

// access takes the place of the system's in SQLite. No folder may be written in;
// of a file it says only whether it is there.
func access(_ *libc.TLS, path uintptr, mode int32) int32 {
	if mode == mayWriteIn {
		return -1
	}
	if _, err := os.Stat(libc.GoString(path)); errors.Is(err, fs.ErrNotExist) {
		return -1
	}
	return 0
}

// Everywhere is for TestMain, before a database is opened: it counts for the
// whole process. On Windows, where the system always has such a folder, it does
// nothing.
func Everywhere() {
	tls := libc.NewTLS()
	defer tls.Close()
	name, err := libc.CString("access")
	if err != nil {
		panic(err)
	}
	defer libc.Xfree(tls, name)
	vfs := sqlite3.Xsqlite3_vfs_find(tls, 0)
	// A function in the translated C is the address of a Go function value.
	f := access
	set := (*(**sqlite3.Tsqlite3_vfs)(unsafe.Pointer(&vfs))).FxSetSystemCall
	call := *(*func(tls *libc.TLS, vfs, name, f uintptr) int32)(unsafe.Pointer(&set))
	if rc := call(tls, vfs, name, *(*uintptr)(unsafe.Pointer(&f))); rc != 0 {
		panic(fmt.Sprintf("notemp: SQLite refused the change: %d", rc))
	}
}
