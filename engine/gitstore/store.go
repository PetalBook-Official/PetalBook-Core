package gitstore

import (
	"context"
	"errors"
	"io"
	"time"
)

// Store is what the space code needs of whatever keeps a space: its files, their
// contents by id, and that a change to them is noted. *Repo, which runs the git
// program, is one; a space can be kept without Git too (Options.Store of
// engine/space). What only some of them can do is asked for: older versions with
// Versions, and what takes a Git repository with AsRepository.
//
// engine/space names only these interfaces and Open. A test in this package
// keeps it from naming Repo, Runner or Cmd.
type Store interface {
	BlobIDAt(ctx context.Context, commit, path string) (string, error)
	BlobSizes(ctx context.Context, ids []string) (map[string]int64, error)
	CatBlob(ctx context.Context, id string, w io.Writer) error
	CommitOf(ctx context.Context, ref string) string
	CommitPathsAs(ctx context.Context, paths []string, known map[string]Blob, message func([]Change) string, author, committer Identity) (bool, error)
	FindCommit(ctx context.Context, ref string) (string, error)
	FlushFiles(ctx context.Context, paths []string, again bool) error
	Head(ctx context.Context) string
	IndexBlobs(ctx context.Context, paths []string) (map[string]string, error)
	Init(ctx context.Context, branch string) error
	Layout(ctx context.Context) (Layout, error)
	ListTree(ctx context.Context, commit string) ([]TreeEntry, error)
	ListTreeUnder(ctx context.Context, commit, dir string) ([]TreeEntry, error)
	Maintain(ctx context.Context) error
	ModifiedTracked(ctx context.Context) ([]string, error)
	ReadBlob(ctx context.Context, commit, path string) ([]byte, string, error)
	ReadBlobsByID(ctx context.Context, ids []string) (map[string][]byte, error)
	TrackedFiles(ctx context.Context, commit string) ([]string, error)
	TrackedUnder(ctx context.Context, dir string) ([]string, error)
}

// Versions is a Store that has the older versions of its files.
type Versions interface {
	Store
	AddedTimes(ctx context.Context, dir string) (map[string]time.Time, error)
	EarlierName(ctx context.Context, commit string, candidate func(path string) bool, accept func(path string, head []byte) bool) (deleted, path string, err error)
	FileHistory(ctx context.Context, q HistoryQuery) ([]Version, *Cursor, error)
	LastEdits(ctx context.Context, rng string, want func(path string) bool, enough func(found int) bool) (edits map[string]Edit, tip string, err error)
	Predecessor(ctx context.Context, commit string, candidate func(path string) bool, accept func(path string, head []byte) bool) (parent, path string, err error)
	Removals(ctx context.Context, dir, marker string) ([]Removal, error)
}

