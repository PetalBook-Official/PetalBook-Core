package space

// Two-way sync of a space with the person's own repository.
//
// This is the other way to follow a remote. In remote.go the remote is the
// truth: every change is pushed before it is answered, and what the clone has
// that the remote does not is set aside. Here the space is the person's own,
// it works offline with the background committer as a local space does, and
// Sync brings the two copies together when asked: fetch, then fast-forward,
// push, or merge (page by page, see engine/merge) and push. Nothing is ever
// forced, and nothing either side wrote is dropped: what cannot be combined
// is kept twice. A space is in one mode or the other (EnableSync refuses a
// space that follows a remote, Connect one that syncs).
//
// What is a conflict and how it is kept:
//
//   - Pages (*.md outside the dot folders and assets/) are paired by the id in
//     their header and merged part by part by engine/merge: the path, each
//     header field, the body line by line. Both changed the same part
//     differently: the page keeps ours and theirs is saved as a conflict copy,
//     a new page next to it. A change beats a deletion.
//   - Every other file (attachments, .petalbook/*, anything else) is taken
//     from the side that changed it. Both sides changed it differently: ours
//     stays, and theirs is saved next to it as "<name> (conflict copy
//     <first seven characters of its blob id>)<extension>". One side deleted
//     it and the other changed it: the changed file stays.
//   - One side has a file where the other has a folder: the folder keeps the
//     name and the file, ours or theirs, moves aside. A page goes to "<name>
//     (conflict copy).md" and is still the same page, but not public; any other
//     file gets the name a copy of it would have.
//
// Locking. Syncs run one at a time (syncer.mu). The fetch and the push run
// without s.mu, so writes go on meanwhile, but under the committer's run lock
// so that no commit or packing of objects overlaps them. The fetches of a partial
// clone, which may take hours on a slow line, run without that lock, as those
// of old versions do (partial.go): else nothing could be committed meanwhile.
// Deciding what to do
// and changing the work tree, the index and the history happen under s.mu and
// the run lock, after what is pending was committed: nothing writes then, so
// a merge never sees a half-made change. A move of the files that is cut short
// all the same is put right before anything else (move.go). The lock order is
// s.mu, then the committer's run lock, as everywhere.

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"iter"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
)

// Errors of sync mode the API maps.
var (
	// ErrRemoteMode: the space follows a remote as its truth, which is the
	// other mode (Connect), so it does not sync.
	ErrRemoteMode = errors.New("the space follows a remote repository as its truth; it does not sync")
	// ErrSyncMode: the space syncs with a repository of its own, which is the
	// other mode, so it cannot follow a remote.
	ErrSyncMode = errors.New("the space syncs with a repository of its own; disconnect it first")
	// ErrBaseUnknown: the commit a change or a join says it started from is
	// not in the history it has to be in (Join: the space's repository; Apply
	// and FindApplied: the history of the current tip). Nothing was changed.
	ErrBaseUnknown = errors.New("the space does not have the commit this started from")
)

// Codes of a SyncError.
const (
	// SyncUnrelated: the repository's history and the space's share no
	// commit. Nothing was changed.
	SyncUnrelated = "unrelated"
	// SyncOffline: the repository could not be reached.
	SyncOffline = "offline"
	// SyncAuth: the credential was refused, or the repository is not visible to it.
	SyncAuth = "auth"
	// SyncHostKey: the SSH host key is not the one trusted before.
	SyncHostKey = "hostkey"
	// SyncDirty: files of the space have changes that were not made through
	// the space; a merge would overwrite them.
	SyncDirty = "dirty"
	// SyncBusy: the repository is in the middle of an operation of someone
	// else's (a merge or a rebase), or what is pending could not be committed.
	SyncBusy = "busy"
	// SyncCase: what comes in has two paths that differ only in case, and the
	// space's files are on a file system that ignores case.
	SyncCase = "case"
	// SyncMoved: the repository kept moving under the push (four tries).
	SyncMoved = "moved"
	// SyncNoBranch: the repository has no branch any more that it had.
	SyncNoBranch = "nobranch"
	// SyncOther: any other failure.
	SyncOther = "error"
)

// SyncError is why a sync did not finish. Msg is fit to show.
type SyncError struct {
	Code string
	Msg  string
	Err  error
	// Paths are, for SyncDirty, all the files in the way.
	Paths []string
}

func (e *SyncError) Error() string { return e.Msg }
func (e *SyncError) Unwrap() error { return e.Err }

func syncErr(code string, err error, format string, a ...any) error {
	return &SyncError{Code: code, Msg: gitstore.Scrub(fmt.Sprintf(format, a...)), Err: err}
}

// dirtyErr is the refusal of a join for files in its way.
func dirtyErr(paths []string, format string) error {
	return &SyncError{Code: SyncDirty, Msg: gitstore.Scrub(fmt.Sprintf(format, strings.Join(firstN(paths, 3), ", "))), Paths: paths}
}

// syncNetError turns a failed network command into a SyncError.
func syncNetError(err error) error {
	msg := "could not reach the remote"
	var ne *gitstore.NetError
	if errors.As(err, &ne) {
		msg = ne.Msg
	}
	code := SyncOther
	switch gitstore.KindOf(err) {
	case gitstore.KindOffline:
		code = SyncOffline
	case gitstore.KindAuth:
		code = SyncAuth
	case gitstore.KindHostKey:
		code = SyncHostKey
	case gitstore.KindRejected:
		code = SyncMoved
	}
	return syncErr(code, err, "%s", msg)
}

// SyncOptions say which repository a space syncs with.
type SyncOptions struct {
	URL, Branch string
	Cred        gitstore.Credential
	// NetTimeout bounds each command that talks to the repository (default 60 s).
	NetTimeout time.Duration
	// StallTimeout, when set, lets a fetch take as long as something comes and
	// ends it when nothing has for that long (gitstore.Options.StallTimeout).
	StallTimeout time.Duration
	// Partial fetches commits and folders without the files' contents, which
	// are then fetched for the files that a join needs (a partial clone).
	Partial bool
	// Runner and AllowUnsafe are for tests (a recorder, local paths as remotes).
	Runner      gitstore.Runner
	AllowUnsafe bool
}

// SyncState is what a sync did.
type SyncState string

const (
	// SyncEqual: the copies were the same; nothing moved.
	SyncEqual SyncState = "equal"
	// SyncPushed: the repository was behind and took what the space had.
	SyncPushed SyncState = "pushed"
	// SyncPulled: the space was behind and took what the repository had.
	SyncPulled SyncState = "pulled"
	// SyncMerged: changes moved both ways: both had new commits and the space
	// took the merge of them (or a rejected push was followed by a pull).
	SyncMerged SyncState = "merged"
)

// FileConflict is a file that is not a page that both sides changed
// differently: Path keeps ours, CopyPath is theirs. Or it is one that made way
// for a folder: Path is the folder now, CopyPath the file.
type FileConflict struct {
	Path     string
	CopyPath string
}

// SyncResult is what a sync did.
type SyncResult struct {
	State SyncState
	// Pushed and Pulled are commits sent and received; Changed is the files
	// the space's work tree changed by what came in.
	Pushed, Pulled, Changed int
	// Conflicts are the pages that could not be combined (every conflict with
	// the ids and paths of the conflict copies it made), FileConflicts the
	// other files. ConflictPages is how many pages and files had one or more
	// conflicts: "N pages changed on both sides; both versions kept".
	Conflicts     []merge.Conflict
	FileConflicts []FileConflict
	ConflictPages int
	// Attempts is how many rounds it took (the repository moved under a push).
	Attempts int
	// Tip is the fetched commit a Join took in, and Head the space's commit
	// after it.
	Tip, Head string
}

