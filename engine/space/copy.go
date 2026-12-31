package space

// What a copy of a server's space needs of the engine beside Join and Apply
// (docs/design/milestones/server-spaces-offline.md, 1.4; client/copies is the
// loop that uses it): which files differ from a commit, a commit of a part of
// them, a move of the files that a crash cut short, and what in the folder no
// commit has.

import (
	"bufio"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"maps"
	"os"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// TreeChange is a file that differs between two commits. An ID is the file's
// blob id, "" when there is no file; a Mode is git's ("100644").
type TreeChange struct {
	Path           string
	OldID, OldMode string
	NewID, NewMode string
}

// Deleted reports whether the file is gone.
func (c TreeChange) Deleted() bool { return c.NewID == "" }

// IsPage reports whether the file is a page.
func (c TreeChange) IsPage() bool { return isPagePath(c.Path) }

func treeChanges(raw []gitstore.RawChange) []TreeChange {
	out := make([]TreeChange, 0, len(raw))
	for _, c := range raw {
		t := TreeChange{Path: c.New}
		if !zeroID(c.OldID) {
			t.OldID, t.OldMode = c.OldID, c.OldMode
		}
		if !zeroID(c.NewID) {
			t.NewID, t.NewMode = c.NewID, c.NewMode
		}
		out = append(out, t)
	}
	return out
}

// ChangesSince commits what is pending and says which files of the space
// differ from commit, and the space's commit they were compared at. Nothing is
// read but folders. How the two commits are related does not matter.
// ErrBaseUnknown when the space does not have commit.
func (s *Space) ChangesSince(ctx context.Context, commit string) (head string, changes []TreeChange, err error) {
	if err := s.syncFlush(); err != nil {
		return "", nil, err
	}
	repo, err := s.cm.git.git()
	if err != nil {
		return "", nil, err
	}
	if err := needCommit(ctx, repo, commit); err != nil {
		return "", nil, err
	}
	if head, err = repo.FindCommit(ctx, "HEAD"); err != nil {
		return "", nil, err
	} else if head == "" {
		return "", nil, errors.New("the space has no commit")
	}
	if head == commit {
		return head, nil, nil
	}
	raw, err := repo.DiffRaw(ctx, commit, head)
	if err != nil {
		return "", nil, err
	}
	return head, treeChanges(raw), nil
}

// AllFiles commits what is pending and names every file of the space, each as if
// it were new.
func (s *Space) AllFiles(ctx context.Context) ([]TreeChange, error) {
	if err := s.syncFlush(); err != nil {
		return nil, err
	}
	repo, err := s.cm.git.git()
	if err != nil {
		return nil, err
	}
	head, err := repo.FindCommit(ctx, "HEAD")
	if err != nil {
		return nil, err
	}
	files, err := repo.ListTree(ctx, head)
	if err != nil {
		return nil, err
	}
	out := make([]TreeChange, 0, len(files))
	for _, f := range files {
		if f.Type == "blob" {
			out = append(out, TreeChange{Path: f.Path, NewID: f.ID, NewMode: f.Mode})
		}
	}
	return out, nil
}

// CutCommit makes a commit whose tree is base's with changes made to it, and
// returns its id. The space does not move and no branch has the commit; it is
// on the disk when CutCommit returns.
func (s *Space) CutCommit(ctx context.Context, base string, changes []TreeChange) (string, error) {
	if s.evicted || s.cm == nil {
		return "", errors.New("the space is evicted")
	}
	put := map[string]gitstore.MergePut{}
	var remove []string
	for _, c := range changes {
		if c.Deleted() {
			remove = append(remove, c.Path)
		} else {
			put[c.Path] = gitstore.MergePut{ID: c.NewID, Mode: c.NewMode}
		}
	}
	author, committer := s.cm.git.identities(Author{})
	repo, err := s.cm.git.git()
	if err != nil {
		return "", err
	}
	return repo.CommitOn(ctx, base, put, remove, "Changes on their way to the server", author, committer)
}

// AppliedIn is FindApplied in the history of tip, a commit the space has,
// after since: it looks at nothing the space has beside. "" when no commit
// there says it applied change, and when since is not in that history (an
// apply made on it would not be either).
func (s *Space) AppliedIn(ctx context.Context, change, since, tip string) (string, error) {
	if s.evicted || s.cm == nil {
		return "", errors.New("the space is evicted")
	}
	if !changeRe.MatchString(change) {
		return "", refuseApply(ErrApplyChange, "")
	}
	if !isCommitID(since) || !isCommitID(tip) {
		return "", ErrBaseUnknown
	}
	repo, err := s.cm.git.git()
	if err != nil {
		return "", err
	}
	if in, err := repo.IsAncestor(ctx, since, tip); err != nil || !in {
		return "", err
	}
	return findApplied(ctx, repo, change, since, tip)
}

// HasInHistory reports whether commit is tip or before it. A commit the space
// does not have is not.
func (s *Space) HasInHistory(ctx context.Context, commit, tip string) (bool, error) {
	if s.evicted || s.cm == nil {
		return false, errors.New("the space is evicted")
	}
	if !isCommitID(commit) || !isCommitID(tip) {
		return false, nil
	}
	repo, err := s.cm.git.git()
	if err != nil {
		return false, err
	}
	return repo.IsAncestor(ctx, commit, tip)
}

// CommonBase is the best common ancestor of the space's commit and tip, "" when
// there is none.
func (s *Space) CommonBase(ctx context.Context, tip string) (string, error) {
	repo, err := s.cm.git.git()
	if err != nil {
		return "", err
	}
	head, err := repo.FindCommit(ctx, "HEAD")
	if err != nil || head == "" || !isCommitID(tip) {
		return "", err
	}
	return repo.MergeBase(ctx, head, tip)
}

// KeepHead puts the space's commit under a local ref of its own, so that it can
// be found when the space has moved away from it.
func (s *Space) KeepHead(ctx context.Context) error {
	if s.evicted || s.cm == nil {
		return errors.New("the space is evicted")
	}
	repo, err := s.cm.git.git()
	if err != nil {
		return err
	}
	head, err := repo.FindCommit(ctx, "HEAD")
	if err != nil || head == "" {
		return err
	}
	_, err = repo.KeepUnpushed(ctx, head, s.now())
	return err
}

// Readable reports whether the space has commit, its folders, and the contents
// named by ids: whether a commit made here is still whole after a crash. An
// error is that this could not be found out.
func (s *Space) Readable(ctx context.Context, commit string, ids []string) (bool, error) {
	repo, err := s.cm.git.git()
	if err != nil {
		return false, err
	}
	no := func(err error) (bool, error) {
		if gitstore.Answered(err) {
			return false, nil
		}
		return false, err
	}
	if err := needCommit(ctx, repo, commit); errors.Is(err, ErrBaseUnknown) {
		return false, nil
	} else if err != nil {
		return no(err)
	}
	head, err := repo.FindCommit(ctx, "HEAD")
	if err != nil {
		return no(err)
	}
	if _, err := repo.DiffRaw(ctx, head, commit); err != nil {
		return no(err)
	}
	ps, ok := gitstore.Partial(repo)
	if !ok {
		return true, nil
	}
	missing, err := ps.MissingBlobs(ctx, ids)
	if err != nil {
		return no(err)
	}
	return len(missing) == 0, nil
}

// needCommit is ErrBaseUnknown when the repository does not have commit, and
// another error when Git did not say.
func needCommit(ctx context.Context, repo gitstore.Repository, commit string) error {
	if !isCommitID(commit) {
		return ErrBaseUnknown
	}
	at, err := repo.FindCommit(ctx, commit)
	if err == nil && at == "" {
		return ErrBaseUnknown
	}
	return err
}

// BlobSizes are the sizes of the contents named by ids.
func (s *Space) BlobSizes(ctx context.Context, ids []string) (map[string]int64, error) {
	return s.cm.git.r().BlobSizes(ctx, ids)
}

// ReadBlobs are the contents named by ids, held in memory.
func (s *Space) ReadBlobs(ctx context.Context, ids []string) (map[string][]byte, error) {
	return s.cm.git.r().ReadBlobsByID(ctx, ids)
}

// CopyBlob writes the contents named by id to w.
func (s *Space) CopyBlob(ctx context.Context, id string, w io.Writer) error {
	return s.cm.git.r().CatBlob(ctx, id, w)
}

// Loose are the files of the folder that differ from the space's commit, or
// that no commit has, ignored ones too: what a removal of the folder would lose
// beside the commits. A repository inside the folder is one name that ends in
// "/". What the space itself has not committed yet is committed first.
func (s *Space) Loose(ctx context.Context) ([]string, error) {
	if err := s.syncFlush(); err != nil {
		return nil, err
	}
	s.cm.runMu.Lock()
	defer s.cm.runMu.Unlock()
	repo, err := s.cm.git.git()
	if err != nil {
		return nil, err
	}
	return looseFiles(ctx, repo)
}

func looseFiles(ctx context.Context, repo gitstore.Repository) ([]string, error) {
	mod, err := repo.ModifiedTracked(ctx)
	if err != nil {
		return nil, err
	}
	un, err := repo.UntrackedAll(ctx)
	if err != nil {
		return nil, err
	}
	out := append(mod, slices.DeleteFunc(un, nobodysFile)...)
	sort.Strings(out)
	return out, nil
}

// nobodysFile reports whether a file that no commit has is one that the system
// or this package leaves in a folder, not a person.
func nobodysFile(p string) bool {
	name := strings.ToLower(path.Base(p))
	switch name {
	case ".ds_store", "thumbs.db", "ehthumbs.db", "desktop.ini", ".directory", "icon\r":
		return true
	}
	if strings.HasPrefix(name, "._") || strings.HasPrefix(name, ".nfs") || strings.HasPrefix(name, ".fuse_hidden") {
		return true
	}
	mine, _ := path.Match(tempPattern, name)
	return mine
}

// Remains looks at a space that is not open, which st keeps and whose state
// folder is stateDir, for what a removal would lose: whether its tree differs from
// commit's, or it holds files that no commit has or changes not committed yet.
// "" when there is nothing. What cannot be found out is something.
func Remains(ctx context.Context, st gitstore.Store, stateDir, commit string) string {
	if own, ok := st.(gitstore.Unsent); ok {
		if why := Unfinished(stateDir); why != "" {
			return why
		}
		switch left, err := own.Unsent(ctx); {
		case err != nil:
			return "what the copy has not sent cannot be read"
		case len(left) > 0:
			return "the copy has changes that were not sent"
		}
		return ""
	}
	if why := StateClean(stateDir); why != "" {
		return why
	}
	repo, ok := gitstore.AsRepository(st)
	if !ok {
		return "what the copy has not sent cannot be found out"
	}
	head := repo.Head(ctx)
	if head == "" || !isCommitID(commit) || repo.CommitOf(ctx, commit) == "" {
		return "the commits of the copy cannot be read"
	}
	raw, err := repo.DiffRaw(ctx, commit, head)
	if err != nil {
		return "the commits of the copy cannot be compared"
	}
	if len(raw) > 0 {
		return "the copy has changes that were not sent"
	}
	loose, err := looseFiles(ctx, repo)
	if err != nil {
		return "the files of the copy cannot be looked at"
	}
	if len(loose) > 0 {
		return "the copy has files that no commit has"
	}
	return ""
}

// Contents is a mark of all that is in a space, which st keeps in the folder
// root: the commit it
// is at, and every file that differs from it or that no commit has, by content.
// Two that are equal were made of the same words.
func Contents(ctx context.Context, st gitstore.Store, root string) (string, error) {
	if own, ok := st.(gitstore.Unsent); ok {
		return own.Mark(ctx)
	}
	repo, ok := gitstore.AsRepository(st)
	if !ok {
		return "", gitstore.ErrNoRepository
	}
	head, err := repo.FindCommit(ctx, "HEAD")
	if err != nil {
		return "", err
	}
	loose, err := looseFiles(ctx, repo)
	if err != nil {
		return "", err
	}
	all := sha256.New()
	fmt.Fprintf(all, "%s\n", head)
	add := func(p string) error {
		file := filepath.Join(root, filepath.FromSlash(p))
		fi, err := os.Lstat(file)
		if errors.Is(err, fs.ErrNotExist) {
			fmt.Fprintf(all, "%q gone\n", p)
			return nil
		} else if err != nil {
			return err
		}
		sum := sha256.New()
		switch {
		case fi.Mode()&fs.ModeSymlink != 0:
			to, err := os.Readlink(file)
			if err != nil {
				return err
			}
			io.WriteString(sum, to)
		case fi.Mode().IsRegular():
			f, err := os.Open(file)
			if err != nil {
				return err
			}
			_, err = io.Copy(sum, f)
			f.Close()
			if err != nil {
				return err
			}
		}
		fmt.Fprintf(all, "%q %v %x\n", p, fi.Mode(), sum.Sum(nil))
		return nil
	}
	for _, p := range loose {
		if !strings.HasSuffix(p, "/") {
			if err := add(p); err != nil {
				return "", err
			}
			continue
		}
		if err := filepath.WalkDir(filepath.Join(root, filepath.FromSlash(p)), func(file string, d fs.DirEntry, err error) error {
			if err != nil || d.IsDir() {
				return err
			}
			rel, err := filepath.Rel(root, file)
			if err != nil {
				return err
			}
			return add(filepath.ToSlash(rel))
		}); err != nil {
			return "", err
		}
	}
	return hex.EncodeToString(all.Sum(nil)), nil
}

// CommitOutside commits these files as they are in the folder: files that a
// join found in its way (SyncError.Paths), changed or put there by something
// else than the space. They are the person's as much as what they typed.
func (s *Space) CommitOutside(ctx context.Context, paths []string) error {
	if err := s.syncFlush(); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return ErrClosed
	}
	s.cm.runMu.Lock()
	defer s.cm.runMu.Unlock()
	return s.cm.git.commitOutside(ctx, paths, s.log)
}

