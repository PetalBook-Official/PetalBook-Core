package copies

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"slices"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
)

// One sync of one copy with Git (send_files.go has that of one without).
//
// The words: shared is the last commit the copy and the server both have (S in
// the design), tip the server's commit just fetched (T). What is not sent is
// what differs between shared and the space, file by file.
//
//	repair   a move of the files that was cut short is put right
//	resolve  a change that was on its way is settled, or known not to have come
//	fetch    the server's commit
//	join     it is taken in, on the base shared; shared = tip
//	choose   what is to go, and what cannot
//	save     the change, before a byte of it is sent
//	send     the attachments, then the change
//	settle   fetch again, take in the answer, on the base of what was sent
//
// Settling is on the base of the cut: a commit of the server's files with
// exactly what was sent, not the space's own commit. A file that was held back is
// in the space and not in the answer; on the space's commit as the base it
// would look like one the server deleted, and go.
//
// A crash may come between any two of these. What the next run finds, and does:
//
//	a move noted, files half moved      the move is finished, or taken back and
//	                                    made again (space.FinishMove)
//	a change saved, no answer noted     the same change is sent again; the
//	                                    server knows it by its id and answers as
//	                                    the first time
//	... which the server refuses        its commit is looked for in the server's
//	                                    history; only when it is not there is the
//	                                    change taken for not made
//	an answer noted, not settled        it is settled
//
// When the server went back to an earlier state, an answer can name a commit
// that is not in its history any more. Then nothing is settled: what was sent
// is unsent again.

// The bounds of one change.
const (
	maxPartFiles = space.MaxApplyFiles
	maxPartText  = space.MaxApplyText
	// maxRefusals is how many files one sync learns from the server that it
	// does not take, one at a time.
	maxRefusals = 5
)

type pass struct {
	s      *Service
	id     string
	r      row // read again after each change
	c      *copyState
	a      *account
	up     Upstream
	sp     *space.Space
	byHand bool

	// send and fetch say which halves may be done.
	send, fetch bool
	// last: nothing can be fetched from now on, only sent.
	last bool
	// blocked is why what the server has is not taken in, though it could be
	// fetched: ErrDiskFull or a *NamesError.
	blocked error
	head    string // the space's commit that the last part was made of
	current bool   // the server was at the shared commit a moment ago
	cut     string // the last cut made in this pass: whole for sure
	tip     string // what was fetched in this pass, "" before
	// sent is a change that the server has and that cannot be settled yet,
	// because nothing can be fetched.
	sent *sendRow

	// all: the last part had everything that could go. What was written since is
	// left for the next sync, or one would never end while somebody writes.
	all      bool
	files    int   // the most files of a part
	text     int64 // and the most text
	refusals int
	refused  []Held // by the server, in this pass
}

// standing is a head that was asked for because something else failed, and that
// says the copy is not where it was thought to be.
type standing struct{ head Head }

func (s *standing) Error() string { return "the server says the space is " + s.head.State }

// sync brings a copy in step: v.Fetch and v.Send say which halves the server
// lets it do.
func (s *Service) sync(ctx context.Context, id string, v verdict, byHand bool) error {
	c, a := s.get(id)
	if c == nil {
		return ErrNoCopy
	}
	ctx, done, err := s.hold(ctx, c)
	if err != nil {
		return err
	}
	defer done()
	r, ok := s.row(id)
	s.mu.Lock()
	quiet := a != nil && a.quiet
	s.mu.Unlock()
	if !ok || r.State == stateMaking || r.Removing != "" || quiet {
		return nil
	}
	cred := s.credOf(r)
	if cred == nil {
		return noSignIn()
	}
	sp, release, err := s.opt.Manager.AcquireQuiet(ctx, id)
	if err != nil {
		return err
	}
	defer release()
	if s.opt.Stores != nil {
		return stopped(ctx, s.syncFiles(ctx, r, cred.up, sp, v, byHand))
	}
	p := &pass{s: s, id: id, r: r, c: c, a: a, up: cred.up, sp: sp, byHand: byHand, send: v.Send, fetch: v.Fetch, last: !v.Fetch, current: v.Current, files: s.partFiles, text: maxPartText}
	if err := p.run(ctx); err != nil {
		// Whatever it stopped at, there may be something to send; but not when
		// it had looked at everything and there was no room for it.
		s.mu.Lock()
		if !(errors.Is(err, errQuota) && c.quotaAt != "") && !notTaken(err) {
			c.dirty = true
		}
		s.mu.Unlock()
		return stopped(ctx, err)
	}
	return nil
}

