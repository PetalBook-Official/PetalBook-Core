package space

// Moving the attachments of a space into its attachment repository (docs/api.md
// "POST …/remote/assets/move"). The space supplies what only it can: the list
// of the files of assets/ at the current commit, and the commit that takes
// assets/ out of the space's repository, made with the space's writes held and
// only after the caller has checked that the attachment repository has every
// file.

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/osfile"
)

// SwitchMessage is the message of the commit that takes assets/ out of the
// space's repository.
const SwitchMessage = "Move the attachments to their own repository"

// SpaceAsset is a file of assets/ at the current commit.
type SpaceAsset struct {
	Rel  string // below assets/
	ID   string // the content id
	Path string // where the file is in the work tree
	Size int64
}

// AssetsAtHead lists the files of assets/ the space's repository has at its
// current commit and the work tree has. A file the commit has and the work
// tree lacks is an error: it could not be copied. A space that follows no remote
// commits what is pending first.
func (s *Space) AssetsAtHead(ctx context.Context) ([]SpaceAsset, error) {
	if r := s.rem.Load(); r != nil {
		return s.assetsAtHead(ctx, r.repo)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	repo, err := s.ownRepoLocked()
	if err != nil {
		return nil, err
	}
	return s.assetsAtHead(ctx, repo)
}

// ownRepoLocked is the repository of a space that follows no remote, with what a
// change left unfinished or uncommitted committed. Hold mu.
func (s *Space) ownRepoLocked() (gitstore.Repository, error) {
	if s.closed {
		return nil, ErrClosed
	}
	if s.evicted || s.cm == nil {
		return nil, unavailable(nil, "the space has no files here right now")
	}
	if err := s.mayChangeLocked(); err != nil {
		return nil, err
	}
	if err := s.cm.Flush(); err != nil {
		return nil, err
	}
	return s.cm.git.git()
}

func (s *Space) assetsAtHead(ctx context.Context, repo gitstore.Repository) ([]SpaceAsset, error) {
	head := repo.Head(ctx)
	if head == "" {
		return nil, nil
	}
	es, err := repo.ListTreeUnder(ctx, head, AssetsDir)
	if err != nil {
		return nil, err
	}
	out := make([]SpaceAsset, 0, len(es))
	for _, e := range es {
		rel, ok := strings.CutPrefix(e.Path, AssetsDir+"/")
		if !ok || e.Type != "blob" || e.Mode == "120000" {
			continue
		}
		p := filepath.Join(s.root, filepath.FromSlash(e.Path))
		fi, err := os.Lstat(p)
		if err != nil || !fi.Mode().IsRegular() {
			return nil, fmt.Errorf("%s is in the repository but not on disk as a file; the move cannot copy it", e.Path)
		}
		out = append(out, SpaceAsset{Rel: rel, ID: e.ID, Path: p, Size: fi.Size()})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Rel < out[j].Rel })
	return out, nil
}

