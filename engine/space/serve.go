package space

// Serving fetches of a space to the copies its members' devices keep (see
// gitstore/uploadpack.go for the protocol). A device sees one branch, at a
// commit that stays:
//
//   - A space of its own: the branch, read under the committer's run lock, so
//     never between the commits of one run.
//   - A space that follows a remote: the last commit the remote is known to
//     have. The branch itself can be ahead of it: a change is committed first
//     and pushed after, in the background and outside the run lock, and is
//     taken back when the remote refuses it. A device that had fetched such a
//     commit would build on one that is gone.
//   - A space that is being connected to a remote: the commit from before,
//     until the connection stands. What it commits meanwhile is on its way to
//     the remote, and is taken back when the connection fails.
//
// Changes that are saved and not committed yet are not in it; the commit comes
// after the quiet period, as for the history. Answering which commit it is
// starts at most two short git processes (none for a space that follows a
// remote), and never waits for the space lock, which a change may hold while
// it talks to the remote.

import (
	"context"
	"errors"
	"io"
	"sync"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// closeServingWait is how long Close waits for the fetches being answered.
// Their git is stopped by then; what may still go on is a write to a client
// that takes nothing, which only the caller's deadline ends. A request that is
// still coming in is not waited for.
const closeServingWait = 3 * time.Second

// servings counts the fetches being answered, so that Close can wait for them.
type servings struct {
	mu     sync.Mutex
	closed bool
	wg     sync.WaitGroup
}

func (v *servings) start() bool {
	v.mu.Lock()
	defer v.mu.Unlock()
	if v.closed {
		return false
	}
	v.wg.Add(1)
	return true
}

func (v *servings) close() {
	v.mu.Lock()
	v.closed = true
	v.mu.Unlock()
	done := make(chan struct{})
	go func() { v.wg.Wait(); close(done) }()
	t := time.NewTimer(closeServingWait)
	defer t.Stop()
	select {
	case <-done:
	case <-t.C:
	}
}

// ServeRefs writes the answer to a git client's GET info/refs?service=
// git-upload-pack: what can be fetched and how, no commit yet. protocol is the
// request's Git-Protocol header; gitstore.ErrFetchProtocol refuses a client
// that is too old. See gitstore.Repo.ServeRefs.
func (s *Space) ServeRefs(ctx context.Context, protocol string, w io.Writer) error {
	return s.serve(ctx, func(ctx context.Context, repo gitstore.Repository) error { return repo.ServeRefs(ctx, protocol, w) })
}

// ServeFetch answers a git client's POST git-upload-pack: which commit the
// branch is at, or the objects it asks for. req is the body, uncompressed. An
// error for which gitstore.ErrFetchRequest, ErrFetchRequestTooLarge or
// ErrNotServable, or ErrClosed, holds came before anything was written; so did
// an *UnavailableError. Any other may have come in the middle of the answer.
//
// The caller checks who may read the space (all of it: old versions too),
// limits how many run at once, and gives both req and w a deadline: ServeFetch
// does not return while a Read of req or a Write of w is going on. Closing the
// space ends the fetch.
func (s *Space) ServeFetch(ctx context.Context, req io.Reader, w io.Writer) error {
	// Before the fetch is counted, so that a client that stops sending does not
	// hold Close.
	body, err := gitstore.ReadFetchRequest(req)
	if err != nil {
		return err
	}
	return s.serve(ctx, func(ctx context.Context, repo gitstore.Repository) error {
		return repo.ServeFetch(ctx, body, w, s.servedTip)
	})
}

// serve runs f with the repository and a context that also ends when the
// space is closed.
func (s *Space) serve(ctx context.Context, f func(context.Context, gitstore.Repository) error) error {
	if s.evicted || s.cm == nil {
		return errors.New("the space is evicted")
	}
	if !s.serving.start() {
		return ErrClosed
	}
	defer s.serving.wg.Done()
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	defer context.AfterFunc(s.ctx, cancel)()
	repo, err := s.cm.git.git()
	if err != nil {
		return err
	}
	return f(ctx, repo)
}

// heldTip is what fetches are shown while the space is being connected.
type heldTip struct {
	tip gitstore.ServedTip
	err error
}

// holdTip has fetches shown the branch as it is now, whatever happens to it,
// until the function it returns is called. Connect moves the branch under the
// space lock alone, so it is held under the run lock: a fetch reads the branch
// before the hold, or sees the hold.
func (s *Space) holdTip(ctx context.Context) (release func()) {
	s.cm.runMu.Lock()
	defer s.cm.runMu.Unlock()
	tip, err := s.cm.git.servedTip(ctx)
	s.held.Store(&heldTip{tip, err})
	return func() { s.held.Store(nil) }
}

// servedTip is the branch and the commit that a fetch is shown.
func (s *Space) servedTip(ctx context.Context) (gitstore.ServedTip, error) {
	if r := s.rem.Load(); r != nil {
		return acceptedTip(r)
	}
	s.cm.runMu.Lock()
	if h := s.held.Load(); h != nil {
		s.cm.runMu.Unlock()
		return h.tip, h.err
	}
	tip, err := s.cm.git.servedTip(ctx)
	s.cm.runMu.Unlock()
	// Connected meanwhile: what was read may be a commit waiting for its push.
	if r := s.rem.Load(); r != nil {
		return acceptedTip(r)
	}
	return tip, err
}

// servedTip is what the repository itself says.
func (g *gitRepo) servedTip(ctx context.Context) (gitstore.ServedTip, error) {
	repo, err := g.git()
	if err != nil {
		return gitstore.ServedTip{}, err
	}
	return repo.ServedTip(ctx)
}

// acceptedTip is the last commit the remote is known to have. Never the
// branch, not even when nothing waits for its push: that can change before it
// is read.
func acceptedTip(r *remote) (gitstore.ServedTip, error) {
	c := r.lastGood()
	if c == "" {
		return gitstore.ServedTip{}, unavailable(nil, "the space's remote has not been reached yet; try again in a moment")
	}
	return gitstore.ServedTip{Branch: r.branch, Commit: c}, nil
}