func (p *pass) update(ctx context.Context, f func(*row), with func(userstate.Q) error) error {
	if err := p.s.update(ctx, p.id, f, with); err != nil {
		return err
	}
	p.r, _ = p.s.row(p.id)
	return nil
}

func (p *pass) run(ctx context.Context) error {
	if p.r.Move != nil {
		if err := p.s.finishMove(ctx, p.id, p.sp); err != nil {
			return err
		}
		p.r, _ = p.s.row(p.id)
		p.current = false // that was about another shared commit
	}
	p.s.at("repaired")
	if p.fetch && p.s.low() {
		// No room for what the server has; what is here may still go.
		p.fetch = false
		if !p.current {
			p.blocked = ErrDiskFull
		}
	}
	if err := p.checkShared(ctx); err != nil {
		return err
	}
	snd, err := getSend(ctx, p.s.opt.DB.Q(), p.id)
	if err != nil {
		return err
	}
	if snd != nil {
		if err := p.resolve(ctx, snd); err != nil {
			return err
		}
	}
	p.refreshLimits(ctx)
	for {
		if p.fetch && p.tip == "" && !p.current {
			if err := p.fetchTip(ctx); err != nil {
				return err
			}
		}
		if p.tip != "" && p.tip != p.r.Shared {
			if err := p.join(ctx, p.r.Shared, nil); err == nil {
				p.s.at("joined")
			} else if notTaken(err) {
				p.sendOnly(err)
			} else {
				return err
			}
		}
		more, err := p.part(ctx)
		if err != nil {
			return err
		}
		if !more && p.blocked != nil {
			return p.blocked
		}
		if !more && p.sent != nil && !p.last {
			return ErrDiskFull
		}
		if !more {
			return nil
		}
	}
}

// notTaken says whether err is about what the server has, which this device
// cannot hold as it is now.
func notTaken(err error) bool {
	return errors.Is(err, ErrDiskFull) || errors.As(err, new(*NamesError))
}

// sendOnly goes on without taking anything in: what is here may still go.
func (p *pass) sendOnly(why error) { p.fetch, p.blocked, p.tip = false, why, "" }

// names refuses a commit with files that this system cannot store under their
// names. Git stops at some of them half way, and others are a name of something
// else: "a:b" is a part of the file a. Of two that are one name to the disk one
// would write over the other. clash says that the space has met such two, on a
// disk that is not as this system's usually are.
func (p *pass) names(ctx context.Context, tip string, clash bool) error {
	var find func([]string) []string
	switch {
	case p.s.system == "windows":
		find = badNames
	case p.s.system == "darwin" || clash:
		find = sameNames
	default:
		return nil
	}
	st, done := p.s.store(p.id)
	defer done()
	files, err := st.TrackedFiles(ctx, tip)
	if err != nil {
		return err
	}
	if bad := find(files); len(bad) > 0 {
		return &NamesError{Paths: bad}
	}
	return nil
}

// refreshLimits asks for the server's limit on a file when one is held for it:
// the limit may have been raised.
func (p *pass) refreshLimits(ctx context.Context) {
	if !p.send || !p.byHand && !slices.ContainsFunc(p.r.Held, func(h Held) bool { return h.Reason == HeldTooLarge || h.Reason == HeldType || h.Reason == HeldContent }) {
		return
	}
	in, err := p.up.Info(ctx, p.r.Space)
	if err != nil {
		return // what follows meets the same
	}
	if err := p.update(ctx, func(r *row) { r.MaxFile, r.Types = in.MaxFile, in.AttachmentTypes }, nil); err != nil {
		p.s.log.Warn("the server's limit on a file could not be noted", "error", err)
	}
}

// low says whether there is too little room to take anything in.
func (s *Service) low() bool {
	free, err := s.opt.FreeDisk(s.opt.Layout.Dir)
	return err == nil && free < lowDisk
}

// room says how much a join may write.
func (s *Service) room() (int64, bool) {
	free, err := s.opt.FreeDisk(s.opt.Layout.Dir)
	return free - s.roomLeft, err == nil
}