type syncer struct {
	repo        gitstore.Repository
	url, branch string
	partial     bool
	pstate      partialState
	mu          sync.Mutex // one sync at a time
	// hook, a test's (nil otherwise), is told the stage a round is at
	// ("fetched", "before push").
	hook func(stage string)
	// foldOnce and folds: whether the space's files are on a file system that
	// ignores case, found out once (insensitive, a test's, replaces the probe).
	foldOnce    sync.Once
	folds       bool
	insensitive func() bool
}

func (y *syncer) at(stage string) {
	if y.hook != nil {
		y.hook(stage)
	}
}

// EnableSync makes the space sync with the repository: it sets origin, and
// Sync works from then on. Nothing goes over the network.
func (s *Space) EnableSync(ctx context.Context, o SyncOptions) error {
	if o.URL == "" || strings.HasPrefix(o.URL, "-") {
		return errors.New("a repository address is needed")
	}
	if err := gitstore.ValidBranch(o.Branch); err != nil {
		return err
	}
	if prev := s.syn.Load(); prev != nil {
		prev.mu.Lock() // not while a sync runs
		defer prev.mu.Unlock()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return ErrClosed
	}
	if s.evicted {
		return errors.New("the space is evicted")
	}
	if s.rem.Load() != nil {
		return ErrRemoteMode
	}
	if err := s.needRepository(); err != nil {
		return err
	}
	repo := gitstore.Open(gitstore.Options{Dir: s.root, Runner: o.Runner, Cred: o.Cred, NetTimeout: o.NetTimeout, StallTimeout: o.StallTimeout, AllowUnsafe: o.AllowUnsafe, Stop: s.ctx, Flush: true})
	if repo.RemoteURL(ctx) != o.URL {
		if err := repo.SetRemote(ctx, o.URL); err != nil {
			return err
		}
	}
	y := &syncer{repo: repo, url: o.URL, branch: o.Branch, partial: o.Partial}
	if prev := s.syn.Load(); prev != nil {
		y.hook = prev.hook
	}
	if gp, ok := gitstore.Partial(s.cm.git.r()); ok && y.partial {
		// The history fetches the old contents it needs, as that of a space
		// that follows a remote does. Offline that is found out once a while,
		// not with every page.
		y.pstate.repo, y.pstate.failFast = repo, syncFailFast
		gp.SetEnsure(s.blobFetcher(&y.pstate))
		if o.StallTimeout > 0 {
			gp.RemoveTempPacks(ctx)
		}
	}
	s.syn.Store(y)
	return nil
}

// syncFailFast is for how long a failed fetch of old contents answers for the
// next ones.
const syncFailFast = 30 * time.Second

// DisableSync makes the space a plain local one again, with everything it has.
// Nothing is changed in the repository.
func (s *Space) DisableSync() error {
	y := s.syn.Load()
	if y == nil {
		return nil
	}
	y.mu.Lock()
	defer y.mu.Unlock()
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := y.repo.RemoveRemote(s.ctx); err != nil {
		return err
	}
	s.syn.Store(nil)
	return nil
}

// SyncInfo is the address and branch the space syncs with.
func (s *Space) SyncInfo() (url, branch string, ok bool) {
	y := s.syn.Load()
	if y == nil {
		return "", "", false
	}
	return y.url, y.branch, true
}

// Syncs reports whether the space syncs with a repository of its own.
func (s *Space) Syncs() bool { return s.syn.Load() != nil }

// Sync brings the space and the repository together. It flushes what is
// pending, fetches once, and then, by what the two have: nothing, pushes,
// fast-forwards, or merges and pushes. A push the repository refuses because
// it moved meanwhile starts again from the fetch, four times at most. See the
// top of this file for the locking and for what a conflict is.
func (s *Space) Sync(ctx context.Context) (SyncResult, error) {
	var res SyncResult
	y, ctx, stop, err := s.syncStart(ctx)
	if err != nil {
		return res, err
	}
	defer stop()

	pushed, merged := false, false
	done := false
	if err := s.finishNoted(); err != nil {
		return res, s.syncStopped(err)
	}
	for attempt := 1; attempt <= maxAttempts && !done; attempt++ {
		res.Attempts = attempt
		if err := s.syncFlush(); err != nil {
			return res, err
		}
		if err := s.syncFetch(ctx, y); err != nil {
			return res, s.syncStopped(err)
		}
		y.at("fetched")
		joined, err := s.syncJoin(ctx, y, JoinOptions{BeforeMove: s.noteMove}, &res)
		if err != nil {
			return res, s.syncStopped(err)
		}
		merged = merged || joined
		if err := s.syncFlush(); err != nil { // the repair of links after a join
			return res, err
		}
		ahead, need, err := s.syncAhead(ctx, y)
		if err != nil {
			return res, err
		}
		if !need {
			done = true
			break
		}
		y.at("before push")
		if err := s.syncPush(ctx, y); err != nil {
			if gitstore.KindOf(err) == gitstore.KindRejected {
				continue // the repository moved: look again
			}
			return res, s.syncStopped(syncNetError(err))
		}
		res.Pushed += ahead
		pushed, done = true, true
	}
	if !done {
		return res, syncErr(SyncMoved, nil, "the repository keeps changing; try again in a moment")
	}
	switch {
	case merged || (pushed && res.Pulled > 0):
		res.State = SyncMerged
	case pushed:
		res.State = SyncPushed
	case res.Pulled > 0:
		res.State = SyncPulled
	default:
		res.State = SyncEqual
	}
	res.ConflictPages = conflictPages(res)
	return res, nil
}

// JoinOptions say how Join combines the two copies.
type JoinOptions struct {
	// RemoteIsOurs: where the two cannot be combined the repository's version
	// stays and the space's is kept as the conflict copy. Without it the
	// space's stays, as Sync does it.
	RemoteIsOurs bool
	// Base is the commit both copies are taken to have started from ("" is
	// their merge base). With it nothing is decided by which commits the two
	// have in common: a repository that was set back to an earlier commit
	// takes back here what it dropped.
	Base string
	// NoServiceWrites: nothing is committed that the join itself does not
	// need. Links to pages that moved are not repaired. It is so for every join
	// of a space opened with Options.NoServiceWrites.
	NoServiceWrites bool
	// ToTip, with a Base, has the space go to the tip's commit also when no file
	// changes by it: when it holds exactly what the tip has.
	ToTip bool
	// BeforeMove, when set, is told the commit the space is at and the one it
	// is about to move to, before its first file changes: with the two,
	// FinishMove finishes a move that a crash cut short. An error stops the
	// join with nothing changed. The space is locked meanwhile.
	BeforeMove func(from, to string) error
	// Room, when set, says how many bytes may still be written where the space
	// is (false: not known). A move that would not leave joinSpare of them is
	// ErrNoRoom, with nothing changed.
	Room func() (free int64, ok bool)
}

// joinSpare is what a move of the files leaves free: the index grows with it.
const joinSpare = 16 << 20

// roomAsked is the free space from which the size of a move is looked at: with
// more, it is not worth two git commands. A move that fails after all is put
// right by FinishMove.
const roomAsked = 8 << 30

// ErrNoRoom: the disk has no room for the files a join would write.
var ErrNoRoom = errors.New("there is not enough free space on the disk for the files that came in")

// FetchRemote fetches the branch the space syncs with and returns its commit,
// "" when the repository has no such branch yet. Nothing of the space changes.
func (s *Space) FetchRemote(ctx context.Context) (string, error) {
	y, ctx, done, err := s.syncStart(ctx)
	if err != nil {
		return "", err
	}
	defer done()
	if err := s.syncFetch(ctx, y); err != nil {
		return "", s.syncStopped(err)
	}
	return y.repo.FindRemoteTip(ctx, y.branch)
}

