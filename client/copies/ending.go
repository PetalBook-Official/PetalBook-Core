package copies

import (
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"sync"
	"time"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/convert"
)

// What is done about a verdict (decide.go), and how a copy goes.
//
// A copy goes in steps, each of which may be done again:
//
//	1. the row says that it is going, and why
//	2. nobody is given the space any more, and who has it is waited for
//	3. a copy that only lost its access is looked at once more, now that
//	   nothing writes in it: with anything unsent it stays, read-only
//	4. the folder is moved aside and deleted, then the index and journal and
//	   the attachments kept beside it, then the rows, in one transaction with
//	   the note that the server is to be told
//	5. the server is told, as often as it takes; nothing waits for that
//
// A file that another program has open cannot be deleted on Windows, nor can the
// folder it is in be moved. Then the copy stays noted as going, is said to be,
// and nobody is given its space, until a later try, or the next start, gets all
// of it. One that goes only if nothing is lost with it is not deleted in parts:
// half of it would look like changes that a person made.

const (
	// reasonByHand: the person turned the copy off, and was told what is unsent.
	reasonByHand = "by_hand"
	// reasonUnkept: they turned it off, or signed out, when nothing was unsent.
	// When something is after all, the copy stays as it was.
	reasonUnkept = "unkept"
)

// forced says whether a copy that goes for this reason goes with what is
// unsent in it.
func forced(reason string) bool { return reason == ReasonRemoved || reason == reasonByHand }

// ErrUnsent: the copy has changes that are not on the server, or the server does
// not have the space (ReasonGone).
var ErrUnsent = errors.New("the copy has something that is not on the server")

// ErrFilesLeft: an account is signed out, but files of it are in use. They are
// deleted as soon as they can be.
var ErrFilesLeft = errors.New("you are signed out, but another program has some of the files open; they are deleted as soon as they can be")

// retireWait is how long a removal waits for the requests that use the space.
const retireWait = 30 * time.Second

