package space

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"path/filepath"

	"petalbook.app/core/engine/gitstore"
)

// splitForRecovery sorts the files a change named, whose commit (head, with
// parent before it) is on the remote, by what the disk has now:
//
//   - restore: the change's write never reached the disk (the file is as
//     parent had it, or absent where parent had none), so it is put to head;
//   - keep: something else made the file what it is (an edit, a deletion, a
//     link, a file made anew while the server was down), so it is left alone
//     for the start to commit;
//   - the rest are already as head has them and need nothing.
//
// This tells the change's own writes from an outside edit only because every
// write of the change is atomic (a temporary file, then a rename, a link or a
// removal): a file is never left half written, so it is never mistaken for an
// edit. Nothing is followed: a link, or anything that is not a regular file,
// is an outside change, and a file behind one is not looked at. The cost is
// one hash per named file and one or two lookups in git, at a recovery only.
func splitForRecovery(ctx context.Context, repo gitstore.Store, root, head, parent string, files []string, log *slog.Logger) (restore, keep []string, err error) {
	for _, p := range files {
		fi, blocked, lerr := lstatIn(root, p)
		absent := errors.Is(lerr, fs.ErrNotExist)
		switch {
		case blocked != "":
			// A link or a file where a folder of its path was: nothing under
			// it is ours to put back, nor can Git commit it.
			log.Warn("a file of the change that was pushed cannot be looked at: something other than a folder is on its way; it is left as it is", "path", p, "in the way", blocked)
			continue
		case lerr != nil && !absent:
			return nil, nil, lerr
		}
		var disk string // the blob id of the file; "" when there is none
		isFile := !absent
		if isFile && fi.Mode().IsRegular() {
			if disk, err = blobIDOfFile(filepath.Join(root, filepath.FromSlash(p)), fi.Size()); err != nil {
				return nil, nil, err
			}
		} else if isFile {
			disk = "\x00not a regular file"
		}
		same := func(commit string) (bool, error) {
			id, err := repo.BlobIDAt(ctx, commit, p)
			switch {
			case errors.Is(err, gitstore.ErrNoSuchFile):
				return disk == "", nil
			case err != nil:
				return false, err
			}
			return disk == id, nil
		}
		if ok, err := same(head); err != nil {
			return nil, nil, err
		} else if ok {
			continue
		}
		if ok, err := same(parent); err != nil {
			return nil, nil, err
		} else if ok {
			restore = append(restore, p)
			continue
		}
		log.Warn("a file of a change that was pushed was changed outside PetalBook while the server was down: the edit is kept and will be committed", "path", p)
		keep = append(keep, p)
	}
	return restore, keep, nil
}
