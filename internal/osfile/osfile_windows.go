package osfile

import (
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

// Open opens the named file for reading, sharing read, write and delete
// access, so others may rename over it and remove it while it is open. A
// symbolic link is followed, as os.Open follows it. It opens files only, not
// folders.
func Open(name string) (*os.File, error) { return open(name, 0) }

// OpenNoFollow is Open that opens a symbolic link or other reparse point
// itself rather than what it leads to, so the caller sees what it opened (a
// link is not a regular file) and nothing outside is reached through it.
func OpenNoFollow(name string) (*os.File, error) {
	return open(name, syscall.FILE_FLAG_OPEN_REPARSE_POINT)
}

func open(name string, flags uint32) (*os.File, error) {
	return openAs(name, syscall.GENERIC_READ, flags)
}

func openAs(name string, access, flags uint32) (*os.File, error) {
	p, err := syscall.UTF16PtrFromString(longPath(name))
	if err != nil {
		return nil, &os.PathError{Op: "open", Path: name, Err: err}
	}
	h, err := syscall.CreateFile(p, access,
		syscall.FILE_SHARE_READ|syscall.FILE_SHARE_WRITE|syscall.FILE_SHARE_DELETE,
		nil, syscall.OPEN_EXISTING, syscall.FILE_ATTRIBUTE_NORMAL|flags, 0)
	if err != nil {
		return nil, &os.PathError{Op: "open", Path: name, Err: err}
	}
	return os.NewFile(uintptr(h), name), nil
}

// ReadFile reads the named file whole, opened as Open opens it.
func ReadFile(name string) ([]byte, error) {
	f, err := Open(name)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var size int
	if fi, err := f.Stat(); err == nil {
		size = int(fi.Size())
	}
	data := make([]byte, 0, size+512)
	for {
		n, err := f.Read(data[len(data):cap(data)])
		data = data[:len(data)+n]
		if err != nil {
			if err == io.EOF {
				err = nil
			}
			return data, err
		}
		if len(data) == cap(data) {
			data = append(data, 0)[:len(data)]
		}
	}
}

// renameRetry bounds how long Rename tries again while the file it replaces
// (or moves) is held by someone that did not share delete access: a git
// process reading it, or a virus scanner or indexer that opened it. Go's own
// tools wait about as long for the same reason (cmd/go/internal/robustio).
const renameRetry = 2 * time.Second

// Rename renames from to to, replacing a file at to, with POSIX semantics
// where the file system has them (NTFS): a file at to that is open, by a
// handle that shares delete access, is replaced, and its reader reads on what
// it opened. Where they are not had (FAT), it is the plain replacing rename.
// A rename refused for a sharing violation or a denied access is tried again
// for a short while.
func Rename(from, to string) error {
	deadline := time.Now().Add(renameRetry)
	delay := time.Millisecond
	for {
		err := rename(from, to)
		if err == nil || !transient(err, to) || time.Now().After(deadline) {
			return err
		}
		time.Sleep(delay)
		if delay < 64*time.Millisecond {
			delay *= 2
		}
	}
}

// errSharingViolation is ERROR_SHARING_VIOLATION: the file is open by a
// handle that does not share the access asked for.
const errSharingViolation = syscall.Errno(32)

// InUse reports whether err may be that of a file somebody has open, which is
// gone when they are done: it cannot be deleted, is being deleted, or is still
// in the folder that is to go.
func InUse(err error) bool {
	return errors.Is(err, errSharingViolation) || errors.Is(err, syscall.ERROR_ACCESS_DENIED) || errors.Is(err, syscall.ERROR_DIR_NOT_EMPTY)
}

// transient says whether a refused rename may succeed when tried again. A
// sharing violation may: someone has the file open. A denied access may too
// (a file being deleted, or open without delete sharing), but not when the
// target is a folder or read-only: that stays so, and waiting on it would only
// hold up, for the whole retry, every writer behind the caller's lock.
func transient(err error, to string) bool {
	if errors.Is(err, errSharingViolation) {
		return true
	}
	if !errors.Is(err, syscall.ERROR_ACCESS_DENIED) {
		return false
	}
	fi, serr := os.Lstat(to)
	if serr != nil {
		return true
	}
	return !fi.IsDir() && fi.Mode().Perm()&0o200 != 0
}

// rename goes through an os.Root opened at the folder that holds both names:
// Root.Rename renames with POSIX semantics and falls back to the plain rename
// where the file system does not have them.
func rename(from, to string) error {
	af, err1 := filepath.Abs(from)
	at, err2 := filepath.Abs(to)
	if err1 != nil || err2 != nil {
		return os.Rename(from, to)
	}
	base, rf, rt, ok := common(af, at)
	if !ok {
		return os.Rename(from, to)
	}
	r, err := os.OpenRoot(base)
	if err != nil {
		return os.Rename(from, to)
	}
	defer r.Close()
	if err := r.Rename(rf, rt); err != nil {
		var le *os.LinkError
		if errors.As(err, &le) {
			return &os.LinkError{Op: "rename", Old: from, New: to, Err: le.Err}
		}
		return &os.LinkError{Op: "rename", Old: from, New: to, Err: err}
	}
	return nil
}

// common is the nearest folder above both from and to (absolute), with the
// two paths relative to it; ok is false when they have none (two volumes).
func common(from, to string) (base, rf, rt string, ok bool) {
	for d := filepath.Dir(from); ; {
		a, errA := filepath.Rel(d, from)
		b, errB := filepath.Rel(d, to)
		if errA == nil && errB == nil && filepath.IsLocal(a) && filepath.IsLocal(b) {
			return d, a, b, true
		}
		up := filepath.Dir(d)
		if up == d {
			return "", "", "", false
		}
		d = up
	}
}

// longPath is name in the form that lifts the 260-character limit of the
// Windows calls, for a long absolute path, as the os package does.
func longPath(name string) string {
	if len(name) < 248 || strings.HasPrefix(name, `\\?\`) {
		return name
	}
	abs, err := filepath.Abs(name)
	if err != nil {
		return name
	}
	if strings.HasPrefix(abs, `\\`) {
		return `\\?\UNC\` + abs[2:]
	}
	return `\\?\` + abs
}
