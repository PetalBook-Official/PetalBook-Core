package userstate

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"errors"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Draft is one user's unsaved version of a page, kept apart from the file.
type Draft struct {
	SpaceID string
	PageID  string
	UserID  string
	// Version is new every time the draft is stored: a random part, and after a
	// dot the mark the draft was stored with, if any. To everyone but the client
	// that made the mark it is opaque.
	Version string
	// Mark is what PutDraft ends the version with: the client's own note of which
	// edits the text contains. It is input only, not a column, and not set on a
	// draft that was read.
	Mark    string
	BaseRev string
	Meta    string // JSON object, keys in header order
	Body    string
	Created time.Time // when it was first stored (reset when the base changes)
	Updated time.Time
	Held    bool // could not be applied; the sweeper skips it until it is stored again
	// Applying is a draft whose text was about to be written to the file (see
	// ApplyDraft), and that is still there: unless that is going on now, nobody
	// knows whether it was written, nor what became of the text in the file
	// since. Only UnapplyDraft, a store that is Chosen and the removal of the
	// draft end it.
	Applying bool
	// Chosen is input of PutDraft only: the person had this text and the file at
	// BaseRev in front of them and chose the text, so it does not matter any more
	// what became of the one it replaces.
	Chosen bool
	Due    time.Time // when the sweeper should apply it
}

// The column applying: 0, or that the draft is Applying, until the sweeper has
// looked at it and from then on. (The index drafts_applying has the first.)
const (
	applyingNow      = 1 // ApplyDraft
	applyingLookedAt = 2 // LookedAt
)

// ErrApplying is the answer of PutDraft for a draft that is Applying.
var ErrApplying = errors.New("the draft on the server may be in the file already")

// DraftCols are the columns of a draft, in the order ScanDraft reads them.
const DraftCols = `space_id, page_id, user_id, version, base_rev, meta, body, created, updated, held, due, applying`

// ScanDraft reads a draft from a row of DraftCols, and what the query has after
// them into more.
func ScanDraft(sc interface{ Scan(...any) error }, more ...any) (*Draft, error) {
	var d Draft
	var created, updated, held, due, applying int64
	if err := sc.Scan(append([]any{&d.SpaceID, &d.PageID, &d.UserID, &d.Version, &d.BaseRev, &d.Meta, &d.Body, &created, &updated, &held, &due, &applying}, more...)...); err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	d.Created, d.Updated, d.Held, d.Due = fromMS(created), fromMS(updated), held != 0, fromMS(due)
	d.Applying = applying != 0
	return &d, nil
}

// GetDraft reads one draft by its primary key.
func GetDraft(ctx context.Context, q Q, spaceID, pageID, userID string) (*Draft, error) {
	return ScanDraft(q.QueryRow(ctx, `SELECT `+DraftCols+` FROM drafts WHERE space_id = ? AND page_id = ? AND user_id = ?`, spaceID, pageID, userID))
}

// UserDrafts reads one user's drafts of several pages of a space in one query,
// by page id. A page without a draft of theirs is not in the answer.
func UserDrafts(ctx context.Context, q Q, spaceID, userID string, pageIDs []string) (map[string]*Draft, error) {
	out := map[string]*Draft{}
	if len(pageIDs) == 0 {
		return out, nil
	}
	args := []any{spaceID, userID}
	for _, id := range pageIDs {
		args = append(args, id)
	}
	rows, err := q.Query(ctx, `SELECT `+DraftCols+` FROM drafts WHERE space_id = ? AND user_id = ? AND page_id IN (`+strings.TrimSuffix(strings.Repeat("?,", len(pageIDs)), ",")+`)`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		d, err := ScanDraft(rows)
		if err != nil {
			return nil, err
		}
		out[d.PageID] = d
	}
	return out, rows.Err()
}

// DraftSize is what a search needs to know of a draft before reading it.
type DraftSize struct {
	SpaceID, PageID string
	Updated         time.Time
	// Bytes is the size of the header and the body together.
	Bytes int
}

