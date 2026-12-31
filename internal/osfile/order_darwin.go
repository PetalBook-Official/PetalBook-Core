package osfile

import (
	"errors"
	"os"

	"golang.org/x/sys/unix"
)

// These are the system's, but in a test.
var (
	barrier = func(f *os.File) error {
		_, err := unix.FcntlInt(f.Fd(), unix.F_BARRIERFSYNC, 0)
		return err
	}
	full  = (*os.File).Sync
	plain = fsync
)

// inOrder flushes f before all that is written later. fsync does not promise
// that here: after a power cut a name given later may be there and the content
// not (fsync(2)). A file system without barriers gets the full flush, and one
// that has neither what there is.
func inOrder(f *os.File) error {
	for {
		err := barrier(f)
		if errors.Is(err, unix.EINTR) {
			continue
		}
		if unknown(err) {
			err = full(f)
		}
		if unknown(err) {
			err = plain(f)
		}
		return err
	}
}