// Join takes in what the last fetch brought and pushes nothing. In the result
// Pulled counts commits only when no base was given. The error is
// ErrBaseUnknown when the space does not have the base.
func (s *Space) Join(ctx context.Context, o JoinOptions) (SyncResult, error) {
	res := SyncResult{State: SyncEqual, Attempts: 1}
	o.NoServiceWrites = o.NoServiceWrites || s.noServiceWrites
	y, ctx, done, err := s.syncStart(ctx)
	if err != nil {
		return res, err
	}
	defer done()
	if err := s.syncFlush(); err != nil {
		return res, err
	}
	if err := s.joinPrefetch(ctx, y, o); err != nil {
		return res, s.syncStopped(err)
	}
	merged, err := s.syncJoin(ctx, y, o, &res)
	if err != nil {
		return res, s.syncStopped(err)
	}
	if merged {
		res.State = SyncMerged
	}
	if !o.NoServiceWrites {
		if err := s.syncFlush(); err != nil { // the repair of links after a join
			return res, err
		}
	}
	res.ConflictPages = conflictPages(res)
	res.Head, res.Tip, err = y.ends(ctx)
	return res, err
}

// moving is called with everything ready, before the first file changes.
func (o JoinOptions) moving(ctx context.Context, repo gitstore.Repository, from, to string) error {
	if o.Room != nil {
		if free, ok := o.Room(); ok && free < roomAsked {
			need, err := moveSize(ctx, repo, from, to)
			if err != nil {
				return err
			}
			if free < need+joinSpare {
				return ErrNoRoom
			}
		}
	}
	if o.BeforeMove == nil {
		return nil
	}
	return o.BeforeMove(from, to)
}

// moveSize is how many bytes a move of the files from one commit ("" for none)
// to another writes.
func moveSize(ctx context.Context, repo gitstore.Repository, from, to string) (int64, error) {
	var ids []string
	if from == "" {
		files, err := repo.ListTree(ctx, to)
		if err != nil {
			return 0, err
		}
		for _, f := range files {
			ids = append(ids, f.ID)
		}
	} else {
		raw, err := repo.DiffRaw(ctx, from, to)
		if err != nil {
			return 0, err
		}
		for _, c := range raw {
			if !zeroID(c.NewID) {
				ids = append(ids, c.NewID)
			}
		}
	}
	sizes, err := repo.BlobSizes(ctx, ids)
	if err != nil {
		return 0, err
	}
	var n int64
	for _, id := range ids {
		n += sizes[id]
	}
	return n, nil
}

// isCommitID reports whether s is a whole commit id, and no other name of one.
func isCommitID(s string) bool {
	return (len(s) == 40 || len(s) == 64) && strings.Trim(s, "0123456789abcdef") == ""
}

// joinPrefetch gets, for a clone that holds only some file contents, the ones
// the join reads, before anything is locked. A full clone needs none.
func (s *Space) joinPrefetch(ctx context.Context, y *syncer, o JoinOptions) error {
	ps, ok := gitstore.Partial(y.repo)
	if !ok || !ps.IsPartial(ctx) {
		return nil
	}
	head, tip, err := y.ends(ctx)
	if err != nil || head == "" || tip == "" || head == tip {
		return err
	}
	base := o.Base
	if base == "" {
		if base, err = y.repo.MergeBase(ctx, head, tip); err != nil || base == "" {
			return err // unrelated: the join says so
		}
	}
	if err := needCommit(ctx, y.repo, base); errors.Is(err, ErrBaseUnknown) {
		return nil // the join says so
	} else if err != nil {
		return err
	}
	var ids []string
	for _, to := range []string{head, tip} {
		raw, err := y.repo.DiffRaw(ctx, base, to)
		if err != nil {
			return err
		}
		for _, c := range raw {
			ids = append(ids, c.OldID, c.NewID)
		}
	}
	if err := ps.EnsureBlobs(ctx, ids, nil); err != nil {
		return syncNetError(err)
	}
	return nil
}

// syncStart begins a sync, a fetch or a join: one at a time. done ends it.
func (s *Space) syncStart(ctx context.Context) (y *syncer, c context.Context, done func(), err error) {
	if y = s.syn.Load(); y == nil {
		if s.rem.Load() != nil {
			return nil, nil, nil, ErrRemoteMode
		}
		return nil, nil, nil, ErrNoRemote
	}
	y.mu.Lock()
	if s.syn.Load() != y {
		y.mu.Unlock()
		return nil, nil, nil, ErrNoRemote
	}
	if s.evicted || s.cm == nil {
		y.mu.Unlock()
		return nil, nil, nil, errors.New("the space is evicted")
	}
	c, cancel := context.WithCancel(ctx)
	stop := context.AfterFunc(s.ctx, cancel)
	return y, c, func() { stop(); cancel(); y.mu.Unlock() }, nil
}

// syncStopped is err, or ErrClosed when the space was closed under it.
func (s *Space) syncStopped(err error) error {
	if s.ctx.Err() != nil {
		return ErrClosed
	}
	return err
}

// syncFlush commits what is pending.
func (s *Space) syncFlush() error {
	if s.evicted || s.cm == nil {
		return errors.New("the space is evicted")
	}
	if err := s.cm.Flush(); err != nil {
		var busy *gitstore.BusyError
		if errors.As(err, &busy) {
			return syncErr(SyncBusy, err, "%s", err.Error())
		}
		return syncErr(SyncOther, err, "could not commit the space's pending changes: %s", err.Error())
	}
	return nil
}

// syncFetch fetches the branch, once. A repository that has no such branch
// yet (new and empty) is not a failure: what the space has is pushed to it.
func (s *Space) syncFetch(ctx context.Context, y *syncer) error {
	if !y.partial {
		s.cm.runMu.Lock()
		defer s.cm.runMu.Unlock()
	}
	fetch := y.repo.Fetch
	if y.partial {
		ps, ok := gitstore.Partial(y.repo)
		if !ok {
			return errors.New("the repository backend has no partial clones")
		}
		fetch = ps.FetchFiltered
	}
	if err := fetch(ctx, y.branch, false); err != nil {
		if gitstore.IsNoBranch(err) {
			if y.repo.RemoteTip(ctx, y.branch) != "" {
				return syncErr(SyncNoBranch, err, "the repository has no branch %s any more", y.branch)
			}
			return nil
		}
		return syncNetError(err)
	}
	return nil
}

func (s *Space) syncPush(ctx context.Context, y *syncer) error {
	s.cm.runMu.Lock()
	defer s.cm.runMu.Unlock()
	return y.repo.Push(ctx, y.branch)
}

// ends are the space's commit and the fetched one, "" for one there is not. A
// git that was stopped has not said that there is none: taken for it, a join
// that did nothing would look like one that had nothing to do.
func (y *syncer) ends(ctx context.Context) (head, tip string, err error) {
	if head, err = y.repo.FindCommit(ctx, "HEAD"); err == nil {
		tip, err = y.repo.FindRemoteTip(ctx, y.branch)
	}
	return head, tip, err
}

// syncAhead says whether the space has commits the fetched branch lacks, and
// how many.
func (s *Space) syncAhead(ctx context.Context, y *syncer) (ahead int, need bool, err error) {
	head, tip, err := y.ends(ctx)
	switch {
	case err != nil:
		return 0, false, err
	case head == "":
		return 0, false, nil
	case tip == "":
		return 0, true, nil
	}
	ahead, _, err = y.repo.AheadBehind(ctx, y.branch)
	if err != nil {
		return 0, false, err
	}
	return ahead, ahead > 0, nil
}

