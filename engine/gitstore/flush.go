package gitstore

// What has to be on the disk before a note of a move goes, or before the
// journal of a save is cut: git leaves nearly all of it to the system, which
// writes it when it likes, up to half a minute later.
//
//   - What git keeps for itself (objects, the index, branches) it flushes when
//     core.fsync says so: Options.Flush.
//   - The files of the work tree it never flushes, whatever is set. Moving them
//     is followed by FlushFiles.
//   - Nor does it flush HEAD as init writes it, or the config. Without HEAD the
//     folder is no repository, and nothing could open the space again. Both are
//     written when a repository is made or connected, and flushed there
//     (flushSetup).

import (
	"bytes"
	"context"
	"crypto/sha1"
	"crypto/sha256"
	"errors"
	"hash"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"time"

	"petalbook.app/core/internal/osfile"
)

// flushArgs are the options before a command that writes something git keeps,
// for Options.Flush.
var flushArgs = []string{"-c", "core.fsync=all"}

// flushWorkers is how many files are flushed at a time. The file system puts
// flushes that wait together into one write of its log, so a few at a time cost
// much less than one after the other.
const flushWorkers = 16

// heldLimit is how long one FlushFiles waits, in all, for files that another
// program has open so that they cannot be flushed (Windows).
const heldLimit = 2 * time.Second

// FlushError is a file or folder that could not be put on the disk.
type FlushError struct{ Err error }

func (e *FlushError) Error() string { return "could not write to the disk: " + e.Err.Error() }
func (e *FlushError) Unwrap() error { return e.Err }

// FlushFiles puts on the disk what a move of the work tree did at these paths:
// the files, those that are gone as well, and every folder on the way to them;
// and the names of the index and of the branch, whose contents git flushes
// (Options.Flush). Its cost is that of the files named, whatever else is
// waiting to be written.
//
// A file that another program keeps open so that it cannot be flushed, which
// only Windows has, is passed over after a short while: the system writes it as
// it would have, and a program that never closes a file does not stop every
// sync.
//
// again is for a flush after one that failed. A system may tell of a failed
// write once only, and take the file for written from then on, so what the files
// hold is written to them once more.
func (r *Repo) FlushFiles(ctx context.Context, paths []string, again bool) error {
	gd, err := r.absGitDir(ctx)
	if err != nil {
		return err
	}
	files := make([]string, 0, len(paths))
	seen := map[string]bool{}
	var folders []string
	for _, p := range paths {
		files = append(files, filepath.Join(r.opt.Dir, filepath.FromSlash(p)))
		for d := path.Dir(p); !seen[d]; d = path.Dir(d) {
			seen[d] = true
			folders = append(folders, filepath.Join(r.opt.Dir, filepath.FromSlash(d)))
		}
	}
	folders = append(folders, filepath.Join(gd, "objects", "pack"))
	if ref := branchFile(gd); ref != "" {
		folders = append(folders, filepath.Dir(ref))
	}
	held := time.Now().Add(heldLimit)
	one := osfile.HandOver
	if again {
		one = func(name string) error { return errors.Join(rewrite(name), osfile.HandOver(name)) }
	}
	if err := flushAll(ctx, r.opt.Dir, files, one, held); err != nil {
		return err
	}
	if err := flushAll(ctx, r.opt.Dir, folders, osfile.HandOver, held); err != nil {
		return err
	}
	// A Git directory that is elsewhere may be on another disk, whose flush does
	// nothing for this one.
	if rel, err := filepath.Rel(r.opt.Dir, gd); err != nil || !filepath.IsLocal(rel) {
		if err := flushOne(r.opt.Dir, r.opt.Dir, osfile.SyncDir); err != nil {
			return &FlushError{err}
		}
	}
	if err := flushOne(r.opt.Dir, gd, osfile.SyncDir); err != nil { // the last, see osfile.HandOver
		return &FlushError{err}
	}
	return nil
}