// SwitchAssets takes assets/ out of the space's repository, with the writes of
// the space held. ensure is given the files of assets/ at the current commit
// and must make sure the attachment repository has every one of them, as seen
// on the remote (it copies what is missing and checks); only when it returns
// nil is the commit made. hook, when set, is called at each step and an error
// stops there (tests make the server "crash" this way).
//
// The commit is made without a work tree, the work tree is put in line with it
// (the attachments are removed from disk), and the commit is pushed. When the
// push fails the commit is taken back and the files are as they were. When the
// server stops between the two, the commit is pushed by the next start, like
// any commit that was never pushed.
func (s *Space) SwitchAssets(ctx context.Context, ensure func(context.Context, []SpaceAsset) error, hook func(step string) error) error {
	step := func(n string) error {
		if hook == nil {
			return nil
		}
		return hook(n)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return ErrClosed
	}
	defer s.forgetAssetsDir()
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(s.ctx, cancel)
	defer stop()
	// A space that follows no remote switches in its own repository alone: there
	// is nothing to fetch or push.
	r := s.rem.Load()
	var repo gitstore.Repository
	if r == nil {
		own, err := s.ownRepoLocked()
		if err != nil {
			return err
		}
		repo = own
	} else {
		if err := s.syncTipLocked(ctx, r); err != nil {
			return err
		}
		repo = r.repo
	}
	files, err := s.assetsAtHead(ctx, repo)
	if err != nil {
		return err
	}
	if len(files) > 0 {
		if err := ensure(ctx, files); err != nil {
			return err
		}
	}
	if err := step("verified"); err != nil {
		return err
	}
	// The resets below ask nobody.
	if r != nil {
		if err := s.unchangedLocked(r); err != nil {
			return err
		}
	}
	parent := repo.Head(ctx)
	author, committer := s.cm.git.identities(Author{})
	commit, err := repo.CommitWithout(ctx, AssetsDir, "/"+AssetsDir+"/", SwitchMessage, author, committer, func(commit string) error {
		return s.note(notedMove{From: parent, To: commit, Follows: true, Back: true})
	})
	if err != nil {
		if s.moving != nil {
			if ferr := s.finishNotedLocked(repairLimit); ferr != nil {
				s.log.Error("the switch of the attachments was cut short, and could not be put right yet", "error", ferr)
			}
		}
		return err
	}
	if commit == "" {
		s.removeEmptyAssetDirs()
		return nil
	}
	undo := func() {
		uctx, ucancel := context.WithTimeout(context.WithoutCancel(ctx), 2*time.Minute)
		defer ucancel()
		if _, err := s.moveFiles(uctx, repo, commit, parent, false, func(ctx context.Context) error { return repo.ResetHard(ctx, parent) }); err != nil {
			s.log.Error("could not take back the commit that moves the attachments", "error", err)
			if r != nil {
				r.blocked = "a change could not be undone completely: " + gitstore.Scrub(err.Error())
				s.refuse(r, r.blocked)
			}
		}
	}
	if err := step("committed"); err != nil {
		return err
	}
	// The work tree follows the commit: the attachments leave the disk, and
	// .gitignore is the one of the commit.
	changes, err := repo.DiffNames(ctx, parent, commit)
	if err == nil {
		err = s.makeMove(ctx, repo, changes, func(ctx context.Context) error { return repo.ResetHard(ctx, commit) })
	}
	if err != nil {
		undo()
		return err
	}
	if err := step("reset"); err != nil {
		return err
	}
	if r == nil {
		s.removeEmptyAssetDirs()
		return step("pushed")
	}
	if perr := r.repo.Push(ctx, r.branch); perr != nil {
		landed, lerr := s.landed(ctx, r)
		if lerr != nil || !landed {
			undo()
			if lerr != nil {
				return s.netFailure(r, lerr)
			}
			if gitstore.KindOf(perr) == gitstore.KindRejected {
				return unavailable(perr, "the remote changed while the attachments were being moved; try again")
			}
			return unavailable(perr, "%s", gitstore.Scrub(perr.Error()))
		}
	}
	s.pushedLocked(ctx, r)
	s.removeEmptyAssetDirs()
	return step("pushed")
}

// AssetsSwitched reports whether the space's HEAD is past a switch of its
// attachments: assets/ is out of its tree and /assets/ is in its .gitignore.
// A move whose switch was pushed although its answer was lost is done once the
// space has it.
func (s *Space) AssetsSwitched(ctx context.Context) (bool, error) {
	var repo gitstore.Repository
	if r := s.rem.Load(); r != nil {
		repo = r.repo
	} else if s.cm == nil {
		return false, nil
	} else if own, err := s.cm.git.git(); errors.Is(err, gitstore.ErrNoRepository) {
		return false, nil
	} else if err != nil {
		return false, err
	} else {
		repo = own
	}
	head := repo.Head(ctx)
	if head == "" {
		return false, nil
	}
	es, err := repo.ListTreeUnder(ctx, head, AssetsDir)
	if err != nil || len(es) > 0 {
		return false, err
	}
	b, err := osfile.ReadFile(filepath.Join(s.root, ".gitignore"))
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	for _, line := range strings.Split(string(b), "\n") {
		if strings.TrimSpace(line) == "/"+AssetsDir+"/" {
			return true, nil
		}
	}
	return false, nil
}

