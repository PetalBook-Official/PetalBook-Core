package copies

import (
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"time"

	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

// A copy without Git: what the server has comes by Upstream.Changes and goes
// into the store of the copy (engine/filestore), then into its files.
//
// The store remembers how far it is (filestore.Coming), and nothing else does:
// whatever stopped the last try, the next one asks the store and goes on from
// there. An answer can be long and a line short, so an answer is saved in steps,
// at the end of a file each time. After a cut the next request begins after the
// last step. Nothing is taken for complete before the server's own last line.
//
//	files are being placed, or all are here    place them; nothing newer is asked for
//	a part of a set is here                    the rest of it, of the same commit
//	... which the server does not have now     from the start, of its commit now
//	the server went back, or the store does    every file by its id, then the texts
//	not know what it has                       that are not here
//	the server lacks a commit it had named     the same, and what it replaces is
//	before                                     kept beside the copy (Part.Back)
//	nothing is coming                          what changed since the store's commit,
//	                                           and the pages that an answer to a
//	                                           change has brought further than that

// A step has about so much text or so many files.
const (
	takeBytes = 1 << 20
	takeFiles = 200
)

// receiver is what is needed of the store of a copy.
type receiver interface {
	gitstore.Taker
	UnsentFiles(ctx context.Context) ([]filestore.UnsentFile, error)
	Coming(ctx context.Context) (filestore.Coming, error)
	Receive(ctx context.Context, p filestore.Part) error
	Send(ctx context.Context, id string, paths []string) error
	Sent(ctx context.Context) ([]filestore.Change, error)
	Answered(ctx context.Context, id string, a filestore.Answer) error
	Settled(ctx context.Context, id string) error
	Rebase(ctx context.Context, files []filestore.Name, change string) error
	Mark(ctx context.Context) (string, error)
	ReadBlobsByID(ctx context.Context, ids []string) (map[string][]byte, error)
	Beside(ctx context.Context) ([]gitstore.TreeEntry, error)
	LetGo(ctx context.Context, path string) error
	SetAside(ctx context.Context, path string) error
}

// errNoReceiver: the app has given a store that nothing can be put into.
var errNoReceiver = errors.New("the store of the copy takes nothing in")

// fillStore makes the folder of a copy without Git, or goes on with it, and
// returns the commit it is at. The space is not registered yet, so nobody has it
// open and the store is written directly. net is ctx for what is asked of the
// server: it ends earlier when the network becomes metered.
func (s *Service) fillStore(ctx, net context.Context, r row) (tip string, err error) {
	given := s.opt.Stores(r.ID, s.root(r.ID), s.opt.Layout.StateDir(r.ID), false)
	st, ok := given.(receiver)
	if !ok {
		return "", errNoReceiver
	}
	if c, ok := given.(io.Closer); ok {
		defer func() { err = errors.Join(err, c.Close()) }()
	}
	if s.low() {
		return "", ErrDiskFull
	}
	if err := st.Begin(ctx, nil); err != nil {
		return "", s.orFull(ctx, err)
	}
	// What the last run was placing when it ended.
	if _, err := st.PutRight(ctx); err != nil {
		return "", s.orFull(ctx, err)
	}
	return s.take(ctx, net, r, s.credOf(r).up, st, func(ctx context.Context) error {
		var took time.Duration
		for {
			st.Plan(ctx)
			if err := ctx.Err(); err != nil {
				return err
			}
			began := time.Now()
			p, err := st.Place(context.WithoutCancel(ctx), func(string) bool { return false }, took)
			if err != nil || p.Done {
				return err
			}
			took = time.Since(began)
			s.at("take:batch")
		}
	})
}

// takeInto brings an open copy without Git to where the server is, and notes what
// is not sent of it. all says that nothing before it failed.
func (s *Service) takeInto(ctx context.Context, r row, up Upstream, sp *space.Space, st receiver, fetch, all bool) error {
	tip := r.Shared
	low := fetch && s.low()
	if fetch && !low {
		var err error
		if tip, err = s.take(ctx, ctx, r, up, st, func(ctx context.Context) error { return s.place(ctx, r, sp) }); err != nil {
			return err
		}
		if err := s.dropOld(ctx, r, st); err != nil {
			return err
		}
	}
	if err := s.count(ctx, r.ID, st, func(r *row) {
		r.Shared, r.Looked = tip, tip
		if all && !low {
			r.Synced = s.now()
		}
	}); err != nil || !low {
		return err
	}
	return ErrDiskFull
}

// place has the space take in what its store has received.
func (s *Service) place(ctx context.Context, r row, sp *space.Space) error {
	drafts, err := s.draftsOf(ctx, r.ID)
	if err != nil {
		return err
	}
	_, _, err = sp.TakeIn(ctx, func(page string) bool { return drafts[page] })
	// Also after an error, as a part may be in. It is before the row says that the
	// copy is at another commit: cut off here, it is done with the next try. An
	// attachment that is on its way is looked at when it is here.
	s.mu.Lock()
	if c := s.copies[r.ID]; c != nil {
		c.taken++
	}
	s.mu.Unlock()
	return err
}

// draftsOf are the pages of a copy that somebody has a draft of.
func (s *Service) draftsOf(ctx context.Context, id string) (map[string]bool, error) {
	rows, err := s.opt.DB.Q().Query(ctx, `SELECT DISTINCT page_id FROM drafts WHERE space_id = ?`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, err
		}
		out[p] = true
	}
	return out, rows.Err()
}