// commitOutside is CommitOutside with the locks held, or before there are any.
func (g *gitRepo) commitOutside(ctx context.Context, paths []string, log *slog.Logger) error {
	if len(paths) == 0 {
		return nil
	}
	author, committer := g.identities(Author{})
	repo, err := g.git()
	if err != nil {
		return err
	}
	made, err := repo.CommitPaths(ctx, paths, commitMessage, author, committer)
	if err != nil {
		return syncErr(SyncOther, err, "could not commit files changed outside PetalBook: %s", err.Error())
	}
	if made {
		log.Info("committed files changed outside PetalBook", "files", len(paths))
	}
	return nil
}

// FinishMove puts right a move of the space's files that a join began and a
// crash, or a full disk, cut short. from is the commit the space was at, to the
// one JoinOptions.BeforeMove was told ("" when it was told none: then no file
// was touched). It reports whether the space is at to now, or at a commit made
// on top of it; if not, the space is as it was before the join, which is to be
// made again.
//
// A move stopped part way leaves the branch at from, some files as to has them
// and the rest as from has them. After a power cut the branch may be at to and
// the files not (move.go), so they are looked at there too, and an index that was
// damaged is made anew. A file that is neither was changed by something else
// since: it is kept, and committed on top of the commit the space is at. One that
// is the beginning of what it has at from or to was being written by git when the
// disk was full or the process ended, and is no change (writtenInPart). Nor is
// one that is not there, of those the move writes: git takes the old file away
// first. When to is lost it cannot be said which those are, and no file that is
// not there is taken for deleted.
//
// Without an error all of it is on the disk, and what the caller noted of the
// move may go.
//
// When the files cannot be moved to to, they are put back too. An error is that
// they are neither here nor there still: another git is at work (SyncBusy), a
// person has a merge going in the folder (SyncBusy), or a file cannot be written.
func (s *Space) FinishMove(ctx context.Context, from, to string) (done bool, err error) {
	y, ctx, end, err := s.syncStart(ctx)
	if err != nil {
		return false, err
	}
	defer end()
	repo := y.repo
	// With the run lock no git of this space is at work.
	s.cm.runMu.Lock()
	if err = noGitLocks(ctx, repo, s.now()); err == nil {
		err = mendIndex(ctx, repo, s.log) // or nothing can be committed below
	}
	s.cm.runMu.Unlock()
	if err != nil {
		return false, err
	}
	if err := s.syncFlush(); err != nil {
		return false, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return false, ErrClosed
	}
	if err := s.syncFlush(); err != nil {
		return false, err
	}
	s.cm.runMu.Lock()
	defer s.cm.runMu.Unlock()
	o := finishing{limit: gitstore.MoveLimit, back: s.overran, again: s.unflushed, locks: func() error { return noGitLocks(ctx, repo, s.now()) }}
	s.overran = false
	done, touched, _, err := s.cm.git.finishMove(ctx, repo, from, to, o, s.log)
	s.unflushed = err != nil && (o.again || errors.As(err, new(*gitstore.FlushError)))
	if touched {
		s.filesMoved()
	}
	return done, err
}

