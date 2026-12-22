package copies

import (
	"cmp"
	"context"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"time"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
)

// What is done about a verdict (decide.go), and how a copy goes.
//
// A copy goes in steps, each of which may be done again:
//
//	1. the row says that it is going, and why
//	2. nobody is given the space any more, and who has it is waited for
//	3. a copy that only lost its access is looked at once more, now that
//	   nothing writes in it: with anything unsent it stays, read-only
//	4. the folder is moved aside and deleted, then the index and journal, then
//	   the rows, in one transaction with the note that the server is to be told
//	5. the server is told, as often as it takes; nothing waits for that

// reasonByHand: the person turned the copy off, and was told what is unsent.
const reasonByHand = "by_hand"

// forced says whether a copy that goes for this reason goes with what is
// unsent in it.
func forced(reason string) bool { return reason == ReasonRemoved || reason == reasonByHand }

// ErrUnsent: the copy has changes that are not on the server.
var ErrUnsent = errors.New("the copy has changes that are not on the server yet")

// retireWait is how long a removal waits for the requests that use the space.
const retireWait = 30 * time.Second

// act does what a verdict says. When what it tries fails in a way that says the
// copy is not where it was thought to be, the new answer is acted on, once.
func (s *Service) act(ctx context.Context, id string, v verdict, byHand bool) error {
	for again := false; ; again = true {
		err := s.carryOut(ctx, id, v, byHand)
		if err == nil {
			return nil
		}
		r, ok := s.row(id)
		a := s.accountOf(r)
		cred := s.credOf(r)
		if !ok || a == nil || cred == nil {
			return err
		}
		var ended *Ended
		if errors.As(err, &ended) {
			return s.ended(ctx, a, cred, ended)
		}
		var re *Refusal
		if errors.As(err, &re) {
			switch {
			case re.Code == SaysCopyRemoved:
				err = &standing{Head{Space: r.Space, State: HeadRemove}}
			case re.Status == 403 && (re.Code == SaysNoPermission || re.Code == SaysSpaceDisabled || re.Code == SaysFeatureOff):
				// What is unsent stays; the saved change too, until the server
				// can be asked what became of it.
				return s.setAccess(ctx, id, stateReadOnly, re.Code)
			case re.Status == 404:
				err = s.where(ctx, r, cred.up, re)
			case re.Status == 426:
				s.mu.Lock()
				if c := s.copies[id]; c != nil {
					c.fails = 20 // as seldom as anything is tried
				}
				s.mu.Unlock()
				return err
			}
			if errors.As(err, &ended) {
				return s.ended(ctx, a, cred, ended)
			}
		}
		var st *standing
		if !errors.As(err, &st) || again {
			return err
		}
		sit := s.situation(r, byHand)
		if v = decideHead(sit, st.head); v.Remove == releaseCopy || st.head.State == HeadOff {
			sit.Other = s.other(ctx, a, r)
			v = decideHead(sit, st.head)
		}
	}
}

// idle says whether a verdict asks for nothing that is not so already. kept says
// that the copy was to go, was looked at, and stayed.
func idle(r row, v verdict, kept bool) bool {
	if kept && (v.Remove == releaseCopy || v.Remove == sendThenRelease) {
		return r.State == stateReadOnly && r.Reason == v.Reason
	}
	return !v.Fetch && v.Remove == keepCopy && (v.Access == accessAsIs || v.Access == accessWrite && r.State == stateOK ||
		v.Access == accessRead && r.State == stateReadOnly && r.Reason == v.Reason)
}

func (s *Service) carryOut(ctx context.Context, id string, v verdict, byHand bool) error {
	switch v.Access {
	case accessWrite:
		if err := s.setAccess(ctx, id, stateOK, ""); err != nil {
			return err
		}
	case accessRead:
		if err := s.setAccess(ctx, id, stateReadOnly, v.Reason); err != nil {
			return err
		}
	}
	switch v.Remove {
	case removeCopy, releaseCopy:
		r, _ := s.row(id)
		if err := s.remove(ctx, id, v.Reason, v.Confirm); err != nil {
			return err
		}
		if a, cred := s.accountOf(r), s.credOf(r); v.Confirm && a != nil && cred != nil {
			s.confirmRemovals(ctx, a, cred)
		}
		return nil
	case sendThenRelease:
		// Nothing can be fetched any more, only sent.
		if err := s.sync(ctx, id, false, true, byHand); err != nil {
			return err
		}
		return s.remove(ctx, id, v.Reason, false)
	}
	if v.Fetch {
		return s.sync(ctx, id, true, v.Send, byHand)
	}
	return nil
}

