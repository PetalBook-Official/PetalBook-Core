// Package datalock keeps two PetalBook processes from using one directory at
// the same time: the process holds an exclusive lock on a file in it for as
// long as it runs. The system releases the lock when the process ends, however
// it ends, so a crash never leaves it stuck. The file is never deleted, so a
// second process cannot lock a file the first has just unlinked.
package datalock

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// FileName is the lock file Acquire uses in a directory.
const FileName = ".petalbook-lock"

// ErrLocked is the error, wrapped, of an Acquire that gave up because another
// process kept the lock for the whole wait.
var ErrLocked = errors.New("another PetalBook process is using the directory")

// pollEvery is how often a held lock is tried again.
const pollEvery = 200 * time.Millisecond

// Acquire takes the lock of dir, creating the lock file there if it is
// missing (dir must exist). When another process holds it, Acquire tries again
// until wait has passed (0 does not wait), saying once in log, if given, that
// it is waiting; then it fails with an error that wraps ErrLocked and names the
// directory and, when the holder wrote it, its process id. Cancelling ctx stops
// the wait. The returned function releases the lock; it is safe to call more
// than once.
func Acquire(ctx context.Context, dir string, wait time.Duration, log *slog.Logger) (release func() error, err error) {
	path := filepath.Join(dir, FileName)
	deadline := time.Now().Add(wait)
	warned := false
	for {
		f, held, err := tryLock(path)
		if err != nil {
			return nil, err
		}
		if !held {
			var once bool
			return func() error {
				if once {
					return nil
				}
				once = true
				return f.Close()
			}, nil
		}
		if !time.Now().Before(deadline) {
			return nil, lockedError(dir, path)
		}
		if !warned && log != nil {
			log.Info("waiting for the process that holds " + dir + " to stop")
		}
		warned = true
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(pollEvery):
		}
	}
}

func lockedError(dir, path string) error {
	if pid := holderPID(path); pid > 0 {
		return fmt.Errorf("%w: %s is in use by process %d; stop it first, or use another directory", ErrLocked, dir, pid)
	}
	return fmt.Errorf("%w: %s is in use by another process; stop it first, or use another directory", ErrLocked, dir)
}

// holderPID is the process id the holder wrote into the lock file, 0 when it
// cannot be read (best effort).
func holderPID(path string) int {
	b, err := os.ReadFile(path)
	if err != nil {
		return 0
	}
	n, err := strconv.Atoi(strings.TrimSpace(string(b)))
	if err != nil || n <= 0 {
		return 0
	}
	return n
}

// writePID records this process in the locked file (best effort).
func writePID(f *os.File) {
	if err := f.Truncate(0); err != nil {
		return
	}
	_, _ = f.WriteAt([]byte(strconv.Itoa(os.Getpid())+"\n"), 0)
}
