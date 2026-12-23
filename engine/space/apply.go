package space

// Apply: the changes a device made to its copy of the space while it was away,
// taken in as one change.
//
// The device names the commit its copy started from (base) and, for each file,
// the content the file had there. Where the space has not changed a file since,
// the device's version is taken as it is. Where it has, the two are merged
// (engine/merge) with the space's side as ours: what cannot be combined stays
// as the space has it, and the device's version is kept next to it as a
// conflict copy. Nothing either side wrote is dropped.
//
// An apply is all or nothing. Everything is read, checked and planned before
// anything is written, and then:
//
//   - A local space commits first. The new files are put beside their places
//     under hidden names, the change is journaled as one transaction with the
//     message of its commit, the commit is made from what was journaled, and
//     only then the files take their places. A failure up to the commit leaves
//     the space as it was. A crash after the journal is finished by the next
//     start, which makes the same commit, or finds it made.
//   - A space that follows a remote makes it like every other change
//     (mutateIn): written, committed, pushed, and undone when the push cannot
//     be made; a remote that moved meanwhile has it planned again on the new
//     tip.
//
// Whether a page is public, and its slug, is the space's to say: only SetPublic
// changes it, after checks an apply does not make. The two fields of the header
// are not taken from the device, and leaving them out is no refusal and no
// conflict: a page keeps what the space has, and a page the space does not have
// (new, a conflict copy, one it deleted that comes back) is not public.
//
// The commit names the change (OfflineTrailer), so a device that did not get
// the answer can ask again: FindApplied finds the commit, and Apply itself
// looks between the base and the tip before it merges anything.

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/cases"
	"golang.org/x/text/unicode/norm"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

// OfflineTrailer is the key of the trailer that names the change a commit
// applied.
const OfflineTrailer = "Offline-change"

// The bounds of one apply. A device splits a larger change.
const (
	MaxApplyFiles = 10_000
	MaxApplyText  = 64 << 20 // bytes of page text
)

// Why an apply is refused, for errors.Is. Each comes in an *ApplyError that
// says for which file, except ErrBaseUnknown. Nothing was changed. The others an
// apply can answer are those of every change: *FileTooLargeError,
// *UnavailableError, *NotCachedError (the text of the base has to be fetched and
// could not be), a *gitstore.BusyError, ErrClosed.
var (
	// ErrApplyChange: the id of the change is not 1 to 64 letters, digits, - or _.
	ErrApplyChange = errors.New("the id of the change cannot be used")
	// ErrApplyPath: a path the space does not take, or one named twice.
	ErrApplyPath = errors.New("the path cannot be used")
	// ErrApplyMode: something other than an ordinary file.
	ErrApplyMode = errors.New("only ordinary files can be changed")
	// ErrApplyClash: two names that some file systems take for one.
	ErrApplyClash = errors.New("two names differ only in case")
	// ErrApplyPage: a page that is not UTF-8, or whose id is not the one given.
	ErrApplyPage = errors.New("the page cannot be used")
	// ErrApplyBaseBlob: the file is not what the change says it was at the base.
	ErrApplyBaseBlob = errors.New("the file was not that at the base")
	// ErrApplyTooLarge: over MaxApplyFiles or MaxApplyText.
	ErrApplyTooLarge = errors.New("the change is too large; it has to be split")
	// ErrApplyBlocked: something that is no ordinary file or folder is in the way.
	ErrApplyBlocked = errors.New("something else is at that path")
	// ErrApplyAssets: the space keeps its attachments elsewhere (Assets), where
	// the caller has to put them before the pages that show them.
	ErrApplyAssets = errors.New("the attachments of this space are not kept with its pages")
)

// ApplyError is why an apply was refused, and the file it is about ("" for the
// whole).
type ApplyError struct {
	Reason error // one of the errors above
	Path   string
}

func (e *ApplyError) Error() string {
	if e.Path == "" {
		return e.Reason.Error()
	}
	return fmt.Sprintf("%q: %s", e.Path, e.Reason)
}
func (e *ApplyError) Unwrap() error { return e.Reason }

func refuseApply(reason error, p string) error { return &ApplyError{Reason: reason, Path: p} }

// ApplyFile is one file of an apply. A page that was moved or renamed is two:
// the old path deleted and the new one put.
type ApplyFile struct {
	Path string
	// ID is the id in the header of a page that is put; not used otherwise.
	ID string
	// BaseBlob is the blob id of the file at the base, "" when there was none.
	BaseBlob string
	// Delete says the file is gone. Else it is Data or, for a file that is not
	// a page, the content of the file File, which the caller keeps until Apply
	// returns.
	Delete bool
	Data   []byte
	File   string
	// Mode is the mode Git gives the file; only "" and "100644" are taken.
	Mode string
}

// ApplyResult is what an apply did.
type ApplyResult struct {
	// Tip is the commit that holds the change: the one made for it, or the tip
	// when nothing had to change.
	Tip string
	// Commit is the commit made for the change, "" when none was needed. With
	// Repeated it was made by an earlier apply of the same change, nothing was
	// done now, and the fields below are empty; except that Conflicts and
	// FileConflicts name what a crash kept from the answer: the pages and files
	// that got another name, or a copy, when a later start put the change in its
	// place (apply_late.go).
	Commit   string
	Repeated bool
	// Written counts the files the commit changed.
	Written       int
	Conflicts     []merge.Conflict
	FileConflicts []FileConflict
}

var changeRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// applyFile is a file of the request, checked.
type applyFile struct {
	ApplyFile
	page bool
	blob string // the blob id of the new content, "" for a deletion
	// read, when set, gives the content in place of Data and File.
	read func() ([]byte, error)
}

func (f *applyFile) content() ([]byte, error) {
	if f.read != nil {
		return f.read()
	}
	if f.File != "" {
		return osfile.ReadFile(f.File)
	}
	return f.Data, nil
}