// mendIndex makes the index anew when a power cut damaged it (Store.MendIndex).
func mendIndex(ctx context.Context, repo gitstore.Repository, log *slog.Logger) error {
	made, err := repo.MendIndex(ctx)
	if err != nil {
		return syncErr(SyncOther, err, "the repository's index is damaged and could not be made anew: %s", err.Error())
	}
	if made {
		log.Warn("the index of the space's repository was damaged when a move of its files was cut short; it was made anew from the last commit")
	}
	return nil
}

// filesMoved brings what is known of the files in line with them after a move
// that was cut short has been put right. Hold mu.
func (s *Space) filesMoved() {
	if _, err := s.idx.Sync(s.src, false); err != nil {
		s.log.Error("could not update the index after finishing a move", "error", err)
	}
	s.syncTypes()
	s.fillEditors()
	s.forgetAssetsDir()
}

// errGitAtWork is the cause of the error of noGitLocks.
var errGitAtWork = errors.New("a lock of git is there")

// noGitLocks removes the locks a git that is gone left, and fails while there
// is one that may be of a git at work.
func noGitLocks(ctx context.Context, repo gitstore.Repository, now time.Time) error {
	left, err := repo.StaleGitLocks(ctx, now)
	if err == nil && len(left) > 0 {
		err = syncErr(SyncBusy, errGitAtWork, "another git may still be at work in the repository (%s)", left[0])
	}
	return err
}