// flushSetup puts these files of the Git directory on the disk, and their names,
// for Options.Flush.
func (r *Repo) flushSetup(ctx context.Context, files ...string) error {
	if !r.opt.Flush {
		return nil
	}
	gd, err := r.absGitDir(ctx)
	if err != nil {
		return err
	}
	for i, f := range files {
		files[i] = filepath.Join(gd, f)
	}
	held := time.Now().Add(heldLimit)
	if err := flushAll(ctx, r.opt.Dir, files, osfile.HandOver, held); err != nil {
		return err
	}
	return flushAll(ctx, r.opt.Dir, []string{gd}, osfile.SyncDir, held)
}

// branchFile is the file of the branch HEAD is on, "" when it cannot be told.
func branchFile(gitDir string) string {
	b, err := osfile.ReadFile(filepath.Join(gitDir, "HEAD"))
	if err != nil {
		return ""
	}
	ref, ok := strings.CutPrefix(strings.TrimSpace(string(b)), "ref: ")
	if !ok {
		return ""
	}
	if c, err := osfile.ReadFile(filepath.Join(gitDir, "commondir")); err == nil { // a linked work tree
		if dir := filepath.FromSlash(strings.TrimSpace(string(c))); filepath.IsAbs(dir) {
			gitDir = dir
		} else {
			gitDir = filepath.Join(gitDir, dir)
		}
	}
	return filepath.Join(gitDir, filepath.FromSlash(ref))
}

func flushAll(ctx context.Context, dir string, names []string, one func(name string) error, held time.Time) error {
	todo := make(chan string)
	var wg sync.WaitGroup
	var once sync.Once
	var failed error
	ctx, stop := context.WithCancelCause(ctx)
	defer stop(nil)
	for range min(flushWorkers, len(names)) {
		wg.Go(func() {
			for name := range todo {
				if err := flushHeld(ctx, dir, name, one, held); err != nil {
					once.Do(func() { failed = &FlushError{err} })
					stop(failed)
				}
			}
		})
	}
feed:
	for _, name := range names {
		select {
		case todo <- name:
		case <-ctx.Done():
			break feed
		}
	}
	close(todo)
	wg.Wait()
	if failed != nil {
		return failed
	}
	return ctx.Err()
}

// flushHeld is flushOne for a file that somebody may have open.
func flushHeld(ctx context.Context, dir, name string, one func(name string) error, held time.Time) error {
	for {
		err := flushOne(dir, name, one)
		if err == nil || !osfile.InUse(err) {
			return err
		}
		if time.Now().After(held) {
			return nil
		}
		select {
		case <-time.After(50 * time.Millisecond):
		case <-ctx.Done():
			return ctx.Err()
		}
	}
}

// flushOne flushes a file or folder. One that is not there has nothing to
// flush: that it is gone is in its folder, which is flushed too, or in the file
// that took the folder's place.
func flushOne(dir, name string, flush func(string) error) error {
	f, ok := flushWatch.Load(dir)
	if !ok {
		f, ok = flushWatch.Load("")
	}
	if ok {
		if err := f.(func(string) error)(name); err != nil {
			return err
		}
	}
	if err := flush(name); !errors.Is(err, fs.ErrNotExist) && !errors.Is(err, syscall.ENOTDIR) {
		return err
	}
	return nil
}

// rewrite writes to a file what it holds.
func rewrite(name string) error {
	if fi, err := os.Lstat(name); err != nil || !fi.Mode().IsRegular() {
		return err
	}
	f, err := os.OpenFile(name, os.O_RDWR, 0)
	if errors.Is(err, fs.ErrPermission) && !osfile.InUse(err) {
		return nil // read-only, and will be so the next time too
	} else if err != nil {
		return err
	}
	defer f.Close()
	buf := make([]byte, 1<<20)
	for at := int64(0); ; {
		n, err := f.ReadAt(buf, at)
		if _, werr := f.WriteAt(buf[:n], at); werr != nil {
			return werr
		}
		if err == io.EOF {
			return nil
		} else if err != nil {
			return err
		}
		at += int64(n)
	}
}