// setAccess says whether a person may write in a copy.
func (s *Service) setAccess(ctx context.Context, id, state, reason string) error {
	r, ok := s.row(id)
	if !ok || r.State == stateMaking || r.State == state && r.Reason == reason {
		return nil
	}
	if err := s.update(ctx, id, func(r *row) { r.State, r.Reason = state, reason }, nil); err != nil {
		return err
	}
	if state == stateOK {
		s.mu.Lock()
		if c := s.copies[id]; c != nil {
			c.kept = false
			c.dirty = c.dirty || c.Unsent > 0
		}
		s.mu.Unlock()
	}
	return nil
}

// other says whether another credential of the account reaches a copy, and has
// the copy go on with it when one does.
func (s *Service) other(ctx context.Context, a *account, r row) reach {
	s.mu.Lock()
	var rest []*credential
	for _, c := range a.creds {
		if c.ID != r.Credential && !c.Ended {
			rest = append(rest, c)
		}
	}
	s.mu.Unlock()
	out := reachNone
	for _, c := range rest {
		heads, err := c.up.Heads(ctx, []Ask{{Space: r.Space, Unsent: r.Unsent}})
		var ended *Ended
		if errors.As(err, &ended) {
			continue
		}
		if err != nil {
			out = reachUnknown
			continue
		}
		i := slices.IndexFunc(heads, func(h Head) bool { return h.Space == r.Space })
		if i < 0 {
			out = reachUnknown
			continue
		}
		switch h := heads[i]; h.State {
		case HeadGone, HeadOff:
		case HeadOK, HeadReadOnly, HeadDisabled, HeadRestoring:
			if err := s.update(ctx, r.ID, func(r *row) { r.Credential = c.ID }, nil); err != nil {
				return reachUnknown
			}
			return reachYes
		default:
			out = reachUnknown
		}
	}
	return out
}

// ended deals with the refusal of a credential, and answers it (or what went
// wrong meanwhile).
func (s *Service) ended(ctx context.Context, a *account, cred *credential, e *Ended) error {
	if err := s.setEnded(ctx, cred, true, e.Copies); err != nil {
		return err
	}
	var first error
	all := e.Copies == RemoveCopies
	for _, r := range s.rowsOf(a.ID) {
		mine := r.Credential == cred.ID
		sit := s.situation(r, false)
		v := decideEnded(sit, e, mine)
		if mine && v.Remove != removeCopy {
			sit.Other = s.other(ctx, a, r)
			v = decideEnded(sit, e, mine)
		}
		if v == (verdict{}) {
			continue
		}
		if all {
			v.Confirm = false // told once for all of them
		}
		if err := s.carryOut(ctx, r.ID, v, false); err != nil {
			first = cmp.Or(first, err)
		}
	}
	if first != nil {
		return first // the server says the same again when it is asked again
	}
	if all {
		if err := s.owe(ctx, a, "*"); err != nil {
			return err
		}
		if e.Confirm != nil {
			if err := e.Confirm(ctx); err == nil {
				return errors.Join(s.paid(ctx, a, "*"), e)
			}
		}
	}
	s.confirmRemovals(ctx, a, cred)
	return e
}

func (s *Service) setEnded(ctx context.Context, cred *credential, on bool, copies string) error {
	s.mu.Lock()
	same := cred.Ended == on && cred.EndedCopies == copies
	s.mu.Unlock()
	if same {
		return nil
	}
	state := "ok"
	if on {
		state = "ended"
	}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	if _, err := s.opt.DB.Q().Exec(context.WithoutCancel(ctx), `UPDATE account_credentials SET state = ?, ended_copies = ? WHERE account = ? AND id = ?`, state, copies, cred.Account, cred.ID); err != nil {
		return err
	}
	s.mu.Lock()
	cred.Ended, cred.EndedCopies = on, copies
	s.mu.Unlock()
	return nil
}

// Removing --------------------------------------------------------------------

// remove takes a copy off this device for a reason. A copy with anything unsent
// goes only for a forced one; else it stays, read-only.
func (s *Service) remove(ctx context.Context, id, reason string, confirm bool) error {
	c, _ := s.get(id)
	if c == nil {
		return nil
	}
	if err := c.lock(ctx); err != nil {
		return err
	}
	defer c.unlock()
	r, ok := s.row(id)
	if !ok {
		return nil
	}
	if !forced(reason) && r.State != stateMaking {
		// Seen from outside, before anybody's work is disturbed.
		if why := s.unsentIn(ctx, r); why != "" {
			s.keepIt(id)
			return s.setAccess(ctx, id, stateReadOnly, reason)
		}
	}
	if err := s.update(ctx, id, func(r *row) { r.Removing, r.Confirm = reason, r.Confirm || confirm }, nil); err != nil {
		return err
	}
	s.at("removing noted")
	return s.removeNoted(ctx, id)
}

