package copies

import (
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"petalbook.app/core/client/userstate"
)

// What a person was shown of what is not sent, before they chose to have it
// deleted. The list has a mark (Unsent.Seen), and their answer comes back with it
// (Agree). Before a copy goes with what is unsent in it nothing writes in it any
// more, and the mark is made again: only when it is the same one does the copy go.
// So nothing is deleted that they were not told of, also when a count was an old
// one, or something was written while they were being asked.
//
// What cannot be looked at has no mark. The person is told so, and may have it
// deleted all the same (Seen.Unknown); that holds only while it cannot be looked at.
//
// An answer is kept on the disk as well, for a sign-out that the end of the app cut
// short: the next start goes on with it, and nobody is asked again about the same.

// Seen is what a person was shown of a copy.
type Seen struct {
	Mark string `json:"seen,omitempty"` // Unsent.Seen
	// Unknown: that it cannot be said whether something is unsent.
	Unknown bool `json:"unknown,omitempty"`
}

// Rest stands, in place of the id of a copy, for what an app finds in the folder
// of its account that is of no copy.
const Rest = ""

// noMark is what is noted for Seen.Unknown. No mark is like it.
const noMark = "unknown"

func agreedKey(id string) string { return "agreed:" + id }

// Agree notes that the person was shown this of a copy, or of the Rest, and wants
// it deleted. It deletes nothing.
func (s *Service) Agree(ctx context.Context, id string, seen Seen) error {
	if _, ok := s.row(id); !ok && id != Rest {
		return ErrNoCopy
	}
	mark := seen.Mark
	if seen.Unknown {
		mark = noMark
	}
	s.mu.Lock()
	s.agreed[id] = mark
	s.mu.Unlock()
	// On a full disk it holds until the app ends.
	if err := s.noteAgreed(ctx, id, mark); err != nil {
		s.log.Warn("what a person was shown before a deletion could not be written down", "space", id, "error", err)
	}
	return nil
}

func (s *Service) noteAgreed(ctx context.Context, id, mark string) error {
	return s.opt.DB.Tx(context.WithoutCancel(ctx), "", func(q userstate.Q) error {
		_, err := q.Exec(ctx, `INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`, agreedKey(id), mark)
		return err
	})
}

// Agreed says whether the person was shown what is there now: mark, or err for
// what cannot be looked at.
func (s *Service) Agreed(ctx context.Context, id, mark string, err error) bool {
	s.mu.Lock()
	was, ok := s.agreed[id]
	s.mu.Unlock()
	if !ok {
		if err := s.opt.DB.Q().QueryRow(ctx, `SELECT value FROM meta WHERE key = ?`, agreedKey(id)).Scan(&was); err != nil && !errors.Is(err, sql.ErrNoRows) {
			s.log.Warn("what a person was shown before a deletion cannot be read", "space", id, "error", err)
		}
	}
	if err != nil {
		return was == noMark
	}
	return was != "" && was == mark
}

// Readable says that what is unsent of a copy, or of the Rest, could be read just now:
// that somebody was told that it cannot be holds no more.
func (s *Service) Readable(ctx context.Context, id string) {
	if s.Agreed(ctx, id, "", errNotWhole) {
		s.Disagree(ctx, id)
	}
}

// Disagree forgets the answers about these copies, all of them for none: what is
// there is another by now, and the person is to be asked again.
func (s *Service) Disagree(ctx context.Context, ids ...string) {
	if len(ids) == 0 {
		ids = append(ids, Rest)
		s.mu.Lock()
		for id := range s.copies {
			ids = append(ids, id)
		}
		s.mu.Unlock()
	}
	s.mu.Lock()
	for _, id := range ids {
		s.agreed[id] = "" // also where the one on the disk stays
	}
	s.mu.Unlock()
	for _, id := range ids {
		if _, err := s.opt.DB.Q().Exec(context.WithoutCancel(ctx), `DELETE FROM meta WHERE key = ?`, agreedKey(id)); err != nil {
			s.log.Warn("an answer about a deletion could not be forgotten", "space", id, "error", err)
		}
	}
}