// finishing says how finishMove is to go about it.
type finishing struct {
	// limit is the time for all of it. A move that takes all of it is taken
	// back, for which there is repairLimit once more.
	limit time.Duration
	back  bool // the move is taken back, not made to its end
	again bool // the flush before this one failed, or may have (Space.unflushed)
	// pending are the files, and folders, that were changed and are not
	// committed: they are the change's, however they look.
	pending []string
	// leave: what a person changed is left as it is and not committed.
	leave bool
	locks func() error // fails while there is a lock of another git
}

// finishMove is FinishMove for one that has made sure that nothing else is at
// work on the files. touched says whether files may have changed; left are,
// beside an error, the files that may be neither as they were nor anybody's
// edit: nothing may be written or committed there. Without an error the files are
// on the disk, and the note may go.
func (g *gitRepo) finishMove(all context.Context, repo gitstore.Repository, from, to string, o finishing, log *slog.Logger) (done, touched bool, left []string, err error) {
	ctx, cancel := context.WithTimeout(all, o.limit)
	defer cancel()
	merr := mendIndex(ctx, repo, log)
	h, err := g.lookHalfway(ctx, repo, from, to, o, log)
	if merr != nil { // which files are the move's is known all the same
		return false, false, h.restore, merr
	}
	if err != nil {
		return false, false, h.restore, err
	}
	if done, touched, left, err = g.putRight(ctx, all, repo, from, to, h, o, log); err != nil {
		return done, touched, left, err
	}
	at := h.head
	if done && at == from {
		at = to
	}
	if h.removeEmptyFolders(g.dir, at, o.pending) {
		touched = true
	}
	if ctx.Err() != nil { // what took all of the time is done
		more, end := context.WithTimeout(all, repairLimit)
		defer end()
		ctx = more
	}
	return done, touched, nil, flushMoved(ctx, repo, h.files, o.again)
}

