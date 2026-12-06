package space

// Uploads of attachments are read from a stream: what the space holds of one
// at a time is a buffer, whatever the size of the file. The body is written to
// a temporary file in the space's state directory (hashed on the way), checked
// against the limits as it comes, and only then, under the space lock, journaled
// and linked into place: the file is whole when it gets its name, and the
// temporary file goes whether the change worked or not.

import (
	"bytes"
	"crypto/sha256"
	"errors"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
)

// uploadsDir is the folder of the state directory that holds the files being
// uploaded. Whatever an earlier run left in it is removed when a space opens.
const uploadsDir = "uploads"

// UploadReadError is a body that could not be read to its end (the connection
// broke, or a reader of the caller gave up): Err is what the reader said, so
// that the caller can tell a limit of its own (*http.MaxBytesError) from the
// rest.
type UploadReadError struct{ Err error }

func (e *UploadReadError) Error() string { return "the file could not be read: " + e.Err.Error() }
func (e *UploadReadError) Unwrap() error { return e.Err }

// readTracker remembers the error of the reader it wraps, to tell it from an
// error of the file being written.
type readTracker struct {
	r   io.Reader
	err error
}

func (t *readTracker) Read(p []byte) (int, error) {
	n, err := t.r.Read(p)
	if err != nil && err != io.EOF {
		t.err = err
	}
	return n, err
}

// PutAssetFrom is PutAsset for a file that comes from r: it is read once, in
// a fixed amount of memory, and the limits are checked as it is read. limit is
// the most the file may have (0 for no limit of the caller's; the author's
// MaxFile applies as well, and the smaller of the two): a file over it is
// refused with a *FileTooLargeError after limit+1 bytes, without reading more.
// admit, when not nil, is asked once the size is known and before anything is
// stored (a quota); what it returns refuses the file. A reader that fails
// gives an *UploadReadError.
func (s *Space) PutAssetFrom(by Author, id, name string, r io.Reader, limit int64, admit func(size int64) error) (Asset, error) {
	if !page.ValidID(id) {
		return Asset{}, ErrNotFound
	}
	if strings.TrimSpace(name) == "" {
		return Asset{}, invalidf("The file has no name.")
	}
	lim := limit
	if by.MaxFile > 0 && (lim <= 0 || by.MaxFile < lim) {
		lim = by.MaxFile
	}
	tooLarge := func() error { return &FileTooLargeError{Limit: lim, Name: path.Base(name)} }
	tr := &readTracker{r: r}
	var src io.Reader = tr
	if lim > 0 {
		src = io.LimitReader(tr, lim+1)
	}
	// The first part is read into memory: a file that fits in a journal
	// record is journaled with its content, as it always was.
	buf := make([]byte, txInline+1)
	n, err := io.ReadFull(src, buf)
	if tr.err != nil {
		return Asset{}, &UploadReadError{Err: tr.err}
	}
	small := err == io.EOF || err == io.ErrUnexpectedEOF
	if err != nil && !small {
		return Asset{}, err
	}
	if lim > 0 && int64(n) > lim {
		return Asset{}, tooLarge()
	}
	if small {
		data := buf[:n]
		if len(data) == 0 {
			return Asset{}, invalidf("The file is empty.")
		}
		if admit != nil {
			if err := admit(int64(n)); err != nil {
				return Asset{}, err
			}
		}
		s.refresh(id)
		return mutate(s, by, func(tx *txn) (Asset, error) { return s.putAssetLocked(tx, id, AssetName(name, data), data) })
	}

	f, err := s.newUploadFile()
	if err != nil {
		return Asset{}, err
	}
	tmp := f.Name()
	defer os.Remove(tmp)
	sum, size, err := func() ([32]byte, int64, error) {
		var out [32]byte
		defer f.Close()
		h := sha256.New()
		w := io.MultiWriter(f, h)
		if _, err := w.Write(buf[:n]); err != nil {
			return out, 0, err
		}
		m, err := io.CopyBuffer(w, src, buf)
		if tr.err != nil {
			return out, 0, &UploadReadError{Err: tr.err}
		}
		if err != nil {
			return out, 0, err
		}
		if err := f.Sync(); err != nil {
			return out, 0, err
		}
		if err := f.Chmod(0o644); err != nil {
			return out, 0, err
		}
		copy(out[:], h.Sum(nil))
		return out, int64(n) + m, nil
	}()
	buf = nil
	if err != nil {
		return Asset{}, err
	}
	if lim > 0 && size > lim {
		return Asset{}, tooLarge()
	}
	if admit != nil {
		if err := admit(size); err != nil {
			return Asset{}, err
		}
	}
	rev, err := blobIDOfFile(tmp, size)
	if err != nil {
		return Asset{}, err
	}
	stored := assetName(name, sum)
	s.refresh(id)
	return mutate(s, by, func(tx *txn) (Asset, error) { return s.putAssetFileLocked(tx, id, stored, tmp, size, rev) })
}

