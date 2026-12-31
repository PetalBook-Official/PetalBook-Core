package copies

import (
	"context"
	"errors"
	"net/http"
	"path/filepath"
	"time"
	"unicode/utf8"

	"petalbook.app/core/engine/filestore"
)

// The bytes of an attachment go to the server ahead of its change, and may not get
// through for long: a film over a phone's line begins at its first byte each time.
// So the change is written down only when the server has them, and nothing else waits
// for them: what is text goes before, and also while a large one is on its way; what
// others wrote is taken in then and after. They are tried again by themselves, for longer apart each time (copyState.filesDue).

// lateFiles is the error of a sync by hand that did all but send the bytes of some
// files. The copy itself did not fail.
type lateFiles struct{ err error }

func (l *lateFiles) Error() string { return "a file could not be sent yet: " + l.err.Error() }
func (l *lateFiles) Unwrap() error { return l.err }

// toSend says that there may be something to send. Hold mu.
func (c *copyState) toSend(now time.Time) bool {
	return c.dirty || c.sending || !c.filesDue.IsZero() && !c.filesDue.After(now)
}

// filesWait says that the bytes of files are not to be tried yet.
func (s *Service) filesWait(id string, byHand bool) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.copies[id]
	return c != nil && !byHand && c.filesDue.After(s.now())
}

// filesTried notes how the bytes of files fared: late is why they did not get through,
// and waited says that they were not tried, or not all.
func (s *Service) filesTried(id string, late error, waited bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.copies[id]
	switch {
	case c == nil:
	case late != nil:
		wait := backoff(s.opt.Interval, c.filesFails)
		var u *Unavailable
		if errors.As(late, &u) {
			wait = max(wait, min(u.RetryAfter, farthest))
		}
		c.filesDue = s.now().Add(wait)
		c.filesFails++
		s.log.Info("a file could not be sent yet", "space", id, "error", late)
	case !waited:
		c.filesDue, c.filesFails = time.Time{}, 0
	}
}

// sendAhead has the server get the bytes of files. One it does not take is held.
func (p *sending) sendAhead(ctx context.Context, files []*unsentItem) error {
	for _, i := range files {
		if _, has := p.staged[i.Blob]; has {
			continue
		}
		sum, err := p.sendBeside(ctx, i)
		if re := refusalOf(err); re != nil && ofTheFile(re) {
			return p.hold(ctx, re, filestore.OnItsWay{Path: i.Path, Blob: i.Blob})
		} else if err != nil {
			return p.tooLate(ctx, err)
		}
		p.staged[i.Blob] = sum
		p.s.at("send:ahead")
	}
	return nil
}

// besideFrom is the size from which on a file does not have the rest wait while its
// bytes are on their way.
const besideFrom = 1 << 20

// sendBeside is sendBytes, and has what is written meanwhile go, and what others wrote
// come.
func (p *sending) sendBeside(ctx context.Context, i *unsentItem) (sum string, err error) {
	if !i.InFolder || i.Size < besideFrom {
		return p.sendBytes(ctx, i)
	}
	on, stop := context.WithCancel(ctx)
	over := make(chan struct{})
	go func() { // it uses nothing of p that changes
		defer close(over)
		sum, err = p.sendBytes(on, i)
	}()
	defer func() { stop(); <-over }()
	look := time.NewTicker(time.Second)
	defer look.Stop()
	for last := time.Now(); ; {
		select {
		case <-over:
			return sum, err
		case <-look.C:
		}
		written := p.s.writtenSince(p.r.ID)
		if !written && time.Since(last) < p.s.opt.Interval {
			continue
		}
		last = time.Now()
		if merr := p.meanwhile(ctx, written); merr != nil {
			stop()
			<-over
			return "", merr
		}
	}
}

// writtenSince says whether something was written in a copy since that was asked, or
// since its sync began.
func (s *Service) writtenSince(id string) (was bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if c := s.copies[id]; c != nil {
		was, c.dirty = c.dirty, false
	}
	return was
}

// meanwhile sends all but files, when something was written, and takes in what the
// server has.
func (p *sending) meanwhile(ctx context.Context, written bool) error {
	if written {
		p.noFiles, p.todo = true, nil
		err := p.parts(ctx)
		p.noFiles = false
		if err != nil {
			return err
		}
	}
	if p.fetch {
		// (Without an answer it comes later: the file goes on.)
		if err := p.takeAll(ctx); err != nil && !errors.Is(err, ErrDiskFull) && !errors.As(err, new(*Unavailable)) {
			return err
		}
	}
	return p.s.count(ctx, p.r.ID, p.st, func(*row) {})
}

func (p *sending) sendBytes(ctx context.Context, i *unsentItem) (string, error) {
	if i.InFolder {
		return p.stageFile(ctx, i.Path, filepath.Join(p.sp.Root(), filepath.FromSlash(i.Path)), i.Blob)
	}
	texts, err := p.st.ReadBlobsByID(ctx, []string{i.Blob})
	if data, ok := texts[i.Blob]; err != nil || !ok || utf8.Valid(data) {
		return "", err // it goes in the change
	} else {
		return p.stageData(ctx, i.Path, data)
	}
}

// ofTheFile says that a refusal of bytes is about the file, and not about what the
// server can do now.
func ofTheFile(re *Refusal) bool {
	return re.Status == http.StatusRequestEntityTooLarge || re.Code == HeldMissing
}

// tooLate has the files wait for their next time, unless err is about more than them.
func (p *sending) tooLate(ctx context.Context, err error) error {
	var re *Refusal
	switch {
	case ctx.Err() != nil || errors.As(err, new(*Ended)):
		return err
	case errors.As(err, &re):
		switch re.Status {
		case http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound, http.StatusUpgradeRequired:
			return err
		}
	}
	p.noFiles, p.late = true, err
	return nil
}

// withoutBytes deals with a change of an earlier run whose bytes the server has no
// more, or never had, and does not get now. What is written since would wait behind
// it: when the server did not make it, it is on its way no more.
func (p *sending) withoutBytes(ctx context.Context, c filestore.Change, why error) error {
	if err := p.tooLate(ctx, why); err != nil || !p.fetch {
		return why
	}
	commit, err := p.made(ctx, c.ID)
	if err != nil {
		return err
	}
	return p.over(ctx, c, commit)
}
