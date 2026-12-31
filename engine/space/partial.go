package space

// A space whose clone is partial (milestone 3.1, docs/api.md "Partial clones")
// has every commit and tree, and the contents of the files of the version that
// is checked out. What it lacks is the contents of older versions: a read of
// history fetches them by their ids, from the remote, in one request per page.
// The working tree and the index are always complete, so reading the current
// text is never affected.

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/internal/osfile"
)

// FetchWait is how long a read that needs contents from the remote waits for
// them (15 seconds); a fetch that takes longer goes on in the background and
// the read answers NotCachedError with Fetching true. Tests make it shorter.
var FetchWait = 15 * time.Second

// NotCachedError: contents of an old version are not on the server and could
// not be had now. Fetching says whether a fetch is still going on, so that
// trying again soon is likely to find them.
type NotCachedError struct {
	Fetching bool
	Err      error
	// RetryAfter is when to ask again, when that is known (a host that has
	// limited the server says so); 0: the usual wait.
	RetryAfter time.Duration
	// Msg, when set, is the sentence in place of the usual one. It is shown to
	// people: the server's own words, never a host's.
	Msg string
}

func (e *NotCachedError) Error() string {
	if e.Msg != "" {
		return e.Msg
	}
	if e.Fetching {
		return "This version is not on the server yet; it is being fetched from the remote repository."
	}
	if errors.Is(e.Err, gitstore.ErrNoVersions) {
		return "Older versions are not kept on this device; they need a connection to the server."
	}
	return "This version is not on the server and the remote repository cannot be reached."
}
func (e *NotCachedError) Unwrap() error { return e.Err }

type blobFlight struct {
	done chan struct{}
	err  error
}

// partialState is what a partial clone needs beyond a full one: that of a space
// that follows a remote, or that syncs with one.
type partialState struct {
	repo     gitstore.Repository // reaches the remote
	failFast time.Duration
	// done is told how each fetch ended (nil for nobody).
	done func(error)

	mu      sync.Mutex
	flights map[string]*blobFlight // blob id -> the fetch that is bringing it
	failAt  time.Time              // when a fetch last failed
	failErr error
}

// Partial reports whether the clone is partial: the remote's old versions are
// fetched when asked for.
func (s *Space) Partial() bool {
	if r := s.rem.Load(); r != nil {
		return r.partial.Load()
	}
	y := s.syn.Load()
	return y != nil && y.partial
}

// enterPartial puts the space in partial mode if its clone is one.
func (s *Space) enterPartial(ctx context.Context, r *remote) {
	ps, ok := gitstore.Partial(r.repo)
	if !ok || !ps.IsPartial(ctx) {
		return
	}
	r.partial.Store(true)
	r.pstate.repo, r.pstate.failFast = r.repo, r.failFast
	r.pstate.done = func(err error) {
		if err != nil {
			s.netFailure(r, err)
		} else {
			r.markOK()
		}
	}
	ps.SetEnsure(s.blobFetcher(&r.pstate))
	if gp, ok := gitstore.Partial(s.cm.git.r()); ok {
		gp.SetEnsure(s.blobFetcher(&r.pstate))
	}
}

// blobFetcher is the function the history reads call for the blobs they lack.
func (s *Space) blobFetcher(p *partialState) gitstore.EnsureFunc {
	return func(ctx context.Context, ids []string) error {
		fls, err := s.startFetch(p, ids)
		if err != nil {
			return err
		}
		timer := time.NewTimer(FetchWait)
		defer timer.Stop()
		for _, f := range fls {
			select {
			case <-f.done:
				if f.err != nil {
					return &NotCachedError{Fetching: false, Err: f.err}
				}
			case <-timer.C:
				return &NotCachedError{Fetching: true}
			case <-ctx.Done():
				return ctx.Err()
			}
		}
		return nil
	}
}