// finishMove puts right a move of the files that was cut short, and notes what
// it was for when it had been made.
func (s *Service) finishMove(ctx context.Context, id string, sp *space.Space) error {
	r, ok := s.row(id)
	if !ok || r.Move == nil {
		return nil
	}
	m := r.Move
	done, err := sp.FinishMove(ctx, m.From, m.To)
	if err != nil && !errors.Is(err, space.ErrBaseUnknown) {
		s.setHalfway(id, true)
		return err
	}
	defer s.setHalfway(id, false)
	s.at("move finished")
	if !done {
		return s.update(ctx, id, func(r *row) { r.Move = nil }, nil)
	}
	return s.joined(ctx, id, m.Tip, m.Settle)
}

func (s *Service) setHalfway(id string, on bool) {
	s.mu.Lock()
	if c := s.copies[id]; c != nil {
		c.halfway = on
	}
	s.mu.Unlock()
}

// repair puts right a move of a copy's files that failed.
func (s *Service) repair(ctx context.Context, id string) error {
	c, _ := s.get(id)
	if c == nil {
		return nil
	}
	ctx, done, err := s.hold(ctx, c)
	if err != nil {
		return err
	}
	defer done()
	sp, release, err := s.opt.Manager.AcquireQuiet(ctx, id)
	if err != nil {
		return stopped(ctx, err)
	}
	defer release()
	return stopped(ctx, s.finishMove(ctx, id, sp))
}

// joined notes that the space has everything of tip; settle, that the saved
// change is in it.
func (s *Service) joined(ctx context.Context, id, tip string, settle bool) error {
	var with func(userstate.Q) error
	if settle {
		with = func(q userstate.Q) error { return dropSend(ctx, q, id) }
	}
	if err := s.update(ctx, id, func(r *row) { r.Shared, r.Move = tip, nil }, with); err != nil {
		return err
	}
	if settle {
		s.setSending(id, false)
	}
	return nil
}

func (s *Service) setSending(id string, on bool) {
	s.mu.Lock()
	if c := s.copies[id]; c != nil {
		c.sending = on
	}
	s.mu.Unlock()
}

// checkShared makes sure that the copy has the commit it is said to share. It
// does not when its folder came from a backup that is older than the engine's
// file: then the newest commit it has in common with the server is as good. With
// none there is nothing to compare with, and the copy can only be read.
func (p *pass) checkShared(ctx context.Context) error {
	if ok, err := p.sp.HasInHistory(ctx, p.r.Shared, p.r.Shared); err != nil || ok {
		return err
	}
	if !p.fetch {
		return errors.New("the copy is older than what was last noted of it")
	}
	// The fetch may bring that commit. The files are older than it all the same,
	// and on it as the base what came between would look like the person's own
	// undoing: so it is forgotten first.
	if err := p.update(ctx, func(r *row) { r.Shared = "" }, nil); err != nil {
		return err
	}
	if err := p.fetchTip(ctx); err != nil {
		return err
	}
	base, err := p.sp.CommonBase(ctx, p.tip)
	if err != nil {
		return err
	}
	if base == "" {
		return errors.Join(p.s.setAccess(ctx, p.id, stateReadOnly, ReasonRestored), errNoBase)
	}
	return p.update(ctx, func(r *row) { r.Shared, r.Looked = base, "" }, func(q userstate.Q) error { return dropSend(ctx, q, p.id) })
}

var errNoBase = errors.New("the copy and the server's space have no history in common; what is in the copy can be exported")

// fetchTip fetches the server's commit. Git's own words about a failure are not
// trusted: the server is asked where the space is, and that answer counts.
func (p *pass) fetchTip(ctx context.Context) error {
	tip, err := p.sp.FetchRemote(ctx)
	if err == nil && tip != "" {
		p.tip = tip
		p.s.at("fetched")
		return nil
	}
	if ctx.Err() != nil {
		return ctx.Err()
	}
	if errors.Is(err, space.ErrClosed) {
		return err
	}
	if err == nil {
		err = errors.New("the server's space has no commit")
	}
	return p.s.where(ctx, p.r, p.up, err)
}

