package copies

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"math"
	"slices"
	"time"

	"petalbook.app/core/client/userstate"
)

// How many of the fetched attachments stay: as many as fit into a limit, those used
// last, and of these the ones that were opened within so many days. The person chooses
// both for an account on this device. What stays whatever they are is stayingSpaces.

const (
	// trimEvery is how often the cache is looked through beside what is fetched.
	trimEvery = 24 * time.Hour
	// MinAttachmentLimit is the least that may be chosen, but for 0, and
	// MaxAttachmentDays the most.
	MinAttachmentLimit = 100 << 20
	MaxAttachmentDays  = 3650
)

// ErrAttachmentChoice: a limit or a number of days is not one that can be chosen.
var ErrAttachmentChoice = errors.New("no such limit for the downloaded attachments")

// choice is what the person chose, nil where they did not: the app's own holds then,
// also when it is another one day.
type choice struct {
	Limit    *int64 `json:"limit,omitempty"`
	KeepDays *int   `json:"keepDays,omitempty"`
}

func (o choice) rule(base int64) (limit int64, days int) {
	limit = base
	if o.Limit != nil {
		limit = *o.Limit
	}
	if o.KeepDays != nil {
		days = *o.KeepDays
	}
	return limit, days
}

func choiceKey(account string) string { return "attachments:" + account }

func (c *cache) readChoice(ctx context.Context) (o choice, err error) {
	var raw string
	err = c.db.Q().QueryRow(ctx, `SELECT value FROM meta WHERE key = ?`, choiceKey(c.account)).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return o, nil
	} else if err != nil {
		return o, err
	}
	return o, json.Unmarshal([]byte(raw), &o)
}

