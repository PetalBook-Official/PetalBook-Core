package space

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"path/filepath"

	"petalbook.app/core/engine/gitstore"
)

// changeContent is what a change that a crash cut short may itself have left
// in its files: the content of other commits (the change's own commit when it
// is taken back, the commit it started from when it stays), the contents its
// journal records wrote ("p" records, "" for a removal), and, for a name the
// change took as a second name of another file ("mr", a respelling "r"), that
// other file's.
type changeContent struct {
	commits []string
	written map[string][]string // path -> blob ids; "" is no file
	alias   map[string][]string // path -> the paths it is a second name of
}

// splitForRecovery sorts the files a change named by what the disk has now,
// for the start to put them to the commit to: the change's commit when it was
// pushed and stays, the commit it started from when it is taken back.
//
//   - restore: the file is as the change itself may have left it (see
//     changeContent), so it is put to to;
//   - keep: something else made the file what it is (an edit, a deletion, a
//     link, a file made anew while the server was down), so it is left alone
//     for the start to commit on top of to;
//   - the rest are already as to has them and need nothing.
//
// This tells the change's own writes from an outside edit only because every
// write of the change is atomic (a temporary file, then a rename, a link or a
// removal): a file is never left half written, so it is never mistaken for an
// edit. Nothing is followed: a link, or anything that is not a regular file,
// is an outside change, and a file behind one is not looked at. The cost is
// one hash per named file and a few lookups in git, at a recovery only.
func splitForRecovery(ctx context.Context, repo gitstore.Store, root, to string, ours changeContent, files []string, log *slog.Logger) (restore, keep []string, err error) {
	for _, p := range files {
		fi, blocked, lerr := lstatIn(root, p)
		absent := errors.Is(lerr, fs.ErrNotExist)
		switch {
		case blocked != "":
			// A link or a file where a folder of its path was: nothing under
			// it is ours to put back, nor can Git commit it.
			log.Warn("a file of a change an earlier run did not finish cannot be looked at: something other than a folder is on its way; it is left as it is", "path", p, "in the way", blocked)
			continue
		case lerr != nil && !absent:
			return nil, nil, lerr
		}
		var disk string // the blob id of the file; "" when there is none
		if !absent && fi.Mode().IsRegular() {
			if disk, err = blobIDOfFile(filepath.Join(root, filepath.FromSlash(p)), fi.Size()); err != nil {
				return nil, nil, err
			}
		} else if !absent {
			disk = "\x00not a regular file"
		}
		// same reports whether the disk has what commit has at q. A name
		// that is not p (one p is a second name of) counts only by content.
		same := func(commit, q string) (bool, error) {
			id, err := repo.BlobIDAt(ctx, commit, q)
			switch {
			case errors.Is(err, gitstore.ErrNoSuchFile):
				return disk == "" && q == p, nil
			case err != nil:
				return false, err
			}
			return disk == id, nil
		}
		if ok, err := same(to, p); err != nil {
			return nil, nil, err
		} else if ok {
			continue
		}
		if ok, err := ours.has(p, disk, func(c, q string) (bool, error) {
			if c == to && q == p {
				return false, nil
			}
			return same(c, q)
		}, to); err != nil {
			return nil, nil, err
		} else if ok {
			restore = append(restore, p)
			continue
		}
		log.Warn("a file of a change an earlier run did not finish was changed outside PetalBook while the server was down: the edit is kept and will be committed", "path", p)
		keep = append(keep, p)
	}
	return restore, keep, nil
}

// has reports whether disk (a blob id, "" for no file) is content the change
// may have left at p itself.
func (c changeContent) has(p, disk string, same func(commit, q string) (bool, error), to string) (bool, error) {
	names := append([]string{p}, c.alias[p]...)
	for _, q := range names {
		for _, id := range c.written[q] {
			if id == disk && (id != "" || q == p) {
				return true, nil
			}
		}
	}
	for _, q := range names {
		for _, commit := range append([]string{to}, c.commits...) {
			if ok, err := same(commit, q); err != nil || ok {
				return ok, err
			}
		}
	}
	return false, nil
}
