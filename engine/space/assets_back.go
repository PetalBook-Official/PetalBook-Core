package space

// Moving the attachments of a space back from its attachment repository into
// assets/ (docs/api.md "POST …/remote/assets/move-back"). The space supplies
// what only it can: putting a batch of files into assets/ as one commit that
// is pushed (AddAssets), and the switch that ends the move (SwitchAssetsBack).
// The caller owns the attachment repository: it says which files there are,
// and where their contents come from.

import (
	"context"
	"crypto/sha1"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/osfile"
)

// AssetsBatchBytes is the most a batch of AddAssets holds, in bytes (a push to
// GitHub over 2 GB is refused). A single file larger than this is a batch of
// its own.
const AssetsBatchBytes = 500 << 20

// AssetsBackMessage is the message of the commit SwitchAssetsBack makes when
// it only has to take /assets/ out of .gitignore.
const AssetsBackMessage = "Move the attachments back into the space"

var blobIDRe = regexp.MustCompile(`^[0-9a-f]{40}$`)

// AssetSource is a file to put into assets/ of the space.
type AssetSource struct {
	Rel  string // below assets/: <page id>/<name>
	ID   string // the id of the contents (Git's blob id)
	Size int64
	// Open gives the contents, which must be Size bytes with the id ID: they
	// are read once, in a fixed amount of memory, and checked while they are.
	Open func() (io.ReadCloser, error)
}

// AddAssets puts the files into assets/ of the space and commits them, with
// message, as one commit that is pushed before it returns; /assets/ is taken
// out of .gitignore in the same commit when it is in it. The batch holds at
// most AssetsBatchBytes (a single file may be larger). A file that is already
// there with the same content is not read from its source; one with other
// content is ErrExists. It returns how many files were put there now. A
// failure leaves the space as it was (the files of the batch not committed
// are removed again); a crash leaves whole files, which the next start
// commits like any file of a change. Files of a page that does not exist are
// taken as they are: the attachment repository decides what it holds.
func (s *Space) AddAssets(ctx context.Context, files []AssetSource, message string) (int, error) {
	var total int64
	for _, f := range files {
		if !gitstore.AssetPath(f.Rel) || !blobIDRe.MatchString(f.ID) || f.Size < 0 || f.Open == nil {
			return 0, invalidf("The attachment %q cannot be moved.", f.Rel)
		}
		total += f.Size
	}
	if total > AssetsBatchBytes && len(files) > 1 {
		return 0, invalidf("A batch of attachments holds at most %d bytes.", int64(AssetsBatchBytes))
	}
	return mutateIn(ctx, s, Author{}, func(tx *txn) (int, error) { return s.addAssetsLocked(ctx, tx, files, message) })
}

func (s *Space) addAssetsLocked(ctx context.Context, tx *txn, files []AssetSource, message string) (int, error) {
	if !s.assetsDirIsOurs() {
		return 0, invalidf("A folder whose name differs from %q only in case is in the way; attachments cannot be stored.", AssetsDir)
	}
	tx.message = func([]gitstore.Change) string { return message }
	// .gitignore first: a start that finds the change cut short commits files
	// that are no longer ignored.
	if err := s.unignoreAssets(tx); err != nil {
		return 0, err
	}
	added := 0
	for _, f := range files {
		if err := ctx.Err(); err != nil {
			return 0, err
		}
		created, err := s.addAssetFile(ctx, tx, f)
		if err != nil {
			return 0, err
		}
		if created {
			added++
		}
	}
	return added, nil
}

// unignoreAssets takes the line /assets/ out of the work tree's .gitignore.
func (s *Space) unignoreAssets(tx *txn) error {
	p := filepath.Join(s.root, ".gitignore")
	b, err := osfile.ReadFile(p)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	lines := strings.Split(string(b), "\n")
	out := lines[:0:0]
	for _, l := range lines {
		if strings.TrimSpace(l) != "/"+AssetsDir+"/" {
			out = append(out, l)
		}
	}
	if len(out) == len(lines) {
		return nil
	}
	return s.writeFileIn(tx, ".gitignore", []byte(strings.Join(out, "\n")))
}

