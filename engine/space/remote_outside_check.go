package space

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"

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
// edit. Files that git itself writes can be: for a change that has git move the
// files, byGit (nil otherwise) knows them, and a file that is one of the
// contents git may have been writing, whole or in part, as a checkout writes
// it, is the change's own. So is a folder where the move has a file or a
// submodule on one side only, unless it holds a file of somebody else's or one
// that is kept.
// So is a link to where the move has one, and a file that differs from to only
// in the mode that the move changes.
// Nothing is followed: any other link, or anything that is not a regular file,
// is an outside change, and a file behind one is not looked at. The cost is
// one hash per named file and a few lookups in git, at a recovery only.
func splitForRecovery(ctx context.Context, repo gitstore.Repository, root, to string, ours changeContent, files []string, byGit *gitWrites, log *slog.Logger) (restore, keep []string, err error) {
	dirs := map[string]map[string]bool{} // the exact names of the folders listed so far
	// Names found only under another spelling, and the files kept: a name
	// put back must not write over a kept file it is a spelling of.
	folded := map[string]fs.FileInfo{}
	var keptInfo []fs.FileInfo
	goes := map[string]bool{} // the files that are put back
	for _, p := range files {
		fi, blocked, lerr := lstatIn(root, p)
		// On a file system that folds case, another spelling of the name
		// finds the file: a name is there only as its folders list it, so
		// that both spellings of a change of case are put back.
		absent := errors.Is(lerr, fs.ErrNotExist)
		if lerr == nil && blocked == "" && !listedExactly(root, p, dirs) {
			absent, folded[p] = true, fi
		}
		if byGit != nil && blocked != "" && goes[blocked] {
			// The move made a file of the folder; it goes, and this comes back.
			fi, blocked, lerr, absent = nil, "", fs.ErrNotExist, true
		}
		switch {
		case blocked != "":
			// A link or a file where a folder of its path was: nothing under
			// it is ours to put back, nor can Git commit it.
			log.Warn("a file of a change an earlier run did not finish cannot be looked at: something other than a folder is on its way; it is left as it is", "path", p, "in the way", blocked)
			if byGit != nil {
				byGit.blocked = true
			}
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
			if byGit != nil && fi.Mode()&fs.ModeSymlink != 0 {
				target, err := os.Readlink(filepath.Join(root, filepath.FromSlash(p)))
				if err != nil {
					return nil, nil, err
				}
				disk = gitstore.BlobID([]byte(filepath.ToSlash(target)))
			}
		}
		isDir := byGit != nil && !absent && fi.IsDir()
		// same reports whether the disk has what commit has at q. A name
		// that is not p (one p is a second name of) counts only by content.
		same := func(commit, q string) (bool, error) {
			id, err := repo.BlobIDAt(ctx, commit, q)
			switch {
			case errors.Is(err, gitstore.ErrNoSuchFile):
				return (disk == "" || isDir) && q == p, nil
			case err != nil:
				return false, err
			case isDir:
				return byGit.isLink(ctx, commit, q, id)
			}
			return disk == id || byGit != nil && byGit.checkedIn[p] == id, nil
		}
		if ok, err := same(to, p); err != nil {
			return nil, nil, err
		} else if ok {
			if byGit != nil && !absent && byGit.kindMoved(to, p, fi) {
				restore, goes[p] = append(restore, p), true
			}
			continue
		}
		left := disk
		if isDir {
			left = "" // no file is there
		}
		if ok, err := ours.has(p, left, func(c, q string) (bool, error) {
			if c == to && q == p {
				return false, nil
			}
			return same(c, q)
		}, to); err != nil {
			return nil, nil, err
		} else if ok {
			if isDir {
				if others, err := byGit.othersIn(p); err != nil {
					return nil, nil, err
				} else if others {
					log.Warn("a file is not put back: a folder with other files is at its place", "path", p)
					continue
				}
			}
			restore, goes[p] = append(restore, p), true
			continue
		}
		if byGit != nil && !absent && fi.Mode().IsRegular() {
			if ok, err := byGit.inPart(ctx, p); err != nil {
				return nil, nil, err
			} else if ok {
				restore, goes[p] = append(restore, p), true
				continue
			}
		}
		log.Warn("a file of a change an earlier run did not finish was changed outside PetalBook while the server was down: the edit is kept", "path", p)
		keep = append(keep, p)
		if fi != nil && !absent {
			keptInfo = append(keptInfo, fi)
		}
	}
	if byGit != nil && len(keep) > 0 {
		// A folder comes before its files here, so only now it is known whether one
		// of them is kept: git would take it away to put a file at the folder's place.
		holds := map[string]bool{}
		for _, p := range keep {
			for d := path.Dir(p); d != "." && !holds[d]; d = path.Dir(d) {
				holds[d] = true
			}
		}
		restore = slices.DeleteFunc(restore, func(p string) bool {
			if holds[p] {
				log.Warn("a file is not put back: a folder with a file changed outside PetalBook is at its place", "path", p)
			}
			return holds[p]
		})
	}
	if len(folded) > 0 && len(keptInfo) > 0 {
		n := 0
		for _, p := range restore {
			if fi, ok := folded[p]; ok && sameAsAny(fi, keptInfo) {
				log.Warn("a file of a change an earlier run did not finish is not put back: another spelling of its name is the same file, changed outside PetalBook", "path", p)
				continue
			}
			restore[n] = p
			n++
		}
		restore = restore[:n]
	}
	return restore, keep, nil
}

