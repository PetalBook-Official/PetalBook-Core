package space

// A sync has git move the files from one commit to another. Git takes an old
// file away before it writes the new one, so a git that is killed (a power cut,
// the end of all processes, a full disk) leaves some files as they were, some as
// they are to be, and one that is not there. Nobody made these changes, and they
// must not be taken for anybody's: the settings that were away would be made
// anew and sent, and a sync would refuse the space for good.
//
// It moves the branch last, after the index: cut between the two, the index stages
// all of the move, also where a new file did not come to the disk.
//
// And what git wrote is not on the disk when it ends. The system writes it when
// it likes, up to half a minute later, and the branch before the files: after a
// power cut the branch is at the new commit, and files are missing, empty, full
// of zeros or as they were, and so may the index be.
//
// So the move is noted in the Git directory before its first file changes, with
// the commit it goes to on the disk (gitstore.Options.Flush), and the note goes
// when the move has ended and all it wrote is on the disk (flushMoved). A note
// that is found is acted on (finishMove) when the space is opened, before
// anything looks at the files, and before the next change or sync. Where the
// branch is says nothing then: every file of the move is looked at. The other way
// round, without a note, a file that is not there is one that somebody took
// away. While a lock of git is too young to be known for a dead one's the space
// can be read and not changed.
//
// It may also be that the files can be put neither where they were going nor
// back, for as long as anything (a filter that fails, as Git LFS does without
// its server), or that a person has a merge going there. The note then waits for
// the next sync or open, nothing is synced, and all can be changed but the files
// that are not right (committer.setAway). Such a change is the person's: the
// files that are changed and not committed yet are left out of what is put right.
//
// A space that follows a repository notes its moves in the same way (moveFiles):
// a pull, a history that is accepted, a connection, the switch of the
// attachments. There, what a person changed in the folder is not committed when a
// move is put right: it stays, and the space refuses changes until somebody has
// looked at it. The files of a change that is taken back are in the journal, not
// in a note (putBack).
//
// A copy of a server's space notes its moves in the engine's state file instead
// (JoinOptions.BeforeMove, FinishMove): there what is shared with the server
// goes with them. A folder that is filled before it is a space at all (a first
// copy, a repository that is joined) needs no note: it is made again from nothing
// until it is registered, and that waits for FlushFiles.

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path"
	"path/filepath"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/osfile"
)

// repairLimit bounds putting a move right when somebody waits for it: an open,
// or a change. A sync has gitstore.MoveLimit for it.
var repairLimit = time.Minute

// moveNoteFile, in the Git directory of the work tree, is the note.
const moveNoteFile = "petalbook-move"

// notedMove is a move of the files between two commits.
type notedMove struct {
	From string `json:"from"`
	To   string `json:"to"`
	// Follows is a move of a space that follows a repository, or was being
	// connected to one: what a person changed is left as it is, not committed.
	Follows bool `json:"follows,omitempty"`
	// Back is a move that is a part of something that was not answered yet: cut
	// short before the branch moved, it is taken back.
	Back bool `json:"back,omitempty"`
}

// readNotedMove returns the move that did not end, nil when there is none. The
// note is written whole or not at all, so one that cannot be read is damage; it
// says nothing and is passed over.
func readNotedMove(gitDir string, log *slog.Logger) *notedMove {
	b, err := osfile.ReadFile(filepath.Join(gitDir, moveNoteFile))
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	var m notedMove
	if err == nil {
		err = json.Unmarshal(b, &m)
	}
	if err != nil {
		log.Error("the note of a move of the space's files cannot be read", "error", err)
		return nil
	}
	return &m
}

