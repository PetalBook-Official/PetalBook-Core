package space

// A sync has git move the files from one commit to another. Git takes an old
// file away before it writes the new one, so a git that is killed (a power cut,
// the end of all processes, a full disk) leaves some files as they were, some as
// they are to be, and one that is not there. Nobody made these changes, and they
// must not be taken for anybody's: the settings that were away would be made
// anew and sent, and a sync would refuse the space for good.
//
// So the move is noted in the Git directory before its first file changes, and
// the note goes when it has ended. A note that is found is acted on (finishMove)
// when the space is opened, before anything looks at the files, and before the
// next change or sync. While a lock of git is too young to be known for a dead
// one's the space can be read and not changed.
//
// It may also be that the files can be put neither where they were going nor
// back, for as long as anything (a filter that fails, as Git LFS does without
// its server), or that a person has a merge going there. The note then waits for
// the next sync or open, nothing is synced, and all can be changed but the files
// that are not right (committer.setAway).
//
// A copy of a server's space notes its moves in the engine's state file instead
// (JoinOptions.BeforeMove, FinishMove): there what is shared with the server
// goes with them.

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"time"

	"petalbook.app/core/internal/osfile"
)

// moveNoteFile, in the Git directory of the work tree, is the note.
const moveNoteFile = "petalbook-move"

// notedMove is a move of the files between two commits.
type notedMove struct {
	From string `json:"from"`
	To   string `json:"to"`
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
	return syncDir(gitDir)
}

func dropNotedMove(gitDir string, log *slog.Logger) {
	if err := os.Remove(filepath.Join(gitDir, moveNoteFile)); err != nil && !errors.Is(err, fs.ErrNotExist) {
		// The next start finds that the move was made.
		log.Warn("could not remove the note of a move of the space's files", "error", err)
	}
}

// finishNoted puts a move right and takes its note away. Nothing else may be at
// work on the files. touched says whether files may have changed, and left is
// finishMove's.
func (g *gitRepo) finishNoted(ctx context.Context, gitDir string, m notedMove, now time.Time, log *slog.Logger) (touched bool, left []string, err error) {
	repo := g.r()
	if err := noGitLocks(ctx, repo, now); err != nil {
		return false, nil, err
	}
	_, touched, left, err = g.finishMove(ctx, repo, m.From, m.To, now, log)
	if err != nil && !errors.Is(err, ErrBaseUnknown) { // unknown: the repository is another one now
		return touched, left, err
	}
	dropNotedMove(gitDir, log)
	return touched, nil, nil
}

// noteMove is Sync's JoinOptions.BeforeMove. Hold mu and the run lock.
func (s *Space) noteMove(from, to string) error {
	if from == "" {
		return nil // no file is the space's yet: none can be missed
	}
	m := notedMove{From: from, To: to}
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
	err := s.finishNotedLocked()
	s.mu.Unlock()
	if err == nil && was && !s.noServiceWrites {
		s.repairLinksAfterSync(nil, true)
	}
	return err
}

// mayChangeLocked refuses a change while a move that was cut short waits for a
// git that may be at work. Hold mu.
func (s *Space) mayChangeLocked() error {
	if s.stuck {
		return nil // not tried with every change: it may take git long to fail
	}
	if err := s.finishNotedLocked(); err != nil && !s.stuck {
		return unavailable(err, "the space is being put right after a sync that was cut short; try again in a minute")
	}
	return nil
}

// finishNotedLocked puts right the move that was cut short, if there is one. It
// is not stopped by the caller's context: it is a move itself. Hold mu.
func (s *Space) finishNotedLocked() error {
	if s.moving == nil {
		return nil
	}
	s.cm.runMu.Lock()
	touched, left, err := s.cm.git.finishNoted(context.Background(), s.cm.git.dirs.git, *s.moving, s.now(), s.log)
	s.cm.runMu.Unlock()
	s.stuck = err != nil && !errors.Is(err, errGitAtWork)
	s.cm.setAway(left)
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