// syncJoin takes in what the fetch brought: nothing to do when the space is
// ahead or equal, a fast-forward when it is behind, a merge when both moved.
// It reports whether a merge commit was made.
func (s *Space) syncJoin(ctx context.Context, y *syncer, o JoinOptions, res *SyncResult) (merged bool, err error) {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return false, ErrClosed
	}
	if s.rem.Load() != nil || s.syn.Load() != y {
		s.mu.Unlock()
		return false, ErrRemoteMode
	}
	// Nothing is pending and, with s.mu held, nothing arrives.
	if err := s.syncFlush(); err != nil {
		s.mu.Unlock()
		return false, err
	}
	s.cm.runMu.Lock()
	ids, all, merged, err := s.joinLocked(ctx, y, o, res)
	s.cm.runMu.Unlock()
	s.overran = errors.Is(err, context.DeadlineExceeded)
	s.unflushed = errors.As(err, new(*gitstore.FlushError))
	if err == nil || gitstore.IndexLocked(err) { // made, or not begun beside another git
		s.moveEnded()
	} else if ferr := s.finishNotedLocked(repairLimit); ferr != nil { // at once, or before the next change
		s.log.Error("a move of the space's files was cut short, and could not be put right yet", "error", ferr)
	}
	s.mu.Unlock()
	if err != nil {
		return false, err
	}
	if !o.NoServiceWrites && (len(ids) > 0 || all) {
		s.repairLinksAfterSync(ids, all)
	}
	return merged, nil
}

// repairLinksAfterSync puts right the links to pages that came in at other
// paths, as one change by the service; a failure is only logged, the next
// start repairs them.
func (s *Space) repairLinksAfterSync(ids []string, all bool) {
	if all {
		ids = nil
	}
	if _, err := mutate(s, Author{}, func(tx *txn) (struct{}, error) {
		_, err := s.repairStale(tx, ids)
		return struct{}{}, err
	}); err != nil {
		s.log.Warn("could not repair links after a sync", "error", err)
	}
}

// joinLocked runs under s.mu and the committer's run lock.
func (s *Space) joinLocked(ctx context.Context, y *syncer, o JoinOptions, res *SyncResult) (ids []string, all, merged bool, err error) {
	repo := y.repo
	if what, berr := repo.Busy(ctx); berr == nil && what != "" {
		return nil, false, false, syncErr(SyncBusy, nil, "the repository is in the middle of a %s", what)
	}
	head, tip, err := y.ends(ctx)
	if err != nil {
		return nil, false, false, err
	}
	if tip == "" || head == tip {
		return nil, false, false, nil
	}
	if head == "" {
		// A space with no history takes the repository's; files it holds that
		// are not the repository's stay.
		all, err := repo.TrackedFiles(ctx, tip)
		if err != nil {
			return nil, false, false, err
		}
		in := map[string]incomingFile{}
		for _, p := range all {
			if _, err := os.Lstat(filepath.Join(s.root, filepath.FromSlash(p))); err == nil {
				_, id, err := repo.ReadBlob(ctx, tip, p)
				if err != nil {
					return nil, false, false, err
				}
				in[p] = incomingFile{id: id}
			}
		}
		if err := s.refuseUntracked(ctx, repo, "", in); err != nil {
			return nil, false, false, err
		}
		if err := s.refuseCaseClash(ctx, y, tip); err != nil {
			return nil, false, false, err
		}
		if err := o.moving(ctx, repo, head, tip); err != nil {
			return nil, false, false, err
		}
		mctx, end := gitstore.MoveContext(ctx)
		defer end()
		if err := repo.ResetHard(mctx, tip); err != nil {
			return nil, false, false, syncErr(SyncOther, err, "could not take the repository's files: %s", err.Error())
		}
		res.Pulled++
		res.State = SyncPulled
		if _, err := s.idx.Sync(s.src, false); err != nil {
			s.log.Error("could not update the index after a sync", "error", err)
		}
		s.syncTypes()
		s.fillEditors()
		s.forgetAssetsDir()
		return nil, true, false, flushMoved(mctx, repo, all, false)
	}
	if o.Base != "" {
		return s.joinOnBase(ctx, y, o, head, tip, res)
	}
	ahead, behind, err := repo.AheadBehind(ctx, y.branch)
	if err != nil {
		return nil, false, false, err
	}
	switch {
	case behind == 0:
		return nil, false, false, nil // ahead or equal: nothing comes in
	case ahead == 0:
		ids, all, err := s.moveToTip(ctx, y, o, head, tip, res)
		if err != nil {
			return nil, false, false, err
		}
		res.Pulled += behind
		return ids, all, false, nil
	}
	base, err := repo.MergeBase(ctx, head, tip)
	if err != nil {
		return nil, false, false, err
	}
	if base == "" {
		return nil, false, false, syncErr(SyncUnrelated, nil, "the repository and the space have no history in common")
	}
	ids, all, _, err = s.mergeLocked(ctx, y, o, base, head, tip, res)
	if err != nil {
		return nil, false, false, err
	}
	res.Pulled += behind
	return ids, all, true, nil
}

// moveToTip moves the space from head to the fetched tip, whose files become
// the space's: nothing the space has beyond it is kept, so the caller has made
// sure there is nothing.
func (s *Space) moveToTip(ctx context.Context, y *syncer, o JoinOptions, head, tip string, res *SyncResult) (ids []string, all bool, err error) {
	repo := y.repo
	raw, err := repo.DiffRaw(ctx, head, tip)
	if err != nil {
		return nil, false, err
	}
	paths := make([]string, 0, len(raw))
	var changes []gitstore.Change
	in := map[string]incomingFile{}
	for _, c := range raw {
		changes = append(changes, gitstore.Change{Status: c.Status, Old: c.Old, New: c.New})
		paths = append(paths, c.New)
		if !zeroID(c.NewID) {
			in[c.New] = incomingFile{id: c.NewID, mode: c.NewMode}
		}
	}
	if err := s.refuseUntracked(ctx, repo, head, in); err != nil {
		return nil, false, err
	}
	if err := s.refuseCaseClash(ctx, y, tip); err != nil {
		return nil, false, err
	}
	// The fast-forward is a reset, which (unlike merge --ff-only) takes an
	// untracked file that is already what comes in; so that no change that
	// was not made through the space is lost, none may be there.
	if mod, merr := repo.ModifiedTracked(ctx); merr != nil {
		return nil, false, merr
	} else if len(mod) > 0 {
		sort.Strings(mod)
		return nil, false, dirtyErr(mod, "the space has changes that were not made through it (%s); commit or restore them first")
	}
	if err := o.moving(ctx, repo, head, tip); err != nil {
		return nil, false, err
	}
	// A move that has begun ends by itself: neither a cancel nor the end of the
	// caller's time stops git between two files.
	mctx, end := gitstore.MoveContext(ctx)
	defer end()
	if err := repo.ResetHard(mctx, tip); err != nil {
		return nil, false, syncErr(SyncDirty, err, "the space's files could not be moved to the repository's: %s", err.Error())
	}
	res.State = SyncPulled
	res.Changed += len(changes)
	ids, all = s.applyChanges(ctx, changes, nil)
	return ids, all, flushMoved(mctx, repo, paths, false)
}