// take asks for what the server has and has it placed. It returns the commit
// the store is complete at then. When net, the ctx of the requests, is cut because
// the network is metered, what is here is placed all the same, and the commit is the
// one that is reached with that; without one the error is errMetered.
func (s *Service) take(ctx, net context.Context, r row, up Upstream, st receiver, place func(context.Context) error) (string, error) {
	t := &taking{s: s, id: r.ID, space: r.Space, up: up, st: st}
	tip, err := t.run(ctx, net, place)
	switch {
	case err == nil:
		s.at("take:done")
	case errors.Is(err, filestore.ErrBytes):
		// Not what was announced: the way changed it, or the server did.
		err = offline(err)
	default:
		err = s.orFull(ctx, err)
	}
	return tip, err
}

// orFull is err, or ErrDiskFull when there is no room and err says no more than
// that something could not be written.
func (s *Service) orFull(ctx context.Context, err error) error {
	if ctx.Err() != nil || errors.As(err, new(*Unavailable)) || errors.As(err, new(*Refusal)) || errors.As(err, new(*Ended)) || !s.low() {
		return err
	}
	return ErrDiskFull
}

// taking is one run of take.
type taking struct {
	s         *Service
	id, space string
	up        Upstream
	st        receiver
}

// dropOld lets go of the attachments in the cache that the space has no more, or
// has another content for: st knows what is at each path. That is so of a space
// that has them in its repository; of another st knows nothing.
func (s *Service) dropOld(ctx context.Context, r row, st gitstore.Store) error {
	a := s.accountOf(r)
	if a == nil || r.Assets != AssetsInSpace {
		return nil
	}
	had := a.cache.paths(r.Space)
	if len(had) == 0 {
		return nil
	}
	full := make([]string, len(had))
	for i, rel := range had {
		full[i] = space.AssetsDir + "/" + rel
	}
	ids, err := st.IndexBlobs(ctx, full)
	if err != nil {
		return err
	}
	now := make(map[string]string, len(had))
	for i, rel := range had {
		now[rel] = ids[full[i]]
	}
	return a.cache.keepOnly(ctx, r.Space, now)
}