// writeNotedMove puts the note on the disk.
func writeNotedMove(gitDir string, m notedMove) error {
	b, err := json.Marshal(m)
	if err != nil {
		return err
	}
	f, err := os.CreateTemp(gitDir, moveNoteFile+"-")
	if err != nil {
		return err
	}
	_, err = f.Write(append(b, '\n'))
	err = errors.Join(err, f.Sync(), f.Close())
	if err == nil {
		err = osfile.Rename(f.Name(), filepath.Join(gitDir, moveNoteFile))
	}
	if err != nil {
		os.Remove(f.Name())
		return err
	}
	return osfile.SyncDir(gitDir)
}

// dropNotedMove takes the note away, also from the disk: if it came back, what a
// person deleted since would be taken for lost.
func dropNotedMove(gitDir string, log *slog.Logger) {
	err := os.Remove(filepath.Join(gitDir, moveNoteFile))
	if errors.Is(err, fs.ErrNotExist) {
		return
	}
	if err == nil {
		err = osfile.SyncDir(gitDir)
	}
	if err != nil {
		// The next start finds that the move was made.
		log.Warn("could not remove the note of a move of the space's files", "error", err)
	}
}

// flushMoved puts on the disk what a move did at these paths. Before it has, no
// note of the move may go. again is for a flush after one that failed.
func flushMoved(ctx context.Context, repo gitstore.Store, paths []string, again bool) error {
	if err := repo.FlushFiles(ctx, paths, again); err != nil {
		return syncErr(SyncOther, err, "the space's files were moved, but are not safely on the disk: %s", err.Error())
	}
	return nil
}

// finishNoted puts a move right and takes its note away. Nothing else may be at
// work on the files. touched says whether files may have changed, and left is
// finishMove's.
func (g *gitRepo) finishNoted(ctx context.Context, gitDir string, m notedMove, o finishing, log *slog.Logger) (touched bool, left []string, err error) {
	repo, err := g.git()
	if err != nil {
		return false, nil, err
	}
	o.leave, o.back = m.Follows, o.back || m.Back
	o.locks = func() error { return g.noLocksOfOthers(log) }
	if err := o.locks(); errors.Is(err, errGitAtWork) {
		return false, nil, err
	} else if err != nil {
		ctx, cancel := context.WithTimeout(ctx, o.limit)
		defer cancel()
		h, _ := g.lookHalfway(ctx, repo, m.From, m.To, o, log)
		return false, h.restore, err
	}
	_, touched, left, err = g.finishMove(ctx, repo, m.From, m.To, o, log)
	if err != nil && !errors.Is(err, ErrBaseUnknown) { // unknown: the repository is another one now
		return touched, left, err
	}
	dropNotedMove(gitDir, log)
	return touched, nil, nil
}

// noLocksOfOthers is noGitLocks for a repository that may be a person's own: a
// git of theirs may hold a lock for as long as a message is being written, so
// unless the space is alone there an old one goes only when no git is at work. While one is, that is no reason to
// refuse changes: the error of an old lock is not errGitAtWork.
func (g *gitRepo) noLocksOfOthers(log *slog.Logger) error {
	if g.alone {
		clearStaleLocks(g.dirs, log)
	} else {
		clearStaleLocksIfNoGit(g.dir, g.dirs, log)
	}
	for _, n := range []string{"index.lock", "HEAD.lock"} {
		fi, err := os.Lstat(filepath.Join(g.dirs.git, n))
		if err != nil {
			continue
		}
		cause := errGitAtWork
		if time.Since(fi.ModTime()).Abs() >= gitstore.StaleLockAge {
			cause = nil
		}
		return syncErr(SyncBusy, cause, "another git may still be at work in the repository (%s)", n)
	}
	return nil
}

// noteMove is Sync's JoinOptions.BeforeMove. Hold mu and the run lock.
func (s *Space) noteMove(from, to string) error { return s.note(notedMove{From: from, To: to}) }

func (s *Space) note(m notedMove) error {
	if err := writeNotedMove(s.cm.git.dirs.git, m); err != nil {
		return syncErr(SyncOther, err, "could not note that the space's files are about to be moved: %s", err.Error())
	}
	s.moving, s.stuck = &m, false
	return nil
}