// startFetch makes sure every id is being fetched, joining the fetches that
// are under way, and returns them. A fetch that failed a moment ago answers
// again with its failure at once (as FailFast does for a pull).
func (s *Space) startFetch(p *partialState, ids []string) ([]*blobFlight, error) {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.flights == nil {
		p.flights = map[string]*blobFlight{}
	}
	if p.failErr != nil && time.Since(p.failAt) < p.failFast {
		return nil, &NotCachedError{Fetching: false, Err: p.failErr}
	}
	var fresh []string
	seen := map[*blobFlight]bool{}
	var fls []*blobFlight
	for _, id := range ids {
		if f := p.flights[id]; f != nil {
			if !seen[f] {
				seen[f] = true
				fls = append(fls, f)
			}
			continue
		}
		fresh = append(fresh, id)
	}
	if len(fresh) > 0 {
		ps, ok := gitstore.Partial(p.repo)
		if !ok {
			return nil, errors.New("the repository backend has no partial clones")
		}
		f := &blobFlight{done: make(chan struct{})}
		for _, id := range fresh {
			p.flights[id] = f
		}
		fls = append(fls, f)
		go func() {
			// The space's own context: closing the space ends the fetch.
			err := ps.FetchBlobs(s.ctx, fresh)
			p.mu.Lock()
			for _, id := range fresh {
				delete(p.flights, id)
			}
			if err != nil {
				p.failAt, p.failErr = time.Now(), err
			} else {
				p.failErr = nil
			}
			p.mu.Unlock()
			if p.done != nil && (err == nil || s.ctx.Err() == nil) {
				p.done(err)
			}
			f.err = err
			close(f.done)
		}()
	}
	return fls, nil
}

// prefetchMove fetches the contents a move of the work tree from one commit to
// another needs, so that the move itself touches no network (a fast-forward, a
// reset to the remote's commit). It is a no-op for a full clone. Callers map
// the error as they map a failed fetch.
func (s *Space) prefetchMove(ctx context.Context, r *remote, from, to string) error {
	if !r.partial.Load() {
		return nil
	}
	ps, ok := gitstore.Partial(r.repo)
	if !ok {
		return errors.New("the repository backend has no partial clones")
	}
	return ps.PrefetchMove(ctx, from, to)
}

// RestoreStamps puts back the modification times of the files of a freshly
// checked out clone: a file whose content is the one the index recorded (by its
// Git blob id) gets the time the index recorded, so that the index sees it as
// unchanged and "by update" is the order it was. Only files that changed
// meanwhile are read again at the next open. It returns how many files it put
// back out of how many the index knew.
func RestoreStamps(root, dbPath string, tree []gitstore.TreeEntry) (restored, known int, err error) {
	stamps, err := index.ReadStamps(dbPath)
	if err != nil {
		return 0, 0, err
	}
	known = len(stamps)
	for _, e := range tree {
		st, ok := stamps[e.Path]
		if !ok || e.Type != "blob" || st.Rev != e.ID {
			continue
		}
		p := filepath.Join(root, filepath.FromSlash(e.Path))
		fi, err := os.Lstat(p)
		if err != nil || !fi.Mode().IsRegular() || fi.Size() != st.Size {
			continue
		}
		t := time.Unix(0, st.MtimeNs)
		if err := os.Chtimes(p, t, t); err != nil {
			return restored, known, fmt.Errorf("could not put back the time of %s: %w", e.Path, err)
		}
		restored++
	}
	return restored, known, nil
}

// StateClean reports why the state of a space that is not open holds something
// that exists nowhere else: the journal of changes written but not committed,
// including the moves whose links were not all made right. It is "" when there
// is nothing. A state directory that cannot be read is not clean.
func StateClean(stateDir string) string {
	data, err := osfile.ReadFile(filepath.Join(stateDir, "pending.journal"))
	switch {
	case err == nil && len(bytesTrim(data)) > 0:
		return "the journal of changes not yet committed is not empty"
	case err != nil && !errors.Is(err, os.ErrNotExist):
		return "the journal of changes could not be read"
	}
	return ""
}

// Unfinished is StateClean of a space kept without a repository: every change is
// in the records of its store before a file is touched, so only one whose end the
// journal does not have exists nowhere else. The others are in the journal until
// it is trimmed, after a quiet period. The space may be open.
func Unfinished(stateDir string) string {
	data, err := osfile.ReadFile(filepath.Join(stateDir, "pending.journal"))
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return "the journal of changes could not be read"
	}
	got := readJournal(data)
	if got.cut != "" || len(got.damage) > 0 {
		return "the journal of changes cannot be read to its end"
	}
	over := map[uint64]bool{}
	for _, r := range got.recs {
		over[r.Tx] = over[r.Tx] || r.Op == "a" || r.Op == "k"
	}
	for _, r := range got.recs {
		if r.Op == "x" && !over[r.Tx] {
			return "a change in the journal is not finished"
		}
	}
	return ""
}