// Apply makes the change named change, by by, that a copy of the space at the
// commit base got: see the top of this file.
//
// Cost: what the files of the change cost, and one listing of each folder that
// gets a new file and of those above it (and of each folder of the change where
// the file system may know a name under another spelling: dirNames.spelled); not
// the size of the space.
func (s *Space) Apply(ctx context.Context, by Author, change, base string, files []ApplyFile) (*ApplyResult, error) {
	if s.evicted || s.cm == nil {
		return nil, errors.New("the space is evicted")
	}
	by.Via = ViaOffline
	if !changeRe.MatchString(change) {
		return nil, refuseApply(ErrApplyChange, "")
	}
	repo, err := s.cm.git.git()
	if err != nil {
		return nil, err
	}
	if err := needCommit(ctx, repo, base); err != nil {
		return nil, err
	}
	fs, err := s.checkApply(ctx, by, repo, base, files)
	if err != nil {
		return nil, err
	}
	// The base's text of a file is needed only when the space has another now.
	// It is read here, outside the lock; a file that changes in the meantime
	// makes one more round.
	bases := map[string][]byte{}
	if err := s.loadBases(ctx, repo, fs, bases); err != nil {
		return nil, err
	}
	s.refreshApplied(fs, bases)
	for {
		var made *txn
		res, err := mutateIn(ctx, s, by, func(tx *txn) (*ApplyResult, error) {
			made = tx
			return s.applyLocked(tx, change, base, fs, bases)
		})
		var need *needBases
		if errors.As(err, &need) {
			if err := s.readBases(ctx, repo, need.ids, bases); err != nil {
				return nil, err
			}
			continue
		}
		if err != nil {
			return nil, err
		}
		if made.commit != "" && !res.Repeated { // a space that follows a remote
			res.Commit, res.Tip = made.commit, made.commit
		}
		return res, nil
	}
}

// refreshApplied has the index find the pages of a change that were moved by
// hand since it last looked: the walk that takes is not made under the lock.
// They are the pages the device edited, those it has elsewhere now, and those
// whose file is not what it was at the base (also when the device deleted it,
// which a move is one half of). A new page has nothing to be found.
func (s *Space) refreshApplied(files []*applyFile, bases map[string][]byte) {
	var ids []string
	for _, f := range files {
		if !f.page {
			continue
		}
		if !f.Delete {
			if _, known := s.idx.PathByID(f.ID); known || f.BaseBlob != "" {
				ids = append(ids, f.ID)
			}
		}
		if data, ok := bases[f.BaseBlob]; ok {
			ids = append(ids, page.Parse(data).Meta().ID())
		}
	}
	names := newDirNames(s.root, s.ops)
	looked := false
	for _, id := range uniq(ids) {
		if id == "" {
			continue
		}
		s.refresh(id)
		// A name changed by hand only in its case still opens under the old
		// one where the file system ignores case.
		if p, ok := s.idx.PathByID(id); ok && !looked {
			if is, err := names.spelled(p); err == nil && !is {
				looked = true
				s.resyncNow()
			}
		}
	}
}

// FindApplied is the commit that applied the change, "" when none did: also
// when the pages it wrote were changed, reverted or deleted since. since, when
// not "", is a commit the change came after (its base); only what follows it is
// looked at. In a space that follows a remote only commits that arrived there
// count.
func (s *Space) FindApplied(ctx context.Context, change, since string) (string, error) {
	if s.evicted || s.cm == nil {
		return "", errors.New("the space is evicted")
	}
	if !changeRe.MatchString(change) {
		return "", refuseApply(ErrApplyChange, "")
	}
	repo, err := s.cm.git.git()
	if err != nil {
		return "", err
	}
	if since != "" {
		if err := needCommit(ctx, repo, since); err != nil {
			return "", err
		}
	}
	tip := ""
	if r := s.rem.Load(); r != nil {
		tip, err = repo.FindRemoteTip(ctx, r.branch)
	} else {
		// A change a crash interrupted is committed by the next start, after
		// its quiet period: now, if it is asked for.
		if err := s.cm.Flush(); err != nil {
			return "", err
		}
		tip, err = repo.FindCommit(ctx, "HEAD")
	}
	if err != nil || tip == "" {
		return "", err
	}
	return findApplied(ctx, repo, change, since, tip)
}

// trailerFinder is what FindApplied needs of a repository beyond Store.
type trailerFinder interface {
	FindTrailer(ctx context.Context, key, value, since, tip string) (string, error)
}

func findApplied(ctx context.Context, repo gitstore.Repository, change, since, tip string) (string, error) {
	f, ok := repo.(trailerFinder)
	if !ok {
		return "", errors.New("the repository backend cannot look for a trailer")
	}
	return f.FindTrailer(ctx, OfflineTrailer, change, since, tip)
}

// checkApply checks everything about the request that does not depend on what
// the space has now.
func (s *Space) checkApply(ctx context.Context, by Author, repo gitstore.Repository, base string, files []ApplyFile) ([]*applyFile, error) {
	if len(files) > MaxApplyFiles {
		return nil, refuseApply(ErrApplyTooLarge, "")
	}
	out := make([]*applyFile, 0, len(files))
	seen := make(map[string]bool, len(files)) // paths
	ids := map[string]bool{}
	names := map[string]string{} // of the files put and their folders, by NameKey
	puts := map[string]bool{}
	text := 0
	for _, in := range files {
		f := &applyFile{ApplyFile: in, page: isPagePath(in.Path)}
		p := f.Path
		asset := strings.HasPrefix(p, AssetsDir+"/")
		if p == "" || seen[p] || (asset && !validAssetPath(p)) || (!asset && checkRel(p) != nil) {
			return nil, refuseApply(ErrApplyPath, p)
		}
		seen[p] = true
		if asset && s.Assets() != nil {
			return nil, refuseApply(ErrApplyAssets, p)
		}
		if f.Mode != "" && f.Mode != "100644" {
			return nil, refuseApply(ErrApplyMode, p)
		}
		if f.Delete {
			if f.BaseBlob == "" {
				return nil, refuseApply(ErrApplyBaseBlob, p)
			}
			out = append(out, f)
			continue
		}
		size := int64(len(f.Data))
		if f.page {
			if f.File != "" || !utf8.Valid(f.Data) || !page.ValidID(f.ID) || ids[f.ID] || page.Parse(f.Data).Meta().ID() != f.ID {
				return nil, refuseApply(ErrApplyPage, p)
			}
			ids[f.ID] = true
			if text += len(f.Data); text > MaxApplyText {
				return nil, refuseApply(ErrApplyTooLarge, "")
			}
		}
		if f.File != "" {
			id, n, err := blobOfFile(f.File)
			if err != nil {
				return nil, err
			}
			f.blob, size = id, n
		} else {
			f.blob = gitstore.BlobID(f.Data)
		}
		if err := by.checkFileSize(p, size, 0); err != nil {
			// A file already over the limit may get smaller.
			was, serr := repo.BlobSizes(ctx, uniq([]string{f.BaseBlob}))
			if f.BaseBlob == "" || serr != nil || by.checkFileSize(p, size, was[f.BaseBlob]) != nil {
				return nil, err
			}
		}
		puts[p] = true
		for q := p; q != "."; q = path.Dir(q) {
			if had, ok := names[page.NameKey(q)]; ok && had != q {
				return nil, refuseApply(ErrApplyClash, p)
			}
			names[page.NameKey(q)] = q
		}
		out = append(out, f)
	}
	for p := range puts {
		for q := path.Dir(p); q != "."; q = path.Dir(q) {
			if puts[q] {
				return nil, refuseApply(ErrApplyPath, p) // a file and a folder of one name
			}
		}
	}
	return out, checkBaseBlobs(ctx, repo, base, out)
}