// moveEnded takes the note of a move away that git has made. Hold mu.
func (s *Space) moveEnded() {
	if s.moving != nil {
		dropNotedMove(s.cm.git.dirs.git, s.log)
		s.moving = nil
	}
}

// finishNoted is finishNotedLocked for a caller that holds nothing. The links to
// pages that the move brought are repaired as after any sync.
func (s *Space) finishNoted() error {
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return ErrClosed
	}
	was := s.moving != nil
	err := s.finishNotedLocked(gitstore.MoveLimit)
	s.mu.Unlock()
	if err == nil && was && !s.noServiceWrites {
		s.repairLinksAfterSync(nil, true)
	}
	return err
}

// mayChangeLocked refuses a change while a move that was cut short waits for a
// git that may be at work. Hold mu.
func (s *Space) mayChangeLocked() error {
	moved, err := s.cm.mend(s.ctx)
	if len(moved) > 0 {
		changes := make([]gitstore.Change, len(moved))
		names := map[string]map[string]bool{}
		for i, p := range moved {
			changes[i] = gitstore.Change{Status: 'M', Old: p, New: p}
			if !s.spelledSo(p, names) {
				changes[i].Status = 'D'
			}
		}
		s.applyChanges(s.ctx, changes, nil)
	}
	if err != nil {
		return unavailable(err, "the space is being put right after a change that was cut short; try again in a minute")
	}
	if r := s.rem.Load(); r != nil {
		if s.moving == nil {
			return nil
		}
		return s.mendLocked(r, false)
	}
	if s.stuck {
		return nil // not tried with every change: it may take git long to fail
	}
	if err := s.finishNotedLocked(repairLimit); err != nil && !s.stuck {
		return unavailable(err, "the space is being put right after a sync that was cut short; try again in a minute")
	}
	return nil
}

// spelledSo says whether the file p is there, written as p is: a disk that folds
// case finds it by another name too. names keeps what each folder has.
func (s *Space) spelledSo(p string, names map[string]map[string]bool) bool {
	for ; p != "."; p = path.Dir(p) {
		dir := path.Dir(p)
		if names[dir] == nil {
			names[dir] = map[string]bool{}
			es, _ := os.ReadDir(filepath.Join(s.root, filepath.FromSlash(dir)))
			for _, e := range es {
				names[dir][e.Name()] = true
			}
		}
		if !names[dir][path.Base(p)] {
			return false
		}
	}
	return true
}

// finishNotedLocked puts right the move that was cut short, if there is one. It
// is not stopped by the caller's context, being a move itself, but by the close
// of the space (between two gits that move files) and by the limit. Hold mu.
func (s *Space) finishNotedLocked(limit time.Duration) error {
	if s.moving == nil {
		return nil
	}
	s.cm.runMu.Lock()
	o := finishing{limit: limit, back: s.overran, again: s.unflushed, pending: s.cm.uncommitted()}
	s.overran = false
	touched, left, err := s.cm.git.finishNoted(s.ctx, s.cm.git.dirs.git, *s.moving, o, s.log)
	s.cm.runMu.Unlock()
	s.unflushed = err != nil && (o.again || errors.As(err, new(*gitstore.FlushError)))
	// A close stops it: that says nothing of the files.
	s.stuck = err != nil && !errors.Is(err, errGitAtWork) && s.ctx.Err() == nil
	if err == nil || len(left) > 0 { // else it was not found out, and what was known stands
		s.cm.setAway(left)
	}
	if touched || err == nil { // git may also have ended the move itself
		s.filesMoved()
	}
	if err != nil {
		return err
	}
	s.moving = nil
	if s.Name() == DefaultName { // space.yml may have been away when the space was opened
		s.nameMu.Lock()
		s.name = readSpaceName(s.root, "")
		s.nameMu.Unlock()
	}
	return nil
}