// ClearJournal empties the journal of a space that is not open, and removes the
// content staged beside it, and returns how many records it held. It is for a
// space whose clone is made again from its remote: the journal records changes
// of the clone that is gone (and the commit each started from), which a new
// clone has no use for and which would be taken back, or replayed, onto
// history it does not have. In a space that follows a remote every record is a
// change whose answer was not given as saved (see rollbackRemote), so nothing
// is lost that a person was told was kept. It is the state directory only: the
// index is left alone.
func ClearJournal(stateDir string) (records int, err error) {
	path := filepath.Join(stateDir, "pending.journal")
	data, err := osfile.ReadFile(path)
	switch {
	case errors.Is(err, os.ErrNotExist):
	case err != nil:
		return 0, err
	default:
		records = len(readJournal(data).recs)
		f, err := os.OpenFile(path, os.O_WRONLY|os.O_TRUNC, 0)
		if err != nil {
			return 0, err
		}
		if err := f.Sync(); err != nil {
			f.Close()
			return 0, err
		}
		if err := f.Close(); err != nil {
			return 0, err
		}
	}
	for _, pat := range []string{"tx-*.blob", "tx-staging-*.part"} {
		old, _ := filepath.Glob(filepath.Join(stateDir, pat))
		for _, f := range old {
			if err := os.Remove(f); err != nil && !errors.Is(err, os.ErrNotExist) {
				return records, err
			}
		}
	}
	return records, nil
}

func bytesTrim(b []byte) []byte {
	for len(b) > 0 && (b[0] == '\n' || b[0] == ' ' || b[0] == '\r' || b[0] == '\t') {
		b = b[1:]
	}
	return b
}

// MakeFull fetches every version of every file the partial clone lacks, and
// makes the clone a full one (a pinned space keeps everything on the server):
// the pulls after it bring every version too. It runs in the background and
// can be repeated: what is there is not fetched again.
//
// The order keeps the clone usable at every step: first the fetches stop
// being filtered (under fetchMu, so no pull is half way), so that nothing
// fetched from then on lacks contents; then what is missing is fetched,
// without holding up the pulls; last, under fetchMu again, nothing may be
// missing from any ref before the clone stops being partial. Cut off in
// between, the clone still reads as partial when it opens again (IsPartial
// looks at the promisor, which only LeavePartial removes), so its old versions
// are fetched when asked for and a later MakeFull finishes the work.
func (s *Space) MakeFull(ctx context.Context) error {
	r := s.rem.Load()
	if r == nil || !r.partial.Load() {
		return nil
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	stop := context.AfterFunc(s.ctx, cancel)
	defer stop()
	ps, ok := gitstore.Partial(r.repo)
	if !ok {
		return errors.New("the repository backend has no partial clones")
	}
	r.fetchMu.Lock()
	err := ps.StopFilter(ctx)
	r.fetchMu.Unlock()
	if err != nil {
		return err
	}
	ids, err := ps.MissingAll(ctx)
	if err != nil {
		return err
	}
	if len(ids) > 0 {
		if err := ps.FetchBlobs(ctx, ids); err != nil {
			return s.netFailure(r, err)
		}
		r.markOK()
	}
	r.fetchMu.Lock()
	defer r.fetchMu.Unlock()
	if ids, err = ps.MissingAll(ctx); err != nil {
		return err
	}
	if len(ids) > 0 {
		if err := ps.FetchBlobs(ctx, ids); err != nil {
			return s.netFailure(r, err)
		}
		if ids, err = ps.MissingAll(ctx); err != nil {
			return err
		}
		if len(ids) > 0 {
			return fmt.Errorf("%d objects of the clone could not be fetched", len(ids))
		}
	}
	if err := ps.LeavePartial(ctx); err != nil {
		return err
	}
	r.partial.Store(false)
	ps.SetEnsure(nil)
	if gp, ok := gitstore.Partial(s.cm.git.r()); ok {
		gp.SetEnsure(nil)
	}
	return nil
}
