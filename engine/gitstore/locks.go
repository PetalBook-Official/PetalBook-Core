package gitstore

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// StaleLockAge is how old a lock file of git has to be before
// RemoveStaleLocks takes it for one a crash left. Git holds its locks for the
// length of one command, which is far shorter.
const StaleLockAge = 60 * time.Second

// writeCap bounds a command that canceling does not stop (lockingWrites)
// when its caller set no deadline: one that hangs still ends.
const writeCap = 2 * time.Minute

// MoveLimit bounds a move of the files of a work tree to another commit, which
// may have to write a great many of them, or large ones, to a slow disk.
const MoveLimit = 10 * time.Minute

// MoveContext is ctx for such a move: canceling does not stop it, and it has
// MoveLimit, or until ctx's deadline when that is later.
func MoveContext(ctx context.Context) (context.Context, context.CancelFunc) {
	end := time.Now().Add(MoveLimit)
	if d, ok := ctx.Deadline(); ok && d.After(end) {
		end = d
	}
	return context.WithDeadline(context.WithoutCancel(ctx), end)
}

// IndexLocked reports whether err is of a git that could not begin because
// another one holds the index: it has changed nothing.
func IndexLocked(err error) bool {
	var ge *GitError
	return errors.As(err, &ge) && strings.Contains(ge.Stderr, "index.lock': File exists")
}

// MoveRefused reports whether err is of a git that would not begin to move the
// files, because it would have written over or removed one that somebody
// changed or put there: it has changed nothing.
func MoveRefused(err error) bool {
	var ge *GitError
	return errors.As(err, &ge) && (strings.Contains(ge.Stderr, "would be overwritten by merge") ||
		strings.Contains(ge.Stderr, "would be removed by merge") || strings.Contains(ge.Stderr, "would lose untracked files"))
}

// withIndex runs a git command that takes the lock of the index. One that is
// ended by its time and killed outright (on Windows always) leaves the lock.
// That one is known to be ours, and is removed: it was not there before, and a
// git that finds another's fails at once.
func (r *Repo) withIndex(ctx context.Context, run func() error) error {
	gd, err := r.absGitDir(context.WithoutCancel(ctx))
	if err != nil {
		return err
	}
	lock := filepath.Join(gd, "index.lock")
	_, serr := os.Lstat(lock)
	free := errors.Is(serr, fs.ErrNotExist) && !errors.Is(ctx.Err(), context.DeadlineExceeded)
	err = run()
	if free && errors.Is(err, context.DeadlineExceeded) {
		os.Remove(lock)
	}
	return err
}

// StaleLock is a lock file RemoveStaleLocks removed.
type StaleLock struct {
	Path string        // relative to the Git directory, slash-separated
	Age  time.Duration // since it was last written
}

// RemoveStaleLocks removes the lock files that git left in the Git directory
// gitDir and that are older than olderThan: the ones a killed git (a crash, a
// power loss, an out-of-memory kill) never got to remove, and that otherwise
// make every later command that takes the same lock fail. One dated further than
// that into the future counts as old. They are the
// <name>.lock files at the top of gitDir (index, HEAD, ORIG_HEAD, config,
// packed-refs, shallow...), those under refs/ and logs/, and the lock of the
// commit-graph chain (a killed Maintain would make every later commit-graph
// write fail). Nothing else under objects/, and no other checkout
// (worktrees/), is looked at.
//
// Only a caller that knows no other process uses the repository may call it:
// a lock of a git that is running is never that old, but a lock is a lock.
func RemoveStaleLocks(gitDir string, olderThan time.Duration, now time.Time) ([]StaleLock, error) {
	return staleLocks(gitDir, olderThan, now, true)
}

// StaleLocks lists the lock files RemoveStaleLocks would remove, and removes
// none.
func StaleLocks(gitDir string, olderThan time.Duration, now time.Time) ([]StaleLock, error) {
	return staleLocks(gitDir, olderThan, now, false)
}

func staleLocks(gitDir string, olderThan time.Duration, now time.Time, remove bool) ([]StaleLock, error) {
	var removed []StaleLock
	var errs []error
	take := func(p string, fi fs.FileInfo) {
		if !fi.Mode().IsRegular() || !strings.HasSuffix(fi.Name(), ".lock") {
			return
		}
		age := now.Sub(fi.ModTime())
		// Of a time still to come it was made under a wrong clock, and by its
		// age would stay young for as long as the clock was ahead.
		if age < olderThan && age > -olderThan {
			return
		}
		if !remove {
			// Listed below.
		} else if err := os.Remove(p); err != nil && !errors.Is(err, fs.ErrNotExist) {
			errs = append(errs, err)
			return
		}
		rel, _ := filepath.Rel(gitDir, p)
		removed = append(removed, StaleLock{Path: filepath.ToSlash(rel), Age: age})
	}
	top, err := os.ReadDir(gitDir)
	if err != nil {
		return nil, err
	}
	for _, e := range top {
		if fi, err := e.Info(); err == nil {
			take(filepath.Join(gitDir, e.Name()), fi)
		}
	}
	chain := filepath.Join(gitDir, "objects", "info", "commit-graphs", "commit-graph-chain.lock")
	if fi, err := os.Lstat(chain); err == nil {
		take(chain, fi)
	}
	for _, sub := range []string{"refs", "logs"} {
		err := filepath.WalkDir(filepath.Join(gitDir, sub), func(p string, d fs.DirEntry, err error) error {
			if err != nil {
				if errors.Is(err, fs.ErrNotExist) {
					return nil
				}
				errs = append(errs, err)
				return nil
			}
			if d.Type()&fs.ModeSymlink != 0 || d.IsDir() {
				return nil
			}
			if fi, err := d.Info(); err == nil {
				take(p, fi)
			}
			return nil
		})
		if err != nil {
			errs = append(errs, err)
		}
	}
	return removed, errors.Join(errs...)
}