// blobOfFile is the blob id and the size of a file, read once in a fixed
// amount of memory.
func blobOfFile(name string) (string, int64, error) {
	f, err := osfile.Open(name)
	if err != nil {
		return "", 0, err
	}
	defer f.Close()
	fi, err := f.Stat()
	if err != nil {
		return "", 0, err
	}
	if !fi.Mode().IsRegular() {
		return "", 0, fmt.Errorf("%s is not a file", name)
	}
	id, err := gitstore.BlobIDFrom(f, fi.Size())
	return id, fi.Size(), err
}

// checkBaseBlobs checks what the files are said to have been against the tree
// of the base: a few by name, many with one listing of the tree.
func checkBaseBlobs(ctx context.Context, repo gitstore.Repository, base string, files []*applyFile) error {
	const few = 16
	at := map[string]string{}
	if len(files) > few {
		es, err := repo.ListTreeUnder(ctx, base, ".")
		if err != nil {
			return err
		}
		for _, e := range es {
			at[e.Path] = e.ID
		}
	} else {
		for _, f := range files {
			id, err := repo.BlobIDAt(ctx, base, f.Path)
			if err != nil && !errors.Is(err, gitstore.ErrNoSuchFile) {
				return err
			}
			at[f.Path] = id
		}
	}
	for _, f := range files {
		if at[f.Path] != f.BaseBlob {
			return refuseApply(ErrApplyBaseBlob, f.Path)
		}
	}
	return nil
}

// needBases is an apply that found, under the lock, that it needs the text the
// base had of files that changed.
type needBases struct{ ids []string }

func (e *needBases) Error() string { return "the text of the base has to be read first" }

// loadBases reads the text the base had of the pages that are not that now.
func (s *Space) loadBases(ctx context.Context, repo gitstore.Repository, files []*applyFile, into map[string][]byte) error {
	var ids []string
	for _, f := range files {
		if f.page && f.BaseBlob != "" && f.blob != f.BaseBlob {
			if data, _, err := s.readFile(f.Path); err != nil || gitstore.BlobID(data) != f.BaseBlob {
				ids = append(ids, f.BaseBlob)
			}
		}
	}
	return s.readBases(ctx, repo, ids, into)
}

func (s *Space) readBases(ctx context.Context, repo gitstore.Repository, ids []string, into map[string][]byte) error {
	if len(ids) == 0 {
		return nil
	}
	ids = uniq(ids)
	if r := s.rem.Load(); r != nil && r.partial.Load() {
		if ps, ok := gitstore.Partial(repo); ok {
			if err := ps.EnsureBlobs(ctx, ids, s.blobFetcher(&r.pstate)); err != nil {
				return err
			}
		}
	}
	got, err := repo.ReadBlobsByID(ctx, ids)
	if err != nil {
		return err
	}
	for id, data := range got {
		into[id] = data
	}
	return nil
}

// applyLocked is one attempt of an apply, under the space lock.
func (s *Space) applyLocked(tx *txn, change, base string, files []*applyFile, bases map[string][]byte) (*ApplyResult, error) {
	ctx := s.ctx
	repo, err := s.cm.git.git()
	if err != nil {
		return nil, err
	}
	if !tx.remote {
		// What was pending is committed by itself: the commit of the apply
		// holds nothing else, and is made on top of it.
		if err := s.cm.FlushChange(); err != nil {
			return nil, fmt.Errorf("could not commit what was waiting before the change: %w", err)
		}
	}
	head := repo.Head(ctx)
	if head != base {
		if ok, err := repo.IsAncestor(ctx, base, head); err != nil {
			return nil, err
		} else if !ok {
			return nil, ErrBaseUnknown
		}
		done, err := findApplied(ctx, repo, change, base, head)
		if err != nil {
			return nil, err
		}
		if done != "" {
			if s.pushWaits(ctx, tx, repo, head) {
				return nil, errPushPending
			}
			res := &ApplyResult{Tip: head, Commit: done, Repeated: true}
			if o, ok := s.lateOutcome(change); ok {
				res.Conflicts, res.FileConflicts = o.Conflicts, o.FileConflicts
			}
			return res, nil
		}
	}
	pl := s.newApplyPlan(files, bases)
	pl.atBase, pl.change = head == base, change
	if err := pl.make(); err != nil {
		return nil, err
	}
	res := &ApplyResult{Tip: head, Written: len(pl.writes) + len(pl.removes), Conflicts: pl.conflicts, FileConflicts: pl.fileConflicts}
	if res.Written == 0 {
		if s.pushWaits(ctx, tx, repo, head) {
			return nil, errPushPending
		}
		return res, nil
	}
	commit, err := s.writeApply(ctx, tx, repo, pl, applyMessage(pl, change))
	if err != nil {
		return nil, err
	}
	if commit != "" {
		res.Commit, res.Tip = commit, commit
	}
	return res, nil
}

// pushWaits reports whether head has commits that wait for their push, which
// can still fail and be undone: an apply that finds its change there, and makes
// no commit of its own, answers only once that is known.
func (s *Space) pushWaits(ctx context.Context, tx *txn, repo gitstore.Repository, head string) bool {
	r := s.rem.Load()
	return tx.remote && (len(r.pending) > 0 || r.busy) && repo.RemoteTip(ctx, r.branch) != head
}