// newUploadFile makes the file a body is written to: new and private, in the
// state directory, which is on the file system of the space unless it was
// placed elsewhere (see linkUpload).
func (s *Space) newUploadFile() (*os.File, error) {
	dir := filepath.Join(s.stateDir, uploadsDir)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	var f *os.File
	var err error
	for range 8 {
		f, err = os.OpenFile(filepath.Join(dir, tempName()), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
		if !errors.Is(err, fs.ErrExist) {
			break
		}
	}
	return f, err
}

func blobIDOfFile(p string, size int64) (string, error) {
	f, err := os.Open(p)
	if err != nil {
		return "", err
	}
	defer f.Close()
	return gitstore.BlobIDFrom(f, size)
}

// sameAssetFile is sameAsset for content that is in the file tmp, size bytes.
func sameAssetFile(target, tmp string, size int64) (bool, error) {
	fi, err := os.Lstat(target)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if !fi.Mode().IsRegular() || fi.Size() != size {
		return false, ErrExists
	}
	a, err := os.Open(target)
	if err != nil {
		return false, err
	}
	defer a.Close()
	b, err := os.Open(tmp)
	if err != nil {
		return false, err
	}
	defer b.Close()
	x, y := make([]byte, 32<<10), make([]byte, 32<<10)
	for {
		nx, ex := io.ReadFull(a, x)
		ny, ey := io.ReadFull(b, y)
		if nx != ny || !bytes.Equal(x[:nx], y[:ny]) {
			return false, ErrExists
		}
		if ex != nil || ey != nil {
			if (ex == io.EOF || ex == io.ErrUnexpectedEOF) && (ey == io.EOF || ey == io.ErrUnexpectedEOF) {
				return true, nil
			}
			return false, errors.Join(ex, ey)
		}
	}
}

// linkUpload gives target, a name in dir, the contents of tmp: a hard link, so
// that the file is whole the moment it has its name. Where tmp cannot be
// linked (another file system, or none that links), the contents are first
// copied to a file beside target and that is linked. fs.ErrExist when target
// exists.
func (s *Space) linkUpload(dir, tmp, target string) error {
	err := s.ops.Link(tmp, target)
	if err == nil || errors.Is(err, fs.ErrExist) {
		return err
	}
	cp, cerr := copyTempIn(dir, tmp, 0o644)
	if cerr != nil {
		return err
	}
	defer os.Remove(cp)
	return s.ops.Link(cp, target)
}

// copyTempIn is newTempIn for contents that are in a file.
func copyTempIn(dir, from string, mode os.FileMode) (string, error) {
	src, err := os.Open(from)
	if err != nil {
		return "", err
	}
	defer src.Close()
	var f *os.File
	for range 8 {
		f, err = os.OpenFile(filepath.Join(dir, tempName()), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
		if !errors.Is(err, fs.ErrExist) {
			break
		}
	}
	if err != nil {
		return "", err
	}
	name := f.Name()
	fail := func(err error) (string, error) {
		f.Close()
		os.Remove(name)
		return "", err
	}
	if _, err := io.CopyBuffer(f, struct{ io.Reader }{src}, make([]byte, 64<<10)); err != nil {
		return fail(err)
	}
	if err := f.Sync(); err != nil {
		return fail(err)
	}
	if err := f.Chmod(mode); err != nil {
		return fail(err)
	}
	if err := f.Close(); err != nil {
		os.Remove(name)
		return "", err
	}
	return name, nil
}

// putAssetFileLocked is putAssetLocked for contents that are in the file tmp
// (size bytes, git blob id rev): the same writing, with the file journaled by
// reference, as the journal does not take content this large.
func (s *Space) putAssetFileLocked(tx *txn, id, name, tmp string, size int64, rev string) (Asset, error) {
	if _, _, _, err := s.load(id, false); err != nil {
		return Asset{}, err
	}
	if !s.assetsDirIsOurs() {
		return Asset{}, invalidf("A folder whose name differs from %q only in case is in the way; attachments cannot be stored.", AssetsDir)
	}
	if b := s.Assets(); b != nil && b.Direct() && tx.remote {
		a, _, err := s.putAssetRepoFile(tx, b, id, name, tmp, size, rev)
		return a, err
	}
	dirRel := path.Join(AssetsDir, id)
	dir, err := s.assetDir(tx, dirRel)
	if err != nil {
		return Asset{}, err
	}
	rel := path.Join(dirRel, name)
	target := filepath.Join(dir, name)
	out := Asset{Rel: rel, Name: name, Size: size}

	same, err := sameAssetFile(target, tmp, size)
	if err != nil {
		return Asset{}, err
	}
	if !same {
		// Journaled before the name is taken, as a file that is new and
		// whose content is the file itself (rev): a crash from here on
		// leaves the file whole or not there, and the next start commits
		// what is there.
		w, err := tx.journalFiles(fileWrite{rel: rel, rev: rev, ref: true, create: true})
		if err != nil {
			return Asset{}, err
		}
		if err := s.linkUpload(dir, tmp, target); err != nil {
			if errors.Is(err, fs.ErrExist) {
				return Asset{}, ErrExists
			}
			return Asset{}, err
		}
		w.applied()
		out.Created = true
	}
	tx.touch(rel)
	if out.Created {
		if err := s.idx.AssetAppeared(rel); err != nil {
			s.log.Warn("could not update the missing attachments", "error", err)
		}
	}
	return out, nil
}

// putAssetRepoFile is putAssetRepo for contents in a file: the file is handed
// to the repository as it is (AssetFile.Path) when the change is pushed.
func (s *Space) putAssetRepoFile(tx *txn, b AssetBackend, id, name, tmp string, size int64, rev string) (Asset, bool, error) {
	rel := path.Join(id, name)
	full := path.Join(AssetsDir, rel)
	out := Asset{Rel: full, Name: name, Size: size}
	if info, ok := b.Lookup(rel); ok {
		if info.ID != rev {
			return Asset{}, true, ErrExists
		}
		return out, true, nil
	}
	own := filepath.Join(s.root, filepath.FromSlash(full))
	if fi, err := os.Lstat(own); err == nil {
		if same, err := sameAssetFile(own, tmp, size); err != nil {
			return Asset{}, true, err
		} else if same && fi.Mode().IsRegular() {
			return out, true, nil
		}
	}
	for _, p := range tx.assets {
		if p.rel == rel {
			return out, true, nil
		}
	}
	tx.assets = append(tx.assets, pendingAsset{rel: rel, file: tmp, id: rev, size: size})
	out.Created = true
	return out, true, nil
}
