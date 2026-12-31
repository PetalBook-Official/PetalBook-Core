package copies

import (
	"context"
	"errors"
	"time"

	"petalbook.app/core/engine/space"
)

// A copy of a space that the server does not know, or does not give to this
// person any more.
//
// The space was deleted, or the server was restored from a backup older than
// it. Either way the copy may be the last one, so it is held: it can be read
// and exported and not written in, and it goes goneKeep after the first such
// answer, or at once when the person says so. When the server knows the space
// again, the copy goes on as before.
//
// One that is no longer shared is held as long, since somebody may have taken it
// back by mistake; it is not the last one, and goes when it is turned off without
// a question. What an organization takes back with the membership goes at once.
// The two are counted apart: the time of the one is none of the other's.
//
// How long that has been is not read off the date, which may be wrong by years
// and put right the next minute. It is added up from one such answer to the
// next, and counts
//
//   - the time this process ran between the two, by a clock nobody sets;
//   - or else what the date says has passed since the latest date that any of
//     these answers came at;
//
// and of either at most goneStep, however long ago the last answer was.
//
// So a date that jumps ahead counts for a day at most, once, and one that jumps
// to and fro for nothing more. After such a jump only the time running counts
// until the true date is past it: that holds the copy longer, never shorter.
// Counting removes nothing by itself. That takes one more answer.

const (
	// goneKeep is how long a copy is held.
	goneKeep = 30 * 24 * time.Hour
	// goneStep is the most that one answer adds.
	goneStep = 24 * time.Hour
	// goneNote is how much has to be added for it to be written down: as much is
	// lost, at most, each time the engine stops.
	goneNote = 10 * time.Minute
)

// goneCount is how long the server has not known the space of a copy or, with
// Lost, has not given it to the person.
type goneCount struct {
	Lost bool
	// Seen is the latest date of the answers that counted, zero while the last
	// word on the space was another.
	Seen time.Time
	// For is what is counted until then.
	For time.Duration
}

// held says whether the copy is held.
func (g goneCount) held() bool { return !g.Seen.IsZero() }

// last says whether it may be the last one of its space. It stays so when the
// sign-in ends: nobody has said that the space is there.
func (g goneCount) last() bool { return g.held() && !g.Lost }

func (g goneCount) over() bool { return g.held() && g.For >= goneKeep }

// add is g after another answer at now, ran after the last one as far as this
// process knows (0 when it does not).
func (g goneCount) add(now time.Time, ran time.Duration) goneCount {
	now = time.UnixMilli(now.UnixMilli()).UTC() // the date alone, as the file has it
	if !g.held() {
		return goneCount{Lost: g.Lost, Seen: now}
	}
	g.For += max(min(max(ran, now.Sub(g.Seen)), goneStep), 0)
	if now.After(g.Seen) {
		g.Seen = now
	}
	return g
}

// until is the day the copy is held to, as things stand.
func (g goneCount) until(now time.Time) time.Time {
	from := g.Seen
	if now.Before(from) {
		from = now // that date was wrong
	} else if at := now.Add(-goneStep); from.Before(at) {
		from = at
	}
	return from.Add(goneKeep - g.For).UTC()
}

// heard takes note of whether the server knows the space of a copy and lets the
// person have it, and gives the copy as it is then. h is an answer to the copy's
// own sign-in or, when that has ended, to another of the account.
func (s *Service) heard(ctx context.Context, r row, h Head) (row, error) {
	s.noteUnknown(r, h)
	gone, lost := isHeld(h), h.State == HeadUnshared
	if !gone && (!r.Gone.held() || !decideHead(situation{Space: r.Space}, h).Known) || h.Space != r.Space {
		return r, nil
	}
	ran := s.opt.Running()
	now := s.now()
	err := s.update(ctx, r.ID, func(r *row) {
		s.mu.Lock()
		defer s.mu.Unlock()
		c := s.copies[r.ID]
		if c == nil {
			return
		}
		if !gone {
			r.Gone, c.goneAt = goneCount{}, nil
			return
		}
		if r.Gone.Lost != lost {
			r.Gone, c.goneAt = goneCount{Lost: lost}, nil
		}
		if r.Gone.over() {
			return // enough
		}
		between := time.Duration(0)
		if c.goneAt != nil {
			between = ran - *c.goneAt
		}
		next := r.Gone.add(now, between)
		if c.goneAt != nil && r.Gone.held() && next.For-r.Gone.For < goneNote && !next.over() {
			return // it is counted with a later one
		}
		if r.Gone.held() && next.For == r.Gone.For {
			next = r.Gone // nothing to write
		}
		r.Gone, c.goneAt = next, &ran
	}, nil)
	if err != nil && !errors.Is(err, ErrNoCopy) { // turned off meanwhile
		return r, err
	}
	if now, ok := s.row(r.ID); ok {
		r = now
	}
	return r, nil
}

// noteUnknown keeps whether h is understood, to be shown.
func (s *Service) noteUnknown(r row, h Head) {
	if h.Space != r.Space {
		return
	}
	unknown := !decideHead(situation{Space: r.Space}, h).Known
	s.mu.Lock()
	defer s.mu.Unlock()
	if c := s.copies[r.ID]; c != nil {
		if c.unknown && !unknown {
			c.fails, c.due = 0, c.notBefore // at once, but for a wait that was asked for
		}
		c.unknown = unknown
	}
}

// onlyHere is nowhereElse, but for a copy that may be the last one of its space all
// of it counts.
func (s *Service) onlyHere(ctx context.Context, r row) string {
	if r.Gone.last() {
		return "the server does not have the space"
	}
	return s.nowhereElse(ctx, r)
}

// stayingSpaces are those of these spaces of an account whose attachments stay in the
// cache: the copy is held, and the server may have them no more; or something in it is
// not sent, or is kept beside it since the server was put back to an older state, which
// may show any of them. It goes by rows and the names of files, and opens no space. What
// cannot be found out stays.
func (s *Service) stayingSpaces(ctx context.Context, account string, of map[string]bool) map[string]bool {
	drafts, err := s.spacesWithDrafts(ctx)
	if err != nil {
		s.log.Warn("the drafts cannot be read; no attachment is let go", "error", err)
		return of
	}
	out := map[string]bool{}
	var look []row
	s.mu.Lock()
	for id, c := range s.copies {
		if c.Account != account || !of[c.Space] {
			continue
		}
		if c.Gone.held() || c.Unsent > 0 || c.sending || drafts[id] {
			out[c.Space] = true
		} else {
			look = append(look, c.row)
		}
	}
	s.mu.Unlock()
	for _, r := range look {
		// The count is made a moment after the writing, and not when that fails.
		if s.leftUnsent(r) || s.anyKept(r.ID) {
			out[r.Space] = true
		}
	}
	return out
}

// leftUnsent says, by files alone, whether there may be a change in a copy that is not
// sent. The space may be open.
func (s *Service) leftUnsent(r row) bool {
	if s.opt.Stores != nil {
		unsent, onItsWay := s.unsentAtStart(r.ID)
		return unsent || onItsWay
	}
	return r.Looked == "" || headFile(s.root(r.ID)) != r.Looked || space.StateClean(s.opt.Layout.StateDir(r.ID)) != ""
}

// spacesWithDrafts are the copies, and the other spaces, that somebody has a draft in.
func (s *Service) spacesWithDrafts(ctx context.Context) (map[string]bool, error) {
	rows, err := s.opt.DB.Q().Query(ctx, `SELECT DISTINCT space_id FROM drafts`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		out[id] = true
	}
	return out, rows.Err()
}