// applyMessage is the message of the commit of an apply; change "" names none.
func applyMessage(pl *applyPlan, change string) string {
	var cs []gitstore.Change
	moves := map[string]string{}
	for _, w := range pl.writes {
		st := byte('M')
		if w.old == "" {
			st = 'A'
		}
		cs = append(cs, gitstore.Change{Status: st, Old: w.rel, New: w.rel})
	}
	for _, r := range pl.removes {
		cs = append(cs, gitstore.Change{Status: 'D', Old: r.rel, New: r.rel})
	}
	for _, p := range pl.goneInGit {
		cs = append(cs, gitstore.Change{Status: 'D', Old: p, New: p})
	}
	for _, m := range pl.moved {
		moves[m.to] = m.from
	}
	list := commitMessage(asMoved(cs, moves))
	msg := "Offline changes: " + strings.ToLower(list[:1]) + list[1:] + "\n\nChanged-via: " + ViaOffline
	if change != "" {
		msg += "\n" + OfflineTrailer + ": " + change
	}
	return msg
}

// fileNow is what the space has at a path: blob "" for nothing.
type fileNow struct {
	blob string
	data []byte // of a page
}

// applyWrite is a file the apply writes or removes.
type applyWrite struct {
	rel, old, blob string
	data           []byte
	from           *applyFile // whose content it is, when data is nil
}

func (w *applyWrite) content() ([]byte, error) {
	if w.from != nil {
		return w.from.content()
	}
	return w.data, nil
}

// applyPlan is what an apply comes to, worked out before anything is written.
type applyPlan struct {
	s      *Space
	files  []*applyFile
	bases  map[string][]byte
	atBase bool   // the space is at the base: a clash of names is the device's
	change string // the id of the change, "" for the finish of a late one
	// late: the change was accepted already, so a file whose place is blocked
	// is not refused but gets another.
	late bool

	names     *dirNames
	now       map[string]*fileNow
	taken     map[string]map[string]bool // names used in a folder, by NameKey
	placed    map[string]bool            // paths given to new files, by foldKey
	leaving   map[string]bool            // paths whose file goes
	leavingIn map[string][]string        // the same as it was before anything got a place, by folder

	writes, removes []applyWrite
	goneInGit       []string // paths the commit takes out, with nothing on disk to remove
	unplaced        bool     // the change is committed, and its files are not in their places
	moved           []movedPage
	steps           []rebaseStep
	conflicts       []merge.Conflict
	fileConflicts   []FileConflict
}

func (s *Space) newApplyPlan(files []*applyFile, bases map[string][]byte) *applyPlan {
	return &applyPlan{s: s, files: files, bases: bases, names: newDirNames(s.root, s.ops),
		now: map[string]*fileNow{}, taken: map[string]map[string]bool{}, placed: map[string]bool{}, leavingIn: map[string][]string{}}
}

func (pl *applyPlan) make() error {
	for _, f := range pl.files {
		if _, err := pl.look(f.Path); err != nil {
			return err
		}
	}
	pl.leaving = map[string]bool{}
	pages, involved, err := pl.mergePages()
	if err != nil {
		return err
	}
	others := pl.mergeOthers()
	final := map[string]bool{}
	for _, p := range pages {
		final[p.Path] = true
	}
	for p := range involved {
		if !final[p] {
			pl.leaving[p] = true
		}
	}
	for _, w := range others {
		if w.blob == "" {
			pl.leaving[w.rel] = true
		}
	}
	for p := range pl.leaving {
		dir := folderOf(p)
		pl.leavingIn[dir] = append(pl.leavingIn[dir], path.Base(p))
	}
	if err := pl.placePages(pages, involved); err != nil {
		return err
	}
	if err := pl.placeOthers(others); err != nil {
		return err
	}
	for p := range pl.leaving {
		pl.removes = append(pl.removes, applyWrite{rel: p, old: pl.now[p].blob})
	}
	sort.Slice(pl.removes, func(i, j int) bool { return pl.removes[i].rel < pl.removes[j].rel })
	if err := pl.relink(involved); err != nil {
		return err
	}
	sort.Slice(pl.writes, func(i, j int) bool { return pl.writes[i].rel < pl.writes[j].rel })
	return nil
}

// look is what the space has at p, read once. A link, a folder, or a file where
// p needs a folder is refused. A file whose name, or whose folder's, is spelled
// otherwise is not at p, also when the file system opens it there: the space
// changed the case of the name, which is a move like any other, or the two
// spellings are two paths of the change. For a late change, nothing is at a
// path that is blocked: what goes there gets another (place).
func (pl *applyPlan) look(p string) (*fileNow, error) {
	if n := pl.now[p]; n != nil {
		return n, nil
	}
	s := pl.s
	n := &fileNow{}
	blocked := func() (*fileNow, error) {
		if pl.late {
			pl.now[p] = n
			return n, nil
		}
		return nil, refuseApply(ErrApplyBlocked, p)
	}
	if strings.HasPrefix(p, AssetsDir+"/") && !s.assetsDirIsOurs() {
		return blocked()
	}
	abs := s.root
	segs := strings.Split(p, "/")
	for i, seg := range segs {
		abs = filepath.Join(abs, seg)
		fi, err := os.Lstat(abs)
		if errors.Is(err, fs.ErrNotExist) {
			pl.now[p] = n
			return n, nil
		}
		if err != nil {
			return nil, err
		}
		last := i == len(segs)-1
		if !last && !fi.IsDir() || last && !fi.Mode().IsRegular() {
			return blocked()
		}
	}
	if is, err := pl.names.spelled(p); err != nil {
		return nil, err
	} else if !is {
		pl.now[p] = n
		return n, nil
	}
	if isPagePath(p) {
		data, err := osfile.ReadFile(abs)
		if err != nil {
			return nil, err
		}
		n.data, n.blob = data, gitstore.BlobID(data)
	} else {
		id, _, err := blobOfFile(abs)
		if err != nil {
			return nil, err
		}
		n.blob = id
	}
	pl.now[p] = n
	return n, nil
}