// mayGo says whether a copy may be deleted with what is in it: nothing is only
// here, or the person was shown what is. Nothing writes in it meanwhile. leaving is for
// a sign-out: then it is convert.ErrNewer, whatever they were shown, where a later
// version of the app wrote some of it.
func (s *Service) mayGo(ctx context.Context, r row, leaving bool) error {
	why := s.onlyHere(ctx, r)
	if why == "" {
		return nil
	}
	mark, newer, err := s.seen(ctx, r)
	if ctx.Err() != nil {
		return ctx.Err() // nothing was found out
	}
	if newer && leaving {
		return newerItem(r.ID)
	}
	if s.Agreed(ctx, r.ID, mark, err) {
		return nil
	}
	s.log.Info("a copy is not deleted: the person was not shown what is unsent in it", "space", r.ID, "why", why, "error", err)
	return ErrUnsent
}

// Look is what is kept of an account that cannot be opened, for MayGo alone: opt.DB is
// only read, and nothing is changed or begun. opt needs DB, Layout, Beside, Stores and
// Logger.
func Look(ctx context.Context, opt Options) (*Service, error) {
	s := &Service{opt: opt, now: time.Now, log: opt.Logger, copies: map[string]*copyState{}, agreed: map[string]string{}}
	rows, err := loadCopies(ctx, opt.DB.Q())
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		s.copies[r.ID] = newCopy(r)
	}
	return s, nil
}

// MayGo says whether every copy may be deleted with what is in it, or is ErrUnsent, and
// convert.ErrNewer as at a sign-out (newerIn).
// No space is open.
func (s *Service) MayGo(ctx context.Context) error {
	s.mu.Lock()
	rows := make([]row, 0, len(s.copies))
	for _, c := range s.copies {
		rows = append(rows, c.row)
	}
	s.mu.Unlock()
	for _, r := range rows {
		if s.nothingYet(r) || forced(r.Removing) {
			continue
		}
		if err := s.mayGo(ctx, r, true); err != nil {
			return err
		}
	}
	return nil
}

// errNotWhole: there is no list of a first copy that is still being made.
var errNotWhole = errors.New("the first copy is not whole yet")

// seen is the mark of a copy as it is on the disk, and whether there is an ItemNewer in
// it. The space is not open.
func (s *Service) seen(ctx context.Context, r row) (mark string, newer bool, err error) {
	if s.opt.Stores == nil {
		mark, err = s.contents(ctx, r.ID)
		return mark, false, err
	}
	if r.State == stateMaking {
		return "", s.hasNewer(ctx, r.ID), errNotWhole
	}
	beside, err := s.besideMark(ctx, r)
	if err != nil {
		return "", s.hasNewer(ctx, r.ID), err
	}
	st, done := s.store(r.ID)
	defer done()
	own, ok := st.(receiver)
	if !ok {
		return "", false, errNoReceiver
	}
	items, err := s.items(ctx, r, own)
	if err != nil {
		return "", s.hasNewer(ctx, r.ID), err
	}
	return markOf(beside, items), slices.ContainsFunc(items, func(it Item) bool { return it.Kind == ItemNewer }), nil
}

// besideMark is what counts of a copy besides its Items. It is made before they are
// read: what is written in between makes the mark an old one, never the list.
func (s *Service) besideMark(ctx context.Context, r row) (string, error) {
	h := sha256.New()
	fmt.Fprintln(h, r.Gone.last())
	files, err := s.keptFiles(r.ID)
	if err != nil {
		return "", err
	}
	for _, f := range files {
		fmt.Fprintf(h, "%q %d %d\n", f.path, f.size, f.changed.UnixNano())
	}
	if err := s.eachDraft(ctx, r.ID, func(d userstate.DraftText) {
		fmt.Fprintf(h, "%q %q %q %q\n", d.PageID, d.UserID, d.Meta, d.Body)
	}); err != nil {
		return "", err
	}
	return hex.EncodeToString(h.Sum(nil)), nil
}

// markOf leaves out why something is held: that is no other content.
func markOf(beside string, items []Item) string {
	lines := make([]string, len(items))
	for i, it := range items {
		lines[i] = fmt.Sprintf("%q %q %q %q %q\n", it.Page, it.Path, it.From, it.Kind, it.blob)
	}
	slices.Sort(lines)
	sum := sha256.Sum256([]byte(beside + "\n" + strings.Join(lines, "")))
	return hex.EncodeToString(sum[:])
}
