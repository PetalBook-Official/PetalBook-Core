package space

// Apply: the changes a device made to its copy of the space while it was away,
// taken in as one change.
//
// Each file of the change says where it comes from (ApplyBase): the commit the
// device had it from, the path it had there and its content, or nothing for a
// file that is new. The files of one change may come from different commits: a
// copy that is taken in page by page has pages of several. Where the space has
// not changed a file since, the device's version is taken as it is. Where it
// has, the two are merged (engine/merge) with the space's side as ours: what
// cannot be combined stays as the space has it, and the device's version is
// kept next to it as a conflict copy. Nothing either side wrote is dropped.
//
// A page is known by its id, never by its path. The path it is sent with is a
// wish: when something else has the name, or another page of the change asked
// for it, the page gets the next free one, and nothing that is there is touched.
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
// Every change is a commit that names it (OfflineTrailer), an empty one when
// there was nothing to write. So a change that is sent again, because its
// answer was lost, is found and not made a second time, also when what it wrote
// was taken back since; and the answer is the same, because it is read from
// that commit (apply_answer.go).

import (
	"context"
	"encoding/json"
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

// digestTrailer is the key of the one that says what the change was
// (digestOf), so that its id cannot stand for another.
const digestTrailer = "Offline-digest"

// pagesTrailer is the key of the one that says where pages of the change are, as
// JSON: paths by id, "" for one that is gone. It is there for ids that several
// files have, which the commit alone does not tell apart, and for pages that are not
// where the device wanted them.
const pagesTrailer = "Offline-pages"

// The bounds of one apply. A device splits a larger change.
const (
	MaxApplyFiles = 10_000
	MaxApplyText  = 64 << 20 // bytes of page text
)

// Why an apply is refused, for errors.Is. Each comes in an *ApplyError that
// says for which file. Nothing was changed. The others an apply can answer are a
// *BasesError and those of every change: *FileTooLargeError,
// *UnavailableError, *NotCachedError (the text of the base has to be fetched and
// could not be), a *gitstore.BusyError, ErrClosed.
var (
	// ErrApplyChange: the id of the change is not 1 to 64 letters, digits, - or _.
	ErrApplyChange = errors.New("the id of the change cannot be used")
	// ErrApplyReused: an earlier change had the id, and other files. The device
	// makes a new id for what it wants to send now.
	ErrApplyReused = errors.New("the id of the change was used for another one")
	// ErrApplyPath: a path the space does not take, or one named twice.
	ErrApplyPath = errors.New("the path cannot be used")
	// ErrApplyMode: something other than an ordinary file.
	ErrApplyMode = errors.New("only ordinary files can be changed")
	// ErrApplyPage: a page that is not UTF-8, or whose id, or the id of what it
	// was at the base, is not the one given.
	ErrApplyPage = errors.New("the page cannot be used")
	// ErrApplyBase: where the file comes from is not said, or not in full. A
	// base that is said in full and that the space cannot use is a *BasesError.
	ErrApplyBase = errors.New("what the file comes from is not said in full")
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

// ApplyFile is one file of an apply, with where it is and where it was: a page
// that was moved or renamed is one.
type ApplyFile struct {
	// Page is the id of the page, which its header has too; "" for a file that
	// is not a page. A page file without an id, or with one that another file
	// of the space has as well, can only be deleted, with "".
	Page string
	// Path is where the device has the file; not used for a deletion.
	Path string
	// Delete says the file is gone. Else its content is Data or, for a file that
	// is not a page, that of the file File, which the caller keeps until Apply
	// returns. With neither (Data nil) it is what it was at the base: the file
	// was only moved.
	Delete bool
	Data   []byte
	File   string
	// Mode is the mode Git gives the file; only "" and "100644" are taken.
	Mode string
	// Base is where the file comes from, nil for one that is new.
	Base *ApplyBase
}

func (f *ApplyFile) keeps() bool { return !f.Delete && f.Data == nil && f.File == "" }

// ApplyBase is what a file was before the device changed it: at Path in Commit,
// with the blob id Blob.
//
// Or, for a page that was changed again while the answer to a change was on its
// way: what the page was as that change sent it, at Path with the text Content.
// Change is its id and Commit the commit made for it. No commit need have that
// text, because the change was merged; and with an older base what others took
// back in the meantime would come back.
type ApplyBase struct {
	Commit, Path, Blob string
	Change             string
	Content            []byte
}

// BasesError are the files of an apply whose base the space cannot use: its
// commit is not in the history (which went back to an older state, or was never
// this one), or the file was not that in it. All of them are named, and nothing
// was written. It is an ErrBaseUnknown.
type BasesError struct{ Files []ApplyFile }

func (e *BasesError) Error() string {
	return fmt.Sprintf("%d files come from something this space does not have", len(e.Files))
}
func (e *BasesError) Is(target error) bool { return target == ErrBaseUnknown }

// ApplyResult is what an apply did. But for the kinds and values in Conflicts it
// is the same when the change is sent again.
type ApplyResult struct {
	// Commit is the commit that holds the change; the tip for one without
	// files, which makes none.
	Commit string
	// Repeated: an earlier apply of the same change made the commit, and
	// nothing was done now.
	Repeated bool
	// Written counts the files the commit changed.
	Written int
	// Files are the files of the change, in its order, as they are in Commit.
	Files []AppliedFile
	// Conflicts and FileConflicts are what could not be combined. Of a repeated
	// change they are the copies that were made, and what a crash kept from the
	// answer: the pages and files that got another name, or a copy, when a later
	// start put the change in its place (apply_late.go).
	Conflicts     []merge.Conflict
	FileConflicts []FileConflict
}

var changeRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)

// applyFile is a file of the request, checked.
type applyFile struct {
	ApplyFile
	page bool // merged by its id; else as a whole
	// from and was are the path and the blob id at the base, "" for a new file,
	// and wasText the text there when the caller has it.
	from, was string
	wasText   []byte
	blob      string // the blob id of the content, "" for a deletion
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

// applyChange is a change on its way through Apply.
type applyChange struct {
	id, digest string
	files      []*applyFile
	// since is a commit the change came after, "" when none is known; upTo is
	// the head that was looked at before the lock, and found the commit that
	// names the change there.
	since, upTo, found string
	// outside are the commits of bases that were not in the history of upTo, and
	// bad the files whose base is in it and not what the change says.
	outside map[string]bool
	bad     map[*applyFile]bool
	// places is what commits of earlier changes have at paths, "" for nothing:
	// those that were looked up.
	places map[string]map[string]string
}

// errLookAgain: the head moved, and has now a base it did not have.
var errLookAgain = errors.New("the bases have to be looked at again")

// Apply makes the change named change, by by: see the top of this file.
//
// Cost: a few git processes, however many commits and changes the files come
// from; what the files of the change cost; one listing of each folder that
// gets a new file and of those above it (and of each folder of the change where
// the file system may know a name under another spelling: dirNames.spelled); the
// folders of these files in each commit they come from, those that differ; and a
// look through the messages of the commits after a base, or of all when every
// file is new.
func (s *Space) Apply(ctx context.Context, by Author, change string, files []ApplyFile) (*ApplyResult, error) {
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
	fs, err := s.checkApply(ctx, by, repo, files)
	if err != nil {
		return nil, err
	}
	c := &applyChange{id: change, files: fs, digest: digestOf(fs), places: map[string]map[string]string{}}
	bases := map[string][]byte{}
	if err := s.beforeApply(ctx, repo, c, bases); err != nil {
		return nil, err
	}
	gate := s.gate
	if onlyRemovesAttachments(fs) {
		gate = s.removalGate
	}
	for {
		var made *txn
		var pl *applyPlan
		res, err := mutateGated(ctx, s, gate, by, func(tx *txn) (res *ApplyResult, err error) {
			made = tx
			res, pl, err = s.applyLocked(ctx, tx, c, bases)
			return res, err
		})
		var need *needBases
		if errors.As(err, &need) {
			if err := c.readPlaces(ctx, repo, need.at); err != nil {
				return nil, err
			}
			if err := s.readBases(ctx, repo, need.ids, bases); err != nil {
				return nil, err
			}
			continue
		}
		if errors.Is(err, errLookAgain) {
			if err := s.beforeApply(ctx, repo, c, bases); err != nil {
				return nil, err
			}
			continue
		}
		if err != nil {
			return nil, err
		}
		if made.commit != "" && !res.Repeated { // a space that follows a remote
			res.Commit = made.commit
		}
		return res, s.answerApply(ctx, repo, c, pl, res)
	}
}

// onlyRemovesAttachments reports whether the change writes nothing but the
// taking out of attachments: every file it has is one taken out. A change with no
// file, as one whose attachments are all kept apart, writes nothing.
func onlyRemovesAttachments(files []*applyFile) bool {
	for _, f := range files {
		if !f.Delete || f.Page != "" || !ValidAssetPath(f.from) {
			return false
		}
	}
	return true
}

// beforeApply looks at what a change comes from, outside the lock: which commit
// holds it already, what its bases are, and the text of those that the space has
// changed since, into bases. A file that changes in the meantime makes one more
// round.
func (s *Space) beforeApply(ctx context.Context, repo gitstore.Repository, c *applyChange, bases map[string][]byte) (err error) {
	if c.upTo, err = repo.FindCommit(ctx, "HEAD"); err != nil {
		return err
	}
	if err := basesOutside(ctx, repo, c); err != nil {
		return err
	}
	if c.found = ""; c.upTo != "" && len(c.files) > 0 {
		if c.found, err = findApplied(ctx, repo, c.id, c.since, c.upTo); err != nil {
			return err
		}
	}
	if c.found != "" {
		return nil
	}
	if err := s.checkBases(ctx, repo, c); err != nil {
		return err
	}
	if len(c.outside) > 0 {
		return nil // refused under the lock, unless the head has them by then
	}
	if err := s.checkMovedText(ctx, repo, c.files, MaxApplyText); err != nil {
		return err
	}
	if err := s.loadBases(ctx, repo, c.files, bases); err != nil {
		return err
	}
	s.refreshApplied(c.files)
	return s.placesOfChanges(ctx, repo, c)
}

// refreshApplied has the index find the pages of a change that were moved by
// hand since it last looked: the walk that takes is not made under the lock. A
// new page has nothing to be found.
func (s *Space) refreshApplied(files []*applyFile) {
	names := newDirNames(s.root, s.ops)
	looked := false
	for _, f := range files {
		if !f.page || f.Page == "" {
			continue
		}
		if _, known := s.idx.PathByID(f.Page); !known && f.from == "" {
			continue
		}
		s.refresh(f.Page)
		// A name changed by hand only in its case still opens under the old
		// one where the file system ignores case.
		if p, ok := s.idx.PathByID(f.Page); ok && !looked {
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

func findApplied(ctx context.Context, repo gitstore.Repository, change, since, tip string) (string, error) {
	return repo.FindTrailer(ctx, OfflineTrailer, change, since, tip)
}

// applyLocked is one attempt of an apply, under the space lock. The plan it
// returns is nil when nothing was done. Until something is written it ends with
// asked, the context of the request; from there on it is made, whoever waits.
func (s *Space) applyLocked(asked context.Context, tx *txn, c *applyChange, bases map[string][]byte) (*ApplyResult, *applyPlan, error) {
	ctx := s.ctx
	if err := asked.Err(); err != nil {
		return nil, nil, err
	}
	repo, err := s.cm.git.git()
	if err != nil {
		return nil, nil, err
	}
	if !tx.remote {
		// What was pending is committed by itself: the commit of the apply
		// holds nothing else, and is made on top of it.
		if err := s.cm.FlushChange(); err != nil {
			return nil, nil, fmt.Errorf("could not commit what was waiting before the change: %w", err)
		}
	}
	head := repo.Head(ctx)
	found := c.found
	if len(c.files) == 0 {
		if s.pushWaits(ctx, tx, repo, head) {
			return nil, nil, errPushPending
		}
		return &ApplyResult{Commit: head}, nil, nil
	}
	if head != c.upTo || len(c.outside) > 0 {
		// The head from before the lock may be gone: a commit that waited for
		// its push was taken back.
		on, err := false, error(nil)
		if c.upTo != "" {
			if on, err = repo.IsAncestor(ctx, c.upTo, head); err != nil {
				return nil, nil, err
			}
		}
		if !on || found == "" {
			since := c.since
			if on {
				since = c.upTo
			}
			if found, err = findApplied(ctx, repo, c.id, since, head); err != nil {
				return nil, nil, err
			}
		}
		if found == "" && (!on || len(c.outside) > 0) {
			if err := basesInHistory(ctx, repo, c, head); err != nil {
				return nil, nil, err
			}
			if len(c.outside) > 0 {
				return nil, nil, errLookAgain
			}
		}
	}
	if found != "" {
		if s.pushWaits(ctx, tx, repo, head) {
			return nil, nil, errPushPending
		}
		if was, err := repo.Trailers(ctx, digestTrailer, []string{found}); err != nil {
			return nil, nil, err
		} else if was[found] != c.digest {
			return nil, nil, refuseApply(ErrApplyReused, "")
		}
		res := &ApplyResult{Commit: found, Repeated: true}
		if o, ok := s.lateOutcome(c.id); ok {
			res.Conflicts, res.FileConflicts = o.Conflicts, o.FileConflicts
		}
		return res, nil, nil
	}
	pl := s.newApplyPlan(c.files, bases)
	pl.change, pl.places = c.id, c.places
	if err := pl.make(); err != nil {
		return nil, nil, err
	}
	if err := asked.Err(); err != nil {
		return nil, nil, err
	}
	if !tx.remote {
		// The commit has what the answer names, also where that is what
		// somebody just changed by hand.
		if err := pl.keepAsOnDisk(ctx, repo, head); err != nil {
			return nil, nil, err
		}
	}
	res := &ApplyResult{Conflicts: pl.conflicts, FileConflicts: pl.fileConflicts}

	places, err := pl.inDoubt()
	if err != nil {
		return nil, nil, err
	}
	res.Commit, err = s.writeApply(ctx, tx, repo, pl, applyMessage(pl, c.id, c.digest, places))
	return res, pl, err
}

// pushWaits reports whether head has commits that wait for their push, which
// can still fail and be undone: an apply that finds its change there, and makes
// no commit of its own, answers only once that is known.
func (s *Space) pushWaits(ctx context.Context, tx *txn, repo gitstore.Repository, head string) bool {
	r := s.rem.Load()
	return tx.remote && (len(r.pending) > 0 || r.busy) && repo.RemoteTip(ctx, r.branch) != head
}

// applyMessage is the message of the commit of an apply; change "" names none.
// The change comes last: the journal is read by it (lateApplies).
func applyMessage(pl *applyPlan, change, digest string, places map[string]string) string {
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
	list := "Nothing new"
	if len(cs) > 0 {
		list = commitMessage(asMoved(cs, moves))
	}
	msg := "Offline changes: " + strings.ToLower(list[:1]) + list[1:] + "\n\nChanged-via: " + ViaOffline
	if len(places) > 0 {
		b, _ := json.Marshal(places) // one line, whatever the names are
		msg += "\n" + pagesTrailer + ": " + string(b)
	}
	if change != "" {
		msg += "\n" + digestTrailer + ": " + digest + "\n" + OfflineTrailer + ": " + change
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
	of             *applyFile // the file of the change it is for, of those that are not pages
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
	change string                       // the id of the change, "" for the finish of a late one
	places map[string]map[string]string // applyChange.places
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

	pageAt map[string]string     // where each page ends up, by id
	fileAt map[*applyFile]string // and each other file
}

func (s *Space) newApplyPlan(files []*applyFile, bases map[string][]byte) *applyPlan {
	return &applyPlan{s: s, files: files, bases: bases, names: newDirNames(s.root, s.ops),
		now: map[string]*fileNow{}, taken: map[string]map[string]bool{}, placed: map[string]bool{}, leavingIn: map[string][]string{},
		pageAt: map[string]string{}, fileAt: map[*applyFile]string{}}
}

func (pl *applyPlan) make() error {
	for _, f := range pl.files {
		for _, p := range []string{f.from, f.Path} {
			if p == "" {
				continue
			}
			// Where a page is or was is a place to look for it, no more.
			if _, err := pl.lookAt(p, pl.late || f.page || f.Delete); err != nil {
				return err
			}
		}
	}
	pl.leaving = map[string]bool{}
	pages, involved, err := pl.mergePages()
	if err != nil {
		return err
	}
	final := map[string]bool{} // where the pages of the merge are
	for _, p := range pages {
		final[p.Path] = true
	}
	for p := range involved {
		if !final[p] {
			pl.leaving[p] = true
		}
	}
	// A page that stays where it is, stays: a deletion that does not say which
	// page it means was of another file with its id, or the device names the page
	// a second time.
	others := pl.mergeOthers(func(p string) bool { return involved[p] && final[p] })
	if err := pl.keepLast(pages, involved, others); err != nil {
		return err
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
// spellings are two paths of the change. For a page, and for a late change,
// nothing is at a path that is blocked: what goes there gets another (place).
func (pl *applyPlan) look(p string) (*fileNow, error) {
	return pl.lookAt(p, pl.late || isPagePath(p))
}

func (pl *applyPlan) lookAt(p string, blockedIsFree bool) (*fileNow, error) {
	if n := pl.now[p]; n != nil {
		return n, nil
	}
	s := pl.s
	n := &fileNow{}
	blocked := func() (*fileNow, error) {
		if blockedIsFree {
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

// ours is the path of the space's file that is the page of f, "" for none: where
// the device had it, else where the index knows it, else where the device has it
// now. What is there is that page only when it has its id.
func (pl *applyPlan) ours(f *applyFile) (string, error) {
	at, _ := pl.s.idx.PathByID(f.Page)
	for _, p := range []string{f.from, at, f.Path} {
		if p == "" || !isPagePath(p) {
			continue
		}
		n, err := pl.look(p)
		if err != nil {
			return "", err
		}
		if n.blob != "" && page.Parse(n.data).Meta().ID() == f.Page {
			return p, nil
		}
	}
	if f.from != "" {
		// It had no id yet when the device got it.
		if n := pl.now[f.from]; n.blob != "" && page.Parse(n.data).Meta().ID() == "" {
			return f.from, nil
		}
	}
	return "", nil
}

// baseText is what the page of f was before the device changed it; at is where
// the space has it now. ok is false when it has to be read first.
func (pl *applyPlan) baseText(f *applyFile, at string) (text []byte, ok bool) {
	if f.wasText != nil {
		return f.wasText, true
	}
	for _, p := range []string{f.from, at} {
		if n := pl.now[p]; n != nil && n.blob == f.was {
			return n.data, true
		}
	}
	if f.Data != nil && f.blob == f.was {
		return f.Data, true
	}
	text, ok = pl.bases[f.was]
	return text, ok
}

// mergePages merges the pages of the change with what the space has. involved
// are the paths of the space's pages that took part: those of the change's
// pages and of the copies earlier applies kept of them. A page that only is
// where one of the change wants to be is not among them.
func (pl *applyPlan) mergePages() (pages []merge.Page, involved map[string]bool, err error) {
	s := pl.s
	involved = map[string]bool{}
	var bp, op, tp []merge.Page
	var need []string
	place := map[*applyFile]string{}
	elsewhere := map[string][]string{} // paths by the commit of a change they come from
	for _, f := range pl.files {
		if !f.page {
			continue
		}
		at, err := pl.ours(f)
		if err != nil {
			return nil, nil, err
		}
		if place[f] = at; at != "" {
			involved[at] = true
			if f.Base != nil && f.Base.Change != "" && at != f.from {
				if _, known := pl.places[f.Base.Commit][at]; !known {
					elsewhere[f.Base.Commit] = append(elsewhere[f.Base.Commit], at)
				}
			}
		}
	}
	if len(elsewhere) > 0 {
		return nil, nil, &needBases{at: elsewhere}
	}
	for _, f := range pl.files {
		if !f.page {
			continue
		}
		at := place[f]
		from, to := f.from, f.Path
		var was []byte
		if from != "" {
			var ok bool
			if was, ok = pl.baseText(f, at); !ok {
				need = append(need, f.was)
				continue
			}
			if f.Base != nil && f.Base.Change != "" && at != "" {
				// The name and the two fields a device has no say in may have
				// been changed when that change was applied: nobody has moved
				// the page, or made it public, because of that.
				if was, err = withPublishOf(was, page.Parse(pl.now[at].data).Meta()); err != nil {
					return nil, nil, refuseApply(ErrApplyPage, f.Path)
				}
				if at != from {
					id := pl.places[f.Base.Commit][at]
					data, ok := pl.bases[id]
					if id == pl.now[at].blob {
						data, ok = pl.now[at].data, true
					}
					if id != "" && !ok {
						need = append(need, id)
						continue
					}
					if id != "" && page.Parse(data).Meta().ID() == f.Page {
						if to == from {
							to = at
						}
						from = at
					}
				}
			}
			bp = append(bp, merge.Page{Path: from, Data: was})
		}
		if f.Delete {
			continue
		}
		data := f.Data
		if f.keeps() {
			data = was
		}
		// With the base's fields the device changed nothing about them, so the
		// merge keeps the space's.
		var meta page.Meta
		if was != nil {
			meta = page.Parse(was).Meta()
		}
		if data, err = withPublishOf(data, meta); err != nil {
			return nil, nil, refuseApply(ErrApplyPage, f.Path)
		}
		p := merge.Page{Path: to, Data: data}
		tp = append(tp, p)
		if f.Page != "" && at != "" && pl.now[at].blob != f.was {
			// A copy of this very version that an earlier apply kept.
			id := merge.CopyID(p)
			if c, ok := s.idx.PathByID(id); ok && isPagePath(c) {
				n, err := pl.look(c)
				if err != nil {
					return nil, nil, err
				}
				if n.blob != "" && page.Parse(n.data).Meta().ID() == id {
					involved[c] = true
				}
			}
		}
	}
	if len(need) > 0 {
		return nil, nil, &needBases{ids: need}
	}
	if len(bp)+len(tp) == 0 {
		return nil, involved, nil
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
	if meta.Newer() {
		return page.WithMeta(data, meta)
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
	was := map[string]string{} // the path the space has a page at
	for p := range involved {
		if id := page.Parse(pl.now[p].data).Meta().ID(); id != "" && (was[id] == "" || p < was[id]) {
			was[id] = p
		}
	}
	// A page the merge numbered, because of another of the change, is numbered
	// here from the name it wanted: what the folder has counts too.
	wish := map[string]string{}
	for _, c := range pl.conflicts {
		if c.Kind == merge.KindName {
			wish[c.ID] = c.Ours
		}
	}
	for _, p := range pages {
		if !involved[p.Path] {
			want := p.Path
			if w := wish[p.ID]; w != "" {
				want = w
			}
			at, err := pl.place(want)
			if err != nil {
				return err
			}
			if at != p.Path {
				pl.renamed(p.ID, p.Path, at)
				p.Path = at
			}
			delete(pl.leaving, p.Path) // a name another file left
		}
		pl.pageAt[p.ID] = p.Path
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
func (pl *applyPlan) place(p string) (string, error) {
	for {
		at, err := pl.placeIn(p)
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
// takes for the same.
func (pl *applyPlan) placeIn(p string) (string, error) {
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
		file = page.NumberedName(stem, ext, n)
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
// and the device's becomes a copy. Files that go are noted here (leaving), and
// what is returned is written by placeOthers, once all of those are known. kept
// says where a page of the change stays.
func (pl *applyPlan) mergeOthers(kept func(p string) bool) []applyWrite {
	var out []applyWrite
	put := func(f *applyFile, rel, old, blob string, from *applyFile) {
		out = append(out, applyWrite{rel: rel, old: old, blob: blob, from: from, of: f})
	}
	conflict := func(f *applyFile, p, rel string) {
		put(f, rel, "", f.blob, f)
		pl.fileConflicts = append(pl.fileConflicts, FileConflict{Path: p, CopyPath: rel})
	}
	here := func(p string) *applyFile { // what the space has there
		return &applyFile{ApplyFile: ApplyFile{Path: p, File: filepath.Join(pl.s.root, filepath.FromSlash(p))}}
	}
	for _, f := range pl.files {
		if f.page {
			continue
		}
		b, t := f.was, f.blob
		o := ""
		if f.from != "" {
			o = pl.now[f.from].blob
		}
		switch {
		case f.Delete:
			if o == b && !kept(f.from) {
				pl.leaving[f.from] = true
			} // else gone already, or changed by the space: that stays
		case f.from == "":
			put(f, f.Path, "", t, f) // placeOthers looks at what is there
		case f.from == f.Path:
			pl.fileAt[f] = f.Path
			switch {
			case o == t || b == t:
				// the same, or only the space changed it
				if o == "" {
					delete(pl.fileAt, f)
				}
			case o == b:
				put(f, f.Path, o, t, f)
			case o == "":
				put(f, f.Path, "", t, f)
			case onlyKeeps(f.Path, t):
				// The folder is there, and the text is somebody's.
			default:
				conflict(f, f.Path, conflictFilePath(f.Path, t))
			}
		// Moved, and perhaps changed too.
		case o == b && f.keeps():
			pl.leaving[f.from] = true
			put(f, f.Path, "", t, here(f.from))
		case o == b, o == t:
			pl.leaving[f.from] = true
			put(f, f.Path, "", t, f)
		case o == "":
			put(f, f.Path, "", t, f)
		case b == t:
			pl.leaving[f.from] = true
			put(f, f.Path, "", o, here(f.from))
		default:
			conflict(f, f.from, f.Path)
		}
	}
	return out
}

// keepLast takes back the deletions that name no page and would take the last
// file with the id of one: they were of a second file with its id, and the
// device had not noticed that this is the page now. The page goes when the
// change deletes it by its id. The index says where to look; a file it does not
// know of yet only means that one more stays.
func (pl *applyPlan) keepLast(pages []merge.Page, involved map[string]bool, others []applyWrite) error {
	has := map[string]bool{} // ids the change leaves a page of, or deletes by name
	over := map[string]bool{}
	read := false
	for _, f := range pl.files {
		if f.page || !f.Delete || !pl.leaving[f.from] || involved[f.from] || !isPagePath(f.from) {
			continue
		}
		id := page.Parse(pl.now[f.from].data).Meta().ID()
		if id == "" {
			continue
		}
		if !read {
			read = true
			for _, p := range pages {
				has[p.ID] = true
			}
			for _, g := range pl.files {
				if g.page && g.Delete {
					has[g.Page] = true
				}
			}
			for _, w := range others {
				over[w.rel] = true
				if isPagePath(w.rel) {
					data, err := w.content()
					if err != nil {
						return err
					}
					has[page.Parse(data).Meta().ID()] = true
				}
			}
		}
		if has[id] {
			continue
		}
		at, err := pl.s.idx.PathsByID(id)
		if err != nil {
			return err
		}
		other := false
		for _, p := range at {
			if pl.leaving[p] || over[p] || involved[p] {
				continue
			}
			n, err := pl.lookAt(p, true)
			if err != nil {
				return err
			}
			other = other || n.blob != "" && page.Parse(n.data).Meta().ID() == id
		}
		if !other {
			delete(pl.leaving, f.from)
		}
	}
	return nil
}

// inDoubt are where the pages of the change are whose id more than one file has,
// or had before it, and those that are not where the device wants them: a second
// file may be there that the index has not seen yet.
func (pl *applyPlan) inDoubt() (map[string]string, error) {
	several, err := pl.s.idx.DuplicateIDs()
	if err != nil {
		return nil, err
	}
	for _, f := range pl.files {
		for _, p := range []string{f.from, f.Path} {
			// Also what the index has not seen yet.
			if n := pl.now[p]; n != nil && n.data != nil && (!f.page || p != f.from) {
				if id := page.Parse(n.data).Meta().ID(); !f.page || id == f.Page {
					several[id] = true
				}
			}
		}
		if !f.page && !f.Delete && isPagePath(f.Path) {
			data, err := f.content()
			if err != nil {
				return nil, err
			}
			several[page.Parse(data).Meta().ID()] = true
		}
	}
	out := map[string]string{}
	for _, f := range pl.files {
		if at := pl.pageAt[f.Page]; f.page && f.Page != "" && (several[f.Page] || at != "" && at != f.Path) {
			out[f.Page] = at
		}
	}
	return out, nil
}

// placeOthers notes the writes of mergeOthers, a new file at a free name.
func (pl *applyPlan) placeOthers(ws []applyWrite) error {
	stays := map[string]bool{} // files of the space the change writes over
	for _, w := range ws {
		stays[w.rel] = stays[w.rel] || w.old != ""
	}
	for _, w := range ws {
		if w.old == "" {
			// Made by both, or a copy an earlier apply kept already?
			n, err := pl.lookAt(w.rel, true)
			if err != nil {
				return err
			}
			if (n.blob == w.blob || n.blob != "" && onlyKeeps(w.rel, w.blob)) && !pl.leaving[w.rel] && !stays[w.rel] {
				pl.fileAt[w.of] = w.rel
				continue
			}
			want := w.rel
			if n.blob != "" && w.of.from == "" && !pl.leaving[w.rel] {
				// Both made a file here.
				w.rel = conflictFilePath(want, w.blob)
				if n, err := pl.lookAt(w.rel, true); err != nil {
					return err
				} else if n.blob == w.blob {
					pl.fileAt[w.of] = w.rel
					pl.fileConflicts = append(pl.fileConflicts, FileConflict{Path: want, CopyPath: w.rel})
					continue
				}
			}
			at, err := pl.place(w.rel)
			if err != nil {
				return err
			}
			if at != want {
				found := false
				for i := range pl.fileConflicts {
					if c := &pl.fileConflicts[i]; c.CopyPath == want {
						c.CopyPath, found = at, true
					}
				}
				if !found {
					pl.fileConflicts = append(pl.fileConflicts, FileConflict{Path: want, CopyPath: at})
				}
				w.rel = at
			}
			if n := pl.now[w.rel]; n != nil {
				w.old = n.blob
			}
			delete(pl.leaving, w.rel)
		}
		pl.fileAt[w.of] = w.rel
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
	if s.cm.j != nil && len(pl.writes)+len(pl.removes) > 0 {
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
		tx.message, tx.always = messageOf(message), pl.change != ""
	} else {
		if made, commit, err = s.cm.commitNow(tx.by, paths, known, message, pl.change != ""); err != nil {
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
// HEAD and the index are as they were. always has a commit made also when there
// is nothing to change.
func (c *committer) commitNow(by Author, paths []string, known map[string]gitstore.Blob, message string, always bool) (made bool, commit string, err error) {
	c.runMu.Lock()
	defer c.runMu.Unlock()
	ctx := context.Background()
	repo, err := c.git.git()
	if err != nil {
		return false, "", err
	}
	before := repo.Head(ctx)
	author, committer := c.git.identities(by)
	if len(paths) > 0 {
		made, err = repo.CommitPathsAs(ctx, paths, known, messageOf(message), author, committer)
	}
	if err == nil && !made && always {
		if commit, err := repo.CommitEmpty(ctx, message, author, committer); err != nil {
			return false, "", err
		} else {
			return true, commit, nil
		}
	}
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
	if c.j != nil && written && tx != 0 {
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