// resumeRemoval goes on with a removal that a crash cut short.
func (s *Service) resumeRemoval(ctx context.Context, id string) error {
	c, _ := s.get(id)
	if c == nil {
		return nil
	}
	if err := c.lock(ctx); err != nil {
		return err
	}
	defer c.unlock()
	return s.removeNoted(ctx, id)
}

// keepIt remembers that a copy that was to go has something unsent, so that it is
// not looked at again every minute.
func (s *Service) keepIt(id string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if c := s.copies[id]; c != nil {
		c.kept = true
	}
}

func (s *Service) removeNoted(ctx context.Context, id string) error {
	r, ok := s.row(id)
	if !ok || r.Removing == "" {
		return nil
	}
	mgr := s.opt.Manager
	wait, cancel := context.WithTimeout(ctx, retireWait)
	defer cancel()
	if err := mgr.Retire(wait, id); err != nil {
		return err
	}
	defer mgr.Restore(id)
	s.at("retired")
	_, whole := s.opt.Registry.Get(id)
	if _, err := os.Lstat(s.root(id)); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	} else if whole && err == nil && !forced(r.Removing) {
		if why := s.unsentIn(ctx, r); why != "" {
			s.keepIt(id)
			s.log.Info("a copy that is no longer shared is kept, for what is unsent in it", "space", id, "why", why)
			return s.update(ctx, id, func(r *row) {
				r.State, r.Reason, r.Removing, r.Confirm = stateReadOnly, r.Removing, "", false
			}, nil)
		}
	}
	aside := filepath.Join(s.accountDir(r.Account), "removed-"+id)
	if err := os.Rename(s.root(id), aside); err != nil && !errors.Is(err, os.ErrNotExist) {
		s.log.Info("a copy is deleted where it is", "space", id, "error", err)
	}
	s.at("aside")
	if err := spaces.RemoveAll(aside); err != nil {
		return err
	}
	if err := s.removeFolder(id); err != nil {
		return err
	}
	s.at("deleted")
	if a := s.accountOf(r); a != nil {
		a.cache.forget(ctx, r.Space)
	}
	return s.forget(ctx, r)
}

// forget removes the rows of a copy whose files are gone.
func (s *Service) forget(ctx context.Context, r row) error {
	ctx = context.WithoutCancel(ctx)
	if now, ok := s.row(r.ID); ok {
		r = now
	}
	rows := func(q userstate.Q) error {
		if err := dropSend(ctx, q, r.ID); err != nil {
			return err
		}
		if r.Confirm {
			if err := putConfirm(ctx, q, r.Account, r.Space, s.now()); err != nil {
				return err
			}
		}
		_, err := q.Exec(ctx, `DELETE FROM copies WHERE id = ?`, r.ID)
		return err
	}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	_, err := s.opt.Registry.DeleteWith(ctx, r.ID, rows)
	if errors.Is(err, spaces.ErrNotFound) {
		err = s.opt.DB.Tx(ctx, "", rows)
	}
	if err != nil {
		return err
	}
	s.mu.Lock()
	delete(s.copies, r.ID)
	if a := s.accounts[r.Account]; a != nil && r.Confirm {
		a.owed = append(a.owed, r.Space)
	}
	s.mu.Unlock()
	s.at("forgotten")
	s.log.Info("a copy of a server's space was removed from this device", "space", r.ID, "reason", r.Removing)
	return nil
}

// unsentIn says what would be lost with a copy, "" when that is nothing: words
// in a draft, a change whose fate is not known, files that are not in the last
// commit the server is known to have. What cannot be found out counts.
func (s *Service) unsentIn(ctx context.Context, r row) string {
	drafts, err := userstate.SpaceDraftTexts(ctx, s.opt.DB.Q(), r.ID, "", "", 1)
	if err != nil {
		return "the drafts cannot be read"
	} else if len(drafts) > 0 {
		return "there are drafts"
	}
	has := r.Shared
	snd, err := getSend(ctx, s.opt.DB.Q(), r.ID)
	switch {
	case err != nil:
		return "the changes on their way cannot be read"
	case snd != nil && snd.Accepted == "":
		return "a change is on its way"
	case snd != nil:
		has = snd.Cut // the server has what was cut, though it could not be fetched
	}
	if r.Move != nil {
		return "its files are half way between two versions"
	}
	return space.Remains(ctx, s.root(r.ID), s.opt.Layout.StateDir(r.ID), has)
}

// Unkeep takes a copy off this device because the person wants that. With
// changes that are not on the server it is refused, unless discard says that
// they were told and want it all the same.
func (s *Service) Unkeep(ctx context.Context, id string, discard bool) error {
	r, ok := s.row(id)
	if !ok {
		return ErrNoCopy
	}
	if !discard && r.State != stateMaking {
		if why := s.unsentIn(ctx, r); why != "" {
			return ErrUnsent
		}
	}
	reason := reasonByHand
	if !discard {
		reason = ReasonGone // looked at once more, when nothing writes
	}
	if err := s.remove(ctx, id, reason, false); err != nil {
		return err
	}
	if _, still := s.row(id); still {
		return ErrUnsent
	}
	if a, cred := s.accountOf(r), s.credOf(r); a != nil && cred != nil && !cred.Ended {
		if err := cred.up.Unregister(ctx, r.Space, a.install); err != nil {
			s.log.Info("the server was not told that a copy is kept no more", "space", id, "error", err)
		}
	}
	return nil
}

