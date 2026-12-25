package copies

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"slices"

	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/space"
)

// One sync of a copy without Git:
//
//	repair   what a change or a taking in left half done is put right
//	settle   a change that was on its way goes again, exactly the same, and its
//	         answer is taken in
//	send     what is not sent is written down as one change, on the disk, and
//	         goes; its answer is taken in
//	take in  what the server has (take.go)
//
// The server merges page by page, so nothing is fetched before the sending. What
// is written meanwhile is left for the next sync, which it makes due.
//
// The store has all there is to remember. A stop before the answer is taken in
// leaves the change on its way: the server knows it by its id, makes it once, and
// answers as the first time. A refusal leaves it too, and what the server has is
// taken in all the same.

// errLostChange: what a change that was on its way held cannot be read back.
var errLostChange = errors.New("a change that was being sent cannot be read; what was written stays here")

// syncFiles is sync for an open copy that Options.Stores keeps.
func (s *Service) syncFiles(ctx context.Context, r row, up Upstream, sp *space.Space, v verdict) error {
	st, ok := sp.Taker().(receiver)
	if !ok {
		return errNoReceiver
	}
	s.mu.Lock()
	if c := s.copies[r.ID]; c != nil {
		c.dirty = false // a change from here on sets it again
	}
	s.mu.Unlock()
	var refused error
	if v.Send && s.opt.Writes {
		refused = s.orFull(ctx, s.sendFiles(ctx, r, up, sp, st))
	}
	err := refused
	if !endsSync(ctx, refused) {
		err = cmp.Or(refused, s.takeInto(ctx, r, up, sp, st, v.Fetch, refused == nil))
	}
	if err != nil && (refused != nil || !v.Send || !errors.Is(err, ErrDiskFull)) {
		// There may be something to send still.
		s.mu.Lock()
		if c := s.copies[r.ID]; c != nil {
			c.dirty = c.dirty || s.opt.Writes
		}
		s.mu.Unlock()
	}
	return err
}

// endsSync says whether nothing more can be asked after a sending that failed
// with err: the rest would meet the same.
func endsSync(ctx context.Context, err error) bool {
	if err == nil {
		return false
	}
	var re *Refusal
	return ctx.Err() != nil || errors.As(err, new(*Unavailable)) || errors.As(err, new(*Ended)) || errors.As(err, &re) && (re.Status == 404 || re.Status == 426)
}

// sendFiles settles the change that is on its way, and sends what is not sent.
func (s *Service) sendFiles(ctx context.Context, r row, up Upstream, sp *space.Space, st receiver) error {
	var on []filestore.Change
	if err := sp.WhileStill(ctx, func() (err error) {
		on, err = st.Sent(ctx)
		return err
	}); err != nil {
		return err
	}
	s.setSending(r.ID, len(on) > 0)
	for _, c := range on {
		if err := s.deliverFiles(ctx, r, up, sp, st, c); err != nil {
			return err
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	id := randomID()
	// Under the space's lock: no change is half made then, which may be taken back.
	if err := sp.WhileStill(ctx, func() error {
		files, err := st.UnsentFiles(ctx)
		if err != nil {
			return err
		}
		var paths []string
		for _, f := range files {
			// One that cannot be read stays, and one that no server takes: the file that
			// keeps an empty folder. The others do not wait for them.
			if p := cmp.Or(f.Path, f.From); p != "" && f.Record == "" && neverSent(p) == "" {
				paths = append(paths, p)
			}
		}
		on = nil
		if len(paths) == 0 {
			return nil
		}
		if err := st.Send(context.WithoutCancel(ctx), id, slices.Compact(paths)); err != nil {
			return err
		}
		on, err = st.Sent(ctx)
		return err
	}); err != nil {
		return err
	}
	for _, c := range on {
		s.setSending(r.ID, true)
		s.at("send:noted")
		if err := s.deliverFiles(ctx, r, up, sp, st, c); err != nil {
			return err
		}
	}
	return nil
}

// deliverFiles sends a change that is written down, and takes the answer in.
func (s *Service) deliverFiles(ctx context.Context, r row, up Upstream, sp *space.Space, st receiver, c filestore.Change) error {
	if c.Damaged {
		return errLostChange
	}
	got, err := up.Apply(ctx, r.Space, changeOf(c))
	if err != nil {
		return err
	}
	s.at("send:answered")
	a := filestore.Answer{Commit: got.Commit, Files: got.Files}
	at, err := st.Coming(ctx)
	if err != nil {
		return err
	}
	if at.Begun {
		// What an earlier run was placing goes first. It is on the disk already.
		if err := s.place(ctx, r, sp); err != nil {
			return err
		}
		if at, err = st.Coming(ctx); err != nil {
			return err
		}
	}
	if at.Tip != c.Tip && at.Tip != got.Commit {
		if a.Old, err = holds(ctx, up, r.Space, at.Tip, got.Commit); err != nil {
			return err
		}
	}
	if err := ctx.Err(); err != nil {
		return err
	}
	if err := sp.WhileStill(ctx, func() error { return st.Answered(context.WithoutCancel(ctx), c.ID, a) }); err != nil {
		return err
	}
	s.mu.Lock()
	if c := s.copies[r.ID]; c != nil {
		c.sending = false
		if len(got.Conflicts) > 0 {
			c.conflicts, c.conflictPages = len(got.Conflicts), got.Conflicts
		}
	}
	s.mu.Unlock()
	s.at("send:settled")
	return nil
}

// changeOf is what goes to the server of a change that is on its way: the same
// each time.
func changeOf(c filestore.Change) Change {
	out := Change{ID: c.ID, Files: make([]ChangeFile, 0, len(c.Pages))}
	for _, p := range c.Pages {
		f := ChangeFile{Page: p.Page, Path: p.Path, Data: p.Text}
		if p.Path == "" {
			f.Path, f.Delete = p.From, true
		}
		switch {
		case p.BaseChange != "":
			f.Base = &space.ApplyBase{Change: p.BaseChange, Commit: p.Commit, Path: p.From, Content: p.BaseText}
		case p.From != "":
			f.Base = &space.ApplyBase{Commit: p.Commit, Path: p.From, Blob: p.Base}
		}
		out.Files = append(out.Files, f)
	}
	return out
}

// holds asks whether the commit tip has another one in its history. A server that
// went back to before tip does not know it, and then the other one is the newer.
func holds(ctx context.Context, up Upstream, spaceID, tip, commit string) (bool, error) {
	if tip == "" {
		return false, nil
	}
	in := false
	known := errors.New("that is all")
	_, err := up.Changes(ctx, spaceID, space.ChangesRequest{Since: tip, At: tip, Ask: []string{commit}}, func(st space.ChangesStart) error {
		in = slices.Contains(st.Asked, commit)
		return known
	}, nil)
	if err != known && !saysAtUnknown(err) {
		return false, fmt.Errorf("whether a change is in the copy already: %w", cmp.Or(err, errors.New("no answer")))
	}
	return in, nil
}

// unsentAtStart says what the last run left of a copy without Git, by the names
// of files alone. What cannot be found out may be something.
func (s *Service) unsentAtStart(id string) (unsent, onItsWay bool) {
	if !s.opt.Writes {
		return false, false
	}
	if space.StateClean(s.opt.Layout.StateDir(id)) != "" {
		unsent = true // the space makes a change of it when it is opened
	}
	st, done := s.store(id)
	defer done()
	l, ok := st.(interface {
		Left() (unsent, onItsWay bool, err error)
	})
	if !ok {
		return unsent, false
	}
	u, w, err := l.Left()
	return unsent || u || err != nil, w
}