// mergePages merges the pages of the change with what the space has. involved
// are the paths of the space's pages that took part.
func (pl *applyPlan) mergePages() (pages []merge.Page, involved map[string]bool, err error) {
	s := pl.s
	involved = map[string]bool{}
	var bp, op, tp []merge.Page
	var need []string
	var ids []string
	was := map[string]page.Meta{} // the header of each page at the base, by id
	any := false
	for _, f := range pl.files {
		if !f.page {
			continue
		}
		any = true
		n := pl.now[f.Path]
		if n.blob != "" {
			involved[f.Path] = true
		}
		if f.BaseBlob != "" {
			data := pl.bases[f.BaseBlob]
			switch {
			case n.blob == f.BaseBlob:
				data = n.data
			case f.blob == f.BaseBlob:
				data = f.Data
			case data == nil:
				need = append(need, f.BaseBlob)
				continue
			}
			bp = append(bp, merge.Page{Path: f.Path, Data: data})
			m := page.Parse(data).Meta()
			was[m.ID()] = m
			ids = append(ids, m.ID())
		}
	}
	if len(need) > 0 {
		return nil, nil, &needBases{need}
	}
	if !any {
		return nil, involved, nil
	}
	for _, f := range pl.files {
		if !f.page || f.Delete {
			continue
		}
		// With the base's fields the device changed nothing about them, so the
		// merge keeps the space's.
		data, err := withPublishOf(f.Data, was[f.ID])
		if err != nil {
			return nil, nil, refuseApply(ErrApplyPage, f.Path)
		}
		p := merge.Page{Path: f.Path, Data: data}
		tp = append(tp, p)
		ids = append(ids, f.ID)
		if pl.now[f.Path].blob != f.BaseBlob {
			// A copy of this very version that an earlier apply kept.
			ids = append(ids, merge.CopyID(p))
		}
	}
	// A page is the same page wherever the space has moved it.
	for _, id := range uniq(ids) {
		if id == "" {
			continue
		}
		p, ok := s.idx.PathByID(id)
		if !ok || involved[p] || !isPagePath(p) {
			continue
		}
		n, err := pl.look(p)
		if err != nil {
			return nil, nil, err
		}
		if n.blob != "" && page.Parse(n.data).Meta().ID() == id {
			involved[p] = true
		}
	}
	ours := map[string]bool{}
	for p := range involved {
		op = append(op, merge.Page{Path: p, Data: pl.now[p].data})
		ours[page.Parse(pl.now[p].data).Meta().ID()] = true
	}
	res := merge.MergeWith(bp, op, tp, merge.Options{OursFirst: true, Used: s.idx.HasID})
	pl.conflicts = res.Conflicts
	for i := range res.Pages {
		if p := &res.Pages[i]; p.ID != "" && !ours[p.ID] {
			if p.Data, err = withPublishOf(p.Data, nil); err != nil {
				return nil, nil, refuseApply(ErrApplyPage, p.Path)
			}
		}
	}
	return res.Pages, involved, nil
}

// withPublishOf is the page data with the fields that make it public
// (isPublishKey) as they are in the header of: those it lacks are taken out.
func withPublishOf(data []byte, of page.Meta) ([]byte, error) {
	doc := page.Parse(data)
	var meta page.Meta
	for _, f := range doc.Meta() {
		if isPublishKey(f.Key) {
			v, ok := of.Get(f.Key)
			if !ok {
				continue
			}
			f.Value = v
		}
		meta = append(meta, f)
	}
	for _, f := range of {
		if isPublishKey(f.Key) && meta.Index(f.Key) < 0 {
			meta = append(meta, f)
		}
	}
	if page.MetaEqual(doc.Meta(), meta) {
		return data, nil
	}
	if err := doc.SetMeta(meta); err != nil {
		return nil, err
	}
	out := doc.Bytes()
	if strings.Contains(string(data), "\r\n") {
		out = []byte(strings.ReplaceAll(strings.ReplaceAll(string(out), "\r\n", "\n"), "\n", "\r\n"))
	}
	return out, nil
}

// placePages gives each page of the merge a path that is free, and notes what
// is to be written and which pages moved.
func (pl *applyPlan) placePages(pages []merge.Page, involved map[string]bool) error {
	asked := map[string]bool{}
	for _, f := range pl.files {
		asked[f.Path] = !f.Delete && f.BaseBlob == ""
	}
	was := map[string]string{} // the path the space has a page at
	for p := range involved {
		if id := page.Parse(pl.now[p].data).Meta().ID(); id != "" && (was[id] == "" || p < was[id]) {
			was[id] = p
		}
	}
	for _, p := range pages {
		if !involved[p.Path] {
			at, err := pl.place(p.Path, asked[p.Path])
			if err != nil {
				return err
			}
			if at != p.Path {
				pl.renamed(p.ID, p.Path, at)
				p.Path = at
			}
			delete(pl.leaving, p.Path) // a name another file left
		}
		n := pl.now[p.Path]
		if n == nil {
			n = &fileNow{}
		}
		if blob := gitstore.BlobID(p.Data); blob != n.blob {
			pl.writes = append(pl.writes, applyWrite{rel: p.Path, old: n.blob, blob: blob, data: p.Data})
		}
		if from := was[p.ID]; from != "" && from != p.Path && pl.leaving[from] {
			pl.moved = append(pl.moved, movedPage{p.ID, from, p.Path})
		}
	}
	sort.Slice(pl.moved, func(i, j int) bool { return pl.moved[i].from < pl.moved[j].from })
	return nil
}

// renamed notes that the page the merge put at from is at to.
func (pl *applyPlan) renamed(id, from, to string) {
	copied, named := false, false
	for i := range pl.conflicts {
		c := &pl.conflicts[i]
		if c.CopyID == id && c.CopyPath == from {
			c.CopyPath, copied = to, true
		}
		if c.ID != id || c.Path != from {
			continue
		}
		c.Path = to
		if c.Kind == merge.KindName {
			c.Theirs, named = to, true
		}
	}
	if !copied && !named {
		pl.conflicts = append(pl.conflicts, merge.Conflict{Kind: merge.KindName, ID: id, Path: to, Ours: from, Theirs: to})
	}
}

// place finds the path a new file wanted at p gets (placeIn). In a late change,
// whose folder something else is in the way of, that is one in the folder above.
func (pl *applyPlan) place(p string, asked bool) (string, error) {
	for {
		at, err := pl.placeIn(p, asked)
		dir := folderOf(p)
		var no *ApplyError
		if err == nil || !pl.late || dir == "" || !errors.As(err, &no) {
			return at, err
		}
		p = path.Join(folderOf(dir), path.Base(p))
	}
}