// writtenInPart reports whether the file is one of the contents named by ids as
// a write that did not end leaves it: empty, its beginning, or its beginning and
// zeros where the rest was to be (some file systems after a power cut).
// Everything in such a file is in the content it is a part of. cat writes a
// content as git writes it to the file.
func writtenInPart(file string, ids []string, cat func(id string, w io.Writer) error) (bool, error) {
	for _, id := range ids {
		if id == "" {
			continue
		}
		f, err := os.Open(file)
		if err != nil {
			return false, err
		}
		c := &beginning{of: bufio.NewReader(f)}
		err = cat(id, c)
		if err == nil || c.ended {
			err = c.end()
		}
		f.Close()
		if err != nil {
			return false, err
		}
		if !c.differs {
			return true, nil
		}
	}
	return false, nil
}

// beginning is told a content and finds out whether a file is its beginning,
// but for zeros at the end of the file.
type beginning struct {
	of      *bufio.Reader
	buf     []byte
	ended   bool // the file is known to end, or to go on with something else
	differs bool
}

var errEnded = errors.New("no more is needed")

func (b *beginning) Write(p []byte) (int, error) {
	if b.ended {
		return 0, errEnded
	}
	if len(b.buf) < len(p) {
		b.buf = make([]byte, len(p))
	}
	n, err := io.ReadFull(b.of, b.buf[:len(p)])
	if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
		return 0, err
	}
	i := 0
	for i < n && b.buf[i] == p[i] {
		i++
	}
	if i < n {
		b.ended, b.differs = true, len(bytes.Trim(b.buf[i:n], "\x00")) > 0
		return 0, errEnded
	}
	if n < len(p) {
		b.ended = true
		return 0, errEnded
	}
	return n, nil
}

// end looks at what the file has beyond the content.
func (b *beginning) end() error {
	for !b.differs {
		c, err := b.of.ReadByte()
		if err == io.EOF {
			return nil
		} else if err != nil {
			return err
		}
		b.differs = c != 0
	}
	return nil
}

func sameAsAny(fi fs.FileInfo, l []fs.FileInfo) bool {
	for _, k := range l {
		if os.SameFile(fi, k) {
			return true
		}
	}
	return false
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

// listedExactly reports whether every part of rel is listed under its exact
// name in its folder. dirs caches the listings, so a recovery lists each
// folder once.
func listedExactly(root, rel string, dirs map[string]map[string]bool) bool {
	dir := ""
	for _, name := range strings.Split(rel, "/") {
		names, ok := dirs[dir]
		if !ok {
			names = map[string]bool{}
			entries, _ := os.ReadDir(filepath.Join(root, filepath.FromSlash(dir)))
			for _, e := range entries {
				names[e.Name()] = true
			}
			dirs[dir] = names
		}
		if !names[name] {
			return false
		}
		dir = path.Join(dir, name)
	}
	return true
}