// act does what a verdict says. When what it tries fails in a way that says the
// copy is not where it was thought to be, the new answer is acted on, once.
func (s *Service) act(ctx context.Context, id string, v verdict, byHand bool) error {
	for again := false; ; again = true {
		if v == (verdict{}) {
			return errNotUnderstood
		}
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
				if v.Remove == sendThenRelease {
					// It was to go once that was sent, and cannot be.
					s.keepIt(id)
					return s.setAccess(ctx, id, stateReadOnly, v.Reason)
				}
				return cmp.Or(s.setAccess(ctx, id, stateReadOnly, re.Code), err)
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
		if r, err = s.heard(ctx, r, st.head); err != nil {
			return err
		}
		sit := s.situation(r, byHand)
		if v = decideHead(sit, st.head); asksOthers(st.head.State) {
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
		if err := s.sync(ctx, id, verdict{Send: true}, byHand); err != nil {
			return err
		}
		return s.remove(ctx, id, v.Reason, false)
	}
	if v.Fetch {
		return s.sync(ctx, id, v, byHand)
	}
	return nil
}

// stays has a copy that was to go for a reason stay for what is unsent in it:
// read-only, or, when it was not made yet, saying why it is not.
func (r *row) stays(reason string) {
	if r.State != stateMaking {
		r.State = stateReadOnly
	}
	r.Reason = reason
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
	return s.others(ctx, a, []row{r})[r.ID]
}

// others is other for copies that one credential does not reach, in as few
// requests as can be.
func (s *Service) others(ctx context.Context, a *account, rows []row) map[string]reach {
	out := map[string]reach{}
	if len(rows) == 0 {
		return out
	}
	now := s.now()
	var rest []*credential
	known := map[string]bool{} // the server has the space, though not for this person
	unsure := func(rows []row) {
		for _, r := range rows {
			if out[r.ID] == reachNone || out[r.ID] == reachGone {
				out[r.ID] = reachUnknown
			}
		}
	}
	s.mu.Lock()
	for _, c := range a.creds {
		switch wait := c.othersAt.Sub(now); {
		case c.ID == rows[0].Credential || c.Ended:
		case wait > 0 && wait <= farthest:
			unsure(rows) // it did not answer a moment ago
		default:
			rest = append(rest, c)
		}
	}
	for _, r := range rows {
		if c := s.copies[r.ID]; c != nil {
			c.askedOthers = now
		}
	}
	s.mu.Unlock()
	for _, c := range rest {
		open := slices.DeleteFunc(slices.Clone(rows), func(r row) bool { return out[r.ID] == reachYes || out[r.ID] == reachRemoved })
		for part := range slices.Chunk(open, MaxHeads) {
			ask := make([]Ask, len(part))
			for i, r := range part {
				ask[i] = Ask{Space: r.Space, Unsent: r.Unsent}
			}
			heads, err := c.up.Heads(ctx, ask)
			if stopped(ctx, err) == ErrPaused {
				unsure(open)
				return out
			}
			s.answered(c, err)
			var ended *Ended
			if errors.As(err, &ended) {
				// It reaches nothing, but what it says of a removal counts.
				for _, r := range part {
					if decideEnded(situation{Space: r.Space}, ended, false).Remove == removeCopy {
						out[r.ID] = reachRemoved
					}
				}
				break
			}
			if err != nil {
				unsure(open)
				break
			}
			for _, r := range part {
				i := slices.IndexFunc(heads, func(h Head) bool { return h.Space == r.Space })
				if i < 0 {
					unsure([]row{r})
					continue
				}
				switch got := s.goOver(ctx, a, c, r, heads[i]); got {
				case reachNone:
					if known[r.ID] = true; out[r.ID] == reachGone {
						out[r.ID] = reachNone
					}
				case reachGone:
					if out[r.ID] == reachNone && !known[r.ID] {
						out[r.ID] = reachGone
					}
				case reachUnknown:
					unsure([]row{r})
				default:
					out[r.ID] = got
				}
			}
		}
	}
	return out
}

// answered notes whether a credential answered when it was asked about copies of
// another, which it is not at once again when it did not.
func (s *Service) answered(c *credential, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	var ended *Ended
	if err == nil || errors.As(err, &ended) {
		c.othersAt, c.othersFails = time.Time{}, 0
		return
	}
	wait := backoff(s.opt.Interval, c.othersFails)
	var u *Unavailable
	if errors.As(err, &u) {
		wait = max(wait, min(u.RetryAfter, farthest))
	}
	c.othersAt = s.now().Add(wait)
	c.othersFails++
}

// goOver has a copy go on with the credential c when h, what the server says to
// c, allows it.
func (s *Service) goOver(ctx context.Context, a *account, c *credential, r row, h Head) reach {
	switch h.State {
	case HeadGone:
		return reachGone
	case HeadUnshared, HeadOff:
		return reachNone
	case HeadRemove:
		return reachRemoved
	case HeadOK, HeadReadOnly, HeadDisabled, HeadRestoring:
	default:
		return reachUnknown
	}
	// The server tells a sign-in of a removal only for a copy that was
	// registered with it.
	err := c.up.Register(ctx, r.Space, a.install, s.opt.Device)
	var re *Refusal
	var ended *Ended
	switch {
	case errors.As(err, &re) && re.Code == SaysCopyRemoved:
		return reachRemoved
	case errors.As(err, &re) && (h.State == HeadDisabled || h.State == HeadRestoring), err == nil:
	case errors.As(err, &ended):
		return reachNone
	default:
		return reachUnknown
	}
	if err := s.update(ctx, r.ID, func(r *row) { r.Credential = c.ID }, nil); err != nil {
		return reachUnknown
	}
	return reachYes
}

// ended deals with the refusal of a credential, and answers it (or what went
// wrong meanwhile).
func (s *Service) ended(ctx context.Context, a *account, cred *credential, e *Ended) error {
	if err := s.setEnded(ctx, cred, e.Copies); err != nil {
		return err
	}
	// What this sign-in last said of a space is not its word any more.
	s.mu.Lock()
	for _, c := range s.copies {
		if c.Account == a.ID && c.Credential == cred.ID && c.unknown {
			c.unknown, c.fails, c.due = false, 0, c.notBefore
		}
	}
	s.mu.Unlock()
	var first error
	all := e.Copies == RemoveCopies
	rows := s.rowsOf(a.ID)
	others := s.others(ctx, a, slices.DeleteFunc(slices.Clone(rows), func(r row) bool {
		return r.Credential != cred.ID || r.Removing != "" || decideEnded(situation{Space: r.Space}, e, true).Remove == removeCopy
	}))
	for _, r := range rows {
		if others[r.ID] == reachGone && r.State != stateMaking {
			var err error
			if r, err = s.heard(ctx, r, Head{Space: r.Space, State: HeadGone}); err != nil {
				first = cmp.Or(first, err)
				continue
			}
		}
		sit := s.situation(r, false)
		sit.Other = others[r.ID]
		v := decideEnded(sit, e, r.Credential == cred.ID)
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

// setEnded notes that a credential ended, and what was said of the copies.
func (s *Service) setEnded(ctx context.Context, cred *credential, copies string) error {
	s.mu.Lock()
	same := cred.Ended && cred.EndedCopies == copies
	s.mu.Unlock()
	if same {
		return nil
	}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	if _, err := s.opt.DB.Q().Exec(context.WithoutCancel(ctx), `UPDATE account_credentials SET state = 'ended', ended_copies = ? WHERE account = ? AND id = ?`, copies, cred.Account, cred.ID); err != nil {
		return err
	}
	s.mu.Lock()
	cred.Ended, cred.EndedCopies = true, copies
	s.mu.Unlock()
	return nil
}

// SignedInAgain says that the app's own sign-in of an account is another one from
// now on (ConnectWith), and has the server asked with it.
func (s *Service) SignedInAgain(ctx context.Context, accountID string) error {
	s.mu.Lock()
	var cred *credential
	if a := s.accounts[accountID]; a != nil {
		cred = s.credLocked(a, CredentialApp)
	}
	s.mu.Unlock()
	if cred == nil {
		return ErrNoAccount
	}
	err := s.signedInAgain(ctx, cred)
	s.poke()
	return err
}

// signedInAgain notes that a credential is good, and may be another sign-in than
// it was: its copies are taken up with it.
func (s *Service) signedInAgain(ctx context.Context, cred *credential) error {
	s.wmu.Lock()
	defer s.wmu.Unlock()
	if err := putSignIn(context.WithoutCancel(ctx), s.opt.DB.Q(), cred.credRow, s.now().UnixMilli()); err != nil {
		return err
	}
	s.mu.Lock()
	cred.signedInLocked()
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
	r, ok := s.row(id)
	if !ok {
		return nil
	}
	take := c.lock
	if forced(reason) || reason == reasonUnkept || r.State == stateMaking {
		// A first copy or a sync may take hours, and is of no use any more.
		take = func(ctx context.Context) error { return s.takeOver(ctx, c) }
	}
	if err := take(ctx); err != nil {
		return err
	}
	defer c.unlock()
	if r, ok = s.row(id); !ok {
		return nil
	}
	if !forced(reason) && reason != reasonUnkept && !s.nothingYet(r) {
		// Seen from outside, before anybody's work is disturbed.
		if why := s.nowhereElse(ctx, r); why != "" {
			s.keepIt(id)
			return s.update(ctx, id, func(r *row) { r.stays(reason) }, nil)
		}
	}
	if forced(r.Removing) && !forced(reason) {
		// It goes already with all that is in it, and a part of it may be deleted:
		// looked at now, what is left would be kept.
		reason = r.Removing
	}
	if reason == reasonByHand && !forced(r.Removing) && !s.nothingYet(r) {
		if err := s.lookBefore(ctx, r); err != nil {
			return err
		}
	}
	if err := s.update(ctx, id, func(r *row) { r.Removing, r.Confirm = reason, r.Confirm || confirm }, nil); err != nil {
		if reason == reasonByHand && r.Removing == "" {
			s.opt.Manager.Restore(id)
		}
		return err
	}
	s.at("removing noted")
	return s.removeNoted(ctx, id)
}

// lookBefore closes the space of a copy that a person wants deleted with what is
// unsent in it, and looks whether that is what they were shown. After an error the
// space is served as before. The caller has the copy.
func (s *Service) lookBefore(ctx context.Context, r row) error {
	wait, cancel := context.WithTimeout(ctx, retireWait)
	defer cancel()
	if err := s.opt.Manager.Retire(wait, r.ID); err != nil {
		return err
	}
	now, ok := s.row(r.ID)
	if !ok {
		return nil
	}
	err := s.mayGo(ctx, now, false)
	if err != nil && r.Removing == "" { // else nobody was given it before
		s.opt.Manager.Restore(r.ID)
	}
	return err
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
	r, _ := s.row(id)
	if err := s.removeNoted(ctx, id); err != nil {
		if errors.Is(err, ErrUnsent) {
			return nil
		}
		return err
	}
	if _, still := s.row(id); !still && (r.Removing == reasonByHand || r.Removing == reasonUnkept) {
		s.unregister(ctx, r)
	}
	return nil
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
	defer func() {
		// Not while it is going: opened now, what is left of it would be a space.
		if now, ok := s.row(id); !ok || now.Removing == "" {
			mgr.Restore(id)
		}
	}()
	s.at("retired")
	_, whole := s.opt.Registry.Get(id)
	_, err := os.Lstat(s.root(id))
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	there := err == nil
	if (there && whole || r.State == stateMaking && !s.nothingYet(r)) && !forced(r.Removing) {
		if why := s.lostWith(ctx, r); why != "" && r.Removing == reasonUnkept {
			s.log.Info("a copy that was turned off is kept, for what is unsent in it", "space", id, "why", why)
			return cmp.Or(s.update(ctx, id, func(r *row) { r.Removing, r.Confirm = "", false }, nil), ErrUnsent)
		} else if why != "" {
			s.keepIt(id)
			s.log.Info("a copy that was to be released is kept, for what is unsent in it", "space", id, "why", why)
			return s.update(ctx, id, func(r *row) {
				r.stays(r.Removing)
				r.Removing, r.Confirm = "", false
			}, nil)
		}
	}
	// Beside it: another folder may be on another disk, where it cannot be moved.
	aside := filepath.Join(filepath.Dir(s.root(id)), "removed-"+id)
	if there {
		if err := s.disk.remove(aside); err != nil { // of a try before
			return err
		}
		if err := s.disk.rename(s.root(id), aside); err != nil && whole && !forced(r.Removing) {
			return err
		} else if err != nil {
			s.log.Info("a copy is deleted where it is", "space", id, "error", err)
		}
	}
	s.at("aside")
	if err := s.disk.remove(aside); err != nil {
		return err
	}
	if err := s.removeFolder(id); err != nil {
		return err
	}
	s.at("deleted")
	if a := s.accountOf(r); a != nil {
		if err := a.cache.forget(ctx, r.Space); err != nil {
			return err
		}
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
		if _, err := q.Exec(ctx, `DELETE FROM meta WHERE key = ?`, agreedKey(r.ID)); err != nil {
			return err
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
	delete(s.agreed, r.ID)
	if a := s.accounts[r.Account]; a != nil && r.Confirm {
		a.owed = append(a.owed, r.Space)
	}
	s.mu.Unlock()
	tellOf(s.opt.Watch.Gone, r.ID)
	s.changed()
	s.at("forgotten")
	s.log.Info("a copy of a server's space was removed from this device", "space", r.ID, "reason", r.Removing)
	return nil
}

// nothingYet says that a copy which is still being made has nothing of a person's
// for sure: it has a new id. Without Git it may have the id of one that there was
// here, whose row is lost (Options.SameIDs), and what that one had not sent.
func (s *Service) nothingYet(r row) bool { return r.State == stateMaking && s.opt.Stores == nil }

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
	st, done := s.store(r.ID)
	defer done()
	if why := space.Remains(ctx, st, s.opt.Layout.StateDir(r.ID), has); why != "" {
		return why
	}
	if own, ok := st.(records); ok {
		// One that is damaged may name no page that is unsent.
		if on, err := own.Sent(ctx); err != nil {
			return "the changes on their way cannot be read"
		} else if len(on) > 0 {
			return "a change is on its way"
		}
	}
	return ""
}

// nowhereElse is unsentIn, and what was taken out of the space and kept beside
// it, which no server is ever sent. It is the question before a copy is deleted.
func (s *Service) nowhereElse(ctx context.Context, r row) string {
	if why := s.unsentIn(ctx, r); why != "" {
		return why
	}
	switch files, err := s.keptFiles(r.ID); {
	case err != nil:
		return "what is kept beside the copy cannot be looked at"
	case len(files) > 0:
		return "there are files that were kept beside the copy"
	}
	return ""
}

// lostWith is nowhereElse, or onlyHere when it is the person who lets the copy go,
// but for what was exported and is still the same. The space is not open.
func (s *Service) lostWith(ctx context.Context, r row) string {
	why := s.nowhereElse(ctx, r)
	if r.Removing == reasonUnkept {
		why = s.onlyHere(ctx, r)
	}
	s.mu.Lock()
	exported := ""
	if c := s.copies[r.ID]; c != nil {
		exported = c.exported
	}
	s.mu.Unlock()
	unfinished := space.StateClean
	if s.opt.Stores != nil {
		unfinished = space.Unfinished
	}
	if why == "" || exported == "" || unfinished(s.opt.Layout.StateDir(r.ID)) != "" {
		return why
	}
	if now, err := s.contents(ctx, r.ID); err != nil || now != exported {
		return "it was changed after it was exported"
	}
	return ""
}

// contents is a mark of all that is in a copy: its commit, its files, what is
// kept beside it and its drafts.
func (s *Service) contents(ctx context.Context, id string) (string, error) {
	st, done := s.store(id)
	defer done()
	in, err := space.Contents(ctx, st, s.root(id))
	if err != nil {
		return "", err
	}
	h := sha256.New()
	fmt.Fprintln(h, in)
	beside, err := s.keptFiles(id)
	if err != nil {
		return "", err
	}
	for _, f := range beside {
		fmt.Fprintf(h, "%q %d %d\n", f.path, f.size, f.changed.UnixNano())
	}
	if err := s.eachDraft(ctx, id, func(d userstate.DraftText) {
		fmt.Fprintf(h, "%q %q %q %q\n", d.PageID, d.UserID, d.Meta, d.Body)
	}); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// eachDraft gives do the drafts of a copy, in the order of their pages.
func (s *Service) eachDraft(ctx context.Context, id string, do func(userstate.DraftText)) error {
	for page, user := "", ""; ; {
		drafts, err := userstate.SpaceDraftTexts(ctx, s.opt.DB.Q(), id, page, user, 100)
		if err != nil || len(drafts) == 0 {
			return err
		}
		for _, d := range drafts {
			page, user = d.PageID, d.UserID
			do(d)
		}
	}
}

// exportLeaving exports a copy that is to go, and remembers what was in it.
func (s *Service) exportLeaving(ctx context.Context, id, dir string) error {
	c, _ := s.get(id)
	if c == nil {
		return nil
	}
	if err := s.takeOver(ctx, c); err != nil {
		return err
	}
	defer c.unlock()
	if s.opt.Stores == nil { // else nothing waits for a commit
		sp, release, err := s.opt.Manager.AcquireQuiet(ctx, id)
		if err != nil {
			return err
		}
		defer release()
		if err := sp.Flush(); err != nil {
			return err
		}
	}
	r, _ := s.row(id)
	s.readyToRead(ctx, r)
	// Before the export: what comes after this is not in it for sure.
	in, err := s.contents(ctx, id)
	if err != nil {
		return err
	}
	if err := s.exportUnsent(ctx, r, dir); err != nil {
		return err
	}
	s.mu.Lock()
	c.exported = in
	s.mu.Unlock()
	return nil
}

// Unkeep takes a copy off this device because the person wants that. With
// changes that are not on the server, or when the server does not have the
// space at all, it is refused, unless discard says that they were told and want
// it all the same, and what is there is still what they were shown (Agree).
func (s *Service) Unkeep(ctx context.Context, id string, discard bool) error {
	ctx, done, err := s.begin(ctx)
	if err != nil {
		return err
	}
	defer done()
	r, ok := s.row(id)
	if !ok {
		return ErrNoCopy
	}
	if !discard && !s.nothingYet(r) {
		if why := s.onlyHere(ctx, r); why != "" {
			return ErrUnsent
		}
	}
	reason := reasonByHand
	if !discard {
		reason = reasonUnkept // looked at once more, when nothing writes
	}
	if err = s.unkeep(ctx, r, reason); discard && errors.Is(err, ErrUnsent) {
		s.Disagree(ctx, id)
	}
	return err
}

func (s *Service) unkeep(ctx context.Context, r row, reason string) error {
	id := r.ID
	if err := s.remove(ctx, id, reason, false); err != nil {
		s.poke() // when it is noted already, it is tried again
		return err
	}
	if _, still := s.row(id); still {
		return ErrUnsent
	}
	s.unregister(ctx, r)
	return nil
}

// unregister tells the server that a copy the person let go is kept no more.
func (s *Service) unregister(ctx context.Context, r row) {
	if a, cred := s.accountOf(r), s.credOf(r); a != nil && cred != nil && !cred.Ended {
		if err := cred.up.Unregister(ctx, r.Space, a.install); err != nil {
			s.log.Info("the server was not told that a copy is kept no more", "space", r.ID, "error", err)
		}
	}
}

// LetGo tells the server that the copies of an account are kept no more, for an
// app that is about to delete all there is of the account. It works while the
// service is paused. When the server is not told, it finds out by their silence.
func (s *Service) LetGo(ctx context.Context, accountID string) {
	var wg sync.WaitGroup
	turns := make(chan struct{}, 4)
	for _, r := range s.rowsOf(accountID) {
		wg.Go(func() {
			select {
			case turns <- struct{}{}:
				defer func() { <-turns }()
				s.unregister(ctx, r)
			case <-ctx.Done():
			}
		})
	}
	wg.Wait()
}

// Leaving is what becomes of unsent changes at a sign-out, as the person chose.
type Leaving int

const (
	// NotAsked: nobody chose. With anything unsent nothing is signed out, and
	// it is ErrUnsent.
	NotAsked Leaving = iota
	// SendFirst: they are sent; when that cannot be, nothing is signed out. A
	// draft is no change yet and is not sent: it is ErrUnsent until it is saved or
	// discarded.
	SendFirst
	// ExportFirst: they are written to a folder.
	ExportFirst
	// DiscardThem: they are lost, as the person chose. What they were not shown is
	// not (Agree): then nothing is signed out, and it is ErrUnsent.
	DiscardThem
	// Everything is DiscardThem from a person who was told that nothing can be shown:
	// it also takes an account whose database is damaged, or of a version that is not
	// converted any more. One of a newer version stays. An app passes it on at once and
	// never notes it: they agreed to no list. (Only for phone.Engine.SignOut and
	// phone.Forget.)
	Everything
)

// startLeaving closes the copies of an account for writing. end opens them again,
// unless the account is gone by then.
func (s *Service) startLeaving(accountID string, how Leaving, exportTo string) (a *account, end func(), err error) {
	if how < NotAsked || how > DiscardThem {
		return nil, nil, fmt.Errorf("%d says nothing about what is not sent", how)
	}
	if how == ExportFirst && !filepath.IsAbs(exportTo) {
		return nil, nil, errors.New("an export needs a folder")
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	a = s.accounts[accountID]
	if a == nil || a.leaving {
		return nil, nil, ErrNoAccount
	}
	a.leaving, a.quiet = true, how != SendFirst
	return a, func() {
		s.mu.Lock()
		if s.accounts[accountID] == a { // it failed
			a.leaving, a.quiet = false, false
			for _, c := range s.copies {
				if c.Account == accountID {
					c.exported = ""
				}
			}
		}
		s.mu.Unlock()
		s.poke()
	}, nil
}

// settleLeaving does with what is unsent in the copies of an account as the
// person chose, and gives the copies. exportTo gets a folder for each.
func (s *Service) settleLeaving(ctx context.Context, accountID string, how Leaving, exportTo string) ([]row, error) {
	s.wmu.Lock() // a copy that is just being noted is one of them
	rows := s.rowsOf(accountID)
	s.wmu.Unlock()
	if err := s.newerIn(ctx, rows); err != nil {
		return nil, err
	}
	for _, r := range rows {
		if s.nothingYet(r) || forced(r.Removing) || how == DiscardThem || s.onlyHere(ctx, r) == "" {
			continue
		}
		switch how {
		case SendFirst:
			if err := s.SyncNow(ctx, r.ID); err != nil {
				return nil, err
			}
			if now, ok := s.row(r.ID); ok && s.onlyHere(ctx, now) != "" {
				return nil, ErrUnsent
			}
		case ExportFirst:
			if err := s.exportLeaving(ctx, r.ID, filepath.Join(exportTo, r.ID)); err != nil {
				return nil, err
			}
			s.at("exported")
		default:
			return nil, ErrUnsent
		}
	}
	return rows, nil
}

// newerIn is convert.ErrNewer when a later version of the app wrote something that is
// unsent in one of these copies: an update sends it, so it goes with no sign-out,
// whatever the person chose. A copy that is being deleted already does not count. One
// that cannot be looked at now is looked at again before it goes (mayGo).
func (s *Service) newerIn(ctx context.Context, rows []row) error {
	for _, r := range rows {
		if s.nothingYet(r) || forced(r.Removing) {
			continue
		}
		if s.hasNewer(ctx, r.ID) {
			return newerItem(r.ID)
		}
	}
	return nil
}

func newerItem(id string) error {
	return fmt.Errorf("a change in the space %s: %w", id, convert.ErrNewer)
}

// Newer is convert.ErrNewer when no sign-out may delete the copies there are, as a later
// version of the app wrote something that is unsent in them. Leave and SignOut ask it
// themselves; it is for who does something before that.
func (s *Service) Newer(ctx context.Context) error {
	s.mu.Lock()
	rows := make([]row, 0, len(s.copies))
	for _, c := range s.copies {
		rows = append(rows, c.row)
	}
	s.mu.Unlock()
	return s.newerIn(ctx, rows)
}

func (s *Service) hasNewer(ctx context.Context, id string) bool {
	st, done := s.store(id)
	defer done()
	own, ok := st.(records)
	if !ok {
		return false // with Git there are no records
	}
	files, err := own.UnsentFiles(ctx)
	if err != nil {
		s.log.Warn("a copy cannot be looked at for changes of a newer version", "space", id, "error", err)
	}
	return slices.ContainsFunc(files, func(f filestore.UnsentFile) bool { return f.Newer })
}

// Leave does what SignOut does before anything is deleted, for an app that
// deletes all there is of an account by itself. Without an error nothing is left
// that the person was not asked about, and it stays so: until stay is called
// nobody is given the spaces, for reading neither. stay is for an app that does not
// delete it after all. After an error all is as it was.
func (s *Service) Leave(ctx context.Context, accountID string, how Leaving, exportTo string) (stay func(), err error) {
	_, end, err := s.startLeaving(accountID, how, exportTo)
	if err != nil {
		return nil, err
	}
	var closed []string
	open := func() {
		for _, id := range closed {
			s.opt.Manager.Restore(id)
		}
		end()
	}
	defer func() {
		if err != nil {
			open()
		}
	}()
	rows, err := s.settleLeaving(ctx, accountID, how, exportTo)
	if err != nil {
		return nil, err
	}
	if closed, err = s.closeLeaving(ctx, rows, how); err != nil {
		return nil, err
	}
	return open, nil
}

// closeLeaving closes the spaces of an account that is being signed out, and looks
// at each once more, now that nobody writes. closed are those to be served again
// when the account stays, also with an error.
func (s *Service) closeLeaving(ctx context.Context, rows []row, how Leaving) (closed []string, err error) {
	wait, cancel := context.WithTimeout(ctx, retireWait)
	defer cancel()
	for _, r := range rows {
		c, _ := s.get(r.ID)
		if c == nil || s.nothingYet(r) || forced(r.Removing) {
			continue
		}
		if err := s.takeOver(wait, c); err != nil {
			return closed, err
		}
		err := s.opt.Manager.Retire(wait, r.ID)
		c.unlock()
		if err != nil {
			return closed, err
		}
		if r.Removing == "" { // else nobody was given it before
			closed = append(closed, r.ID)
		}
		now, ok := s.row(r.ID)
		if !ok {
			continue
		}
		if how == DiscardThem {
			if err := s.mayGo(ctx, now, true); err != nil {
				return closed, err
			}
			continue
		}
		now.Removing = reasonUnkept
		if why := s.lostWith(ctx, now); why != "" {
			s.log.Info("an account is not signed out, for what is unsent in a copy", "space", r.ID, "why", why)
			return closed, ErrUnsent
		}
	}
	return closed, nil
}

// SignOut takes an account and all its copies off this device. exportTo is a new
// folder for ExportFirst. Until it is done or has failed nobody writes in the
// copies: what is written in the middle of it would be in no export. When
// something was written all the same, by another program say, it is ErrUnsent;
// the account and that copy stay. ErrFilesLeft is no failure: the account is
// signed out, and the last of its files go later.
func (s *Service) SignOut(ctx context.Context, accountID string, how Leaving, exportTo string) error {
	a, end, err := s.startLeaving(accountID, how, exportTo)
	if err != nil {
		return err
	}
	defer end()
	rows, err := s.settleLeaving(ctx, accountID, how, exportTo)
	if err != nil {
		return err
	}
	reason := reasonUnkept // each is looked at once more
	if how == DiscardThem {
		reason = reasonByHand
		// All of them before the first goes.
		closed, err := s.closeLeaving(ctx, rows, how)
		defer func() {
			for _, id := range closed {
				if now, ok := s.row(id); !ok || now.Removing == "" {
					s.opt.Manager.Restore(id)
				}
			}
		}()
		if err != nil {
			return err
		}
	}
	for _, r := range rows {
		if err := s.unkeep(ctx, r, reason); err != nil && !errors.Is(err, ErrNoCopy) {
			return err
		}
	}
	// Nothing is brought into its folder any more.
	s.mu.Lock()
	a.gone = true
	a.end()
	s.mu.Unlock()
	a.busy.Wait()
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
		_, err := q.Exec(ctx, `DELETE FROM meta WHERE key IN (?, ?)`, choiceKey(accountID), clockKey(accountID))
		return err
	}); err != nil {
		s.mu.Lock()
		a.gone = false
		a.work, a.end = context.WithCancel(s.stop)
		s.mu.Unlock()
		return err
	}
	s.mu.Lock()
	delete(s.accounts, accountID)
	s.mu.Unlock()
	s.at("signed out")
	if err := s.disk.remove(s.accountDir(accountID)); err != nil {
		s.mu.Lock()
		s.left[accountID] = true
		s.mu.Unlock()
		return fmt.Errorf("%w (%w)", ErrFilesLeft, err)
	}
	return nil
}

// clearLeft deletes what is left of accounts that were signed out, as far as it
// can be.
func (s *Service) clearLeft() {
	s.wmu.Lock() // nobody signs in to one of them meanwhile
	defer s.wmu.Unlock()
	s.mu.Lock()
	ids := slices.Collect(maps.Keys(s.left))
	s.mu.Unlock()
	var failed error
	for _, id := range ids {
		if err := s.disk.remove(s.accountDir(id)); err != nil {
			failed = err
			continue
		}
		s.mu.Lock()
		delete(s.left, id)
		s.mu.Unlock()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.clearing = false
	if failed == nil {
		s.leftFails = 0
		return
	}
	s.leftDue = s.now().Add(backoff(s.opt.Interval, s.leftFails))
	s.leftFails++
	s.log.Warn("what is left of an account that was signed out cannot be deleted yet", "error", failed)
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