// placeIn finds a path in the folder of p: folders as the space spells
// them, and a name nothing there has, in any case, nor any the file system
// takes for the same. asked says the request made
// a new file at this path: a clash is then the device's own when the space has
// not changed since, and is refused.
func (pl *applyPlan) placeIn(p string, asked bool) (string, error) {
	dir, file := path.Split(p)
	dir = strings.TrimSuffix(dir, "/")
	canon := dir
	if !strings.HasPrefix(p, AssetsDir+"/") {
		var err error
		var existed bool
		if canon, existed, err = pl.names.resolve(dir); err == nil && !existed && ValidNewFolder(canon) != nil {
			return "", refuseApply(ErrApplyPath, p) // a folder named like a page
		}
		if err != nil {
			var inv *InvalidError
			if errors.Is(err, ErrExists) || errors.As(err, &inv) {
				return "", refuseApply(ErrApplyBlocked, p)
			}
			return "", err
		}
	} else if pl.late {
		if b, err := wayBlocked(pl.s.root, p); err != nil {
			return "", err
		} else if b != "" || !pl.s.assetsDirIsOurs() {
			return "", refuseApply(ErrApplyBlocked, p)
		}
	}
	taken, err := pl.takenIn(canon)
	if err != nil {
		return "", err
	}
	key := page.NameKey(file)
	if asked && pl.atBase && taken[key] && page.NameKey(canon) == page.NameKey(dir) {
		return "", refuseApply(ErrApplyClash, p)
	}
	ext := path.Ext(file)
	stem := strings.TrimSuffix(file, ext)
	for n := 2; ; n++ {
		free := !taken[key] && !pl.placed[foldKey(path.Join(canon, file))]
		if free {
			if free, err = pl.free(canon, file); err != nil {
				return "", err
			}
		}
		if free {
			break
		}
		if n > maxNameTries {
			return "", noFreeName(stem)
		}
		file = page.NumberedStem(stem, n) + ext
		key = page.NameKey(file)
	}
	taken[key] = true
	at := path.Join(canon, file)
	pl.placed[foldKey(at)] = true
	return at, nil
}

// free asks the file system whether a name is free, which NameKey says it is:
// some take more names for one than NameKey does (ß and ss, the Greek sigmas,
// a letter and its ligature), and the file there would be replaced. One that
// goes with the change is not in the way.
func (pl *applyPlan) free(dir, file string) (bool, error) {
	abs := filepath.Join(pl.s.root, filepath.FromSlash(dir))
	fi, err := pl.names.ops.Lstat(filepath.Join(abs, file))
	if errors.Is(err, fs.ErrNotExist) {
		return true, nil
	}
	if err != nil {
		return false, err
	}
	l, err := pl.names.list(abs)
	if err != nil {
		return false, err
	}
	if l.find(file) != nil {
		return slices.Contains(pl.leavingIn[dir], file), nil
	}
	for _, name := range pl.leavingIn[dir] {
		if li, err := pl.names.ops.Lstat(filepath.Join(abs, name)); err == nil && pl.names.ops.SameFile(fi, li) {
			return true, nil
		}
	}
	return false, nil
}

// foldKey is a path as the file system that takes the most names for one
// compares it: the full case folding of Unicode, without the characters that
// are not shown. It compares the new files of one change, none of which the
// file system can be asked about; a pair that it would have kept apart after
// all gets a numbered name for nothing.
func foldKey(p string) string {
	return norm.NFD.String(strings.Map(func(r rune) rune {
		if unicode.In(r, unicode.Cf, unicode.Other_Default_Ignorable_Code_Point, unicode.Variation_Selector) {
			return -1
		}
		return r
	}, cases.Fold().String(norm.NFD.String(p))))
}

// takenIn is the names used in a folder, without those of the files that go.
func (pl *applyPlan) takenIn(dir string) (map[string]bool, error) {
	if t := pl.taken[dir]; t != nil {
		return t, nil
	}
	l, err := pl.names.list(filepath.Join(pl.s.root, filepath.FromSlash(dir)))
	if err != nil {
		return nil, err
	}
	t := make(map[string]bool, len(l.entries))
	for k := range l.byKey() {
		t[k] = true
	}
	for _, name := range pl.leavingIn[dir] {
		delete(t, page.NameKey(name))
	}
	pl.taken[dir] = t
	return t, nil
}

// mergeOthers merges the files that are not pages, whole: one side's change is
// taken, a change beats a deletion, and where both changed it the space's stays
// and the device's becomes a copy (rel "" with the path in old: see
// placeOthers).
func (pl *applyPlan) mergeOthers() []applyWrite {
	var out []applyWrite
	for _, f := range pl.files {
		if f.page {
			continue
		}
		b, o, t := f.BaseBlob, pl.now[f.Path].blob, f.blob
		switch {
		case o == t || b == t:
			// the same, or only the space changed it
		case o == b, o == "":
			w := applyWrite{rel: f.Path, old: o, blob: t}
			if t != "" {
				w.from = f
			}
			out = append(out, w)
		case t == "":
			// the device deleted what the space changed: it stays
		default:
			out = append(out, applyWrite{rel: conflictFilePath(f.Path, t), blob: t, from: f})
			pl.fileConflicts = append(pl.fileConflicts, FileConflict{Path: f.Path, CopyPath: conflictFilePath(f.Path, t)})
		}
	}
	return out
}

// placeOthers notes the writes of mergeOthers, a new file at a free name.
func (pl *applyPlan) placeOthers(ws []applyWrite) error {
	for _, w := range ws {
		if w.blob == "" {
			continue // a removal (leaving)
		}
		if w.old == "" {
			if w.rel != w.from.Path {
				// A conflict copy: made by an earlier apply already?
				if n, err := pl.look(w.rel); err == nil && n.blob == w.blob {
					continue
				}
			}
			at, err := pl.place(w.rel, w.rel == w.from.Path && w.from.BaseBlob == "")
			if err != nil {
				return err
			}
			if at != w.rel {
				found := false
				for i := range pl.fileConflicts {
					if c := &pl.fileConflicts[i]; c.CopyPath == w.rel {
						c.CopyPath, found = at, true
					}
				}
				if !found {
					pl.fileConflicts = append(pl.fileConflicts, FileConflict{Path: w.rel, CopyPath: at})
				}
				w.rel = at
			}
			if n := pl.now[w.rel]; n != nil {
				w.old = n.blob
			}
			delete(pl.leaving, w.rel)
		}
		pl.writes = append(pl.writes, w)
	}
	return nil
}