// where asks the server where a space is because something failed with cause.
func (s *Service) where(ctx context.Context, r row, up Upstream, cause error) error {
	heads, err := up.Heads(ctx, []Ask{{Space: r.Space, Unsent: r.Unsent}})
	if err != nil {
		return err
	}
	for _, h := range heads {
		if h.Space == r.Space && h.State != HeadOK && h.State != HeadReadOnly {
			return &standing{h}
		}
	}
	return &Unavailable{Err: cause}
}

// join takes in the fetched commit on a base. settle is the change that is
// settled by it, nil for none.
func (p *pass) join(ctx context.Context, base string, settle *sendRow) error {
	tip := p.tip
	if err := p.names(ctx, tip, false); err != nil {
		return err
	}
	if ok, err := p.sp.HasInHistory(ctx, p.r.Shared, tip); err != nil {
		return err
	} else if !ok {
		// The server went back. What it dropped is dropped here too, as
		// designed; the commit it was in stays findable.
		if err := p.sp.KeepHead(ctx); err != nil {
			return err
		}
	}
	o := space.JoinOptions{RemoteIsOurs: true, Base: base, NoServiceWrites: true, ToTip: true, Room: p.s.room, BeforeMove: func(from, to string) error {
		err := p.update(ctx, func(r *row) { r.Move = &move{Base: base, Tip: tip, From: from, To: to, Settle: settle != nil} }, nil)
		p.s.at("move noted")
		return err
	}}
	for try := 0; ; try++ {
		res, err := p.sp.Join(ctx, o)
		var se *space.SyncError
		if errors.As(err, &se) && se.Code == space.SyncDirty && len(se.Paths) > 0 && try < 3 {
			// Changed in the folder by something else than the space: the
			// person's too.
			if err := p.sp.CommitOutside(ctx, se.Paths); err != nil {
				return err
			}
			continue
		}
		if errors.Is(err, space.ErrNoRoom) {
			return ErrDiskFull
		}
		if errors.As(err, &se) && se.Code == space.SyncCase {
			return cmp.Or(p.names(ctx, tip, true), err)
		}
		if err != nil {
			if now, ok := p.s.row(p.id); ok && now.Move != nil {
				// Files may have moved already. Nobody writes over half of one:
				// it is put right now or, if that fails too, as soon as it can be.
				if ferr := p.s.finishMove(ctx, p.id, p.sp); ferr != nil {
					p.s.log.Warn("a copy's files are half way between two versions", "space", p.id, "error", ferr)
				}
			}
			return err
		}
		if res.Tip != tip {
			// Noted as taken in, what is missing would go as deleted.
			return fmt.Errorf("the space took in %q, not the fetched commit", res.Tip)
		}
		p.s.at("moved")
		if res.ConflictPages > 0 {
			p.s.mu.Lock()
			p.c.conflicts = res.ConflictPages
			p.s.mu.Unlock()
		}
		if err := p.s.joined(ctx, p.id, tip, settle != nil); err != nil {
			return err
		}
		p.r, _ = p.s.row(p.id)
		if res.Changed > 0 || res.State == space.SyncMerged {
			p.rename(ctx)
		}
		return nil
	}
}

// rename follows what the space says of itself.
func (p *pass) rename(ctx context.Context) {
	name, inbox := p.sp.Name(), ""
	e, ok := p.s.opt.Registry.Get(p.id)
	if !ok {
		return
	}
	if v, ok := p.sp.Inbox(); ok {
		inbox = v
	}
	if name == "" {
		name = e.Name
	}
	if inbox == "" {
		inbox = e.Inbox
	}
	if name == e.Name && inbox == e.Inbox {
		return
	}
	if err := p.s.opt.Registry.UpdateNameInbox(ctx, p.id, name, inbox); err != nil {
		p.s.log.Warn("could not follow the new name of a copy", "space", p.id, "error", err)
		return
	}
	if err := p.update(ctx, func(r *row) { r.Name = name }, nil); err != nil {
		p.s.log.Warn("could not follow the new name of a copy", "space", p.id, "error", err)
	}
}

// resolve finds out what became of a change that was on its way when the last
// sync ended.
func (p *pass) resolve(ctx context.Context, snd *sendRow) error {
	switch {
	case snd.Accepted != "" && !p.fetch:
		p.sent = snd
		return nil
	case snd.Accepted != "":
		return p.settle(ctx, snd)
	case p.send:
		return p.deliver(ctx, snd)
	case p.fetch:
		_, err := p.look(ctx, snd)
		return err
	}
	return nil
}