// putRight does what finishMove found is to be done.
func (g *gitRepo) putRight(ctx, all context.Context, repo gitstore.Repository, from, to string, h halfway, o finishing, log *slog.Logger) (done, touched bool, left []string, err error) {
	asWas := len(h.restore) == 0 && len(h.keep) == 0
	if asWas && len(h.index) == 0 {
		return h.done, false, nil, nil
	}
	// Putting files back would end a merge that a person has going, and what
	// that left in the files would be committed as their edit.
	if what, err := repo.Busy(ctx); err != nil {
		return false, false, h.restore, err
	} else if what != "" {
		return false, false, h.restore, syncErr(SyncBusy, nil, "the repository is in the middle of a %s", what)
	}
	if h.onward && !o.back && !asWas {
		repo.Touch(h.restore)
		// Git takes away only what the index has: an old file that came back is not
		// in the new one.
		rerr := repo.ResetIndex(ctx, h.head, h.index)
		if rerr == nil {
			rerr = repo.ResetHard(ctx, to)
		}
		if rerr == nil {
			log.Info("finished a move of the space's files that was cut short", "files", len(h.restore))
			return true, true, nil, nil
		}
		if err := o.locks(); err != nil {
			return false, true, h.restore, err
		}
		if errors.Is(rerr, context.DeadlineExceeded) {
			back, end := context.WithTimeout(all, repairLimit)
			defer end()
			ctx = back
		}
		// A file of it cannot be written: a filter that fails (Git LFS without its
		// server), a content that is not there. It may be so for long, and the
		// space is of use as it was.
		log.Warn("a move of the space's files cannot be made; it is taken back", "error", rerr)
		if h, err = g.lookHalfway(ctx, repo, from, to, o, log); err != nil {
			return h.done, true, h.restore, err
		}
	}
	// Only these paths: what else is staged is a person's. What one staged at
	// these and has not in the file is not looked for: it goes.
	if err := repo.Restore(ctx, h.head, h.restore, h.index); err != nil {
		if err := o.locks(); err != nil {
			return false, !asWas, h.restore, err
		}
		if asWas {
			return false, false, nil, syncErr(SyncOther, err, "could not put the index of the space's files back: %s", err.Error())
		}
		err = syncErr(SyncOther, err, "could not put the space's files back: %s", err.Error())
		after, lerr := g.lookHalfway(ctx, repo, from, to, o, log)
		if lerr != nil {
			return false, true, h.restore, err
		}
		return false, true, after.restore, err
	}
	what := "took back a move of the space's files that was cut short"
	if h.done {
		what = "put right the space's files after a move whose end was not all on the disk"
	}
	log.Info(what, "files", len(h.restore), "kept as changed outside", len(h.keep), "in the index", len(h.index))
	if o.leave {
		return h.done, !asWas, nil, nil
	}
	err = g.commitOutside(ctx, h.keep, log)
	var skipped *gitstore.SkippedError
	if errors.As(err, &skipped) {
		// Not for git to hold (a folder where a file was): a person has to look,
		// and the next sync says so. Trying again changes nothing.
		log.Warn("files changed outside PetalBook could not be committed", "paths", skipped.Paths)
		err = nil
	}
	return h.done, !asWas, nil, err
}