func (c *cache) writeChoice(ctx context.Context, o choice) error {
	raw, err := json.Marshal(o)
	if err != nil {
		return err
	}
	return c.db.Tx(ctx, "", func(q userstate.Q) error {
		_, err := q.Exec(ctx, `INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, choiceKey(c.account), string(raw))
		return err
	})
}

// choose writes a choice down and lets go of what is over it. chosen: it holds now, also
// when there is an error.
func (c *cache) choose(ctx context.Context, limit *int64, days *int) (chosen bool, freed int64, err error) {
	c.ruling.Lock()
	defer c.ruling.Unlock()
	o, err := c.readChoice(ctx)
	if err != nil {
		return false, 0, err
	}
	if limit != nil {
		o.Limit = limit
	}
	if days != nil {
		o.KeepDays = days
	}
	set := func(limit int64, days int) (int64, int) {
		c.mu.Lock()
		defer c.mu.Unlock()
		wasLimit, wasDays := c.limit, c.days
		c.limit, c.days = limit, days
		return wasLimit, wasDays
	}
	written := c.writeChoice(ctx, o)
	if written != nil && ctx.Err() != nil {
		return false, 0, written
	}
	wasLimit, wasDays := set(o.rule(c.base))
	freed, err = c.trim(ctx, "", false)
	if written != nil {
		// On a full disk that may have made the room for it.
		if written = c.writeChoice(ctx, o); written != nil {
			set(wasLimit, wasDays)
			return false, freed, written
		}
	}
	return true, freed, err
}

// trim lets go of the least recently used files until the rest fits into the limit
// beside those that wait to be sent, and of those that nobody opened for too long, but
// never of keep or of those of a space that stay.
// A tenth more goes than needed, so that not every new file does this. came: a file was
// fetched; it is not worth a look for old ones then, and what waits to be sent may be
// more than before.
func (c *cache) trim(ctx context.Context, keep string, came bool) (freed int64, err error) {
	began := c.now()
	// most is what the cache may have by the room on the device, and waiting what it has
	// to leave of its limit.
	most, waiting := int64(math.MaxInt64), int64(0)
	c.mu.Lock()
	total, limit := c.total, c.limit
	c.mu.Unlock()
	if total > c.base {
		if free, err := c.free(); err == nil && free < spareDisk {
			most = max(c.base, total-(spareDisk-free))
		}
	}
	if limit != 0 && (came || total > limit) {
		waiting = c.waiting()
	}
	var stuck error
	skip, over := map[string]bool{}, false
	for more := false; ; more = true {
		if err := ctx.Err(); err != nil {
			return freed, err
		}
		c.mu.Lock()
		limit := int64(math.MaxInt64)
		if c.limit != 0 {
			limit = c.limit
		}
		limit = max(0, min(limit, most)-waiting)
		var before time.Time
		if c.days > 0 {
			before = began.Add(-time.Duration(c.days) * 24 * time.Hour)
		}
		of, old := map[string]bool{}, false
		for _, e := range c.entries {
			of[e.space] = true
			old = old || e.used.Before(before)
		}
		nothing := c.total <= limit && !more && (came || !old)
		c.mu.Unlock()
		if nothing || len(of) == 0 {
			return freed, stuck
		}
		staying := c.staying(ctx, of)
		c.at("attachments: over")
		c.mu.Lock()
		left := c.total
		keys := make([]string, 0, len(c.entries))
		for k, e := range c.entries {
			if staying[e.space] || !of[e.space] || skip[k] { // (a space that came since was not looked at)
				left -= e.size
			} else if k != keep {
				keys = append(keys, k)
			}
		}
		if over = over || left > limit; over {
			limit -= limit / 10
		}
		slices.SortFunc(keys, func(a, b string) int { return c.entries[a].used.Compare(c.entries[b].used) })
		var out []string
		for _, k := range keys {
			e := c.entries[k]
			if len(out) == clearBatch || left <= limit && !e.used.Before(before) {
				break
			}
			left -= e.size
			out = append(out, k)
		}
		n, err := c.makeRoomLocked(ctx, out)
		for _, k := range out {
			skip[k] = c.entries[k] != nil
		}
		c.mu.Unlock()
		freed += n
		if errors.Is(err, errNotDeleted) {
			stuck = err
		} else if err != nil {
			return freed, err
		}
		if len(out) < clearBatch {
			return freed, stuck
		}
	}
}

// trimNow looks through the cache of an account when it is time to.
func (s *Service) trimNow(ctx context.Context, a *account) {
	a.cache.flush(ctx)
	_, err := a.cache.trim(ctx, "", false)
	s.mu.Lock()
	defer s.mu.Unlock()
	a.trimming = false
	switch {
	case ctx.Err() != nil:
		a.trimDue = time.Time{} // when it goes on
	case err != nil:
		a.trimDue = s.now().Add(farthest)
		s.log.Warn("not all downloaded attachments could be removed that are over the limit", "error", err)
	default:
		a.trimDue = s.now().Add(trimEvery)
	}
}

// LimitAttachments chooses how many fetched attachments of an account stay on this
// device: limit bytes (0 for all) and keepDays days (0 for always), each nil for as it is.
// It answers when what is over them is gone, with what holds now, how much is free by it
// and how much is left. A file that cannot be deleted now is tried again later. Stopped by
// a pause it may be chosen already; the rest goes when the service goes on.
func (s *Service) LimitAttachments(ctx context.Context, account string, limit *int64, keepDays *int) (freed int64, now AttachmentRoom, err error) {
	if limit != nil && *limit != 0 && *limit < MinAttachmentLimit || keepDays != nil && (*keepDays < 0 || *keepDays > MaxAttachmentDays) {
		return 0, now, ErrAttachmentChoice
	}
	return s.limitAttachments(ctx, account, limit, keepDays)
}

func (s *Service) limitAttachments(ctx context.Context, account string, limit *int64, keepDays *int) (freed int64, now AttachmentRoom, err error) {
	ctx, done, err := s.begin(ctx)
	if err != nil {
		return 0, now, err
	}
	defer done()
	s.mu.Lock()
	a := s.accounts[account]
	if a == nil || a.gone {
		s.mu.Unlock()
		return 0, now, ErrNoAccount
	}
	a.busy.Add(1)
	s.mu.Unlock()
	defer a.busy.Done()
	chosen, freed, err := a.cache.choose(ctx, limit, keepDays)
	if chosen && err != nil {
		s.mu.Lock()
		a.trimDue = time.Time{}
		if errors.Is(err, errNotDeleted) {
			a.trimDue = s.now().Add(farthest)
			err = nil
		}
		s.mu.Unlock()
		s.poke()
	}
	return freed, a.cache.room(nil), stopped(ctx, err)
}
