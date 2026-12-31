package space

// Attachments kept apart from the space's own files (docs/api.md, "Attachment
// repository" and "Attachments on the server's disk"), from the space's side:
// where the files of assets/ come from and go to then, be it a second
// repository, a bucket or the server's disk. The space only knows this
// interface, which the spaces manager gives it.

import (
	"bytes"
	"context"
	"errors"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"petalbook.app/core/engine/gitstore"
)

// AssetInfo is what is known of an attachment that is kept apart: the id of
// its contents (Git's) and its size, -1 when that is not known.
type AssetInfo struct {
	ID   string
	Size int64
}

// AssetFile is a file to put where the attachments are kept.
type AssetFile struct {
	Rel  string // below assets/: <page id>/<name>
	Data []byte
	// Path, when Data is nil, is a file that holds the contents, Size bytes:
	// an upload too large to hold in memory. Put reads it, or links it to
	// where it goes: nobody writes to it again. Put does not remove it; who
	// gave it removes this name once the change is done. ID is the id of its
	// contents (Git's) and Size their length.
	Path string
	ID   string
	Size int64
	// SHA256 is that of the contents, in hexadecimal digits, "" where the space
	// does not have it (Data): who needs it makes it then.
	SHA256 string
}

// AssetBackend is where a space's attachments are kept, apart from its files.
type AssetBackend interface {
	// Lookup finds a file in the table of the current files, in
	// memory. rel is below assets/.
	Lookup(rel string) (AssetInfo, bool)
	// Open opens the cached contents, fetching them first when they are not
	// there; *NotCachedError when they cannot be had now.
	Open(ctx context.Context, rel string) (*os.File, AssetInfo, error)
	// Direct reports whether new uploads go there (they do not while the
	// attachments of the space are being copied into it).
	Direct() bool
	// Put stores the files, all or none, before returning: a page that names
	// them is written after it (a repository has them committed and pushed).
	// *UnavailableError when they cannot be stored now, ErrExists when a
	// path has other contents already. Calls can come at the same
	// time: StoreAssets does not hold the space.
	Put(ctx context.Context, files []AssetFile, author, committer gitstore.Identity) error
}

// AssetUnknowner is what an AssetBackend also is when it does not have the
// whole table: a device that keeps a copy of a space knows only the files it
// has fetched.
type AssetUnknowner interface {
	// Unknown reports whether the backend cannot say that rel does not exist.
	// Such a file is not listed as missing.
	Unknown(rel string) bool
}

// AssetLoser is what an AssetBackend also is when it can know a file whose
// contents are gone (a file missing on the disk).
type AssetLoser interface {
	// Lost reports whether the contents of rel, which Lookup finds, are not
	// there. The same contents uploaded again are then given to Put, which
	// puts them back; without this they count as stored already.
	Lost(rel string) bool
}

// AssetPasser is what an AssetBackend also is when it can pass a file through
// without storing it: only the bytes asked for, as they arrive. The sizes of
// its files may be known only after asking, so it is the backend that
// resolves a range (AssetRange.Resolve does the arithmetic).
//
// rel is below assets/. OpenPart, StatPart and the Body of a part (also its
// first Read) answer these errors and no others:
//
//   - ErrNotFound: the repository does not have the path.
//   - *NotCachedError: not to be had now. A host that limits the server, and
//     no room to hold the file, are this, with RetryAfter and Msg.
//   - *UnavailableError: the repository cannot be reached or refuses, or the
//     contents are not those of the id.
//
// A host's own error is never given in their place: its text and status must
// not reach the client. Msg is the server's own sentence. Err may hold the
// cause, which is logged and not sent: no credential or signed address in it.
type AssetPasser interface {
	// OpenPart opens the bytes of want. It answers ErrNotPassed when this
	// file is not to be had this way (the caller then uses Open), and an
	// *AssetRangeError when want has no byte of the file. ctx covers the
	// reading too: when it ends, a Read that is waiting returns.
	OpenPart(ctx context.Context, rel string, want AssetRange) (*AssetPart, error)
	// StatPart is the id and the size, which must be known, without reading
	// the contents (at most a first byte, where a host tells the size no
	// other way). ErrNotPassed as for OpenPart.
	StatPart(ctx context.Context, rel string) (AssetInfo, error)
}