// joinOnBase joins the tip and the space as two edits of an explicit base. How
// the commits of the two are related is never looked at: a repository that was
// set back to an earlier commit is an ancestor of what the space has, and still
// what it dropped has to go here too.
func (s *Space) joinOnBase(ctx context.Context, y *syncer, o JoinOptions, head, tip string, res *SyncResult) (ids []string, all, merged bool, err error) {
	repo := y.repo
	base := o.Base
	if err := needCommit(ctx, repo, base); err != nil {
		return nil, false, false, fmt.Errorf("%w: %s", err, base)
	}
	in, err := repo.DiffRaw(ctx, base, tip)
	if err != nil {
		return nil, false, false, err
	}
	if len(in) == 0 && !o.ToTip {
		return nil, false, false, nil // the tip is the base: nothing comes in
	}
	here, err := repo.DiffRaw(ctx, base, head)
	if err != nil {
		return nil, false, false, err
	}
	if len(in) == 0 && len(here) > 0 {
		return nil, false, false, nil
	}
	if len(here) == 0 {
		ids, all, err = s.moveToTip(ctx, y, o, head, tip, res)
		return ids, all, false, err
	}
	ids, all, merged, err = s.mergeLocked(ctx, y, o, base, head, tip, res)
	return ids, all, merged, err
}

// fstate is a path's blob and mode in one commit; id "" is no file.
type fstate struct{ id, mode string }

func zeroID(id string) bool { return strings.Trim(id, "0") == "" }

// pathDelta is what a path was at the merge base and what it is on one side.
type pathDelta struct{ base, now fstate }

func deltasOf(cs []gitstore.RawChange) map[string]pathDelta {
	m := make(map[string]pathDelta, len(cs))
	for _, c := range cs {
		var d pathDelta
		if !zeroID(c.OldID) {
			d.base = fstate{c.OldID, c.OldMode}
		}
		if !zeroID(c.NewID) {
			d.now = fstate{c.NewID, c.NewMode}
		}
		m[c.New] = d
	}
	return m
}

// mergeLocked merges the fetched tip into HEAD: three trees (base, ours,
// theirs), of which only the files that differ are looked at, and no file of
// the work tree is read. Ours is the space and theirs the repository, or with
// o.RemoteIsOurs the other way round. The merge is one commit with two
// parents; the work tree and the index follow it for the files it changed. A
// merge on an explicit base that comes to exactly what the tip has makes no
// commit: the space moves to the tip (merged is false).
func (s *Space) mergeLocked(ctx context.Context, y *syncer, o JoinOptions, base, head, tip string, res *SyncResult) (ids []string, all, merged bool, err error) {
	repo := y.repo
	// The files of the work tree change by the merge; changes that were not
	// made through the space would be lost.
	mod, err := repo.ModifiedTracked(ctx)
	if err != nil {
		return nil, false, false, err
	}
	if len(mod) > 0 {
		sort.Strings(mod)
		return nil, false, false, dirtyErr(mod, "the space has changes that were not made through it (%s); commit or restore them first")
	}
	oc, err := repo.DiffRaw(ctx, base, head)
	if err != nil {
		return nil, false, false, err
	}
	tc, err := repo.DiffRaw(ctx, base, tip)
	if err != nil {
		return nil, false, false, err
	}
	ours, theirs := deltasOf(oc), deltasOf(tc)
	if o.RemoteIsOurs {
		ours, theirs = theirs, ours
	}
	paths := make([]string, 0, len(ours)+len(theirs))
	for p := range ours {
		paths = append(paths, p)
	}
	for p := range theirs {
		if _, ok := ours[p]; !ok {
			paths = append(paths, p)
		}
	}
	sort.Strings(paths)

	// states of a path on the three sides.
	states := func(p string) (b, o, t fstate) {
		od, ho := ours[p]
		td, ht := theirs[p]
		switch {
		case ho:
			b = od.base
		case ht:
			b = td.base
		}
		o, t = b, b
		if ho {
			o = od.now
		}
		if ht {
			t = td.now
		}
		return
	}

	// here is what the space has at a path now: the side the merge is made on.
	here := func(p string) fstate {
		_, o1, t1 := states(p)
		if o.RemoteIsOurs {
			return t1
		}
		return o1
	}

	put := map[string]gitstore.MergePut{}
	var remove []string
	var fileConflicts []FileConflict
	var pagePaths []string
	final := map[string]fstate{} // the files that are not pages, as merged
	copies := map[string]fstate{}
	// copyFits reports whether neither side has another content at cp.
	copyFits := func(cp, id string) (bool, error) {
		for _, c := range []string{head, tip} {
			at, err := repo.BlobIDAt(ctx, c, cp)
			if errors.Is(err, gitstore.ErrNoSuchFile) {
				continue
			} else if err != nil {
				return false, err
			}
			if at != id {
				return false, nil
			}
		}
		return true, nil
	}
	var keepErr error
	keep := func(p string, at string, t fstate) {
		if t.mode == modeGitlink {
			// There is no file to put beside it, and a second submodule that
			// .gitmodules does not know breaks git's own commands.
			s.log.Warn("both sides moved a submodule; the space's stays, and the other is in the history", "path", p, "other", t.id)
			return
		}
		cp := conflictFilePath(p, t.id)
		for n := 2; ; n++ {
			// The copy of an earlier merge has the same name, and may have been
			// edited since.
			free, err := copyFits(cp, t.id)
			if err != nil {
				keepErr = err
				return
			}
			if free {
				break
			}
			cp = numberedCopy(p, t.id, n)
		}
		copies[cp] = t
		fileConflicts = append(fileConflicts, FileConflict{Path: at, CopyPath: cp})
	}
	for _, p := range paths {
		if isPagePath(p) {
			pagePaths = append(pagePaths, p)
			continue
		}
		_, o, t := states(p)
		_, ho := ours[p]
		_, ht := theirs[p]
		switch {
		case o == t || !ht:
			final[p] = o // the same, or only ours changed: ours stays
		case !ho:
			final[p] = t
		case t.id == "":
			final[p] = o // theirs deleted what ours changed: ours stays (a change beats a deletion)
		case o.id == "":
			final[p] = t // ours deleted what theirs changed
		default:
			final[p] = o
			keep(p, p, t)
		}
	}
	if o.RemoteIsOurs {
		// A file only theirs has at a name that differs only in case from one
		// ours has: ours keeps the name.
		byKey := map[string]string{}
		for p, f := range final {
			if _, o, _ := states(p); o.id != "" && f.id != "" {
				byKey[page.NameKey(p)] = p
			}
		}
		for _, p := range paths {
			f, ok := final[p]
			if _, o, _ := states(p); !ok || f.id == "" || o.id != "" {
				continue
			}
			if at := byKey[page.NameKey(p)]; at != "" {
				final[p] = fstate{}
				keep(p, at, f)
			}
		}
	}
	if keepErr != nil {
		return nil, false, false, keepErr
	}
	for _, p := range paths {
		if f, ok := final[p]; ok && f != here(p) {
			take(put, &remove, p, f)
		}
	}
	for cp, f := range copies {
		if f != here(cp) {
			take(put, &remove, cp, f)
		}
	}

	// The pages that differ, read by blob id in one command.
	want := map[string]bool{}
	for _, p := range pagePaths {
		b, o, t := states(p)
		for _, f := range []fstate{b, o, t} {
			if f.id != "" {
				want[f.id] = true
			}
		}
	}
	idList := make([]string, 0, len(want))
	for id := range want {
		idList = append(idList, id)
	}
	sort.Strings(idList)
	blobs, err := repo.ReadBlobsByID(ctx, idList)
	if err != nil {
		return nil, false, false, fmt.Errorf("could not read the pages that differ: %w", err)
	}
	var bp, op, tp []merge.Page
	for _, p := range pagePaths {
		b, o, t := states(p)
		if b.id != "" {
			bp = append(bp, merge.Page{Path: p, Data: blobs[b.id]})
		}
		if o.id != "" {
			op = append(op, merge.Page{Path: p, Data: blobs[o.id]})
		}
		if t.id != "" {
			tp = append(tp, merge.Page{Path: p, Data: blobs[t.id]})
		}
	}
	mres := merge.MergeWith(bp, op, tp, merge.Options{OursFirst: o.RemoteIsOurs, Used: func(id string) bool {
		// Of the pages the merge does not look at, which the space has too.
		return s.idx.HasID(id)
	}})

	// A path the merge made up (a conflict copy, a numbered name) may be one
	// a page has that the merge did not look at.
	affected := map[string]bool{}
	for _, p := range paths {
		affected[p] = true
	}
	taken := map[string]bool{}
	for p := range put {
		taken[page.NameKey(p)] = true
	}
	for _, pg := range mres.Pages {
		taken[page.NameKey(pg.Path)] = true
	}
	renamed := map[string]string{}
	for i := range mres.Pages {
		pg := &mres.Pages[i]
		if affected[pg.Path] {
			continue
		}
		q := pg.Path
		for n := 2; ; n++ {
			ex1, err := repo.ExistingPaths(ctx, head, []string{q})
			if err != nil {
				return nil, false, false, err
			}
			ex2, err := repo.ExistingPaths(ctx, tip, []string{q})
			if err != nil {
				return nil, false, false, err
			}
			if !ex1[q] && !ex2[q] {
				break
			}
			dir, file := path.Split(pg.Path)
			ext := path.Ext(file)
			cand := dir + page.NumberedStem(strings.TrimSuffix(file, ext), n) + ext
			for taken[page.NameKey(cand)] {
				n++
				cand = dir + page.NumberedStem(strings.TrimSuffix(file, ext), n) + ext
			}
			q = cand
		}
		if q != pg.Path {
			renamed[pg.Path] = q
			taken[page.NameKey(q)] = true
			pg.Path = q
		}
	}
	for i := range mres.Conflicts {
		c := &mres.Conflicts[i]
		if q, ok := renamed[c.CopyPath]; ok && c.CopyPath != "" {
			c.CopyPath = q
		}
		if q, ok := renamed[c.Path]; ok && c.Kind == merge.KindName {
			c.Path = q
		}
	}

	// What the merged pages are, against what the space has.
	atPath := map[string]merge.Page{}
	for _, pg := range mres.Pages {
		atPath[pg.Path] = pg
	}
	for _, pg := range mres.Pages {
		_, o, t := states(pg.Path)
		if !affected[pg.Path] {
			o, t = fstate{}, fstate{}
		}
		sum := gitstore.BlobID(pg.Data)
		mode := o.mode
		if mode == "" {
			mode = t.mode
		}
		if h := here(pg.Path); affected[pg.Path] && h.id != "" && sum == h.id && validMode(mode) == validMode(h.mode) {
			continue // the space has it as it is
		}
		f := gitstore.MergePut{Mode: validMode(mode)}
		if want[sum] {
			f.ID = sum // one side's, as it is: the blob is in the repository
		} else {
			f.Data = pg.Data
		}
		put[pg.Path] = f
	}
	for _, p := range pagePaths {
		if here(p).id != "" {
			if _, ok := atPath[p]; !ok {
				remove = append(remove, p)
			}
		}
	}
	sort.Strings(remove)

	if len(put) > 0 {
		tree, err := repo.ListTree(ctx, head)
		if err != nil {
			return nil, false, false, fmt.Errorf("could not list the space's files: %w", err)
		}
		fixCaseClashes(tree, put, remove, &mres, &res.Conflicts)
		inBase := func(p string) bool { // of a path of paths or of tree
			b, _, _ := states(p)
			return b.id != "" || !affected[p]
		}
		has := make(map[string]bool, len(tree))
		for _, e := range tree {
			has[e.Path] = true
		}
		// The copy that made way on a device before, when the server's file was as
		// in the base: nobody touched it and the server does not have it.
		earlier := func(p string) string {
			b, _, now := states(p)
			if !o.RemoteIsOurs || !affected[p] || b.id == "" || now.id != "" {
				return ""
			}
			for n := 1; ; n++ {
				cp := numberedCopy(p, b.id, n)
				if !has[cp] {
					return ""
				}
				if cb, server, dev := states(cp); affected[cp] && cb.id == "" && server.id == "" && dev == b {
					return cp
				}
			}
		}
		if remove, err = s.makeWayForFolders(ctx, repo, tree, paths, inBase, earlier, put, remove, &mres, &fileConflicts); err != nil {
			return nil, false, false, err
		}
	}
	in := make(map[string]incomingFile, len(put))
	for p, f := range put {
		in[p] = incomingFile{id: f.ID, data: f.Data, mode: f.Mode}
	}
	if err := s.refuseUntracked(ctx, repo, head, in); err != nil {
		return nil, false, false, err
	}

	if o.Base != "" {
		same, err := s.mergesToTip(ctx, repo, head, tip, put, remove)
		if err != nil {
			return nil, false, false, err
		}
		if same {
			ids, all, err := s.moveToTip(ctx, y, o, head, tip, res)
			if err == nil {
				// What ours decided is told, though theirs left nothing.
				res.Conflicts = append(res.Conflicts, mres.Conflicts...)
				res.FileConflicts = append(res.FileConflicts, fileConflicts...)
			}
			return ids, all, false, err
		}
	}

	// A merge that changes nothing here (theirs made what ours has) is still a
	// commit, so that the repository sees both sides joined.
	pages := len(put) + len(remove)
	author, committer := s.cm.git.identities(Author{})
	msg := "Merge changes from the repository"
	if n := len(mres.Conflicts) + len(fileConflicts); n > 0 {
		msg += fmt.Sprintf(" (%d conflict(s) kept as copies)", n)
	}
	commit, err := repo.CommitMerge(ctx, tip, put, remove, msg, author, committer, func(c string) error { return o.moving(ctx, repo, head, c) })
	if err != nil {
		return nil, false, false, syncErr(SyncOther, err, "could not make the merge: %s", err.Error())
	}
	res.Changed += pages
	res.Conflicts = append(res.Conflicts, mres.Conflicts...)
	res.FileConflicts = append(res.FileConflicts, fileConflicts...)
	ids, all = s.applyDelta(ctx, repo, head, commit)
	mctx, end := gitstore.MoveContext(ctx)
	defer end()
	if err := flushMoved(mctx, repo, append(slices.Collect(maps.Keys(put)), remove...), false); err != nil {
		return nil, false, false, err
	}
	s.log.Info("merged the repository's changes", "pages", pages, "conflicts", len(mres.Conflicts)+len(fileConflicts))
	return ids, all, true, nil
}

