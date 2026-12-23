package gitstore

import (
	"context"
	"io"
	"time"
)

// Store is the part of a repository the space code uses. *Repo, which runs the
// git program, is the one implementation today; engine/space names only this
// interface and Open, so another backend can stand in without touching it. A
// test in this package keeps engine/space from naming Repo, Runner or Cmd.
type Store interface {
	AcceptTip(ctx context.Context, branch, lastGood, commit string) (string, error)
	AddedTimes(ctx context.Context, dir string) (map[string]time.Time, error)
	AheadBehind(ctx context.Context, branch string) (ahead, behind int, err error)
	BlobIDAt(ctx context.Context, commit, path string) (string, error)
	BlobSizes(ctx context.Context, ids []string) (map[string]int64, error)
	Busy(ctx context.Context) (string, error)
	CatBlob(ctx context.Context, id string, w io.Writer) error
	CatCheckedOut(ctx context.Context, id, path string, w io.Writer) error
	CheckedIn(ctx context.Context, paths []string) (map[string]string, error)
	CheckRemote(ctx context.Context, branch, lastGood string) (string, error)
	CommitOf(ctx context.Context, ref string) string
	CommitPaths(ctx context.Context, paths []string, message func([]Change) string, author, committer Identity) (bool, error)
	CommitPathsAs(ctx context.Context, paths []string, known map[string]Blob, message func([]Change) string, author, committer Identity) (bool, error)
	CommitSubject(ctx context.Context, commit string) string
	CommitMerge(ctx context.Context, theirs string, put map[string]MergePut, remove []string, message string, author, committer Identity, moving func(commit string) error) (string, error)
	CommitOn(ctx context.Context, base string, put map[string]MergePut, remove []string, message string, author, committer Identity) (string, error)
	CommitWithout(ctx context.Context, dir string, ignoreLine string, message string, author, committer Identity, moving func(commit string) error) (commit string, err error)
	CountNotIn(ctx context.Context, other string) (int, error)
	DiffNames(ctx context.Context, from, to string) ([]Change, error)
	DiffRaw(ctx context.Context, from, to string) ([]RawChange, error)
	Discard(ctx context.Context, parent string, paths []string) error
	ExistingPaths(ctx context.Context, commit string, paths []string) (map[string]bool, error)
	EarlierName(ctx context.Context, commit string, candidate func(path string) bool, accept func(path string, head []byte) bool) (deleted, path string, err error)
	FastForward(ctx context.Context, branch string) error
	Fetch(ctx context.Context, branch string, initial bool) error
	FlushFiles(ctx context.Context, paths []string, again bool) error
	FileHistory(ctx context.Context, q HistoryQuery) ([]Version, *Cursor, error)
	HasBranch(ctx context.Context, branch string) (bool, error)
	FindCommit(ctx context.Context, ref string) (string, error)
	FindRemoteTip(ctx context.Context, branch string) (string, error)
	Head(ctx context.Context) string
	IndexBlobs(ctx context.Context, paths []string) (map[string]string, error)
	Init(ctx context.Context, branch string) error
	IsAncestor(ctx context.Context, a, b string) (bool, error)
	KeepUnpushed(ctx context.Context, commit string, now time.Time) (string, error)
	LastEdits(ctx context.Context, rng string, want func(path string) bool, enough func(found int) bool) (edits map[string]Edit, tip string, err error)
	Layout(ctx context.Context) (Layout, error)
	ListTree(ctx context.Context, commit string) ([]TreeEntry, error)
	ListTreeUnder(ctx context.Context, commit, dir string) ([]TreeEntry, error)
	Maintain(ctx context.Context) error
	MendIndex(ctx context.Context) (bool, error)
	MergeBase(ctx context.Context, a, b string) (string, error)
	ModifiedTracked(ctx context.Context) ([]string, error)
	Predecessor(ctx context.Context, commit string, candidate func(path string) bool, accept func(path string, head []byte) bool) (parent, path string, err error)
	Push(ctx context.Context, branch string) error
	ReadBlob(ctx context.Context, commit, path string) ([]byte, string, error)
	ReadBlobsByID(ctx context.Context, ids []string) (map[string][]byte, error)
	ReadLastGood(ctx context.Context, branch string) string
	Removals(ctx context.Context, dir, marker string) ([]Removal, error)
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
	TrackedFiles(ctx context.Context, commit string) ([]string, error)
	TrackedUnder(ctx context.Context, dir string) ([]string, error)
	UntrackedAll(ctx context.Context) ([]string, error)
	WriteLastGood(ctx context.Context, branch, hash string) error
}

// PartialStore is a Store that can also hold a partial clone: every commit and
// tree, and the contents of old versions only when asked for. A backend that
// cannot do that is only a Store, and the space code asks for it with Partial.
type PartialStore interface {
	Store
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
}

// Partial returns st as a PartialStore when it can do partial clones.
func Partial(st Store) (PartialStore, bool) {
	ps, ok := st.(PartialStore)
	return ps, ok
}

// Open returns the Store for the repository in o.Dir.
func Open(o Options) Store { return New(o) }

var (
	_ Store        = (*Repo)(nil)
	_ PartialStore = (*Repo)(nil)
)