// AssetPart is a part of a file (or all of it) on its way through.
type AssetPart struct {
	// Body gives exactly Length bytes and then io.EOF; the caller closes it.
	// Any other error, one of those of OpenPart, says that what was read is
	// not the file (cut off, or other contents than ID names), also when it
	// comes after the last byte.
	Body io.ReadCloser
	ID   string // the id of the contents (Git's)
	// Size is that of the whole file: always known, never -1. A backend that
	// does not learn it on opening asks for it first, or answers ErrNotPassed.
	Size int64
	// Start and Length are the bytes Body gives: want, resolved against Size.
	Start, Length int64
}

// AssetRangeKind says which bytes of a file are wanted.
type AssetRangeKind int

const (
	AssetWhole  AssetRangeKind = iota // all of it
	AssetFrom                         // from From to the end
	AssetSpan                         // From to To, both included
	AssetSuffix                       // the last N bytes
)

// AssetRange is the bytes wanted of a file; the zero value is the whole file.
type AssetRange struct {
	Kind     AssetRangeKind
	From, To int64 // AssetFrom (From only) and AssetSpan; To >= From
	N        int64 // AssetSuffix
}

// Resolve is the start and the length of the range in a file of size bytes,
// as HTTP has it: an end past the file is cut to it, and a suffix longer than
// the file is all of it. ok is false when the range has no byte of the file.
// An empty file has no ranges: every range of it is the whole.
func (r AssetRange) Resolve(size int64) (start, length int64, ok bool) {
	if size <= 0 {
		return 0, 0, true
	}
	switch r.Kind {
	case AssetFrom, AssetSpan:
		if r.From < 0 || r.From >= size {
			return 0, 0, false
		}
		end := size - 1
		if r.Kind == AssetSpan {
			if r.To < r.From {
				return 0, 0, false
			}
			end = min(end, r.To)
		}
		return r.From, end - r.From + 1, true
	case AssetSuffix:
		if r.N <= 0 {
			return 0, 0, false
		}
		n := min(r.N, size)
		return size - n, n, true
	}
	return 0, size, true
}

// ErrNotPassed is an AssetPasser saying that a file is not to be had by
// passing it through.
var ErrNotPassed = errors.New("the attachment is not passed through")

// AssetRangeError is a range that has no byte of the file.
type AssetRangeError struct {
	ID string // the id of the contents
	// Size is that of the whole file: always known, never -1. A backend that
	// does not learn it on opening asks for it first, or answers ErrNotPassed.
	Size int64
}

func (e *AssetRangeError) Error() string { return "the range is outside the file" }

// SetAssets gives the space the place of its attachments (nil takes it away).
// One that is known when the space is opened is given as Options.Assets.
// The files already in assets/ stay where they are and are read from there
// until a move takes them out.
func (s *Space) SetAssets(b AssetBackend) {
	if b == nil {
		s.assets.Store(nil)
		return
	}
	s.assets.Store(&b)
	// What was missing for want of the table may be there now.
}

// Assets is the attachment repository, nil when the space has none.
func (s *Space) Assets() AssetBackend {
	if p := s.assets.Load(); p != nil {
		return *p
	}
	return nil
}

// assetExists is how checks find out that an attachment exists: the table of
// the repository first, then the files of the space.
func (s *Space) assetExists(rel string) bool {
	if b := s.Assets(); b != nil {
		if below, ok := strings.CutPrefix(rel, AssetsDir+"/"); ok {
			if _, ok := b.Lookup(below); ok {
				return true
			}
			if u, ok := b.(AssetUnknowner); ok && u.Unknown(below) {
				return true
			}
		}
	}
	fi, err := os.Lstat(filepath.Join(s.root, filepath.FromSlash(rel)))
	return err == nil && fi.Mode().IsRegular()
}

// AssetsAppeared tells the index that these files (below assets/) are in the
// repository now, so the checks that said they were missing are dropped.
func (s *Space) AssetsAppeared(rels []string) {
	for _, r := range rels {
		if err := s.idx.AssetAppeared(path.Join(AssetsDir, r)); err != nil {
			s.log.Warn("could not update the missing attachments", "error", err)
			return
		}
	}
}

// pendingAsset is an upload that goes to where the attachments are kept
// (pushAssets).
type pendingAsset struct {
	rel  string
	data []byte
	file string // the contents, when they are in a file (data is nil)
	id   string // their id, then
	sha  string // and their SHA-256
	size int64
}

