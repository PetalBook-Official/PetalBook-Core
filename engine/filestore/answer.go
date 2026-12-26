package filestore

import (
	"cmp"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"maps"
	"os"
	"path"
	"slices"
	"strings"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/osfile"
)

// Answer is what the server said to a change that was on its way.
type Answer struct {
	// Commit is the commit that holds the change.
	Commit string
	// Old: the commit the copy is at (Coming.Tip) is Commit or has it in its
	// history, so that a set received since says more of these files than Files
	// does. It is never so while Tip is Change.Tip, whatever is said here; else
	// only the server can tell (space.ChangesRequest.Ask).
	Old bool
	// Files are the files of the change as they are in Commit, one for each of
	// Change.Pages and in that order.
	Files []AnsweredFile
}

// AnsweredFile is a file of a change as the server has it now.
type AnsweredFile struct {
	Page string // the id, "" for what is no page
	// Path is where it is, which need not be where it was wished, and Blob its
	// content. Neither says anything when it is Deleted.
	Path, Blob string
	Deleted    bool
	// Text is there when the content is not the one that was sent, and nil else.
	// Of what is no page the server sends none, and Blob alone tells.
	Text []byte
}

// ErrAnswer: the answer is not one to the change.
var ErrAnswer = errors.New("the answer is not about the files of the change")

// maxAlso is how many pages a question has room for (space.MaxChangesAsk).
const maxAlso = 1000

// Answered takes in the answer to the change id and ends the change. What was
// sent becomes what the server had: the base of whatever was typed since, which
// stays as it is. What the server made of it waits (Waiting) for the next Place,
// so no file of the space is touched here. Of an Old answer Files are not used:
// what the server has is then what the set said that was taken in.
//
// It may be stopped anywhere: the change is on its way until all of that is on
// the disk, so it is sent again, and the same answer is taken in again. For a
// change that is not on its way any more it does nothing. An answer that is not
// about the files of the change is refused (ErrAnswer), and changes nothing.
//
// While files of a set are being placed it is ErrPlacing: once they are, and the
// copy is at another commit, whether the answer is Old has to be asked again. A
// set that is only received is given up for an answer that is not Old, as it may
// be of a commit before it.
//
// This is the order:
//
//  1. in one transaction of the database: what was sent is the server's, with
//     the change it went in when no commit has that content; what the server has
//     now waits; and the pages are ahead of the copy's commit (Coming.Also)
//  2. the records begin from what was sent; those that say nothing more go
//  3. the change goes
//
// A page whose record does not begin any more from what the change says is one
// that 2 was done for before a stop. It is left alone, since it may have been
// placed and changed again after that.
func (s *Store) Answered(ctx context.Context, id string, a Answer) error {
	if err := s.mayWrite(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return errClosed
	}
	if !wayID(id) {
		return fmt.Errorf("%q cannot be the id of a change", id)
	}
	if _, ok := s.sent[id]; !ok {
		return nil
	}
	head, sent, err := readWay(s.wayPath(id))
	if err != nil {
		return err
	}
	if s.db == nil || s.Unsound() {
		return errUnsound
	}
	err = s.answered(ctx, head, sent, a)
	if unusable(err) {
		s.unsound.Store(true)
	}
	return err
}

// settling is a file of a change while the answer is taken in.
type settling struct {
	key  key
	was  *record // as it was sent
	is   side    // what was sent, which the server had from now on
	text []byte  // of is, nil when it is not known
}

