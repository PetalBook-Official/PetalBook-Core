package localapi

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"strconv"
	"time"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/space"
)

// The engine's automatic cleanup (docs/api.md, "Attachments no page refers
// to", "Local engine"): the setting at the space layer only (a local space has
// no site or tenant, so no layer above), kept in the engine's own file, and a
// pass over the spaces once a day while the engine runs. The pass is the
// server's without its skips for quotas and administrators: the same removal
// (space.RemoveUnreferencedAttachments, looked at again under the space's
// lock, one commit, the same marker line), limited to files at least the
// space's days old.

const (
	// DefaultAutoCleanupTick is how often the engine looks whether the daily
	// pass is due, and DefaultAutoCleanupFirst how long after it starts it
	// first looks (a start is busy enough).
	DefaultAutoCleanupTick  = time.Hour
	DefaultAutoCleanupFirst = 2 * time.Minute
	autoCleanupEvery        = 24 * time.Hour
	autoCleanupLastKey      = "auto_cleanup_last"
)

// localAutoRule is what is above a local space: nothing. Off, 30 days.
var localAutoRule = space.AutoCleanupRule{Days: space.AutoCleanupDefaultDays}

func autoCleanupKey(spaceID string) string { return "auto_cleanup:" + spaceID }

type localAutoValue struct {
	Enabled *bool `json:"enabled,omitempty"`
	Days    *int  `json:"days,omitempty"`
}

func (l *Local) autoOwn(ctx context.Context, spaceID string) (space.AutoCleanupSetting, error) {
	var raw string
	err := l.opt.State.Q().QueryRow(ctx, `SELECT value FROM meta WHERE key = ?`, autoCleanupKey(spaceID)).Scan(&raw)
	if errors.Is(err, sql.ErrNoRows) {
		return space.AutoCleanupSetting{}, nil
	}
	if err != nil {
		return space.AutoCleanupSetting{}, err
	}
	var v localAutoValue
	if json.Unmarshal([]byte(raw), &v) != nil {
		return space.AutoCleanupSetting{}, nil // not ours to read: it follows
	}
	return space.AutoCleanupSetting{Enabled: v.Enabled, Days: v.Days}, nil
}

// AutoCleanup: the space's own values, and no layer above.
func (h localHost) AutoCleanup(c *Call) (space.AutoCleanupSetting, space.AutoCleanupRule, error) {
	own, err := h.l.autoOwn(c.R.Context(), c.Space.ID)
	return own, localAutoRule, err
}

// SetAutoCleanup stores the change in the engine's file; both values nil
// removes the row.
func (h localHost) SetAutoCleanup(c *Call, ch space.AutoCleanupChange) error {
	ctx := c.R.Context()
	return h.l.opt.State.Tx(ctx, "", func(q userstate.Q) error {
		var cur localAutoValue
		var raw string
		err := q.QueryRow(ctx, `SELECT value FROM meta WHERE key = ?`, autoCleanupKey(c.Space.ID)).Scan(&raw)
		if err != nil && !errors.Is(err, sql.ErrNoRows) {
			return err
		}
		if err == nil {
			_ = json.Unmarshal([]byte(raw), &cur)
		}
		if ch.EnabledSet {
			cur.Enabled = ch.Enabled
		}
		if ch.DaysSet {
			cur.Days = ch.Days
		}
		if cur.Enabled == nil && cur.Days == nil {
			_, err := q.Exec(ctx, `DELETE FROM meta WHERE key = ?`, autoCleanupKey(c.Space.ID))
			return err
		}
		b, _ := json.Marshal(cur)
		_, err = q.Exec(ctx, `INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, autoCleanupKey(c.Space.ID), string(b))
		return err
	})
}

// RunAutoCleanup goes through the spaces that have the cleanup on, one at a
// time, and removes the files no page refers to that are old enough. It
// returns how many files it removed. A space that is not open is opened for it
// (the engine's spaces are the person's own, on their own disk); one that follows a
// remote is skipped. Nothing is made when a space has nothing
// to remove.
func (l *Local) RunAutoCleanup(ctx context.Context) int {
	total := 0
	for _, e := range l.spaces.List() {
		if ctx.Err() != nil {
			break
		}
		// A space that follows a remote is not cleaned on its own: the engine knows
		// only its own drafts, and a person on another machine may have a draft or a
		// page naming a file that has not been pulled yet. The manual route stays.
		// The same goes for a copy of a server's space, which its server cleans.
		if e.Sync != spaces.SyncLocal || e.IsCopy() {
			continue
		}
		own, err := l.autoOwn(ctx, e.ID)
		if err != nil {
			l.opt.Logger.Warn("could not read the automatic cleanup of a space", "space", e.ID, "error", err)
			continue
		}
		on, days := localAutoRule.Effective(own)
		if !on {
			continue
		}
		sp, release, err := l.spaces.Acquire(ctx, e.ID)
		if err != nil {
			l.opt.Logger.Warn("could not open a space for its automatic cleanup", "space", e.ID, "error", err)
			continue
		}
		if sp.IsRemote() {
			release()
			continue
		}
		l.h.bindDraftsOf(sp, e.ID)
		res, err := sp.RemoveUnreferencedAttachments(ctx, space.Author{MaxFile: l.opt.MaxUpload},
			space.CleanupInput{All: true, MinAge: space.AutoCleanupAge(days), Auto: true})
		release()
		if err != nil {
			l.opt.Logger.Warn("the automatic cleanup of a space failed", "space", e.ID, "error", err)
			continue
		}
		total += len(res.Removed)
	}
	return total
}

// autoCleanupDue says whether a day has passed since the last pass, and notes
// the pass as made now when it has.
func (l *Local) autoCleanupDue(ctx context.Context, now time.Time) bool {
	var raw string
	err := l.opt.State.Q().QueryRow(ctx, `SELECT value FROM meta WHERE key = ?`, autoCleanupLastKey).Scan(&raw)
	if err == nil {
		if ms, perr := strconv.ParseInt(raw, 10, 64); perr == nil && now.Sub(time.UnixMilli(ms)) < autoCleanupEvery {
			return false
		}
	} else if !errors.Is(err, sql.ErrNoRows) {
		return false
	}
	_, err = l.opt.State.Q().Exec(ctx, `INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
		autoCleanupLastKey, strconv.FormatInt(now.UnixMilli(), 10))
	return err == nil
}

// runAutoCleanupLoop looks every tick whether the daily pass is due, until
// ctx ends. A negative tick turns it off.
func (l *Local) runAutoCleanupLoop(ctx context.Context) {
	tick, first := l.opt.AutoCleanupTick, l.opt.AutoCleanupFirst
	if tick < 0 {
		return
	}
	if tick == 0 {
		tick = DefaultAutoCleanupTick
	}
	if first == 0 {
		first = DefaultAutoCleanupFirst
	}
	t := time.NewTimer(first)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if l.autoCleanupDue(ctx, time.Now()) {
				if n := l.RunAutoCleanup(ctx); n > 0 {
					l.opt.Logger.Info("removed attachments no page refers to", "count", n)
				}
			}
			t.Reset(tick)
		}
	}
}