// AssetsIgnoredMessage is the message of the commit IgnoreAssets makes.
const AssetsIgnoredMessage = "Keep the attachments out of this repository"

// IgnoreAssets adds /assets/ to the .gitignore of the space, for one whose attachments
// are kept somewhere else: a person who works in a clone of its repository does not
// commit them there. A space that has the line is left as it is. Like any change it is
// one commit, pushed when the space follows a remote.
func (s *Space) IgnoreAssets(ctx context.Context) error {
	_, err := mutateIn(ctx, s, Author{}, func(tx *txn) (struct{}, error) {
		b, err := osfile.ReadFile(filepath.Join(s.root, ".gitignore"))
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return struct{}{}, err
		}
		add, text := gitstore.EnsureLine(string(b), "/"+AssetsDir+"/")
		if !add {
			return struct{}{}, nil
		}
		tx.message = func([]gitstore.Change) string { return AssetsIgnoredMessage }
		return struct{}{}, s.writeFileIn(tx, ".gitignore", []byte(text))
	})
	return err
}

// removeEmptyAssetDirs removes what is left of assets/ when it holds no file.
// Files that are in it (untracked, now ignored) stay: nothing here deletes a
// file nobody committed.
func (s *Space) removeEmptyAssetDirs() {
	root := filepath.Join(s.root, AssetsDir)
	var dirs []string
	filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err == nil && d.IsDir() {
			dirs = append(dirs, p)
		}
		return nil
	})
	for i := len(dirs) - 1; i >= 0; i-- {
		os.Remove(dirs[i]) // fails, rightly, when something is in it
	}
}

// LocalAssets counts the files in the space's own assets/ folder (tracked or
// not, ignored or not), up to limit, without reading the history: what a
// removal of the clone would take with it that the attachment repository may
// not have.
func (s *Space) LocalAssets(limit int) int {
	n := 0
	filepath.WalkDir(filepath.Join(s.root, AssetsDir), func(p string, d os.DirEntry, err error) error {
		if err != nil {
			return nil
		}
		if !d.IsDir() {
			n++
			if n >= limit {
				return filepath.SkipAll
			}
		}
		return nil
	})
	return n
}

// RecoverSwitch finishes a switch the server was stopped in the middle of: the
// commit was made but the work tree was not put in line with it. The note of the
// move says so, and the open may have put it right already; what is left here are
// the empty folders. It fails while that cannot be done. It does
// nothing unless HEAD is exactly that commit (by its message and by assets/
// being out of its tree). The commit is then pushed by the next pull.
func (s *Space) RecoverSwitch(ctx context.Context) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	defer s.forgetAssetsDir()
	if s.closed || s.cm == nil {
		return false, nil
	}
	r := s.rem.Load()
	var repo gitstore.Repository
	if r != nil {
		repo = r.repo
	} else if own, err := s.cm.git.git(); errors.Is(err, gitstore.ErrNoRepository) {
		return false, nil
	} else if err != nil {
		return false, err
	} else {
		repo = own
	}
	head := repo.Head(ctx)
	if head == "" || repo.CommitSubject(ctx, head) != SwitchMessage {
		return false, nil
	}
	if es, err := repo.ListTreeUnder(ctx, head, AssetsDir); err != nil || len(es) > 0 {
		return false, err
	}
	if r != nil {
		if err := s.mendLocked(r, true); err != nil {
			return false, err
		}
	} else if err := s.finishNotedLocked(repairLimit); err != nil {
		return false, err
	}
	s.removeEmptyAssetDirs()
	return true, nil
}

var _ = errors.New
var _ = path.Join