func (s *Store) answered(ctx context.Context, head wayHead, sent []*record, a Answer) error {
	set, err := getComing(ctx, s.db)
	if err != nil {
		return err
	}
	if set.Begun {
		return ErrPlacing
	}
	tip, err := getState(ctx, s.db, stateTip)
	if err != nil {
		return err
	}
	old := tip != "" && tip == a.Commit || a.Old && tip != head.Tip
	if err := a.check(sent, old); err != nil {
		return err
	}
	// What is waiting to be placed, and any plan for it, is another one after this.
	s.dropPlans()
	var files []*settling // that are not settled yet
	var over []key        // deletions of second files that are no more
	if err := inTx(ctx, s.db, func(tx *sql.Tx) error {
		at := map[string]bool{} // where the server has the pages of the change
		var ahead []aheadFile
		for i, r := range sent {
			k := r.key()
			if now := s.recs[k]; now == nil && s.held[k.fileName()] == nil || now != nil && now.From != r.From {
				if p, err := serverPath(ctx, tx, k); err != nil {
					return err
				} else if k.page() != "" && p != "" {
					at[p] = true
				}
				continue
			}
			f := &settling{key: k, was: r}
			files = append(files, f)
			var said *AnsweredFile
			if !old {
				said = &a.Files[i]
				a, err := aheadOfTip(ctx, tx, f, said)
				if err != nil {
					return err
				}
				ahead = append(ahead, a)
			}
			p, moved, err := s.settleRow(ctx, tx, f, head.ID, a.Commit, said)
			if err != nil {
				return err
			}
			if moved != "" {
				ahead = append(ahead, aheadFile{key: fileKey(moved), unknown: true})
			}
			if k.page() != "" && p != "" {
				at[p] = true
			}
		}
		if over, err = s.noSeconds(ctx, tx, at); err != nil {
			return err
		}
		if old || len(files) == 0 {
			return nil
		}
		if err := dropSet(ctx, tx); err != nil {
			return err
		}
		if err := noteAnswer(ctx, tx, a.Commit); err != nil {
			return err
		}
		return noteAhead(ctx, tx, ahead)
	}); err != nil {
		return err
	}
	if err := s.step("answer noted"); err != nil {
		return err
	}
	if err := s.rebaseRecords(files, over); err != nil {
		return err
	}
	return s.endWay(head.ID)
}

// check says whether the answer can be one to what was sent.
func (a *Answer) check(sent []*record, old bool) error {
	if a.Commit == "" {
		return fmt.Errorf("%w: it names no commit", ErrAnswer)
	}
	if old {
		return nil
	}
	if len(a.Files) != len(sent) {
		return fmt.Errorf("%w: it has %d files, not %d", ErrAnswer, len(a.Files), len(sent))
	}
	for i, r := range sent {
		f := &a.Files[i]
		switch {
		case f.Page != r.Page:
			return fmt.Errorf("%w: file %d is %q, not %q", ErrAnswer, i, f.Page, r.Page)
		case f.Deleted:
		case f.Path == "" || path.Clean("/"+f.Path) != "/"+f.Path || len(f.Blob) != 40:
			return fmt.Errorf("%w: %q is at %q with %q", ErrAnswer, f.Page, f.Path, f.Blob)
		case r.Page == "" || f.Text == nil && !r.To.none() && f.Blob == r.To.Blob:
		case f.Text == nil || gitstore.BlobID(f.Text) != f.Blob:
			return fmt.Errorf("%w: the text of %q is not the one it names", ErrAnswer, f.Page)
		}
	}
	return nil
}

// serverPath is where the server has the file of k, as far as is known here, "" for
// nowhere.
func serverPath(ctx context.Context, q asker, k key) (string, error) {
	if t, ok, err := oneTheirs(ctx, q, k); err != nil {
		return "", err
	} else if ok && t.gone {
		return "", nil
	} else if ok {
		return t.side.Path, nil
	}
	r, _, err := oneRow(ctx, q, `key = ?`, k)
	return r.side.Path, err
}

