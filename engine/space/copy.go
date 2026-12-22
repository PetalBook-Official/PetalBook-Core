package space

// What a copy of a server's space needs of the engine beside Join and Apply
// (docs/design/milestones/server-spaces-offline.md, 1.4; client/copies is the
// loop that uses it): which files differ from a commit, a commit of a part of
// them, a move of the files that a crash cut short, and what in the folder no
// commit has.

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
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
	repo := s.cm.git.r()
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
	repo := s.cm.git.r()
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
	return s.cm.git.r().CommitOn(ctx, base, put, remove, "Changes on their way to the server", author, committer)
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
	repo := s.cm.git.r()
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
	return s.cm.git.r().IsAncestor(ctx, commit, tip)
}

// CommonBase is the best common ancestor of the space's commit and tip, "" when
// there is none.
func (s *Space) CommonBase(ctx context.Context, tip string) (string, error) {
	repo := s.cm.git.r()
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
	repo := s.cm.git.r()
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
	repo := s.cm.git.r()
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
func needCommit(ctx context.Context, repo gitstore.Store, commit string) error {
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
	return looseFiles(ctx, s.cm.git.r())
}

func looseFiles(ctx context.Context, repo gitstore.Store) ([]string, error) {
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

// Remains looks at a space that is not open, whose folder is root and state
// folder stateDir, for what a removal would lose: whether its tree differs from
// commit's, or it holds files that no commit has or changes not committed yet.
// "" when there is nothing. What cannot be found out is something.
func Remains(ctx context.Context, root, stateDir, commit string) string {
	if why := StateClean(stateDir); why != "" {
		return why
	}
	repo := gitstore.Open(gitstore.Options{Dir: root})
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

// Contents is a mark of all that is in the folder root of a space: the commit it
// is at, and every file that differs from it or that no commit has, by content.
// Two that are equal were made of the same words.
func Contents(ctx context.Context, root string) (string, error) {
	repo := gitstore.Open(gitstore.Options{Dir: root})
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
	made, err := g.r().CommitPaths(ctx, paths, commitMessage, author, committer)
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
// and the rest as from has them. A file that is neither was changed by
// something else since: it is kept, and committed on top of from. One that is
// the beginning of what it has at from or to was being written by git when the
// disk was full or the process ended, and is no change (writtenInPart). Nor is
// one that is not there, of those the move writes: git takes the old file away
// first. When to is lost it cannot be said which those are, and no file that is
// not there is taken for deleted.
func (s *Space) FinishMove(ctx context.Context, from, to string) (done bool, err error) {
	y, ctx, end, err := s.syncStart(ctx)
	if err != nil {
		return false, err
	}
	defer end()
	repo := y.repo
	// With the run lock no git of this space is at work.
	s.cm.runMu.Lock()
	err = noGitLocks(ctx, repo, s.now())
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
	done, touched, err := s.cm.git.finishMove(ctx, repo, from, to, s.log)
	if touched {
		s.filesMoved()
	}
	return done, err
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

// noGitLocks removes the locks a git that is gone left, and fails while there
// is one that may be of a git at work.
func noGitLocks(ctx context.Context, repo gitstore.Store, now time.Time) error {
	left, err := repo.StaleGitLocks(ctx, now)
	if err == nil && len(left) > 0 {
		err = syncErr(SyncBusy, nil, "another git may still be at work in the repository (%s)", left[0])
	}
	return err
}

// finishMove is FinishMove for one that has made sure that nothing else is at
// work on the files, and that nothing is pending. touched says whether files
// may have changed.
func (g *gitRepo) finishMove(ctx context.Context, repo gitstore.Store, from, to string, log *slog.Logger) (done, touched bool, err error) {
	head, err := repo.FindCommit(ctx, "HEAD")
	if err != nil {
		return false, false, err
	}
	if err := needCommit(ctx, repo, from); err != nil {
		return false, false, err
	}
	if head == "" {
		return false, false, ErrBaseUnknown
	}
	known := false
	if err := needCommit(ctx, repo, to); err == nil {
		known = true
	} else if !errors.Is(err, ErrBaseUnknown) {
		return false, false, err
	}
	if known && head != from {
		at, err := repo.IsAncestor(ctx, to, head)
		if err != nil {
			return false, false, err
		}
		if at {
			// to is behind the space. The space went there, unless to was
			// behind from already and the space went on from from.
			ahead, err := repo.IsAncestor(ctx, from, to)
			if err != nil {
				return false, false, err
			}
			on, err := repo.IsAncestor(ctx, from, head)
			if err != nil {
				return false, false, err
			}
			if ahead || !on {
				return true, false, nil
			}
		}
	}

	files, err := repo.ModifiedTracked(ctx)
	if err != nil {
		return false, false, err
	}
	ids := &knownIDs{Store: repo, at: map[string]map[string]string{from: {}, head: {}}}
	ours := changeContent{commits: []string{from}, written: map[string][]string{}}
	seen := map[string]bool{}
	for _, p := range files {
		seen[p] = true
		if !known {
			ours.written[p] = []string{""}
		}
	}
	if known && to != from {
		ids.at[to] = map[string]string{}
		ours.commits = append(ours.commits, to)
		raw, err := repo.DiffRaw(ctx, from, to)
		if err != nil {
			return false, false, err
		}
		for _, c := range treeChanges(raw) {
			for commit := range ids.at {
				ids.at[commit][c.Path] = c.OldID
			}
			ids.at[to][c.Path] = c.NewID
			ours.written[c.Path] = []string{""} // git takes the old file away, then writes the new one
			if !seen[c.Path] {
				seen[c.Path] = true
				files = append(files, c.Path)
			}
		}
	}
	if head != from {
		raw, err := repo.DiffRaw(ctx, from, head)
		if err != nil {
			return false, false, err
		}
		for _, c := range treeChanges(raw) {
			if _, ok := ids.at[from][c.Path]; !ok {
				ids.at[from][c.Path] = c.OldID
				if known {
					ids.at[to][c.Path] = c.OldID
				}
			}
			ids.at[head][c.Path] = c.NewID
		}
	}
	sort.Strings(files)
	partOf := func(p string) []string {
		var out []string
		for _, at := range ids.at {
			if id := at[p]; id != "" && !slices.Contains(out, id) {
				out = append(out, id)
			}
		}
		return out
	}
	restore, keep, err := splitForRecovery(ctx, ids, g.dir, head, ours, files, partOf, log)
	if err != nil {
		return false, false, err
	}
	if len(restore) == 0 && len(keep) == 0 {
		return false, false, nil
	}
	if known && head == from && len(keep) == 0 {
		if err := repo.ResetHard(ctx, to); err != nil {
			return false, true, syncErr(SyncOther, err, "could not finish moving the space's files: %s", err.Error())
		}
		log.Info("finished a move of the space's files that was cut short", "files", len(restore))
		return true, true, nil
	}
	if err := repo.Discard(ctx, head, restore); err != nil {
		return false, true, syncErr(SyncOther, err, "could not put the space's files back: %s", err.Error())
	}
	log.Info("took back a move of the space's files that was cut short", "files", len(restore), "kept as changed outside", len(keep))
	return false, true, g.commitOutside(ctx, keep, log)
}

// knownIDs is a Store that knows the blob ids of some paths at some commits, so
// that a recovery of many files asks git for the others only.
type knownIDs struct {
	gitstore.Store
	at map[string]map[string]string // commit -> path -> id, "" for no file
}

func (k *knownIDs) BlobIDAt(ctx context.Context, commit, p string) (string, error) {
	if id, ok := k.at[commit][p]; ok {
		if id == "" {
			return "", gitstore.ErrNoSuchFile
		}
		return id, nil
	}
	return k.Store.BlobIDAt(ctx, commit, p)
}