// relink plans the links of the pages the change did not send that lead to a
// page it moved: the device has done its own.
func (pl *applyPlan) relink(involved map[string]bool) error {
	if len(pl.moved) == 0 {
		return nil
	}
	edits, err := pl.s.planLinks(pl.moved, pageMoves(pl.moved))
	if err != nil {
		return err
	}
	mine := map[string]bool{}
	for _, w := range pl.writes {
		mine[w.rel] = true
	}
	for _, e := range edits {
		if involved[e.rel] || mine[e.rel] {
			continue
		}
		pl.writes = append(pl.writes, applyWrite{rel: e.rel, old: e.old, blob: gitstore.BlobID(e.data), data: e.data})
		if e.step != nil {
			pl.steps = append(pl.steps, *e.step)
		}
	}
	return nil
}

// staged is a file put beside its place under a hidden name.
type staged struct{ tmp, target string }

// stageApply puts the new files beside their places, synced, a few at a time:
// the syncs of files written together cost little more than one.
func stageApply(ws []applyWrite, targets []string) ([]staged, error) {
	out := make([]staged, len(ws))
	errs := make([]error, len(ws))
	var next atomic.Int64
	var wg sync.WaitGroup
	for range min(8, len(ws)) {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for i := int(next.Add(1)) - 1; i < len(ws); i = int(next.Add(1)) - 1 {
				data, err := ws[i].content()
				if err == nil && gitstore.BlobID(data) != ws[i].blob {
					err = fmt.Errorf("the content of %s changed while it was applied", ws[i].rel)
				}
				mode := os.FileMode(0o644)
				if fi, serr := os.Lstat(targets[i]); serr == nil && ws[i].old != "" {
					mode = fi.Mode().Perm()
				}
				if err == nil {
					out[i].target = targets[i]
					out[i].tmp, err = newTempIn(filepath.Dir(targets[i]), data, mode)
				}
				if err != nil {
					errs[i] = err
					next.Store(int64(len(ws))) // no use in the rest
				}
			}
		}()
	}
	wg.Wait()
	if err := errors.Join(errs...); err != nil {
		for _, f := range out {
			if f.tmp != "" {
				os.Remove(f.tmp)
			}
		}
		return nil, err
	}
	return out, nil
}

// writeApply makes the plan. It returns the commit made ("" in a space that
// follows a remote, whose change the caller commits).
func (s *Space) writeApply(ctx context.Context, tx *txn, repo gitstore.Repository, pl *applyPlan, message string) (commit string, err error) {
	var ready []staged
	done := false
	defer func() {
		if p := recover(); p != nil {
			// A test's crash stands for the process gone: nothing is tidied.
			defer panic(p)
			if _, crash := p.(stopHere); crash {
				return
			}
		}
		for _, f := range ready {
			os.Remove(f.tmp) // gone already when it took its place
		}
		if !done && !tx.remote {
			s.dropCreated(tx)
		}
	}()
	targets := make([]string, len(pl.writes))
	folders := map[string]string{} // their paths on disk; the plan has them as they are spelled there
	for i := range pl.writes {
		rel := pl.writes[i].rel
		dir := folderOf(rel)
		abs, ok := folders[dir]
		if !ok {
			if strings.HasPrefix(rel, AssetsDir+"/") {
				abs, err = s.assetDir(tx, dir)
			} else {
				abs, err = s.makeFolder(tx, dir)
			}
			if err != nil {
				return "", err
			}
			folders[dir] = abs
		}
		targets[i] = filepath.Join(abs, path.Base(rel))
	}
	if ready, err = stageApply(pl.writes, targets); err != nil {
		return "", err
	}
	// Their contents go to the object store in one process, not one for each.
	stored := false
	if h, ok := repo.(interface {
		HashFiles(ctx context.Context, files []string) ([]string, error)
	}); ok && !tx.remote && len(ready) > 0 {
		tmps := make([]string, len(ready))
		for i, f := range ready {
			tmps[i] = f.tmp
		}
		ids, err := h.HashFiles(ctx, tmps)
		if err != nil {
			return "", err
		}
		for i, id := range ids {
			if id != pl.writes[i].blob {
				return "", fmt.Errorf("the content of %s changed while it was applied", pl.writes[i].rel)
			}
		}
		stored = true
	}

	// One transaction, with the message of its commit: the next start makes
	// all of it, and says so, or gives it up. Removals first: a page may take
	// a name another leaves.
	paths := make([]string, 0, len(pl.writes)+len(pl.removes))
	known := make(map[string]gitstore.Blob, cap(paths))
	jw := &writeTx{t: tx}
	var build *txBuild
	if s.cm.j != nil {
		build = s.cm.j.newTx()
	}
	add := func(w *applyWrite) error {
		paths = append(paths, w.rel)
		known[w.rel] = gitstore.Blob{ID: w.blob, Data: w.content, Stored: stored && w.blob != ""}
		if build == nil {
			return nil
		}
		f := txFile{path: w.rel, old: w.old, rev: w.blob}
		if w.blob != "" {
			var err error
			if f.data, err = w.content(); err != nil {
				return err
			}
		}
		return build.add(f)
	}
	for _, ws := range [...][]applyWrite{pl.removes, pl.writes} {
		for i := range ws {
			if err := add(&ws[i]); err != nil {
				if build != nil {
					build.discard()
				}
				return "", err
			}
		}
	}
	if build != nil {
		if jw.id, err = s.cm.PrepareBuild(tx.by, build, jrec{Op: "m", Text: message}); err != nil {
			return "", err
		}
		tx.txs = append(tx.txs, jw.id)
		tx.writes = append(tx.writes, jw) // given up if the change ends before it is made
	}
	if err := s.stepped("apply journaled"); err != nil {
		return "", err
	}

	for _, p := range pl.goneInGit {
		paths = append(paths, p)
		known[p] = gitstore.Blob{}
	}
	made := false
	if tx.remote {
		tx.touch(paths...)
		tx.message = messageOf(message)
	} else {
		if made, commit, err = s.cm.commitNow(tx.by, paths, known, messageOf(message)); err != nil {
			return "", err
		}
		// From here on the change is made, whatever happens to the files: its
		// transaction is not given up any more.
		done, jw.done = true, true
		s.stepped("apply committed")
	}

	werr := s.placeApplied(pl, ready)
	if werr != nil {
		if tx.remote {
			return "", werr // undone by the caller
		}
		s.log.Error("a change was committed, but its files could not be written; taking them from the commit", "error", werr)
		werr = repo.Discard(context.WithoutCancel(ctx), repo.Head(ctx), paths)
	}
	jw.done = true
	if werr != nil {
		s.log.Error("the files of a committed change could not be written; the next change, or the next start, writes them", "error", werr)
		s.cm.forget(jw.id)
		pl.unplaced = true
		if pl.change == "" {
			s.cm.Abort(jw.id) // the late change is made again, whole
		} else if build != nil {
			l := lateApply{tx: jw.id, frames: len(build.files()) + 1, by: tx.by, change: pl.change, commit: repo.Head(ctx)}
			for _, r := range build.files() {
				l.files = append(l.files, jrec{Op: "p", Path: r.Path, Old: r.Old, Rev: r.Rev})
			}
			s.cm.j.hold(l.tx, l.frames)
			s.late = append(s.late, l)
		}
	} else if tx.remote {
		s.cm.Applied(jw.id)
	}
	if err := s.stepped("apply written"); err != nil && tx.remote {
		return "", err
	}
	if err := s.indexApplied(pl, paths); err != nil {
		if tx.remote {
			return "", err
		}
		s.log.Error("could not update the index after a change was applied", "error", err)
	}
	s.rb.add(pl.steps...)
	if !tx.remote {
		s.cm.committed(jw.id, tx.by, paths, made, werr == nil)
	}
	return commit, nil
}