// addAssetFile puts one file in place: the file already there when it has the
// content, else a copy made in the state directory, checked, and linked under
// its name whole. created is false when the file was there.
func (s *Space) addAssetFile(ctx context.Context, tx *txn, f AssetSource) (created bool, err error) {
	rel := path.Join(AssetsDir, f.Rel)
	dir, err := s.assetDir(tx, path.Dir(rel))
	if err != nil {
		return false, err
	}
	target := filepath.Join(dir, path.Base(rel))
	if fi, err := os.Lstat(target); err == nil {
		if !fi.Mode().IsRegular() || fi.Size() != f.Size {
			return false, ErrExists
		}
		id, err := blobIDOfFile(target, f.Size)
		if err != nil {
			return false, err
		}
		if id != f.ID {
			return false, ErrExists
		}
		tx.touch(rel) // one an earlier attempt left uncommitted is committed now
		return false, nil
	} else if !errors.Is(err, fs.ErrNotExist) {
		return false, err
	}
	tmp, err := s.fetchAsset(f)
	if err != nil {
		return false, err
	}
	defer os.Remove(tmp)
	w, err := tx.journalFiles(fileWrite{rel: rel, rev: f.ID, ref: true, create: true})
	if err != nil {
		return false, err
	}
	if err := s.linkUpload(dir, tmp, target); err != nil {
		if errors.Is(err, fs.ErrExist) {
			return false, ErrExists
		}
		return false, err
	}
	w.applied()
	tx.touch(rel)
	if err := s.idx.AssetAppeared(rel); err != nil {
		s.log.Warn("could not update the missing attachments", "error", err)
	}
	return true, nil
}

// fetchAsset copies the contents of f into a new file of the state directory,
// checking their size and id as they pass.
func (s *Space) fetchAsset(f AssetSource) (string, error) {
	src, err := f.Open()
	if err != nil {
		return "", err
	}
	defer src.Close()
	out, err := s.newUploadFile()
	if err != nil {
		return "", err
	}
	tmp := out.Name()
	fail := func(err error) (string, error) {
		out.Close()
		os.Remove(tmp)
		return "", err
	}
	h := sha1.New()
	fmt.Fprintf(h, "blob %d\x00", f.Size)
	n, err := io.CopyBuffer(struct{ io.Writer }{io.MultiWriter(out, h)}, struct{ io.Reader }{io.LimitReader(src, f.Size+1)}, make([]byte, 64<<10))
	if err != nil {
		return fail(err)
	}
	if n != f.Size || fmt.Sprintf("%x", h.Sum(nil)) != f.ID {
		return fail(fmt.Errorf("the contents of %s are not the ones the attachment repository lists", f.Rel))
	}
	if err := out.Sync(); err != nil {
		return fail(err)
	}
	if err := out.Chmod(0o644); err != nil {
		return fail(err)
	}
	if err := out.Close(); err != nil {
		os.Remove(tmp)
		return "", err
	}
	return tmp, nil
}

// notDirect is an attachment repository that takes no new uploads: they go
// into assets/ of the space.
type notDirect struct{ AssetBackend }

func (notDirect) Direct() bool { return false }

// SwitchAssetsBack ends the move of the attachments back into the space: from
// the moment it starts, new uploads go into assets/ of the space, not to the
// attachment repository (which is still read from). It waits for the changes
// that were still going to the repository, then asks next for the files the
// repository has that assets/ lacks, and puts each batch in with AddAssets
// (at most AssetsBatchBytes), until next returns none; /assets/ is out of
// .gitignore after the first. Then the space stops using the attachment
// repository: Assets is nil from then on, and the files are read from assets/.
// hook, when set, is called at each step ("held", "committed", "pushed") and
// an error stops there. A failure before the end leaves the space using the
// attachment repository as it did (what was committed stays: AddAssets
// again goes on from it).
func (s *Space) SwitchAssetsBack(ctx context.Context, next func(context.Context) ([]AssetSource, error), hook func(step string) error) error {
	step := func(n string) error {
		if hook == nil {
			return nil
		}
		return hook(n)
	}
	b := s.Assets()
	if b == nil {
		return errors.New("the space has no attachment repository")
	}
	held := notDirect{b}
	s.SetAssets(held)
	ok := false
	defer func() {
		if !ok {
			if cur := s.Assets(); cur == AssetBackend(held) {
				s.SetAssets(b)
			}
		}
	}()
	// A change that decided, before the line above, to send its uploads to the
	// repository holds the space until they are there: after this, they are.
	s.mu.Lock()
	closed := s.closed
	s.mu.Unlock()
	if closed {
		return ErrClosed
	}
	if err := step("held"); err != nil {
		return err
	}
	for first := true; ; first = false {
		files, err := next(ctx)
		if err != nil {
			return err
		}
		if len(files) == 0 && !first {
			break
		}
		if _, err := s.AddAssets(ctx, files, AssetsBackMessage); err != nil {
			return err
		}
	}
	if err := step("committed"); err != nil {
		return err
	}
	s.SetAssets(nil)
	ok = true
	return step("pushed")
}