// mergesToTip reports whether head with put and remove applied is, file for
// file, what the tip has.
func (s *Space) mergesToTip(ctx context.Context, repo gitstore.Repository, head, tip string, put map[string]gitstore.MergePut, remove []string) (bool, error) {
	raw, err := repo.DiffRaw(ctx, head, tip)
	if err != nil {
		return false, err
	}
	want := deltasOf(raw)
	after := make(map[string]fstate, len(put)+len(remove))
	for _, p := range remove {
		after[p] = fstate{}
	}
	for p, f := range put {
		id, mode := f.ID, f.Mode
		if id == "" {
			id = gitstore.BlobID(f.Data)
		}
		if mode == "" {
			mode = "100644"
		}
		after[p] = fstate{id, mode}
	}
	if len(after) != len(want) {
		return false, nil
	}
	for p, d := range want {
		if f, ok := after[p]; !ok || f != d.now {
			return false, nil
		}
	}
	return true, nil
}

// take makes a path what t is: put it, or take it out.
func take(put map[string]gitstore.MergePut, remove *[]string, p string, t fstate) {
	if t.id == "" {
		*remove = append(*remove, p)
		return
	}
	put[p] = gitstore.MergePut{ID: t.id, Mode: validMode(t.mode)}
}

// modeGitlink is the mode of a submodule: its id is a commit of another
// repository, not a content of this one.
const modeGitlink = "160000"