// settleRow has the database say that what was sent of f is the server's, and has
// what the server has now wait. at is where that is, "" for nowhere. said is nil of
// an old answer. moved is where a version of the page waited that was at another
// place: that may be a second file by now, which the answer does not say. Hold mu.
func (s *Store) settleRow(ctx context.Context, tx *sql.Tx, f *settling, change, commit string, said *AnsweredFile) (at, moved string, err error) {
	had, known, err := oneRow(ctx, tx, `key = ?`, f.key)
	if err != nil {
		return "", "", err
	}
	waited, waits, err := oneTheirs(ctx, tx, f.key)
	if err != nil {
		return "", "", err
	}
	isAPage := f.key.page() != ""
	f.is = f.was.To
	if f.is.Mode == "" && !f.is.none() {
		f.is.Mode = modeFile
	}
	has := false                                                             // the database has the text
	if f.text = f.was.to; f.text == nil && !f.is.none() && !f.was.InFolder { // it only moved
		if f.text, has, err = getText(ctx, tx, f.is.Blob); err == nil && !has {
			f.text, _, err = s.byID(ctx, tx, f.is.Blob)
		}
		if err != nil {
			return "", "", err
		}
	}
	var now side // what the server has, the zero side for nothing
	switch {
	case said == nil && waits:
		if !waited.gone {
			now = waited.side
		}
	case said == nil:
		now = had.side
	case !isAPage:
		// The answer has no text of what is no page, which may have another name now.
		// Then every file is asked for next (aheadOfTip), and until then it is as it
		// is here.
		if now = f.is; !said.Deleted && said.Path == now.Path && said.Blob == now.Blob {
			now.Commit = commit
		}
	case !said.Deleted:
		now = side{Commit: commit, Path: said.Path, Blob: said.Blob, Mode: cmp.Or(f.is.Mode, had.side.Mode, modeFile), Size: f.is.Size}
		if said.Text != nil {
			now.Size = int64(len(said.Text))
			if err := putText(ctx, tx, now.Blob, said.Text); err != nil {
				return "", "", err
			}
		}
		if waits && !waited.gone && waited.side.Path != now.Path {
			moved = waited.side.Path
		}
	}
	switch {
	case f.is.none():
	case now.same(f.is) && now.Commit != "":
		f.is.Commit, f.is.Change = now.Commit, now.Change
	case isAPage && f.text != nil:
		f.is.Commit, f.is.Change = commit, change
	default:
		f.is.Commit = "" // nothing says that the server had it like that
	}
	if known && had.here && isAPage && had.side.Blob != f.is.Blob {
		// Somebody may have it open, as when a set replaces it (noteBatch).
		if err := putWas(ctx, tx, had, s.opt.Now()); err != nil {
			return "", "", err
		}
	}
	if f.is.none() {
		_, err = tx.ExecContext(ctx, `DELETE FROM file WHERE key = ?`, f.key)
	} else {
		if f.text != nil && !has {
			if err := putText(ctx, tx, f.is.Blob, f.text); err != nil {
				return "", "", err
			}
		}
		here := isAPage || inFolder(f.is.Path, f.is.Mode)
		if !here {
			_, lerr := os.Lstat(s.abs(f.is.Path))
			here = lerr == nil
		}
		err = putRow(ctx, tx, row{key: f.key, side: f.is, here: here})
	}
	if err != nil {
		return "", "", err
	}
	switch {
	case now.none() && !f.is.none():
		err = putTheirs(ctx, tx, f.key, theirs{side: side{Path: f.is.Path, Commit: commit}, gone: true})
	case !now.same(f.is):
		err = putTheirs(ctx, tx, f.key, theirs{side: now})
	default:
		err = dropTheirs(ctx, tx, f.key)
	}
	return now.Path, moved, err
}

// noSeconds has a path hold one file: where the server has a page of the change,
// at, there is no second file with an id any more, and no deletion of one, which
// would be of the page. over are the records of such deletions. A second file
// with an edit stays what it is. Hold mu.
func (s *Store) noSeconds(ctx context.Context, tx *sql.Tx, at map[string]bool) (over []key, err error) {
	for _, p := range slices.Sorted(maps.Keys(at)) {
		k := fileKey(p)
		switch r := s.recs[k]; {
		case s.held[k.fileName()] != nil || r != nil && !r.To.none():
		case r != nil:
			over = append(over, k)
			if _, err := tx.ExecContext(ctx, `DELETE FROM file WHERE key = ?`, k); err != nil {
				return nil, err
			}
			if err := dropTheirs(ctx, tx, k); err != nil {
				return nil, err
			}
		default:
			if had, ok, err := oneRow(ctx, tx, `key = ?`, k); err != nil {
				return nil, err
			} else if !ok || had.side.Path != p {
				continue
			}
			if err := putTheirs(ctx, tx, k, theirs{side: side{Path: p}, gone: true}); err != nil {
				return nil, err
			}
		}
	}
	return over, nil
}

// aheadFile is what an answer has brought further than the tip. What is no page
// has the side the server had at the tip, and cannot be asked for by an id: if the
// set does not name it, it is that again (backAtTip).
type aheadFile struct {
	key     key
	was     side
	unknown bool // the answer does not say enough: every file is compared
}

// aheadOfTip is that of a file of a change, before the answer is noted.
func aheadOfTip(ctx context.Context, q asker, f *settling, said *AnsweredFile) (a aheadFile, err error) {
	if a.key = f.key; a.key.page() != "" {
		return a, nil
	}
	if to := f.was.To; said.Deleted != to.none() || !said.Deleted && (said.Path != to.Path || said.Blob != to.Blob) {
		a.unknown = true
		return a, nil
	}
	t, waits, err := oneTheirs(ctx, q, a.key)
	if err != nil || waits {
		if !t.gone {
			a.was = t.side
		}
		return a, err
	}
	had, _, err := oneRow(ctx, q, `key = ?`, a.key)
	a.was = had.side
	return a, err
}