func (t *taking) run(ctx, net context.Context, place func(context.Context) error) (string, error) {
	missing := -1  // how many texts were, the last time some were
	begun := false // the set is one of this run: when it is placed, that is all
	anew := false  // the set before is given up
	// The server does not have the commit of a set any more: it is begun anew, once.
	// When that happens again the server is not at rest, and it is waited.
	renewed := false
	renew := func(err error) error {
		if renewed {
			return err
		}
		renewed, anew = true, true
		return nil
	}
	byID := false // the server is not where it was
	for {
		c, err := t.st.Coming(ctx)
		if err != nil {
			return "", err
		}
		cut := metered(net)
		t.whole(c.Begun || c.Whole && !anew || cut && reached(c))
		if c.Begun || c.Whole && !anew {
			var need *filestore.NeedTextError
			if err := place(ctx); errors.As(err, &need) {
				n := len(need.Pages) + len(need.Paths)
				if missing >= 0 && n >= missing {
					return "", offline(errors.New("the server does not send the texts it is asked for"))
				}
				missing = n
				t.whole(false)
				err := t.texts(ctx, net, c.Commit, need)
				if saysAtUnknown(err) {
					err = renew(err)
				}
				if err != nil {
					return "", err
				}
				continue
			} else if err != nil {
				return "", err
			}
			t.s.at("take:placed")
			if !begun {
				continue // of an earlier run: the server may be further by now
			}
			if c, err = t.st.Coming(ctx); err != nil {
				return "", err
			}
			return c.Tip, nil
		}
		if cut {
			// What is new since is asked for when the copy is made, as a change.
			if !reached(c) {
				return "", errMetered
			}
			return c.Tip, place(ctx)
		}
		q, had := space.ChangesRequest{Since: c.Tip, Also: c.Also}, 0
		if c.Unsure || byID {
			q = space.ChangesRequest{NoText: true} // most of the texts are here
		}
		if c.Commit != "" && !c.Whole && c.After != "" && !anew {
			q.At, q.Since, q.After, had = c.Commit, c.Since, c.After, c.Files
			q.NoText = c.Since == "" && (c.Tip != "" || c.Unsure)
			if q.Also = nil; c.Since != "" {
				q.Also = c.Also // in every part, those it was begun with
			}
		}
		if q.At == "" {
			// Only its own word on these tells whether it went back: a server that is
			// at the copy's commit may have lost the answers since.
			if q.Ask = c.Answers; q.Since == "" && c.Tip != "" {
				q.Ask = append(slices.Clone(q.Ask), c.Tip)
			}
		}
		switch err := t.set(ctx, net, q, c.Tip, had); {
		case err == nil:
			begun, anew, missing = true, false, -1
		case err == errNothingNew:
			// What the server made of a sent page may wait, or one whose draft has gone.
			return c.Tip, place(ctx)
		case err == errMetered:
			// The next round does with what is here.
		case err == errWentBack && !byID:
			byID = true
		case saysAtUnknown(err) && q.At != "" && !renewed:
			renewed, anew = true, true
		default:
			return "", err
		}
	}
}

// reached says that a store is complete at a commit, and knows it.
func reached(c filestore.Coming) bool { return c.Tip != "" && !c.Unsure }

// changes asks the server; the error is errMetered when the network, being metered,
// is what cut the answer off.
func (t *taking) changes(net context.Context, q space.ChangesRequest, start func(space.ChangesStart) error, each func(space.ChangedFile, []byte) error) (space.ChangesEnd, error) {
	end, err := t.up.Changes(net, t.space, q, start, each)
	if err != nil && metered(net) && (errors.Is(err, context.Canceled) || errors.As(err, new(*Unavailable))) {
		err = errMetered
	}
	return end, err
}

// whole notes whether every file is here, to be shown.
func (t *taking) whole(is bool) {
	t.s.mu.Lock()
	c := t.s.copies[t.id]
	other := c != nil && c.whole != is
	if other {
		c.whole = is
	}
	t.s.mu.Unlock()
	if other {
		t.s.changed()
	}
}

func saysAtUnknown(err error) bool {
	var re *Refusal
	return errors.As(err, &re) && re.Code == SaysAtUnknown
}

var (
	errNothingNew = errors.New("the server is where the copy is")
	errWentBack   = errors.New("the server does not have the commit of the copy in its history")
)

// set receives a set of files, or the rest of one, of which had are here. tip is
// the commit the copy is at.
func (t *taking) set(ctx, net context.Context, q space.ChangesRequest, tip string, had int) error {
	back := false
	step := t.step(func(files []filestore.File, after, next string) error {
		return t.st.Receive(ctx, filestore.Part{Commit: q.At, Since: q.Since, After: after, Back: back, Read: giving(files, next)})
	})
	step.after = q.After
	for {
		end, err := t.changes(net, q, func(st space.ChangesStart) error {
			switch {
			case q.Since != "" && !st.Follows:
				return errWentBack
			case slices.ContainsFunc(q.Ask, func(c string) bool { return !slices.Contains(st.Asked, c) }):
				back = true
				t.s.log.Warn("the server went back to an older state; what it replaces is kept beside the copy", "space", t.id)
			case q.At == "" && q.Since != "" && st.Tip == tip:
				return errNothingNew
			}
			q.Ask = nil
			q.At = st.Tip // what follows is of this commit
			step.had, step.of = had, had+st.Files
			t.shown(step.had, step.of)
			t.s.at("take:asked")
			return nil
		}, step.add)
		if err != nil {
			return err
		}
		if end.After == "" {
			return step.write("")
		}
		if len(step.files) > 0 {
			if err := step.write(end.After); err != nil {
				return err
			}
		}
		had, q.After = step.had, end.After
	}
}