func validMode(m string) string {
	switch m {
	case "100755", "120000", modeGitlink:
		return m
	}
	return ""
}

// conflictFilePath is where theirs of a file that is not a page is kept next
// to ours: its name, then " (conflict copy xxxxxxx)" with the start of its
// blob id (so the same copy always has the same name), then its extension.
func conflictFilePath(p, id string) string { return numberedCopy(p, id, 1) }

// numberedCopy is conflictFilePath for the nth copy that needs a name of its own.
func numberedCopy(p, id string, n int) string {
	dir, file := path.Split(p)
	ext := path.Ext(file)
	stem := strings.TrimSuffix(file, ext)
	if stem == "" {
		stem, ext = file, ""
	}
	stem += " (conflict copy " + id[:min(7, len(id))] + ")"
	if n > 1 {
		stem = page.NumberedStem(stem, n)
	}
	return dir + stem + ext
}

// IsCopyOf reports whether cp is a name that a conflict copy of the file p, which
// is not a page, gets when its content is the blob id.
func IsCopyOf(cp, p, id string) bool {
	one := numberedCopy(p, id, 1)
	ext := path.Ext(one)
	return strings.HasPrefix(cp, strings.TrimSuffix(one, ext)) && strings.HasSuffix(cp, ext) && path.Dir(cp) == path.Dir(p)
}

// conflictPages counts the pages and files that had a conflict.
func conflictPages(r SyncResult) int {
	seen := map[string]bool{}
	for _, c := range r.Conflicts {
		if c.ID == "" {
			seen[c.Path] = true
		} else {
			seen[c.ID] = true
		}
	}
	for _, f := range r.FileConflicts {
		seen[f.Path] = true
	}
	return len(seen)
}

// incomingFile is a file the work tree is about to get: its blob id (or its
// content, when it has none yet) and mode.
type incomingFile struct {
	id, mode string
	data     []byte
}

// refuseUntracked stops a sync that would overwrite a file of the work tree
// that no commit has (head is the commit the work tree is at, "" for none): a
// file the person dropped in the folder. The same content is fine. Nothing is
// changed when it refuses.
func (s *Space) refuseUntracked(ctx context.Context, repo gitstore.Repository, head string, in map[string]incomingFile) error {
	var hit []string
	for p := range in {
		if _, err := os.Lstat(filepath.Join(s.root, filepath.FromSlash(p))); err == nil {
			hit = append(hit, p)
		}
	}
	for d := range foldersOf(maps.Keys(in)) { // a file where a folder comes
		if fi, err := os.Lstat(filepath.Join(s.root, filepath.FromSlash(d))); err == nil && !fi.IsDir() {
			hit = append(hit, d)
		}
	}
	if len(hit) == 0 {
		return nil
	}
	sort.Strings(hit)
	// On a file system that ignores case, the file found may be another name
	// of a tracked file (Notes.md for notes.md): look it up by the name it
	// has on disk, so a rename that changes only case, or a clash the case
	// check refuses, is not taken for a file that no commit has.
	onDisk := make(map[string]string, len(hit))
	look := make([]string, 0, len(hit))
	dirs := map[string]map[string]string{}
	for _, p := range hit {
		d := diskName(s.root, p, dirs)
		onDisk[p] = d
		look = append(look, d)
	}
	tracked := map[string]bool{}
	if head != "" {
		var err error
		if tracked, err = repo.ExistingPaths(ctx, head, look); err != nil {
			return err
		}
	}
	var clash []string
	for _, p := range hit {
		f, isFile := in[p]
		abs := filepath.Join(s.root, filepath.FromSlash(p))
		fi, err := os.Lstat(abs)
		isDir := err == nil && fi.IsDir()
		if isDir && f.mode == modeGitlink {
			continue // the folder stays as it is
		}
		if tracked[onDisk[p]] {
			if !isDir {
				continue // a tracked file: its changes are looked at elsewhere
			}
			// A file takes the place of a folder: git takes away all that is in it.
			es, err := repo.ListTreeUnder(ctx, head, onDisk[p])
			if err != nil {
				return err
			}
			has := make(map[string]bool, len(es))
			for _, e := range es {
				has[e.Path] = true
			}
			other, err := otherFileIn(s.root, onDisk[p], has)
			if err != nil {
				return err
			}
			if other != "" {
				clash = append(clash, other)
			}
			continue
		}
		if fi, err := os.Lstat(abs); isFile && err == nil && fi.Mode().IsRegular() && f.mode != "120000" {
			if data, err := os.ReadFile(abs); err == nil {
				id := f.id
				if id == "" {
					id = gitstore.BlobID(f.data)
				}
				if gitstore.BlobID(data) == id {
					continue
				}
			}
		}
		clash = append(clash, p)
	}
	if len(clash) > 0 {
		return dirtyErr(clash, "files in the space that no commit has would be overwritten (%s); move them away first")
	}
	return nil
}

// otherFileIn is a file in the folder dir of root that is not one of has, nor one
// the system leaves everywhere; "" when there is none.
func otherFileIn(root, dir string, has map[string]bool) (other string, err error) {
	err = filepath.WalkDir(filepath.Join(root, filepath.FromSlash(dir)), func(file string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		rel, err := filepath.Rel(root, file)
		if err != nil {
			return err
		}
		if rel = filepath.ToSlash(rel); !has[rel] && !nobodysFile(rel) {
			other = rel
			return fs.SkipAll
		}
		return nil
	})
	return other, err
}

// diskName is rel with its last element spelled as the directory spells it,
// when the two differ only in case; rel itself otherwise. dirs keeps, per
// directory read, its names by their lower case form (an exact name maps to
// itself), so each directory is read once per call and each look is a lookup.
func diskName(root, rel string, dirs map[string]map[string]string) string {
	dir, base := path.Split(rel)
	names, ok := dirs[dir]
	if !ok {
		entries, _ := os.ReadDir(filepath.Join(root, filepath.FromSlash(dir)))
		names = make(map[string]string, 2*len(entries))
		for _, e := range entries {
			names[e.Name()] = e.Name()
			if k := strings.ToLower(e.Name()); names[k] == "" {
				names[k] = e.Name()
			}
		}
		dirs[dir] = names
	}
	if n, ok := names[base]; ok && n == base {
		return rel
	}
	if n := names[strings.ToLower(base)]; n != "" {
		return dir + n
	}
	return rel
}

// foldsCase reports whether the space's files are on a file system that
// ignores case (found out once, with a file in the space's state folder).
func (y *syncer) foldsCase(s *Space) bool {
	if y.insensitive != nil {
		return y.insensitive()
	}
	y.foldOnce.Do(func() {
		f, err := os.CreateTemp(s.stateDir, "CaseProbe-")
		if err != nil {
			return
		}
		name := f.Name()
		f.Close()
		defer os.Remove(name)
		low := filepath.Join(filepath.Dir(name), strings.ToLower(filepath.Base(name)))
		_, err = os.Lstat(low)
		y.folds = err == nil
	})
	return y.folds
}

// refuseCaseClash stops a move of the work tree to the commit when its tree has
// two paths that differ only in case and the files are on a file system that
// would make one overwrite the other.
func (s *Space) refuseCaseClash(ctx context.Context, y *syncer, commit string) error {
	if !y.foldsCase(s) {
		return nil
	}
	all, err := y.repo.TrackedFiles(ctx, commit)
	if err != nil {
		return err
	}
	seen := make(map[string]string, len(all))
	for _, p := range all {
		k := page.NameKey(p)
		if q, ok := seen[k]; ok && q != p {
			return syncErr(SyncCase, nil, "the repository has %s and %s, which differ only in case, and this computer's files cannot hold both", q, p)
		}
		seen[k] = p
	}
	for d := range foldersOf(slices.Values(all)) {
		if q, ok := seen[page.NameKey(d)]; ok {
			return syncErr(SyncCase, nil, "the repository has the file %s and the folder %s, which differ only in case, and this computer's files cannot hold both", q, d)
		}
	}
	return nil
}