var flushWatch sync.Map // the folder of a repository -> func(name string) error

// WatchFlush has f told every file and folder that is about to be flushed for
// the repository in dir, or with "" for each that nobody else watches; an error
// of f is that of the flush. Tests only.
func WatchFlush(dir string, f func(name string) error) (stop func()) {
	flushWatch.Store(dir, f)
	return func() { flushWatch.Delete(dir) }
}

// Restore puts files of the work tree back to what commit, which HEAD is at,
// has; one it does not have is removed. The index gets what commit has at these
// paths and at those of index. Nothing else changes, nor what else is staged. An
// error is as that of Discard.
func (r *Repo) Restore(ctx context.Context, commit string, files, index []string) error {
	if err := r.ResetIndex(ctx, commit, append(append([]string{}, files...), index...)); err != nil {
		return err
	}
	r.Touch(files)
	return r.putBack(ctx, commit, files)
}

// Touch gives files of the work tree the time it is now, so that git writes them
// when it is to. One that is as large and as old as the index has it git takes
// for written, and some file systems bring a file back like that after a power
// cut, with nothing but zeros in it.
func (r *Repo) Touch(files []string) {
	now := time.Now()
	for _, p := range files {
		name, err := safeJoin(r.opt.Dir, p)
		if err != nil {
			continue
		}
		if fi, err := os.Lstat(name); err == nil && fi.Mode().IsRegular() {
			os.Chtimes(name, now, now)
		}
	}
}

// MendIndex makes the index anew from HEAD when git cannot read it or its end
// does not fit the rest, and when there is none: what a power cut leaves of an
// index that was not on the disk yet. It reports whether it did. What was
// staged and not committed is lost with such an index; the files are not
// touched. No other git may be at work.
func (r *Repo) MendIndex(ctx context.Context) (bool, error) {
	head, err := r.FindCommit(ctx, "HEAD")
	if err != nil || head == "" {
		return false, err
	}
	gd, err := r.absGitDir(ctx)
	if err != nil {
		return false, err
	}
	b, err := osfile.ReadFile(filepath.Join(gd, "index"))
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return false, err
	}
	sum := sha1.New()
	if len(head) == 2*sha256.Size {
		sum = sha256.New()
	}
	if err == nil && indexWhole(b, sum) {
		// The sum does not speak for the shared part of a split index.
		_, err := r.run(ctx, Cmd{Args: []string{"diff", "--cached", "--name-status", "-z"}})
		if err == nil || !indexBroken(err) {
			return false, err
		}
	}
	return true, r.withIndex(ctx, func() error { _, err := r.git(ctx, "read-tree", "HEAD"); return err })
}

// indexWhole reports whether the sum at the end of an index is that of the
// rest. Git itself checks it in fsck only. An index may be written without one
// (index.skipHash), with zeros in its place. What comes before the sum ends with
// eight zeros at most, so that more of them are an index that lost its end.
func indexWhole(b []byte, sum hash.Hash) bool {
	n := len(b) - sum.Size()
	if n < 0 {
		return false
	}
	sum.Write(b[:n])
	if bytes.Equal(sum.Sum(nil), b[n:]) {
		return true
	}
	zeros := len(b) - len(bytes.TrimRight(b, "\x00"))
	return zeros >= sum.Size() && zeros <= sum.Size()+8
}

// indexBroken reports whether err is of a git that could not make sense of the
// index.
func indexBroken(err error) bool {
	var ge *GitError
	if !errors.As(err, &ge) {
		return false
	}
	for _, s := range []string{"index file corrupt", "index file smaller than expected", "index file open failed", "bad signature 0x", "bad index", "broken index",
		"unordered stage entries", "unknown index entry format", "malformed name field in the index", "index uses", "sharedindex"} {
		if strings.Contains(ge.Stderr, s) {
			return true
		}
	}
	return false
}