// texts brings texts that a set came without, of the same commit.
func (t *taking) texts(ctx, net context.Context, commit string, need *filestore.NeedTextError) error {
	step := t.step(func(files []filestore.File, _, _ string) error {
		return t.st.Receive(ctx, filestore.Part{Commit: commit, More: true, Read: giving(files, "")})
	})
	started := func(space.ChangesStart) error { return nil }
	with := func(f space.ChangedFile, text []byte) error {
		if !f.Text {
			return nil
		}
		return step.add(f, text)
	}
	for ids := range slices.Chunk(need.Pages, space.MaxChangesAsk) {
		q := space.ChangesRequest{At: commit, Since: commit, Also: ids}
		for {
			end, err := t.changes(net, q, started, with)
			if err != nil {
				return err
			}
			if q.After = end.After; q.After == "" {
				break
			}
		}
	}
	if len(need.Paths) > 0 {
		// What has no id cannot be asked for: every file from the first of them
		// to the last is read, and only these are kept.
		paths := slices.Sorted(slices.Values(need.Paths))
		last := paths[len(paths)-1]
		enough := errors.New("the last one is here")
		q := space.ChangesRequest{At: commit, After: paths[0][:len(paths[0])-1]}
		for {
			end, err := t.changes(net, q, started, func(f space.ChangedFile, text []byte) error {
				if _, ok := slices.BinarySearch(paths, f.Path); ok {
					if err := with(f, text); err != nil {
						return err
					}
				}
				if f.Path >= last {
					return enough
				}
				return nil
			})
			if err != nil && err != enough {
				return err
			}
			if q.After = end.After; err == enough || q.After == "" {
				break
			}
		}
	}
	return step.write("")
}

// step gathers files until they are written down together.
type step struct {
	t     *taking
	put   func(files []filestore.File, after, next string) error
	files []filestore.File
	size  int64
	after string // where the last one ended
	// had are the files that are written down, and of how many there are.
	had, of int
}

func (t *taking) step(put func(files []filestore.File, after, next string) error) *step {
	return &step{t: t, put: put}
}

func (p *step) add(f space.ChangedFile, text []byte) error {
	if f.Text && text == nil {
		text = []byte{}
	}
	p.files = append(p.files, filestore.File{Path: f.Path, Page: f.Page, Mode: f.Mode, Blob: f.Blob, Size: f.Size, Deleted: f.Deleted, Text: text})
	p.size += int64(len(text))
	if p.size < takeBytes && len(p.files) < takeFiles || f.Path == "" {
		return nil
	}
	return p.write(f.Path)
}

// write writes down what is gathered: the next step begins after next.
func (p *step) write(next string) error {
	if p.t.s.low() {
		return ErrDiskFull
	}
	if err := p.put(p.files, p.after, next); err != nil {
		return err
	}
	p.had += len(p.files)
	p.files, p.size, p.after = nil, 0, next
	if p.of > 0 {
		p.t.shown(p.had, p.of)
	}
	p.t.s.at("take:received")
	return nil
}

func giving(files []filestore.File, next string) func(func(filestore.File) error) (string, error) {
	return func(put func(filestore.File) error) (string, error) {
		for _, f := range files {
			if err := put(f); err != nil {
				return "", fmt.Errorf("%s: %w", f.Path, err)
			}
		}
		return next, nil
	}
}

func (t *taking) shown(files, of int) {
	defer t.s.changed()
	t.s.mu.Lock()
	defer t.s.mu.Unlock()
	if c := t.s.copies[t.id]; c != nil {
		c.progress = Progress{Files: files, Of: of}
	}
}