// Repository is a Store that is a Git repository: branches, remotes, merges,
// the index and the upkeep of all that.
type Repository interface {
	Versions
	AcceptTip(ctx context.Context, branch, lastGood, commit string) (string, error)
	AheadBehind(ctx context.Context, branch string) (ahead, behind int, err error)
	BlobsIn(ctx context.Context, want map[string][]string) (map[string]map[string]string, error)
	Busy(ctx context.Context) (string, error)
	CatCheckedOut(ctx context.Context, id, path string, w io.Writer) error
	CheckedIn(ctx context.Context, paths []string) (map[string]string, error)
	CheckRemote(ctx context.Context, branch, lastGood string) (string, error)
	CommitEmpty(ctx context.Context, message string, author, committer Identity) (string, error)
	CommitPaths(ctx context.Context, paths []string, message func([]Change) string, author, committer Identity) (bool, error)
	CommitSubject(ctx context.Context, commit string) string
	CommitMerge(ctx context.Context, theirs string, put map[string]MergePut, remove []string, message string, author, committer Identity, moving func(commit string) error) (string, error)
	CommitOn(ctx context.Context, base string, put map[string]MergePut, remove []string, message string, author, committer Identity) (string, error)
	CommitWithout(ctx context.Context, dir string, ignoreLine string, message string, author, committer Identity, moving func(commit string) error) (commit string, err error)
	CountNotIn(ctx context.Context, other string) (int, error)
	DiffNames(ctx context.Context, from, to string) ([]Change, error)
	DiffRaw(ctx context.Context, from, to string) ([]RawChange, error)
	Discard(ctx context.Context, parent string, paths []string) error
	ExistingPaths(ctx context.Context, commit string, paths []string) (map[string]bool, error)
	FastForward(ctx context.Context, branch string) error
	Fetch(ctx context.Context, branch string, initial bool) error
	FindTrailer(ctx context.Context, key, value, since, tip string) (string, error)
	HasBranch(ctx context.Context, branch string) (bool, error)
	FindRemoteTip(ctx context.Context, branch string) (string, error)
	InHistory(ctx context.Context, tip string, commits []string) (map[string]bool, error)
	IsAncestor(ctx context.Context, a, b string) (bool, error)
	KeepUnpushed(ctx context.Context, commit string, now time.Time) (string, error)
	MendIndex(ctx context.Context) (bool, error)
	MergeBase(ctx context.Context, a, b string) (string, error)
	Push(ctx context.Context, branch string) error
	ReadLastGood(ctx context.Context, branch string) string
	RemoteTip(ctx context.Context, branch string) string
	RemoteURL(ctx context.Context) string
	RemoveRemote(ctx context.Context) error
	ResetHard(ctx context.Context, commit string) error
	ResetIndex(ctx context.Context, commit string, paths []string) error
	Restore(ctx context.Context, commit string, files, index []string) error
	ServedTip(ctx context.Context) (ServedTip, error)
	ServeFetch(ctx context.Context, req []byte, w io.Writer, tip func(context.Context) (ServedTip, error)) error
	ServeRefs(ctx context.Context, protocol string, w io.Writer) error
	SetRemote(ctx context.Context, url string) error
	StaleGitLocks(ctx context.Context, now time.Time) (left []string, err error)
	Touch(files []string)
	TouchesOutside(ctx context.Context, dir string) (bool, error)
	Trailers(ctx context.Context, key string, commits []string) (map[string]string, error)
	UntrackedAll(ctx context.Context) ([]string, error)
	WriteLastGood(ctx context.Context, branch, hash string) error
}

// Unsent is a Store that knows by itself what of its space is nowhere else: a
// repository is compared with a commit for that, and looked through for files no
// commit has.
type Unsent interface {
	Store
	// Unsent are the paths of what the server does not have, none when there is
	// nothing.
	Unsent(ctx context.Context) ([]string, error)
	// Mark changes whenever anything in the space does.
	Mark(ctx context.Context) (string, error)
}

// Keeper is a Store on a device without Git, of a space whose server keeps the
// history. What is not sent stands in one place, a record for each page, and
// nowhere else: what a file holds is never taken for an edit. So it is told of
// every change before a file is touched, and says itself what the files are.
//
// The order of a change is: the journal; the records (Note); the files; the end
// of the noting, with the files on the disk (Noting.Done); the end of the
// journal's entry, on the disk as well; the answer.
type Keeper interface {
	Unsent
	// Begin opens the store, once, before anything else is asked of it. open are
	// the files of the changes the journal holds open, whose names have been put
	// back: should the store have to look at the files for what the server has,
	// it does not take what such a change wrote for that.
	Begin(ctx context.Context, open []Noted) error
	// Unsound says that something was found damaged and has to be put right
	// (PutRight) before the next change.
	Unsound() bool
	// Note writes down that these files are about to change, all of it or
	// nothing, and has it on the disk when it returns. A Noting that comes with
	// an error could not be taken back yet: it has to be undone.
	Note(ctx context.Context, files []Noted) (Noting, error)
	// PutRight makes the files what the records and the server's side say, and
	// has them on the disk when it returns: after a stop, when the open entries
	// of the journal have been noted, or when a change stopped part way. moved
	// are the paths where something was not as it should be.
	PutRight(ctx context.Context) (moved []string, err error)
}