// maxAnswers is how many answers are asked after: a server that has lost one has
// lost those after it too.
const maxAnswers = 100

func noteAnswer(ctx context.Context, tx *sql.Tx, commit string) error {
	v, err := getState(ctx, tx, stateAnswers)
	if err != nil {
		return err
	}
	all := strings.Fields(v)
	if slices.Contains(all, commit) {
		return nil
	}
	all = append(all, commit)
	return setState(ctx, tx, stateAnswers, strings.Join(all[max(0, len(all)-maxAnswers):], " "))
}

// noteAhead has these be compared with the next set, whatever it is about. A
// question has room for so many pages: with more, or where the answer did not say
// enough, every file is compared.
func noteAhead(ctx context.Context, tx *sql.Tx, files []aheadFile) error {
	if v, err := getState(ctx, tx, stateUnsure); err != nil || v != "" {
		return err // it is so already
	}
	if !slices.ContainsFunc(files, func(a aheadFile) bool { return a.unknown }) {
		for _, a := range files {
			// The first word on a file is of the tip.
			if _, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO ahead (key, mode, size, blob) VALUES (?, ?, ?, ?)`, a.key, a.was.Mode, a.was.Size, a.was.Blob); err != nil {
				return err
			}
		}
		n := 0
		if err := tx.QueryRowContext(ctx, `SELECT COUNT(*) FROM ahead WHERE key >= 'p:'`).Scan(&n); err != nil {
			return err
		}
		if n <= maxAlso {
			return nil
		}
	}
	if _, err := tx.ExecContext(ctx, `DELETE FROM ahead`); err != nil {
		return err
	}
	return setState(ctx, tx, stateUnsure, "1")
}

// backAtTip puts into a set the files that are no pages, that an answer has
// brought further than the tip, and that the set does not name: they are again
// what they were there. It is for before the set has begun.
func backAtTip(ctx context.Context, q asker, set comingSet) error {
	_, err := q.ExecContext(ctx, `INSERT OR IGNORE INTO coming (name, page, mode, size, blob, deleted, part)
		SELECT substr(key, 3), '', mode, size, blob, blob = '', ? FROM ahead WHERE key < 'p:'`, set.Parts)
	return err
}

// aheadOf are the pages an answer has brought further than the copy's commit.
func aheadOf(ctx context.Context, q asker) (ids []string, err error) {
	rs, err := q.QueryContext(ctx, `SELECT substr(key, 3) FROM ahead WHERE key >= 'p:' ORDER BY key`)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	for rs.Next() {
		var id string
		if err := rs.Scan(&id); err != nil {
			return nil, scanned(err)
		}
		ids = append(ids, id)
	}
	return ids, rs.Err()
}

// rebaseRecords has the records of these files begin from what was sent. Those
// that say nothing more go, and so do those of over. Hold mu.
func (s *Store) rebaseRecords(files []*settling, over []key) error {
	next := map[key]*record{}
	drop := slices.Clone(over)
	for _, f := range files {
		if s.recs[f.key] == nil || slices.Contains(over, f.key) {
			continue // it cannot be read, or goes
		}
		r, err := s.readRecord(f.key)
		if err != nil {
			return err
		}
		r.From, r.from = f.is, f.text
		r.InFolder = r.InFolder && !r.finished()
		if r.finished() && !s.isNoting(f.key) {
			drop = append(drop, f.key)
		} else {
			next[f.key] = r
		}
	}
	keys := slices.Sorted(maps.Keys(next))
	if err := s.writeAll(keys, next); err != nil {
		return err
	}
	if err := s.step("answered records written"); err != nil {
		return err
	}
	// What a save that is being made would be taken back to.
	for _, f := range files {
		for n := range s.notings {
			if err := n.rebase(f); err != nil {
				return err
			}
		}
	}
	for _, k := range drop {
		if err := os.Remove(s.recordPath(k)); err != nil && !gone(err) {
			return err
		}
		s.forget(k)
		if err := s.step("answered record gone"); err != nil {
			return err
		}
	}
	for _, k := range keys {
		if err := osfile.Rename(s.recordPath(k)+newExt, s.recordPath(k)); err != nil {
			return err
		}
		s.remember(next[k])
		if err := s.step("answered record placed"); err != nil {
			return err
		}
	}
	// Before the change goes: with an old record it would go again on the old base.
	if err := osfile.SyncDir(s.opt.Unsent); err != nil {
		return err
	}
	return s.step("answer in records")
}