// placeApplied removes the files that go and puts the staged ones in their
// places.
func (s *Space) placeApplied(pl *applyPlan, ready []staged) error {
	for _, r := range pl.removes {
		if err := removeIn(s.root, r.rel); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
	}
	for _, f := range ready {
		if err := osfile.Rename(f.tmp, f.target); err != nil {
			return err
		}
	}
	// A folder whose last file went goes with it, as Git has it.
	for _, r := range pl.removes {
		for d := path.Dir(r.rel); d != "." && d != AssetsDir; d = path.Dir(d) {
			if os.Remove(filepath.Join(s.root, filepath.FromSlash(d))) != nil {
				break // something is in it
			}
		}
	}
	return nil
}

// indexApplied brings the index up to date with the files of the plan.
func (s *Space) indexApplied(pl *applyPlan, paths []string) error {
	var gone, pages, dirs []string
	for _, r := range pl.removes {
		if isPagePath(r.rel) {
			gone = append(gone, r.rel)
		}
		for d := path.Dir(r.rel); d != "."; d = path.Dir(d) {
			dirs = append(dirs, d)
		}
	}
	for _, w := range pl.writes {
		if isPagePath(w.rel) {
			pages = append(pages, w.rel)
		} else if err := s.idx.AssetAppeared(w.rel); err != nil {
			s.log.Warn("could not update the missing attachments", "error", err)
		}
		if w.old == "" {
			dirs = append(dirs, path.Dir(w.rel))
		}
	}
	if _, err := s.idx.Move(s.src, gone, nil, pages, visibleDirs(uniq(dirs))); err != nil {
		return err
	}
	if len(gone) > 0 {
		// A page that was a duplicate of one that went may be a page now.
		if err := s.idx.RetryDuplicates(s.src); err != nil {
			s.log.Warn("could not re-check duplicate ids", "error", err)
		}
	}
	return nil
}

// commitNow commits exactly these paths with the content known gives them, at
// once, whatever the work tree has: for a change whose files are written after
// its commit. What was pending has been committed (FlushChange). When it fails,
// HEAD and the index are as they were.
func (c *committer) commitNow(by Author, paths []string, known map[string]gitstore.Blob, message func([]gitstore.Change) string) (made bool, commit string, err error) {
	c.runMu.Lock()
	defer c.runMu.Unlock()
	ctx := context.Background()
	repo, err := c.git.git()
	if err != nil {
		return false, "", err
	}
	before := repo.Head(ctx)
	author, committer := c.git.identities(by)
	made, err = repo.CommitPathsAs(ctx, paths, known, message, author, committer)
	head := repo.Head(ctx)
	if head != "" && head != before {
		if err != nil {
			c.log.Warn("a commit was made, with an error after it", "error", err)
		}
		return true, head, nil
	}
	if err == nil {
		return false, "", nil // Git had all of it already
	}
	// What was staged for it would be taken for somebody's.
	if before != "" {
		var busy *gitstore.BusyError
		if !errors.As(err, &busy) {
			if rerr := repo.Discard(ctx, before, nil); rerr != nil {
				c.log.Error("could not put the index back after a commit failed", "error", rerr)
			}
		}
	}
	return false, "", err
}

// committed is the end of a change commitNow committed: its journal goes,
// when its files are written, and what a commit tells is told.
func (c *committer) committed(tx uint64, by Author, paths []string, made, written bool) {
	c.mu.Lock()
	delete(c.txs, tx)
	if c.j != nil && written {
		var err error
		if len(c.paths) == 0 && len(c.heldPaths) == 0 {
			err = c.j.trim(c.j.lastSeq(), nil)
		} else {
			err = c.j.appendNoSync([]jrec{{Op: "a", Tx: tx}})
		}
		if err != nil {
			c.log.Warn("could not journal that a change was written", "error", err)
		}
	}
	tell, edited := c.onCommit, c.onEdited
	c.mu.Unlock()
	if tell != nil {
		tell(paths)
	}
	if !made {
		return
	}
	c.count.save(c.sinceMaintain.Add(1), false)
	if edited != nil {
		id, _ := c.git.identities(by)
		edited(id.Name, time.Now(), paths)
	}
	if c.sinceMaintain.Load() >= c.every() {
		c.wakeUp()
	}
}