// Taker is a Keeper that takes in what the server has. What came is in the store
// already; what remains is to write the files, under the space's lock.
type Taker interface {
	Keeper
	// Plan works out what Place will have to do, which takes the longer the more
	// files there are. It is called before each Place, without the space's lock:
	// changes may come in between, and count. It has nothing to do while a plan is
	// being carried out. What goes wrong Place says.
	Plan(ctx context.Context)
	// Place writes the next few of them, with everything on the disk when it returns,
	// and is called again until Done. Without a plan it does nothing, and is not
	// Done; after a few times it plans by itself, and a change waits for all of that.
	// What is not sent is never written over, nor is a page leave says is in use (a
	// draft): the server's version of those is kept beside them and is placed by a
	// later call, when they are free. After an error the space has to be put right
	// (Unsound, PutRight) before the next change. took is how long the caller held
	// the lock for the part before, 0 for the first: by it Place chooses how much it
	// does, so that a change that comes in between never waits long.
	Place(ctx context.Context, leave func(page string) bool, took time.Duration) (Placed, error)
}

// Placed is what Place has done.
type Placed struct {
	// Changed are the files of the folder that are others now.
	Changed []Change
	// Done: there is nothing more to place.
	Done bool
}

// Noted is a file of a change, as the journal has it.
type Noted struct {
	Path string
	// From is the path of the page that moves to Path, "" for none.
	From string
	// ID is the blob id of what the file is to hold, "" when it goes.
	ID string
	// Old is the blob id of what the file held before, at From when that is
	// set, "" when there was none.
	Old string
	// Data gives the content. nil: the file moves with its folder unchanged, or
	// holds it already, or gets its name as the change is made (Size).
	Data func() ([]byte, error)
	// Size is set, with Data nil, for a new file whose content is in no journal: a
	// file that is whole already gets the name Path once the change is noted. After
	// a stop there is a file with this content at Path, or the change was not made.
	Size int64
}

// Noting is a change that was noted.
type Noting interface {
	// Done says that all files are written. When it returns they are on the
	// disk under their names.
	Done(ctx context.Context) error
	// Undo takes the note back: no file was changed, or each was put back.
	Undo(ctx context.Context) error
}

// ErrNoRepository is the answer to what takes a Git repository, of a space that
// is kept without one.
var ErrNoRepository = errors.New("the space is not kept in a Git repository")

// ErrNoVersions is the answer to a question about older versions, of a space
// that is kept without them.
var ErrNoVersions = errors.New("the space keeps no older versions")

// AsRepository returns st as a Repository when it is one.
func AsRepository(st Store) (Repository, bool) {
	r, ok := st.(Repository)
	return r, ok
}

// AsVersions returns st as a Store with older versions when it has them.
func AsVersions(st Store) (Versions, bool) {
	v, ok := st.(Versions)
	return v, ok
}

// PartialStore is a Repository that can also hold a partial clone: every commit and
// tree, and the contents of old versions only when asked for. A backend that
// cannot do that is only a Repository, and the space code asks for it with Partial.
type PartialStore interface {
	Repository
	CommitTreeOn(ctx context.Context, tree, parent, message string, author, committer Identity) (string, error)
	EnsureBlobs(ctx context.Context, ids []string, f EnsureFunc) error
	FetchBlobs(ctx context.Context, ids []string) error
	FetchFiltered(ctx context.Context, branch string, initial bool) error
	IsPartial(ctx context.Context) bool
	LeavePartial(ctx context.Context) error
	MissingAll(ctx context.Context) ([]string, error)
	MissingBlobs(ctx context.Context, ids []string) ([]string, error)
	MissingEverything(ctx context.Context, commit string) ([]string, error)
	MissingForMove(ctx context.Context, from, to string) ([]string, error)
	PrefetchMove(ctx context.Context, from, to string) error
	RemoveTempPacks(ctx context.Context)
	SetEnsure(f EnsureFunc)
	StopFilter(ctx context.Context) error
	TreeOf(ctx context.Context, commit string) string
}

// Partial returns st as a PartialStore when it can do partial clones.
func Partial(st Store) (PartialStore, bool) {
	ps, ok := st.(PartialStore)
	return ps, ok
}

// Open returns the repository in o.Dir.
func Open(o Options) Repository { return New(o) }

var (
	_ Repository   = (*Repo)(nil)
	_ PartialStore = (*Repo)(nil)
)