// halfway is what a move that was cut short left.
type halfway struct {
	head          string
	done          bool // the branch is at to, or past it, whatever the files are
	onward        bool // the move can be made to its end: nobody's file is in its way
	restore, keep []string
	// index are the files of the move that git finds changed: it had written the
	// new index and not moved the branch, or the other way round the old index
	// came back. Left so, the index would stage a change that nobody made, and no
	// sync would go over it.
	index []string
	files []string // all that were looked at: those of the move, and the changed ones
	ids   *knownIDs
}

// removeEmptyFolders removes the folders that git made, or emptied, for files of
// the move that commit, where the space is now, does not have. A folder with
// anything in it stays, and so does one that commit has, or that is pending.
// It reports whether it removed any.
func (h halfway) removeEmptyFolders(root, commit string, pending []string) (removed bool) {
	stay, dirs := map[string]bool{".": true}, map[string]bool{}
	up := func(d string, into map[string]bool) {
		for ; d != "." && !into[d]; d = path.Dir(d) {
			into[d] = true
		}
	}
	for _, p := range pending {
		up(p, stay)
	}
	for _, p := range h.files {
		if id, known := h.ids.at[commit][p]; known && id == "" {
			up(path.Dir(p), dirs)
		} else {
			up(path.Dir(p), stay) // empty when a person deleted what was in it
		}
	}
	// In reverse order a folder comes after those in it.
	for _, d := range slices.Backward(slices.Sorted(maps.Keys(dirs))) {
		if stay[d] {
			continue
		}
		if fi, blocked, err := lstatIn(root, d); err == nil && blocked == "" && fi.IsDir() && removeIn(root, d) == nil {
			removed = true
		}
	}
	return removed
}