// UserDraftSizes are the sizes of all of one user's drafts, in every space, in
// no order: one query by user (the drafts_user index) that returns no text, so
// that the drafts to read can be chosen first. The texts are the table's last
// columns, so SQLite reads their sizes without going through them.
func UserDraftSizes(ctx context.Context, q Q, userID string) ([]DraftSize, error) {
	rows, err := q.Query(ctx, `SELECT space_id, page_id, updated, octet_length(meta) + octet_length(body) FROM drafts WHERE user_id = ?`, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []DraftSize
	for rows.Next() {
		var d DraftSize
		var updated int64
		if err := rows.Scan(&d.SpaceID, &d.PageID, &updated, &d.Bytes); err != nil {
			return nil, err
		}
		d.Updated = fromMS(updated)
		out = append(out, d)
	}
	return out, rows.Err()
}

// DraftHead is what a listing needs of a draft: its page, its header, and the
// start of its body.
type DraftHead struct {
	PageID string
	Meta   string // JSON object, as Draft.Meta
	// BodyStart is the body's first characters (see UserDraftHeads).
	BodyStart string
}

// draftHeadIDs is how many page ids one query of UserDraftHeads asks for. A
// listing of pages is at most 200 rows and a folder's pinned pages, and a
// person's favorites are at most 200, so a listing is one query; only the
// links of a page, which have no limit, can be longer. It is well within the
// 999 parameters of the oldest SQLite and the 65535 of PostgreSQL.
const draftHeadIDs = 500

// UserDraftHeads reads the heads of one user's drafts of the given pages of a
// space: the header of each and the first bodyRunes characters of its body,
// never the rest. It asks for those pages by the table's primary key (space,
// page, user), so drafts left behind for other pages (held ones, those of
// pages in other folders) cost a listing nothing, and it is one query for a
// listing of up to draftHeadIDs distinct pages, none for an empty one. A page
// without a draft of theirs is not in the answer.
func UserDraftHeads(ctx context.Context, q Q, spaceID, userID string, pageIDs []string, bodyRunes int) ([]DraftHead, error) {
	seen := make(map[string]bool, len(pageIDs))
	ids := make([]string, 0, len(pageIDs))
	for _, id := range pageIDs {
		if !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	var out []DraftHead
	for len(ids) > 0 {
		n := min(len(ids), draftHeadIDs)
		args := make([]any, 0, n+2)
		args = append(args, spaceID, userID)
		for _, id := range ids[:n] {
			args = append(args, id)
		}
		heads, err := draftHeadsOf(ctx, q, bodyRunes, n, args)
		if err != nil {
			return nil, err
		}
		out = append(out, heads...)
		ids = ids[n:]
	}
	return out, nil
}

func draftHeadsOf(ctx context.Context, q Q, bodyRunes, n int, args []any) ([]DraftHead, error) {
	rows, err := q.Query(ctx, `SELECT page_id, meta, substr(body, 1, `+strconv.Itoa(bodyRunes)+`) FROM drafts WHERE space_id = ? AND user_id = ? AND page_id IN (`+strings.TrimSuffix(strings.Repeat("?,", n), ",")+`)`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []DraftHead
	for rows.Next() {
		var h DraftHead
		if err := rows.Scan(&h.PageID, &h.Meta, &h.BodyStart); err != nil {
			return nil, err
		}
		out = append(out, h)
	}
	return out, rows.Err()
}

// DraftConflict means the draft on the server is not the version the caller
// expected. Current is the draft there is, or nil when there is none.
type DraftConflict struct{ Current *Draft }

func (*DraftConflict) Error() string { return "the draft on the server is not the version expected" }

func newVersion() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic("userstate: no randomness: " + err.Error())
	}
	return base64.RawURLEncoding.EncodeToString(b[:])
}

// testHookAfterDraftRead is called between PutDraft's read and its write
// (tests make two stores meet there).
var testHookAfterDraftRead func()

// SetDraftRaceHook makes every PutDraft call fn between reading the current
// draft and writing the new one; nil removes it. It is for tests, which make
// two writers meet in that gap.
func SetDraftRaceHook(fn func()) { testHookAfterDraftRead = fn }

// PutDraft stores a draft that replaces version prev ("" when the caller knows
// of none), or fails with *DraftConflict and stores nothing. The check and the
// write are one statement, so two stores racing for the same draft cannot both
// win, on either database. Every stored draft gets a fresh random version,
// which ends in d.Mark when that is set.
//
// created is kept while the draft goes on from the same base and was not held,
// so the "at most max after the first change" rule counts from the first
// change; a new base or a held draft starts the count again. idle and max
// decide when it falls due.
//
// A draft that is Applying is replaced only when the caller says how: by one
// that is Chosen, or by one that is Applying too, which stays held. Otherwise
// the answer is ErrApplying and nothing is stored.
func PutDraft(ctx context.Context, q Q, d Draft, prev string, idle, max time.Duration) (Draft, error) {
	old, err := GetDraft(ctx, q, d.SpaceID, d.PageID, d.UserID)
	if errors.Is(err, ErrNotFound) {
		old, err = nil, nil
	}
	if err != nil {
		return Draft{}, err
	}
	if (prev == "" && old != nil) || (prev != "" && (old == nil || old.Version != prev)) {
		return Draft{}, &DraftConflict{Current: old}
	}
	if d.Chosen || old == nil || !old.Applying {
		d.Applying = false
	} else if !d.Applying {
		return Draft{}, ErrApplying
	}
	d.Held = d.Applying
	d.Created = d.Updated
	if old != nil && old.BaseRev == d.BaseRev && !old.Held {
		d.Created = old.Created
	}
	d.Version = newVersion()
	if d.Mark != "" {
		d.Version += "." + d.Mark
	}
	d.Due = dueTime(d.Created, d.Updated, idle, max)
	held, applying := 0, 0
	if d.Applying {
		held, applying = 1, applyingLookedAt
	}
	if testHookAfterDraftRead != nil {
		testHookAfterDraftRead()
	}
	var res sql.Result
	if old == nil {
		res, err = q.Exec(ctx, `INSERT INTO drafts(`+DraftCols+`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 0)
			ON CONFLICT (space_id, page_id, user_id) DO NOTHING`,
			d.SpaceID, d.PageID, d.UserID, d.Version, d.BaseRev, d.Meta, d.Body, ms(d.Created), ms(d.Updated), ms(d.Due))
	} else {
		res, err = q.Exec(ctx, `UPDATE drafts SET version = ?, base_rev = ?, meta = ?, body = ?, created = ?, updated = ?, held = ?, due = ?, applying = ?
			WHERE space_id = ? AND page_id = ? AND user_id = ? AND version = ?`,
			d.Version, d.BaseRev, d.Meta, d.Body, ms(d.Created), ms(d.Updated), held, ms(d.Due), applying, d.SpaceID, d.PageID, d.UserID, prev)
	}
	if err != nil {
		return Draft{}, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		// Someone got in between the read and the write.
		cur, err := GetDraft(ctx, q, d.SpaceID, d.PageID, d.UserID)
		if errors.Is(err, ErrNotFound) {
			cur, err = nil, nil
		}
		if err != nil {
			return Draft{}, err
		}
		return Draft{}, &DraftConflict{Current: cur}
	}
	return d, nil
}

func dueTime(created, updated time.Time, idle, max time.Duration) time.Time {
	due := updated.Add(idle)
	if m := created.Add(max); m.Before(due) {
		due = m
	}
	return due
}

// DeleteDraft removes one draft, whether or not there was one.
func DeleteDraft(ctx context.Context, q Q, spaceID, pageID, userID string) error {
	_, err := q.Exec(ctx, `DELETE FROM drafts WHERE space_id = ? AND page_id = ? AND user_id = ?`, spaceID, pageID, userID)
	return err
}

// DeleteDraftVersion removes the draft only if it is that version, and
// reports whether it did. A newer version (an edit made while the draft was
// being applied) is left alone.
func DeleteDraftVersion(ctx context.Context, q Q, spaceID, pageID, userID, version string) (bool, error) {
	res, err := q.Exec(ctx, `DELETE FROM drafts WHERE space_id = ? AND page_id = ? AND user_id = ? AND version = ?`, spaceID, pageID, userID, version)
	if err != nil {
		return false, err
	}
	n, _ := res.RowsAffected()
	return n == 1, nil
}

// DeletePageDrafts removes every user's draft of a page (the page was deleted).
func DeletePageDrafts(ctx context.Context, q Q, spaceID, pageID string) error {
	_, err := q.Exec(ctx, `DELETE FROM drafts WHERE space_id = ? AND page_id = ?`, spaceID, pageID)
	return err
}

// DeletePagesDrafts is DeletePageDrafts of several pages, with a statement for
// each draftHeadIDs of them. After an error those of some may be gone.
func DeletePagesDrafts(ctx context.Context, q Q, spaceID string, pageIDs []string) error {
	for ids := range slices.Chunk(pageIDs, draftHeadIDs) {
		args := make([]any, 0, len(ids)+1)
		args = append(args, spaceID)
		for _, id := range ids {
			args = append(args, id)
		}
		if _, err := q.Exec(ctx, `DELETE FROM drafts WHERE space_id = ? AND page_id IN (`+strings.TrimSuffix(strings.Repeat("?,", len(ids)), ",")+`)`, args...); err != nil {
			return err
		}
	}
	return nil
}

// HoldDraft marks a draft the sweeper must skip until it is stored again.
// Only that version is held; a newer one is left alone.
func HoldDraft(ctx context.Context, q Q, spaceID, pageID, userID, version string) error {
	_, err := q.Exec(ctx, `UPDATE drafts SET held = 1 WHERE space_id = ? AND page_id = ? AND user_id = ? AND version = ?`, spaceID, pageID, userID, version)
	return err
}

// ApplyDraft marks a draft whose text is about to be written to the file, before
// it is: should the process end before the draft is removed, the next one knows
// that the file may have had this text already. Only that version is marked.
func ApplyDraft(ctx context.Context, q Q, d *Draft) error {
	return setApplying(ctx, q, d, `applying = 1`)
}

// UnapplyDraft takes the mark of ApplyDraft back: the text of d was not written.
func UnapplyDraft(ctx context.Context, q Q, d *Draft) error {
	return setApplying(ctx, q, d, `applying = 0`)
}

// LookedAt says that the sweeper has nothing more to find out about a draft
// that is Applying: a person has to look at it, so it is held.
func LookedAt(ctx context.Context, q Q, d *Draft) error {
	return setApplying(ctx, q, d, `applying = 2, held = 1`)
}

func setApplying(ctx context.Context, q Q, d *Draft, set string) error {
	_, err := q.Exec(ctx, `UPDATE drafts SET `+set+` WHERE space_id = ? AND page_id = ? AND user_id = ? AND version = ?`, d.SpaceID, d.PageID, d.UserID, d.Version)
	return err
}

// ApplyingDrafts are up to limit drafts that are Applying and were not looked at:
// one lookup in the index drafts_applying.
func ApplyingDrafts(ctx context.Context, q Q, limit int) ([]Draft, error) {
	return draftsWhere(ctx, q, `applying = 1 LIMIT ?`, limit)
}

// DelayDraft pushes the due time of a draft that failed for a reason that may pass.
func DelayDraft(ctx context.Context, q Q, spaceID, pageID, userID, version string, until time.Time) error {
	_, err := q.Exec(ctx, `UPDATE drafts SET due = ? WHERE space_id = ? AND page_id = ? AND user_id = ? AND version = ?`, ms(until), spaceID, pageID, userID, version)
	return err
}

// DueDrafts returns up to limit drafts that are due at now, oldest first: one
// range scan of the (held, due) index. One that is Applying is not due.
func DueDrafts(ctx context.Context, q Q, now time.Time, limit int) ([]Draft, error) {
	return draftsWhere(ctx, q, `held = 0 AND due <= ? AND applying = 0 ORDER BY due LIMIT ?`, ms(now), limit)
}

func draftsWhere(ctx context.Context, q Q, where string, args ...any) ([]Draft, error) {
	rows, err := q.Query(ctx, `SELECT `+DraftCols+` FROM drafts WHERE `+where, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []Draft
	for rows.Next() {
		d, err := ScanDraft(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *d)
	}
	return out, rows.Err()
}

// RescheduleDrafts recomputes the due time of every waiting draft with the
// idle and max in force now, so changing the flags applies to drafts stored
// by an earlier run.
func RescheduleDrafts(ctx context.Context, q Q, idle, max time.Duration) error {
	_, err := q.Exec(ctx, `UPDATE drafts SET due = CASE WHEN created + ? < updated + ? THEN created + ? ELSE updated + ? END WHERE held = 0`,
		max.Milliseconds(), idle.Milliseconds(), max.Milliseconds(), idle.Milliseconds())
	return err
}

// DraftText is the text of a draft: what the files it names are read from.
type DraftText struct {
	PageID, UserID string
	Meta, Body     string
}

// DraftVersions are the versions of a person's drafts in a space, by page. The
// primary key serves it, and no text is read.
func DraftVersions(ctx context.Context, q Q, spaceID, userID string) (map[string]string, error) {
	rows, err := q.Query(ctx, `SELECT page_id, version FROM drafts WHERE space_id = ? AND user_id = ?`, spaceID, userID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string]string{}
	for rows.Next() {
		var id, version string
		if err := rows.Scan(&id, &version); err != nil {
			return nil, err
		}
		out[id] = version
	}
	return out, rows.Err()
}

// SpaceDraftTexts reads the texts of the drafts of a space, every person's,
// held ones included, in the order of (page, user), limit at a time: the ones
// after (afterPage, afterUser), "" and "" for the first. The primary key
// serves it, so it reads no row of another space.
func SpaceDraftTexts(ctx context.Context, q Q, spaceID, afterPage, afterUser string, limit int) ([]DraftText, error) {
	rows, err := q.Query(ctx, `SELECT page_id, user_id, meta, body FROM drafts WHERE space_id = ? AND (page_id > ? OR (page_id = ? AND user_id > ?)) ORDER BY page_id, user_id LIMIT ?`,
		spaceID, afterPage, afterPage, afterUser, limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []DraftText
	for rows.Next() {
		var d DraftText
		if err := rows.Scan(&d.PageID, &d.UserID, &d.Meta, &d.Body); err != nil {
			return nil, err
		}
		out = append(out, d)
	}
	return out, rows.Err()
}