// part sends one part of what is not sent; more is false when there was none,
// or no more can be done.
func (p *pass) part(ctx context.Context) (more bool, err error) {
	if err := p.sp.Flush(); err != nil {
		return false, err
	}
	p.s.mu.Lock()
	p.c.dirty = false // a commit from here on sets it again
	quota := p.c.quotaAt
	p.s.mu.Unlock()
	head, changes, err := p.sp.ChangesSince(ctx, p.r.Shared)
	if err != nil {
		return false, err
	}
	p.head = head
	unsent := len(changes)
	if p.sent != nil {
		if changes, err = p.sinceSent(ctx, changes); err != nil {
			return false, err
		}
	}
	if !p.send {
		return false, p.update(ctx, func(r *row) { r.Unsent, r.Synced = unsent, p.s.now() }, nil)
	}
	if quota == head && !p.byHand && len(changes) > 0 {
		return false, errQuota
	}
	if p.all {
		// What is left is what was held, or was written since: a held file with
		// another content as well.
		held := map[string]string{}
		for _, h := range p.r.Held {
			held[h.Path] = h.Blob
		}
		if !slices.ContainsFunc(changes, func(c space.TreeChange) bool { b, ok := held[c.Path]; return !ok || b != c.NewID }) {
			return false, p.update(ctx, func(r *row) { r.Unsent, r.Looked, r.Synced = unsent, head, p.s.now() }, nil)
		}
		p.s.mu.Lock()
		p.c.dirty = true
		p.s.mu.Unlock()
		return false, p.update(ctx, func(r *row) { r.Unsent, r.Synced = unsent, p.s.now() }, nil)
	}
	pick, err := p.choose(ctx, changes)
	if err != nil {
		return false, err
	}
	if len(pick.files) == 0 {
		return false, p.update(ctx, func(r *row) { r.Unsent, r.Held, r.Looked, r.Synced = unsent, pick.held, head, p.s.now() }, nil)
	}
	base := p.r.Shared
	if p.sent != nil {
		base = p.sent.Cut
	}
	cut, err := p.sp.CutCommit(ctx, base, pick.changes)
	if err != nil {
		return false, err
	}
	p.cut = cut
	p.s.at("cut")
	snd := &sendRow{Change: randomID(), Base: p.r.Shared, Cut: cut, Files: pick.files}
	if err := p.update(ctx, func(r *row) { r.Unsent, r.Held = unsent, pick.held }, func(q userstate.Q) error {
		return putSend(ctx, q, p.id, snd, p.s.now())
	}); err != nil {
		return false, err
	}
	p.s.setSending(p.id, true)
	p.s.at("saved")
	if err := p.deliver(ctx, snd); err != nil {
		return false, err
	}
	p.all = pick.all && p.r.Shared != snd.Base && !p.last
	return true, nil
}

var errQuota = errors.New("the server has no room for these changes")

// sinceSent are those of the changes that the server does not have though what
// it has cannot be fetched. A file that went once and changed since would be a
// conflict there, as the server's version of it is not known here: it waits,
// unless nothing will ever be fetched again.
func (p *pass) sinceSent(ctx context.Context, changes []space.TreeChange) ([]space.TreeChange, error) {
	_, later, err := p.sp.ChangesSince(ctx, p.sent.Cut)
	if err != nil {
		return nil, err
	}
	differs := map[string]string{}
	for _, c := range later {
		differs[c.Path] = c.OldID
	}
	var out []space.TreeChange
	for _, c := range changes {
		if had, ok := differs[c.Path]; ok && (p.last || had == c.OldID) {
			out = append(out, c)
		}
	}
	return out, nil
}

// deliver sends a saved change, as often as it takes with the same id, and
// settles it. nil means the pass goes on: the change is settled, or it is known
// not to have been made and is saved no more.
func (p *pass) deliver(ctx context.Context, snd *sendRow) error {
	for again := false; ; again = true {
		ok, err := p.post(ctx, snd)
		if err == nil && !ok {
			// What was to be sent cannot be read back (the disk lost it).
			if !p.fetch {
				return errors.New("a saved change cannot be read")
			}
			_, err := p.look(ctx, snd)
			return err
		}
		if err == nil {
			p.s.at("accepted")
			if !p.fetch {
				p.sent = snd
				return nil
			}
			return p.settle(ctx, snd)
		}
		var re *Refusal
		if !errors.As(err, &re) {
			return err
		}
		if re.Code == SaysStageExpired && !again {
			continue
		}
		return p.refusedWith(ctx, snd, re)
	}
}