// lookHalfway finds out how far the move from from to to came, but for the files
// that are pending. It changes nothing. Beside an error restore are the files
// that the move may have changed.
func (g *gitRepo) lookHalfway(ctx context.Context, repo gitstore.Repository, from, to string, o finishing, log *slog.Logger) (h halfway, err error) {
	pending := o.pending
	head, err := repo.FindCommit(ctx, "HEAD")
	if err != nil {
		return h, err
	}
	if from != "" { // else the space had no commit yet
		if err := needCommit(ctx, repo, from); err != nil {
			return h, err
		}
	}
	if head == "" {
		return h, ErrBaseUnknown
	}
	h.head = head
	known := false
	if err := needCommit(ctx, repo, to); err == nil {
		known = true
	} else if !errors.Is(err, ErrBaseUnknown) {
		return h, err
	}
	if known && head != from {
		at, err := repo.IsAncestor(ctx, to, head)
		if err != nil {
			return h, err
		}
		if at {
			// to is behind the space. The space went there, unless to was
			// behind from already and the space went on from from.
			ahead := from == ""
			if !ahead {
				if ahead, err = repo.IsAncestor(ctx, from, to); err != nil {
					return h, err
				}
			}
			if !ahead {
				on, err := repo.IsAncestor(ctx, from, head)
				if err != nil {
					return h, err
				}
				ahead = !on
			}
			h.done = ahead // its files may not have come to the disk: they are looked at
		}
	}

	// What the move changes comes first, so that it is known when the rest cannot
	// be found out.
	ids := &knownIDs{Repository: repo, at: map[string]map[string]string{from: {}, head: {}}, modes: map[string]map[string]string{from: {}, head: {}}, links: map[string]bool{}}
	ours := changeContent{commits: []string{from}, written: map[string][]string{}}
	seen := map[string]bool{}
	var files, written []string // written are the files that to has other than from
	if known && to != from {
		ids.at[to], ids.modes[to] = map[string]string{}, map[string]string{}
		ours.commits = append(ours.commits, to)
		changes, err := changesBetween(ctx, repo, from, to)
		if err != nil {
			return h, err
		}
		for _, c := range changes {
			if isPending(c.Path, pending) {
				continue
			}
			for commit := range ids.at {
				ids.note(commit, c.Path, c.OldID, c.OldMode)
			}
			ids.note(to, c.Path, c.NewID, c.NewMode)
			ids.noteLinks(c)
			ours.written[c.Path] = []string{""} // git takes the old file away, then writes the new one
			if !c.Deleted() && c.NewMode != modeGitlink {
				written = append(written, c.Path)
			}
			seen[c.Path] = true
			files = append(files, c.Path)
		}
	}
	h.restore = files
	if head != from {
		changes, err := changesBetween(ctx, repo, from, head)
		if err != nil {
			return h, err
		}
		for _, c := range changes {
			if _, ok := ids.at[from][c.Path]; !ok {
				ids.note(from, c.Path, c.OldID, c.OldMode)
				if known {
					ids.note(to, c.Path, c.OldID, c.OldMode)
				}
			}
			ids.note(head, c.Path, c.NewID, c.NewMode)
			ids.noteLinks(c)
		}
	}
	mod, err := repo.ModifiedTracked(ctx)
	if err != nil {
		return h, err
	}
	modified := map[string]bool{}
	for _, p := range mod {
		if isPending(p, pending) {
			continue
		}
		modified[p] = true
		if !seen[p] {
			seen[p] = true
			files = append(files, p)
			if !known {
				ours.written[p] = []string{""}
			}
		}
	}
	h.restore = files
	files = slices.Sorted(slices.Values(files))
	byGit := &gitWrites{ids: ids, root: g.dir, named: seen, modified: modified}
	if err := byGit.look(ctx, files); err != nil {
		return h, err
	}
	restore, keep, err := splitForRecovery(ctx, ids, g.dir, head, ours, files, byGit, log)
	if err != nil {
		return h, err
	}
	for _, p := range files {
		if _, ok := ours.written[p]; ok && modified[p] {
			h.index = append(h.index, p)
		}
	}
	h.restore, h.keep, h.files, h.ids = restore, keep, files, ids
	h.onward = known && head == from && len(h.keep) == 0 && len(pending) == 0 && !byGit.blocked
	for _, p := range written {
		if !h.onward {
			break
		}
		// git makes room for a file without asking.
		others, err := byGit.othersIn(p)
		if err != nil {
			return h, err
		}
		h.onward = !others
	}
	return h, nil
}

// changesBetween are the files that differ between two commits; from may be "",
// for no commit.
func changesBetween(ctx context.Context, repo gitstore.Repository, from, to string) ([]TreeChange, error) {
	if from != "" {
		raw, err := repo.DiffRaw(ctx, from, to)
		return treeChanges(raw), err
	}
	files, err := repo.ListTree(ctx, to)
	var out []TreeChange
	for _, f := range files {
		if f.Type != "tree" {
			out = append(out, TreeChange{Path: f.Path, NewID: f.ID, NewMode: f.Mode})
		}
	}
	return out, err
}

// isPending reports whether p is one of these files, or in one of these folders.
func isPending(p string, pending []string) bool {
	return slices.ContainsFunc(pending, func(q string) bool { return p == q || strings.HasPrefix(p, q+"/") })
}

// gitWrites is what splitForRecovery has to know of files that git itself was
// writing, taking away, or making folders for.
type gitWrites struct {
	ids       *knownIDs
	root      string
	named     map[string]bool   // the files that are looked at
	checkedIn map[string]string // the blob ids of the files as git would take them in, where known
	modified  map[string]bool   // the files that git finds changed
	// blocked, which splitForRecovery sets: something of a person's is where a
	// folder was, and git would take it away to put the folder back.
	blocked bool
	// writing are, for a change that is taken back, the files that git was
	// putting back; the others are never of its writing.
	writing map[string]bool
}

// kindMoved reports whether the file, whose content is what commit has, has the
// mode of another end of the move: the executable bit, or that it is a link.
// Whether the file system has such modes git knows (modified).
func (w *gitWrites) kindMoved(commit, p string, fi fs.FileInfo) bool {
	want := w.ids.modes[commit][p]
	var is string
	switch m := fi.Mode(); {
	case m&fs.ModeSymlink != 0:
		is = "120000"
	case m.IsRegular() && m&0o100 != 0:
		is = "100755"
	case m.IsRegular():
		is = "100644"
	}
	if !w.modified[p] || is == "" || want == "" || want == is {
		return false
	}
	for _, at := range w.ids.modes {
		if at[p] == is {
			return true
		}
	}
	return false
}