// errAssetAfterWrite is a fault of the program: see pushAssets.
var errAssetAfterWrite = errors.New("a change that has written to the space cannot store attachments after that")

// pushAssets puts the attachments of a change where they are kept, before
// anything that names them counts. In a space that follows a remote that is
// before the change's own commit: a page committed after it never refers to an
// attachment that is not on its remote. Without a remote a change is in the
// journal as it is made, and the next start commits what is there: the files go
// before the first write, and a change that has written already is refused.
func (s *Space) pushAssets(ctx context.Context, tx *txn) error {
	if len(tx.assets) == 0 {
		return nil
	}
	if !tx.remote && tx.wrote {
		return errAssetAfterWrite
	}
	b := s.Assets()
	if b == nil {
		return errors.New("the attachment repository is gone")
	}
	files := make([]AssetFile, len(tx.assets))
	rels := make([]string, len(tx.assets))
	for i, a := range tx.assets {
		files[i] = AssetFile{Rel: a.rel, Data: a.data, Path: a.file, ID: a.id, Size: a.size, SHA256: a.sha}
		rels[i] = a.rel
	}
	if err := s.putInRepo(ctx, b, tx.by, files); err != nil {
		return err
	}
	tx.assets = nil
	s.AssetsAppeared(rels)
	return nil
}

// storeNow ends the putting of one file: without a remote it is stored at once
// (pushAssets), with one before the change is committed.
func (s *Space) storeNow(tx *txn, a Asset, err error) (Asset, error) {
	if err == nil && !tx.remote {
		err = s.pushAssets(s.ctx, tx)
	}
	if err != nil {
		return Asset{}, err
	}
	return a, nil
}

// lost reports whether b has the file at rel but not its contents.
func lost(b AssetBackend, rel string) bool {
	l, ok := b.(AssetLoser)
	return ok && l.Lost(rel)
}

func (s *Space) putInRepo(ctx context.Context, b AssetBackend, by Author, files []AssetFile) error {
	author, committer := s.cm.git.identities(by)
	err := b.Put(ctx, files, author, committer)
	var ue *UnavailableError
	if err != nil && !errors.As(err, &ue) && gitstore.KindOf(err) != gitstore.KindOther {
		err = &UnavailableError{Msg: "The attachment repository: " + gitstore.Scrub(err.Error()) + ".", Err: err}
	}
	return err
}

// StoreAssets puts files into the attachment repository of a space that has one,
// for a server that has a change of a device: Apply does not take them
// (ErrApplyAssets). The caller has checked every path with ValidAssetPath. What
// keeps a change out of the space keeps these out; ErrExists when a path has other
// contents already.
func (s *Space) StoreAssets(ctx context.Context, by Author, files []AssetFile) error {
	if len(files) == 0 {
		return nil
	}
	if s.evicted || s.cm == nil {
		return errors.New("the space is evicted")
	}
	b, err := func() (AssetBackend, error) {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.closed {
			return nil, ErrClosed
		}
		if s.gate != nil {
			if err := s.gate(); err != nil {
				return nil, err
			}
		}
		b := s.Assets()
		if b == nil || !b.Direct() {
			return nil, &UnavailableError{Msg: "The attachments of this space are being moved; try again in a moment."}
		}
		return b, nil
	}()
	if err != nil {
		return err
	}
	by.Via = ViaOffline
	if err := s.putInRepo(ctx, b, by, files); err != nil {
		return err
	}
	rels := make([]string, len(files))
	for i, f := range files {
		rels[i] = f.Rel
	}
	s.AssetsAppeared(rels)
	return nil
}

// putAssetRepo is putAssetLocked for a space whose uploads go to a backend:
// nothing is written in the work tree, and pushAssets stores the file.
func (s *Space) putAssetRepo(tx *txn, b AssetBackend, id, name string, data []byte) (Asset, error) {
	rel := path.Join(id, name)
	full := path.Join(AssetsDir, rel)
	out := Asset{Rel: full, Name: name, Size: int64(len(data))}
	if info, ok := b.Lookup(rel); ok {
		if info.ID != gitstore.BlobID(data) {
			return Asset{}, ErrExists
		}
		if !lost(b, rel) {
			return out, nil
		}
	} else if fi, err := os.Lstat(filepath.Join(s.root, filepath.FromSlash(full))); err == nil {
		// A file of the same name in the space's own assets/ (from before the
		// attachments moved, or while they are being moved). Without a remote
		// nothing was moved: Git leaves such a file out, so it is stored too.
		if same, err := sameAsset(filepath.Join(s.root, filepath.FromSlash(full)), data); err != nil {
			return Asset{}, err
		} else if same && fi.Mode().IsRegular() && tx.remote {
			return out, nil
		}
	}
	for _, p := range tx.assets {
		if p.rel == rel {
			if !bytes.Equal(p.data, data) {
				return Asset{}, ErrExists
			}
			return out, nil
		}
	}
	tx.assets = append(tx.assets, pendingAsset{rel: rel, data: data})
	out.Created = true
	return out, nil
}