// post sends a change and notes the answer; ok is false when its contents
// cannot be read.
func (p *pass) post(ctx context.Context, snd *sendRow) (ok bool, err error) {
	c := Change{ID: snd.Change}
	var ids, pages []string
	for _, f := range snd.Files {
		if !f.Delete {
			ids = append(ids, f.Blob)
			if f.SHA256 == "" {
				pages = append(pages, f.Blob)
			}
		}
	}
	if ok, err := p.whole(ctx, snd.Cut, ids); err != nil || !ok {
		return false, err
	}
	texts, err := p.sp.ReadBlobs(ctx, pages)
	if err != nil {
		return false, err
	}
	paths := make([]space.PathChange, len(snd.Files))
	sums := map[string]string{}
	for i, f := range snd.Files {
		paths[i] = space.PathChange{File: space.ApplyFile{Path: f.Path, Page: f.ID, Delete: f.Delete}, WasBlob: f.BaseBlob, WasPage: f.Was}
		if f.SHA256 != "" {
			sums[f.Path] = f.SHA256
		} else if !f.Delete {
			paths[i].File.Data = texts[f.Blob]
		}
	}
	for _, f := range space.FilesOfPaths(snd.Base, paths) {
		cf := ChangeFile{Page: f.Page, Path: f.Path, Delete: f.Delete, Data: f.Data, Base: f.Base}
		if !f.Delete {
			cf.SHA256 = sums[f.Path]
		}
		c.Files = append(c.Files, cf)
	}
	for _, f := range snd.Files {
		if f.SHA256 == "" {
			continue
		}
		if err := p.up.Stage(ctx, f.SHA256, f.Size, func() (io.ReadCloser, error) { return p.blob(ctx, f.Blob), nil }); err != nil {
			var re *Refusal
			if errors.As(err, &re) && re.Path == "" {
				re.Path = f.Path
			}
			return true, err
		}
	}
	p.s.at("staged")
	got, err := p.up.Apply(ctx, p.r.Space, c)
	if err != nil {
		return true, err
	}
	p.s.at("answered")
	snd.Accepted = got.Commit
	p.s.mu.Lock()
	p.c.quotaAt = ""
	if len(got.Conflicts) > 0 {
		p.c.conflicts = len(got.Conflicts)
	}
	p.s.mu.Unlock()
	return true, p.save(ctx, snd)
}

// whole reports whether a cut can still be read with the contents named by ids.
func (p *pass) whole(ctx context.Context, cut string, ids []string) (bool, error) {
	if cut == p.cut {
		return true, nil // made a moment ago
	}
	return p.sp.Readable(ctx, cut, ids)
}

// save writes the saved change again.
func (p *pass) save(ctx context.Context, snd *sendRow) error {
	return p.update(ctx, func(*row) {}, func(q userstate.Q) error { return putSend(ctx, q, p.id, snd, p.s.now()) })
}

// blob reads a content of the space's repository.
func (p *pass) blob(ctx context.Context, id string) io.ReadCloser {
	r, w := io.Pipe()
	go func() { w.CloseWithError(p.sp.CopyBlob(ctx, id, w)) }()
	return r
}

// settle takes in the server's answer to a change: snd.Accepted has it.
func (p *pass) settle(ctx context.Context, snd *sendRow) error {
	p.tip = ""
	if err := p.fetchTip(ctx); err != nil {
		return err
	}
	return p.settleOn(ctx, snd)
}