// foldersOf is every folder that holds one of the paths, however deep.
func foldersOf(paths iter.Seq[string]) map[string]bool {
	dirs := map[string]bool{}
	for p := range paths {
		for d := path.Dir(p); d != "." && !dirs[d]; d = path.Dir(d) {
			dirs[d] = true
		}
	}
	return dirs
}

// fixCaseClashes renames a file the merge puts when its path differs only in
// case from another path of the merged tree (a page of ours the merge did not
// look at, or another file it puts): the later one gets a numbered name, as
// the merge numbers two pages at one path, and a name conflict is noted. A
// file system that ignores case would otherwise let one overwrite the other.
// ours is the tree the merge is made on.
func fixCaseClashes(ours []gitstore.TreeEntry, put map[string]gitstore.MergePut, remove []string, mres *merge.Result, conflicts *[]merge.Conflict) {
	gone := make(map[string]bool, len(remove))
	for _, p := range remove {
		gone[p] = true
	}
	fold := make(map[string]string, len(ours)+len(put))
	for _, e := range ours {
		if !gone[e.Path] {
			fold[page.NameKey(e.Path)] = e.Path
		}
	}
	ids := map[string]string{}
	for _, pg := range mres.Pages {
		ids[pg.Path] = pg.ID
	}
	paths := make([]string, 0, len(put))
	for p := range put {
		paths = append(paths, p)
	}
	sort.Strings(paths)
	renamed := map[string]string{}
	for _, p := range paths {
		if q, ok := fold[page.NameKey(p)]; !ok || q == p {
			fold[page.NameKey(p)] = p
			continue
		}
		dir, file := path.Split(p)
		ext := path.Ext(file)
		stem := strings.TrimSuffix(file, ext)
		if stem == "" {
			stem, ext = file, ""
		}
		np := p
		for n := 2; ; n++ {
			np = dir + page.NumberedStem(stem, n) + ext
			if _, taken := fold[page.NameKey(np)]; !taken {
				break
			}
		}
		put[np] = put[p]
		delete(put, p)
		fold[page.NameKey(np)] = np
		renamed[p] = np
		*conflicts = append(*conflicts, merge.Conflict{Kind: merge.KindName, ID: ids[p], Path: np, Ours: p, Theirs: np})
	}
	if len(renamed) == 0 {
		return
	}
	for i := range mres.Pages {
		if q, ok := renamed[mres.Pages[i].Path]; ok {
			mres.Pages[i].Path = q
		}
	}
	for i := range mres.Conflicts {
		c := &mres.Conflicts[i]
		if q, ok := renamed[c.Path]; ok {
			c.Path = q
		}
		if q, ok := renamed[c.CopyPath]; ok {
			c.CopyPath = q
		}
	}
}

// makeWayForFolders moves each file aside that has the name of a folder of the
// merged tree, which no tree can hold: one side has the file and the other the
// folder. Names are compared as a file system that ignores case does, but a
// file and a folder that the base had both, on one that does not, stay. ours is
// the tree the merge is made on, paths what differs. earlier is the copy of such a
// file that this one takes the place of, "" for none. It returns remove with what
// else has to go.
func (s *Space) makeWayForFolders(ctx context.Context, repo gitstore.Repository, ours []gitstore.TreeEntry, paths []string, inBase func(p string) bool, earlier func(p string) string,
	put map[string]gitstore.MergePut, remove []string, mres *merge.Result, files *[]FileConflict) ([]string, error) {
	gone := make(map[string]bool, len(remove))
	for _, p := range remove {
		gone[p] = true
	}
	here := make(map[string]bool, len(ours))
	merged := make(map[string]gitstore.MergePut, len(ours)+len(put))
	for _, e := range ours {
		here[e.Path] = true
		if !gone[e.Path] {
			merged[e.Path] = gitstore.MergePut{ID: e.ID, Mode: validMode(e.Mode)}
		}
	}
	maps.Copy(merged, put)
	exact := foldersOf(maps.Keys(merged))
	folders := make(map[string]bool, len(exact)) // by NameKey
	for d := range exact {
		folders[page.NameKey(d)] = true
	}
	var clash []string
	for p := range merged {
		if folders[page.NameKey(p)] {
			clash = append(clash, p)
		}
	}
	if len(clash) == 0 {
		return remove, nil
	}
	sort.Strings(clash)
	was := map[string]bool{} // the folders of the base, by NameKey
	for d := range foldersOf(func(yield func(string) bool) {
		for _, e := range ours {
			if inBase(e.Path) && !yield(e.Path) {
				return
			}
		}
		for _, p := range paths {
			if inBase(p) && !yield(p) {
				return
			}
		}
	}) {
		was[page.NameKey(d)] = true
	}
	taken := make(map[string]string, len(merged))
	for p := range merged {
		taken[page.NameKey(p)] = p
	}
	for _, p := range clash {
		if !exact[p] && was[page.NameKey(p)] && (here[p] || slices.Contains(paths, p)) && inBase(p) {
			continue
		}
		f := merged[p]
		isPage := isPagePath(p) && f.Mode != "120000" && f.Mode != modeGitlink
		var pageID string
		if isPage {
			data := f.Data
			if f.ID != "" {
				blobs, err := repo.ReadBlobsByID(ctx, []string{f.ID})
				if err != nil {
					return nil, fmt.Errorf("could not read %s: %w", p, err)
				}
				data = blobs[f.ID]
			}
			pageID = page.Parse(data).Meta().ID()
			private, err := withPublishOf(data, nil)
			if err != nil {
				return nil, fmt.Errorf("could not write the header of %s: %w", p, err)
			}
			if !bytes.Equal(private, data) {
				f.ID, f.Data = "", private
			}
		}
		id := f.ID
		if id == "" {
			id = gitstore.BlobID(f.Data)
		}
		if !isPage {
			if q := earlier(p); q != "" && !folders[page.NameKey(q)] {
				remove = append(remove, q)
				delete(merged, q)
				delete(taken, page.NameKey(q))
			}
		}
		// A name nothing has, or that has the very same file already.
		var np string
		for n := 1; ; n++ {
			if np = numberedCopy(p, id, n); isPage {
				dir, file := path.Split(p)
				ext := path.Ext(file)
				np = dir + page.NumberedStem(page.FileStem(strings.TrimSuffix(file, ext)+merge.CopySuffix), n) + ext
			}
			k := page.NameKey(np)
			q, ok := taken[k]
			if !folders[k] && (!ok || q == np && merged[np].ID == id && merged[np].Mode == f.Mode) {
				taken[k] = np
				break
			}
		}
		delete(put, p)
		if here[p] && !gone[p] {
			remove = append(remove, p)
		}
		if _, ok := merged[np]; !ok {
			put[np], merged[np] = f, f
		}

		for i := range mres.Conflicts {
			c := &mres.Conflicts[i]
			if c.Path == p {
				c.Path = np
			}
			if c.CopyPath == p {
				c.CopyPath = np
			}
		}
		told := false
		for i := range *files {
			c := &(*files)[i]
			if c.Path == p {
				c.Path = np
			}
			if c.CopyPath == p {
				c.CopyPath, told = np, true
			}
		}
		switch {
		case isPage:
			mres.Conflicts = append(mres.Conflicts, merge.Conflict{Kind: merge.KindName, ID: pageID, Path: np, Ours: p, Theirs: np})
		case !told:
			*files = append(*files, FileConflict{Path: p, CopyPath: np})
		}
	}
	sort.Strings(remove)
	return remove, nil
}