// look asks git what the files that are there would be in a commit: line ends
// and filters make what is on the disk differ from what a commit has.
func (w *gitWrites) look(ctx context.Context, files []string) error {
	var there []string
	for _, p := range files {
		if fi, blocked, err := lstatIn(w.root, p); err == nil && blocked == "" && fi.Mode().IsRegular() {
			there = append(there, p)
		}
	}
	var err error
	if w.checkedIn, err = w.ids.CheckedIn(ctx, there); err != nil {
		if ctx.Err() != nil {
			return err
		}
		w.checkedIn = nil // a filter fails: the files are compared as they are
	}
	return nil
}

// contents are the blob ids the file has in the commits of the move.
func (w *gitWrites) contents(ctx context.Context, p string) []string {
	var out []string
	for commit, at := range w.ids.at {
		if _, known := at[p]; !known && w.writing[p] {
			at[p], _ = w.ids.Repository.BlobIDAt(ctx, commit, p)
		}
		if id := at[p]; id != "" && !w.ids.links[id] && !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}

// inPart reports whether the file is one of its contents, as a checkout writes
// it, up to where the writing ended (writtenInPart).
func (w *gitWrites) inPart(ctx context.Context, p string) (bool, error) {
	file := filepath.Join(w.root, filepath.FromSlash(p))
	ids := w.contents(ctx, p)
	if len(ids) == 0 {
		return false, nil
	}
	// The usual state after a power cut, and the beginning of any content: git,
	// which takes a process for each file, is not asked.
	if ok, err := onlyZeros(file); err != nil || ok {
		return ok, err
	}
	if ok, err := writtenInPart(file, ids, func(id string, to io.Writer) error { return w.ids.CatBlob(ctx, id, to) }); err != nil || ok {
		return ok, err
	}
	for _, id := range ids {
		ok, err := writtenInPart(file, []string{id}, func(id string, to io.Writer) error { return w.ids.CatCheckedOut(ctx, id, p, to) })
		if ok || ctx.Err() != nil {
			return ok, err
		}
		// An error is a filter that fails: it cannot be said, and is an edit.
	}
	return false, nil
}

// onlyZeros reports whether a file holds nothing, or nothing but zeros.
func onlyZeros(file string) (bool, error) {
	f, err := os.Open(file)
	if err != nil {
		return false, err
	}
	defer f.Close()
	c := &beginning{of: bufio.NewReader(f)}
	err = c.end()
	return !c.differs, err
}

// isLink reports whether id, what commit has at p, is a submodule.
func (w *gitWrites) isLink(ctx context.Context, commit, p, id string) (bool, error) {
	if link, ok := w.ids.links[id]; ok {
		return link, nil
	}
	es, err := w.ids.ListTreeUnder(ctx, commit, p)
	if err != nil {
		return false, err
	}
	w.ids.links[id] = len(es) == 1 && es[0].Path == p && es[0].Mode == modeGitlink
	return w.ids.links[id], nil
}

// othersIn reports whether p is a folder that holds a file which neither end of
// the move has: git would take it away with the folder.
func (w *gitWrites) othersIn(p string) (bool, error) {
	fi, blocked, err := lstatIn(w.root, p)
	if errors.Is(err, fs.ErrNotExist) || err == nil && (blocked != "" || !fi.IsDir()) {
		return false, nil
	} else if err != nil {
		return false, err
	}
	other, err := otherFileIn(w.root, p, w.named)
	return other != "", err
}

// knownIDs is a Store that knows the blob ids of some paths at some commits, so
// that a recovery of many files asks git for the others only.
type knownIDs struct {
	gitstore.Repository
	at    map[string]map[string]string // commit -> path -> id, "" for no file
	modes map[string]map[string]string // the same for the modes
	links map[string]bool              // whether an id is a submodule's commit
}

func (k *knownIDs) note(commit, p, id, mode string) {
	k.at[commit][p], k.modes[commit][p] = id, mode
}

func (k *knownIDs) noteLinks(c TreeChange) {
	k.links[c.OldID] = c.OldMode == modeGitlink
	k.links[c.NewID] = c.NewMode == modeGitlink
}

func (k *knownIDs) BlobIDAt(ctx context.Context, commit, p string) (string, error) {
	if id, ok := k.at[commit][p]; ok {
		if id == "" {
			return "", gitstore.ErrNoSuchFile
		}
		return id, nil
	}
	if commit == "" {
		return "", gitstore.ErrNoSuchFile
	}
	return k.Repository.BlobIDAt(ctx, commit, p)
}