// Leaving is what becomes of unsent changes at a sign-out.
type Leaving int

const (
	// SendFirst: they are sent; when that cannot be, nothing is signed out.
	SendFirst Leaving = iota
	// ExportFirst: they are written to a folder.
	ExportFirst
	// DiscardThem: they are lost, as the person chose.
	DiscardThem
)

// SignOut takes an account and all its copies off this device. exportTo is the
// folder for ExportFirst.
func (s *Service) SignOut(ctx context.Context, accountID string, how Leaving, exportTo string) error {
	s.mu.Lock()
	a := s.accounts[accountID]
	s.mu.Unlock()
	if a == nil {
		return ErrNoAccount
	}
	rows := s.rowsOf(accountID)
	for _, r := range rows {
		if r.State == stateMaking || how == DiscardThem || s.unsentIn(ctx, r) == "" {
			continue
		}
		switch how {
		case SendFirst:
			if err := s.SyncNow(ctx, r.ID); err != nil {
				return err
			}
			if now, ok := s.row(r.ID); ok && s.unsentIn(ctx, now) != "" {
				return ErrUnsent
			}
		case ExportFirst:
			// Nothing is written in it any more, so that the export has all.
			if err := s.setAccess(ctx, r.ID, stateReadOnly, ReasonSignedOut); err != nil {
				return err
			}
			if err := s.ExportUnsent(ctx, r.ID, filepath.Join(exportTo, r.ID)); err != nil {
				return errors.Join(err, s.setAccess(ctx, r.ID, r.State, r.Reason))
			}
		}
	}
	for _, r := range rows {
		// Sent or not, it is looked at once more unless the person gave it up
		// or has it elsewhere.
		if err := s.Unkeep(ctx, r.ID, how != SendFirst); err != nil && !errors.Is(err, ErrNoCopy) {
			return err
		}
	}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	ctx = context.WithoutCancel(ctx)
	if err := s.opt.DB.Tx(ctx, "", func(q userstate.Q) error {
		for _, stmt := range []string{`DELETE FROM copy_assets WHERE account = ?`, `DELETE FROM copy_confirms WHERE account = ?`,
			`DELETE FROM account_credentials WHERE account = ?`, `DELETE FROM accounts WHERE id = ?`} {
			if _, err := q.Exec(ctx, stmt, accountID); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return err
	}
	s.mu.Lock()
	delete(s.accounts, accountID)
	s.mu.Unlock()
	return spaces.RemoveAll(s.accountDir(accountID))
}

// Telling the server -----------------------------------------------------------

// owe notes that the server is to be told of a removal.
func (s *Service) owe(ctx context.Context, a *account, what string) error {
	s.wmu.Lock()
	defer s.wmu.Unlock()
	if err := putConfirm(context.WithoutCancel(ctx), s.opt.DB.Q(), a.ID, what, s.now()); err != nil {
		return err
	}
	s.mu.Lock()
	if !slices.Contains(a.owed, what) {
		a.owed = append(a.owed, what)
	}
	s.mu.Unlock()
	return nil
}

func (s *Service) paid(ctx context.Context, a *account, what string) error {
	s.wmu.Lock()
	defer s.wmu.Unlock()
	if err := dropConfirm(context.WithoutCancel(ctx), s.opt.DB.Q(), a.ID, what); err != nil {
		return err
	}
	s.mu.Lock()
	a.owed = slices.DeleteFunc(slices.Clone(a.owed), func(o string) bool { return o == what })
	s.mu.Unlock()
	return nil
}

// confirmRemovals tells the server of the removals it does not know of yet. It
// is tried again with the next heads.
func (s *Service) confirmRemovals(ctx context.Context, a *account, cred *credential) {
	s.mu.Lock()
	owed := slices.Clone(a.owed)
	s.mu.Unlock()
	for _, what := range owed {
		var err error
		if what == "*" {
			err = cred.up.ConfirmRemoved(ctx, a.install, nil)
		} else {
			err = cred.up.ConfirmRemoved(ctx, a.install, []string{what})
		}
		if err != nil {
			s.log.Info("the server was not told yet that copies are gone", "account", a.ID, "error", err)
			return
		}
		s.at("confirmed")
		if err := s.paid(ctx, a, what); err != nil {
			s.log.Warn("noting that the server was told of a removal", "error", err)
			return
		}
	}
}