func (p *pass) settleOn(ctx context.Context, snd *sendRow) error {
	in, err := p.sp.HasInHistory(ctx, snd.Accepted, p.tip)
	if err != nil {
		return err
	}
	if !in {
		// The server took it and has lost it since: it goes again.
		p.s.log.Warn("the server went back to a state before a change it had taken; the change is sent again", "space", p.id)
		if err := p.sp.KeepHead(ctx); err != nil {
			return err
		}
		if err := p.drop(ctx); err != nil {
			return err
		}
		if p.refusals++; p.refusals > maxRefusals {
			return errors.New("the server does not keep the changes it takes")
		}
		return nil
	}
	var ids []string
	for _, f := range snd.Files {
		if !f.Delete {
			ids = append(ids, f.Blob)
		}
	}
	base := snd.Cut
	if ok, err := p.whole(ctx, base, ids); err != nil {
		return err
	} else if !ok {
		// On the commit before, what was sent looks like the person's own edit
		// and the server's: the same on both sides. At worst that makes a
		// conflict copy.
		p.s.log.Warn("what was sent of a copy cannot be read any more; its answer is merged", "space", p.id)
		base = p.r.Shared
	} else if p.r.Assets != AssetsInSpace {
		// They go from the space's folder with the answer, which does not hold
		// them.
		p.keepSent(ctx, snd)
	}
	if err := p.join(ctx, base, snd); notTaken(err) {
		p.sendOnly(err)
		p.sent = snd
		return nil
	} else if err != nil {
		return err
	}
	p.s.at("settled")
	return nil
}

// look finds out from the server's history whether it made a change that it
// refuses now, or that cannot be sent again. Found, the change is settled. Not
// found, it is saved no more, and what it held is unsent.
func (p *pass) look(ctx context.Context, snd *sendRow) (made bool, err error) {
	if !p.fetch {
		return false, errors.New("what became of a change cannot be found out now")
	}
	p.tip = ""
	if err := p.fetchTip(ctx); err != nil {
		return false, err
	}
	at, err := p.sp.AppliedIn(ctx, snd.Change, snd.Base, p.tip)
	if err != nil {
		return false, err
	}
	if at == "" {
		return false, p.drop(ctx)
	}
	snd.Accepted = at
	if err := p.save(ctx, snd); err != nil {
		return false, err
	}
	p.s.at("found")
	return true, p.settleOn(ctx, snd)
}

// drop forgets the saved change.
func (p *pass) drop(ctx context.Context) error {
	if err := p.update(ctx, func(*row) {}, func(q userstate.Q) error { return dropSend(ctx, q, p.id) }); err != nil {
		return err
	}
	p.s.setSending(p.id, false)
	p.s.at("dropped")
	return nil
}

// refusedWith deals with a change the server does not take. A refusal alone
// never says that the change was not made: its commit is looked for first.
func (p *pass) refusedWith(ctx context.Context, snd *sendRow, re *Refusal) error {
	switch re.Status {
	case 403, 404, 426:
		return re // about the copy, not the change (Service.act)
	}
	if !p.fetch {
		return re
	}
	made, err := p.look(ctx, snd)
	if err != nil || made {
		return err
	}
	if re.Code == SaysBaseUnknown || re.Code == SaysConflict && re.Path == "" {
		// Joined on the shared commit, it goes again as another change.
		if p.refusals++; p.refusals > maxRefusals {
			return re
		}
		return nil
	}
	if re.Status == 507 {
		p.s.mu.Lock()
		p.c.quotaAt = p.head // what is written since may fit
		p.s.mu.Unlock()
		return fmt.Errorf("%w: %s", errQuota, re.Msg)
	}
	for _, f := range snd.Files {
		if f.Path != re.Path && len(snd.Files) > 1 {
			continue
		}
		if re.Path == "" && re.Status != 413 {
			break // nothing says that it is this file
		}
		h := Held{Path: f.Path, Reason: HeldRefused, Blob: f.Blob}
		if re.Status == 413 {
			h.Reason, h.Limit = HeldTooLarge, p.r.MaxFile
		}
		if re.Code == SaysType {
			h.Reason = HeldType
			p.s.refusedType(ctx, &p.r, re.Allowed)
		}
		if re.Code == SaysContent {
			h.Reason = HeldContent
		}
		p.refused = append(p.refused, h)
		if p.refusals++; p.refusals > maxRefusals {
			// The rest is learned next time.
			return errors.Join(p.update(ctx, func(r *row) { r.Held = append(slices.Clone(r.Held), p.refused...) }, nil), re)
		}
		return nil
	}
	if re.Status == 413 && len(snd.Files) > 1 {
		var text int64
		for _, f := range snd.Files {
			if f.SHA256 == "" {
				text += f.Size
			}
		}
		p.files, p.text = (len(snd.Files)+1)/2, max(1, text/2)
		return nil
	}
	return re
}