// repoAsset finds the file at rel (a path of the space) in the attachment
// repository: below is its path there, and ok is false when the file is not
// read from the repository (no repository, a path outside assets/, a folder in
// the way, or not in the table). direct is false while the attachments are
// being copied, when the space's own file is read first.
func (s *Space) repoAsset(rel string) (b AssetBackend, below string, info AssetInfo, direct, ok bool) {
	b = s.Assets()
	if b == nil || rel == "" || !utf8.ValidString(rel) || len(rel) > 4096 {
		return nil, "", AssetInfo{}, false, false
	}
	below, found := strings.CutPrefix(rel, AssetsDir+"/")
	if !found || below == "" || !s.assetsDirIsOurs() {
		return nil, "", AssetInfo{}, false, false
	}
	for _, seg := range strings.Split(below, "/") {
		if seg == "" || seg == "." || seg == ".." || strings.HasPrefix(seg, ".") || strings.ContainsRune(seg, 0) || strings.ContainsRune(seg, filepath.Separator) {
			return nil, "", AssetInfo{}, false, false
		}
	}
	info, found = b.Lookup(below)
	return b, below, info, b.Direct(), found
}

// AssetTag is the entity tag OpenFileTag would give the file at rel, from the
// table in memory: no network and no cache. "" when the file is not read from
// the attachment repository (or, while a move copies, may be read from the
// space's own folder).
func (s *Space) AssetTag(rel string) string {
	_, _, info, direct, ok := s.repoAsset(rel)
	if !ok || !direct {
		return ""
	}
	return info.ID
}

// OpenFileTag is OpenFile with a context and the entity tag of a file that
// comes from the attachment repository (its content id), "" for the files of
// the work tree. For a file that is in the repository but not in the cache,
// the contents are fetched first: *NotCachedError when that cannot be done now.
func (s *Space) OpenFileTag(ctx context.Context, rel string) (*os.File, fs.FileInfo, string, error) {
	b, below, _, direct, ok := s.repoAsset(rel)
	if !ok {
		f, st, err := s.OpenFile(rel)
		if u, may := b.(AssetUnknowner); !errors.Is(err, ErrNotFound) || !may || !u.Unknown(below) {
			return f, st, "", err
		}
		// The backend does not know whether there is one: it finds out.
	} else if !direct {
		// While the attachments are being copied, the space's own files
		// are the ones to read: no network.
		if f, st, err := s.OpenFile(rel); err == nil {
			return f, st, "", nil
		}
	}
	f, info, err := b.Open(ctx, below)
	if err != nil {
		return nil, nil, "", err
	}
	st, err := f.Stat()
	if err != nil {
		f.Close()
		return nil, nil, "", err
	}
	return f, st, info.ID, nil
}

// Passer is the backend that can pass the file at rel (a path of the space)
// through, and the path below assets/ to ask it for, under the rules of
// OpenFileTag: ErrNotPassed when the file is not read from the attachment
// repository now (OpenFileTag then answers, a file that is not there too).
func (s *Space) Passer(rel string) (AssetPasser, string, error) {
	b, below, _, direct, ok := s.repoAsset(rel)
	p, can := b.(AssetPasser)
	if !can {
		return nil, "", ErrNotPassed
	}
	if ok && direct {
		return p, below, nil
	}
	if !ok {
		if u, may := b.(AssetUnknowner); !may || !u.Unknown(below) {
			return nil, "", ErrNotPassed
		}
	}
	// The space's own file comes first: while the attachments are being
	// copied, and when the backend cannot say whether it has one.
	f, _, err := s.OpenFile(rel)
	if err == nil {
		f.Close()
		return nil, "", ErrNotPassed
	}
	if !ok && !errors.Is(err, ErrNotFound) {
		return nil, "", ErrNotPassed
	}
	return p, below, nil
}
