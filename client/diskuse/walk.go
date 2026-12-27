// Package diskuse measures how much room the spaces of an engine take on the disk:
// what their files occupy, not how long they are, since that is what is free again
// when they go. Measuring is a walk over the files, so nobody waits for one: a Meter
// has the numbers in memory and renews them when it disturbs least.
package diskuse

import (
	"context"
	"errors"
	"io/fs"
	"path/filepath"
	"slices"
	"time"
)

// Folder is a folder to measure with all that is below it, or a file.
type Folder struct {
	Path string
	// Skip are names directly in it that are left out.
	Skip []string
	// FilesOnly leaves out what the folders themselves take: an empty one is nothing
	// then.
	FilesOnly bool
}

// A walk rests this long after so many files, so that whoever needs the disk gets it.
const (
	restAfter = 500
	rest      = 2 * time.Millisecond
)

// inode is a file that has more than one name.
type inode struct{ dev, ino uint64 }

// Measure is how many bytes the folders take on the disk. It follows no link, counts
// a file with several names once, and passes over what goes while it looks. What is
// not there takes nothing.
func Measure(ctx context.Context, folders []Folder) (int64, error) {
	return (&walk{ctx: ctx}).measure(folders)
}

type walk struct {
	ctx context.Context
	// may, when not nil, is asked at every rest whether the walk may go on.
	may  func() error
	n    int
	seen map[inode]bool
}

func (w *walk) measure(folders []Folder) (total int64, err error) {
	for _, f := range folders {
		err := filepath.WalkDir(f.Path, func(p string, d fs.DirEntry, err error) error {
			if errors.Is(err, fs.ErrNotExist) {
				return nil
			} else if err != nil {
				return err
			}
			if err := w.step(); err != nil {
				return err
			}
			if len(f.Skip) > 0 && filepath.Dir(p) == filepath.Clean(f.Path) && slices.Contains(f.Skip, d.Name()) {
				if d.IsDir() {
					return fs.SkipDir
				}
				return nil
			}
			if d.IsDir() && f.FilesOnly {
				return nil
			}
			fi, err := d.Info()
			if errors.Is(err, fs.ErrNotExist) {
				return nil
			} else if err != nil {
				return err
			}
			size, id := occupied(fi)
			if id != (inode{}) {
				if w.seen[id] {
					return nil
				}
				if w.seen == nil {
					w.seen = map[inode]bool{}
				}
				w.seen[id] = true
			}
			total += size
			return nil
		})
		if err != nil {
			return 0, err
		}
	}
	return total, nil
}

func (w *walk) step() error {
	if err := w.ctx.Err(); err != nil {
		return err
	}
	if w.n++; w.n%restAfter != 0 {
		return nil
	}
	if w.may != nil {
		if err := w.may(); err != nil {
			return err
		}
	}
	t := time.NewTimer(rest)
	defer t.Stop()
	select {
	case <-t.C:
		return nil
	case <-w.ctx.Done():
		return w.ctx.Err()
	}
}

// blockSize is what a file system gives out at least, as good as everywhere.
const blockSize = 4096

// RoundUp is what a file of this length takes, about: for one whose length alone is
// known.
func RoundUp(length int64) int64 { return (length + blockSize - 1) / blockSize * blockSize }
