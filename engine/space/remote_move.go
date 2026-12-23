package space

// What puts the clone of a space that follows a repository right again, when git
// was killed in it or the power went: a move of its files (moveFiles, with the
// note of move.go) and a change that is taken back (putBack, with the journal).

import (
	"cmp"
	"context"
	"errors"
	"log/slog"
	"sort"
	"strings"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// moveFiles has git, by move, take the files of a space that follows a
// repository from one commit to another, and returns what differs between the
// two. The move is noted before and flushed after it. back is notedMove.Back.
//
// A git that fails is put right at once: without an error the files are at to,
// however that came. With one they are at from, or the note is left and they are
// put right later (mendLocked). Hold mu.
func (s *Space) moveFiles(ctx context.Context, repo gitstore.Repository, from, to string, back bool, move func(ctx context.Context) error) ([]gitstore.Change, error) {
	if from == to {
		return nil, nil
	}
	changes, err := repo.DiffNames(ctx, from, to)
	if err != nil {
		return nil, err
	}
	if err := s.note(notedMove{From: from, To: to, Follows: true, Back: back}); err != nil {
		return nil, err
	}
	return changes, s.makeMove(ctx, repo, changes, move)
}

// makeMove is moveFiles for a move that is noted already.
func (s *Space) makeMove(ctx context.Context, repo gitstore.Repository, changes []gitstore.Change, move func(ctx context.Context) error) error {
	paths := make([]string, len(changes))
	for i, c := range changes {
		paths[i] = c.New
	}
	mctx, end := gitstore.MoveContext(ctx)
	defer end()
	err := move(mctx)
	if err == nil {
		err = flushMoved(mctx, repo, paths, false)
	}
	s.overran = errors.Is(err, context.DeadlineExceeded)
	s.unflushed = errors.As(err, new(*gitstore.FlushError))
	if err == nil || gitstore.MoveRefused(err) {
		s.moveEnded()
		return err
	}
	to := s.moving.To
	if ferr := s.finishNotedLocked(repairLimit); ferr != nil {
		s.log.Error("a move of the space's files was cut short, and could not be put right yet", "error", ferr)
		return err
	}
	if repo.Head(context.WithoutCancel(ctx)) == to {
		return nil
	}
	return err
}

// moveFailed is what a caller of moveFiles answers for its error. Changes are
// refused until an administrator has looked only where a person's change is in
// the way; anything else the next pull tries again.
func (s *Space) moveFailed(r *remote, err error) error {
	msg := "the clone could not be moved to the remote: " + gitstore.Scrub(err.Error())
	switch {
	case s.ctx.Err() != nil: // the space is being closed: nothing is wrong with it
		return unavailable(err, "%s", msg)
	case gitstore.MoveRefused(err):
		r.blocked = msg
	case s.moving == nil:
		if s.unchangedLocked(r); r.blocked != "" {
			msg = r.blocked
		}
	case !s.stuck: // a git is at work, or was a moment ago
		return unavailable(err, "%s", msg)
	}
	s.refuse(r, msg)
	return unavailable(err, "%s", msg)
}

// refuse shows why the clone cannot be used. A history that was rewritten stays
// what is shown, and so do commits that were set aside until somebody has seen it
// (ClearNotice): it is said nowhere else.
func (s *Space) refuse(r *remote, msg string) {
	r.set(func(st *RemoteStatus) {
		if st.State != RemoteRewritten && st.Kind != KindRescued {
			st.State, st.Kind, st.Error = RemoteError, KindClone, msg
		}
	})
}

// usable takes back what refuse shows.
func (r *remote) usable() {
	r.set(func(st *RemoteStatus) {
		if st.Kind == KindClone {
			st.State, st.Kind, st.Error = RemoteOK, "", ""
		}
	})
}

// notOurs says what is in the clone that this server did not make, "" for
// nothing. An error is that this could not be found out.
func (s *Space) notOurs(r *remote) (string, error) {
	if what, err := r.repo.Busy(s.ctx); err == nil && what != "" {
		return "the clone is in the middle of a " + what, nil
	}
	mod, err := r.repo.ModifiedTracked(s.ctx)
	if err != nil {
		return "", err
	} else if len(mod) > 0 {
		sort.Strings(mod)
		return "the clone has changes the server did not make (" + strings.Join(firstN(mod, 3), ", ") + "); an administrator must look at it", nil
	}
	return "", nil
}

// unchangedLocked fails, and has changes refused, when a file of the clone was
// changed by somebody: before a reset, which asks nobody. When git cannot say it
// fails too, and the next change or pull looks again (mendLocked). It is not
// stopped by a request that goes away. Hold mu.
func (s *Space) unchangedLocked(r *remote) error {
	what, err := s.notOurs(r)
	r.blocked, r.lookDue = what, err != nil
	if err != nil {
		return unavailable(err, "could not look at the clone: %s", gitstore.Scrub(err.Error()))
	}
	if what != "" {
		s.refuse(r, what)
		return unavailable(nil, "%s", what)
	}
	return nil
}

// mendLocked puts right what was cut short in the clone, if anything, and fails
// while the clone cannot be used. It costs nothing when nothing was. again has it
// tried also when it failed a moment ago: a change does not wait for that each
// time. Hold mu.
func (s *Space) mendLocked(r *remote, again bool) error {
	if s.moving == nil && !r.rollbackDue && !r.lookDue {
		if r.blocked != "" {
			return unavailable(nil, "%s", r.blocked)
		}
		return nil
	}
	if len(r.pending) > 0 || r.busy {
		return unavailable(nil, "the space is being put right after a change that was cut short; try again in a moment")
	}
	if (s.stuck || r.rollbackDue) && !again && time.Since(r.mendedAt) < repairLimit {
		return unavailable(nil, "%s", cmp.Or(r.blocked, "the clone could not be put right yet after a move of its files that was cut short; try again in a minute"))
	}
	defer func() { r.mendedAt = time.Now() }()
	if s.moving != nil {
		if err := s.finishNotedLocked(repairLimit); err != nil {
			if s.stuck {
				s.refuse(r, "the clone could not be put right after a move of its files that was cut short: "+gitstore.Scrub(err.Error()))
			}
			return unavailable(err, "the space is being put right after a sync that was cut short; try again in a minute")
		}
	}
	if err := s.takeBackLocked(r); err != nil {
		return err
	}
	// What is shown stays until a look at the remote has gone well.
	return s.unchangedLocked(r)
}

// takeBackLocked takes back the change that still has to be, if there is one.
// A move of the files that was cut short is to be put right before it. Hold mu.
func (s *Space) takeBackLocked(r *remote) error {
	if r.rollbackDue && !s.retryRollbackLocked(r) {
		return unavailable(nil, "%s", r.blocked)
	}
	return nil
}

// putBack has git put the files of a change that is taken back to what the
// commit has, and the branch with them: journaled before, and flushed after, so
// that the journal may be cleared. When it fails the journal is kept, and the
// change is taken back from it later. Hold mu.
func (s *Space) putBack(ctx context.Context, r *remote, commit string, paths []string) error {
	err := puttingBack(s.cm.j, paths)
	if err == nil {
		err = r.repo.Discard(ctx, commit, paths)
	}
	if err == nil {
		err = r.repo.FlushFiles(ctx, paths, false)
	}
	if err != nil {
		r.rollbackDue = true
	}
	return err
}

// puttingBack journals that git is about to put these files back ("g").
func puttingBack(j *journal, paths []string) error {
	if j == nil || len(paths) == 0 {
		return nil
	}
	recs := make([]jrec, len(paths))
	for i, p := range paths {
		recs[i] = jrec{Op: "g", Path: p}
	}
	return j.append(recs)
}

// rollback is rollbackRemote once no other git can be at work, with an index
// that git can read. j is the journal that recs are of.
func (g *gitRepo) rollback(ctx context.Context, repo gitstore.Repository, j *journal, branch string, recs []jrec, log *slog.Logger) (problem string, kept []string) {
	if len(recs) == 0 {
		return "", nil
	}
	err := g.noLocksOfOthers(log)
	if err == nil {
		err = mendIndex(ctx, repo, log)
	}
	if err != nil {
		return "could not take back the change an earlier run did not push: " + gitstore.Scrub(err.Error()), nil
	}
	return rollbackRemote(ctx, repo, j, branch, g.dir, recs, log)
}
