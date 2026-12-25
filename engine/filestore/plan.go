package filestore

import (
	"context"
	"database/sql"
	"errors"
	"maps"
	"slices"
	"strings"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
)

// Working out what a set changes needs every line of the database, and a save
// must not wait for that. So Plan reads them a part at a time, each in a short
// hold of the lock, and thinks without it; Place then begins with the plan.
//
// What can change meanwhile:
//
//   - What is not sent (recs). The plan is of one moment, before the first line is
//     read. A change after that is what one between two batches is: Place looks at
//     the records as they are when it comes to a file, and the names are brought up
//     to date by the keys that changed (touch). Where it is not so, all is planned
//     again (fits).
//   - The database: by what is received, or when it is put right. The number
//     Store.tables is another one then, and all is planned again.
//
// Nothing in the folder is changed here: that is only done under the space's lock.

const (
	// Lines of the database that are read in one hold of the lock. A save takes
	// that lock several times, and may wait for a part each time; and for each line
	// a slow disk is asked where the text is.
	planLines = 100
	planTries = 3 // times that Place finds no plan it can use, before it plans in one hold
)

// errAgain: what was read of the database is not what is there now.
var errAgain = errors.New("the database was changed meanwhile")

// looker calls f under the lock, with the database as it was at the beginning.
type looker func(f func() error) error

// unsent is what is known of the changes that are not sent, at one moment.
type unsent struct {
	recs   map[key]*record
	at     map[string]key
	held   map[string]error
	sent   map[string]map[key]bool
	wayBad bool
}

// unsent is what there is now: good for as long as the lock is held. Hold mu.
func (s *Store) unsent() unsent { return unsent{s.recs, s.at, s.held, s.sent, s.wayBad} }

// kept is a copy. The records are never changed, only put in place of others.
func (u unsent) kept() unsent {
	return unsent{maps.Clone(u.recs), maps.Clone(u.at), maps.Clone(u.held), maps.Clone(u.sent), u.wayBad}
}

// Plan is gitstore.Taker's.
func (s *Store) Plan(ctx context.Context) {
	if s.mayWrite(ctx) != nil {
		return // Place says so
	}
	s.plans.Lock()
	defer s.plans.Unlock()
	s.mu.Lock()
	if s.closed || s.db == nil || s.Unsound() || s.placing != nil || s.planned != nil && s.planned.ready && s.planned.err == nil && s.planned.tables == s.tables {
		s.mu.Unlock()
		return
	}
	pl := &placing{tables: s.tables, before: map[key]*record{}}
	s.planned = pl // changes are noted in it from now on
	is := s.unsent().kept()
	s.folds() // finds out
	s.mu.Unlock()

	err := s.planSet(ctx, pl, is, func(f func() error) error {
		err := func() error {
			s.mu.Lock()
			defer s.mu.Unlock()
			if s.closed || s.db == nil || s.unsound.Load() || s.planned != pl || s.tables != pl.tables {
				return errAgain
			}
			defer s.hold()()
			return f()
		}()
		if err != nil {
			return err
		}
		if s.opt.planned != nil {
			s.opt.planned()
		}
		return ctx.Err()
	})

	s.mu.Lock()
	defer s.mu.Unlock()
	switch {
	case s.planned != pl:
	case ctx.Err() != nil || errors.Is(err, errAgain):
		s.planned = nil // Place asks for another one
	default:
		pl.err, pl.ready = err, true
	}
}

// hold has a test told, at the end, how many lines were gone through. Hold mu.
func (s *Store) hold() func() {
	if s.opt.held == nil {
		return func() {}
	}
	s.lines.Store(0)
	return func() { s.opt.held(int(s.lines.Load())) }
}

// planFor gives the plan to begin with, nil when one has to be made first: it was
// outdated, or another caller used it, or is still making it. Hold mu, and the
// space's lock.
func (s *Store) planFor(ctx context.Context) (*placing, error) {
	if pl := s.planned; pl != nil && pl.ready {
		s.planned = nil
		if ok, err := s.fits(ctx, pl); err != nil {
			return nil, err
		} else if ok {
			s.outdated = 0
			return pl, pl.err
		}
	}
	if s.outdated++; s.outdated < planTries {
		return nil, nil
	}
	// In one hold: there was none each time.
	s.outdated, s.planned = 0, nil
	pl := &placing{tables: s.tables, before: map[key]*record{}}
	s.folds() // finds out
	return pl, s.planSet(ctx, pl, s.unsent(), func(f func() error) error { return f() })
}

// fits says whether a plan is still one of what is here. Hold mu.
func (s *Store) fits(ctx context.Context, pl *placing) (bool, error) {
	if pl.tables != s.tables {
		return false, nil
	}
	if len(pl.undo) > 0 && (len(pl.before) > 0 || slices.ContainsFunc(pl.undo, func(r row) bool { return s.onItsWay(r.key) })) {
		return false, nil
	}
	for k, old := range pl.before {
		if old != nil && s.recs[k] == nil {
			// It is free now, and what waited for that is not in the plan.
			s.lines.Add(1)
			waits := false
			if err := s.db.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM theirs WHERE key = ?)`, k).Scan(&waits); err != nil {
				return false, scanned(err)
			} else if waits {
				return false, nil
			}
		}
		if k.page() != "" {
			continue
		}
		// What the server has at a path may be a second file with the id of a page:
		// which of them the set is about depends on what was done with it here.
		s.lines.Add(1)
		if _, ok, err := oneRow(ctx, s.db, `key = ?`, k); ok || err != nil {
			return false, err
		}
	}
	return true, nil
}

// inParts calls read under the lock until it finds fewer lines than it may.
func (s *Store) inParts(look looker, read func(most int) (n int, err error)) error {
	most := planLines
	if s.opt.batch > 0 {
		most = s.opt.batch
	}
	for more := true; more; {
		if err := look(func() error {
			n, err := read(most)
			s.lines.Add(int64(n))
			more = n == most
			return err
		}); err != nil {
			return err
		}
	}
	return nil
}

// planSet puts together what is to be done, in pl. Nothing in the folder is changed,
// and of the database only what says the same as before.
func (s *Store) planSet(ctx context.Context, pl *placing, is unsent, look looker) error {
	var set comingSet
	asked := map[string]bool{} // pages the set was asked for with
	if err := look(func() (err error) {
		if set, err = getComing(ctx, s.db); err != nil {
			return err
		}
		if set.Whole && set.Since != "" {
			ids, err := aheadOf(ctx, s.db)
			if err != nil {
				return err
			}
			for _, id := range ids {
				asked[id] = true
			}
			if !set.Begun {
				if err := backAtTip(ctx, s.db, set); err != nil {
					return err
				}
			}
		}
		loose, err := getState(ctx, s.db, stateLoose)
		pl.loose = loose != ""
		return err
	}); err != nil {
		return err
	}
	lacks := map[string]bool{} // the contents that the database does not have
	waiting := map[key]theirs{}
	after := key("")
	if err := s.inParts(look, func(most int) (n int, err error) {
		n, after, err = someTheirs(ctx, s.db, after, most, waiting, lacks)
		return n, err
	}); err != nil {
		return err
	}
	if !set.Whole && len(waiting) == 0 {
		pl.idle = true
		return nil
	}
	var files []File
	if set.Whole {
		pl.set = set
		name := ""
		if err := s.inParts(look, func(most int) (n int, err error) {
			was := len(files)
			files, name, err = someComing(ctx, s.db, name, most, files, lacks)
			return len(files) - was, err
		}); err != nil {
			return err
		}
	}
	var had []row
	after = ""
	if err := s.inParts(look, func(most int) (int, error) {
		rs, err := rows(ctx, s.db, `WHERE key > ? ORDER BY key LIMIT ?`, after, most)
		if had = append(had, rs...); len(rs) > 0 {
			after = rs[len(rs)-1].key
		}
		return len(rs), err
	}); err != nil {
		return err
	}
	text := func(blob string) (data []byte, ok bool, err error) {
		err = look(func() (err error) {
			s.lines.Add(1)
			data, ok, err = getText(ctx, s.db, blob)
			return err
		})
		return data, ok, err
	}
	if set.Whole {
		left, err := secondsLeft(is, files, had, waiting, text)
		if err != nil {
			return err
		}
		files = append(files, left...)
	}
	seconds := map[key]string{} // of what waited, which page each is a second file of
	for k, t := range waiting {
		if k.page() == "" && !t.gone && isPage(t.side.Path) {
			data, _, err := text(t.side.Blob)
			if err != nil {
				return err
			}
			seconds[k] = page.Parse(data).Meta().ID()
		}
	}
	every := set.Whole && set.Since == "" && !set.Begun
	items, undo := s.items(is, files, had, waiting, seconds, every, asked)
	for _, i := range items {
		if i.here && !i.gone && i.has && i.old.side.Blob == i.next.Blob && i.old.side.Size >= 0 {
			i.next.Size = i.old.side.Size // also of one whose text only the folder has
		}
	}
	pl.undo, pl.first = undo, len(had) == 0
	if set.Whole && !set.Begun {
		if err := s.needTexts(ctx, items, lacks, look); err != nil {
			return err
		}
	}
	if every {
		if err := s.noteEmpty(ctx, set, files, lastKnown(had, waiting), look); err != nil {
			return err
		}
	}
	pl.todo = together(s.fold, items, had)
	pl.idle = !set.Whole && len(items) == 0
	pl.names = newNames(s.fold)
	for _, r := range had {
		if r.here && is.recs[r.key] == nil {
			pl.names.add(r.side.Path)
		}
	}
	for p := range is.at {
		pl.names.add(p)
	}
	return nil
}

// noteEmpty has every place that a set of all files does not name be in it as
// empty: after a stop part of the set is not here any more to tell, neither of a
// page that is gone nor of one that moved. Before the set has begun such a line
// says nothing new.
func (s *Store) noteEmpty(ctx context.Context, set comingSet, files []File, known map[key]string, look looker) error {
	listed := make(map[string]bool, len(files))
	for _, f := range files {
		listed[f.Path] = true
	}
	var empty []key
	for k, p := range known {
		if !listed[p] {
			empty = append(empty, k)
		}
	}
	if len(empty) == 0 {
		return nil
	}
	slices.Sort(empty)
	if err := s.inParts(look, func(most int) (int, error) {
		part := empty[:min(most, len(empty))]
		empty = empty[len(part):]
		return len(part), inTx(ctx, s.db, func(tx *sql.Tx) error {
			for _, k := range part {
				if _, err := tx.ExecContext(ctx, `INSERT OR IGNORE INTO coming (name, page, mode, size, blob, deleted, part) VALUES (?, ?, '', 0, '', 1, ?)`,
					known[k], k.page(), set.Parts); err != nil {
					return err
				}
			}
			return nil
		})
	}); err != nil {
		return err
	}
	return s.step("empty places noted")
}

// begin has the plan be the one that is carried out. Hold mu, and the space's
// lock.
func (s *Store) begin(ctx context.Context, pl *placing) error {
	if pl.set.Whole && !pl.set.Begun {
		pl.set.Begun = true
		// A page that was made here before is on the disk by itself.
		pl.loose = pl.first && len(s.held) == 0
		if err := inTx(ctx, s.db, func(tx *sql.Tx) error {
			if pl.loose {
				if err := setState(ctx, tx, stateLoose, "1"); err != nil {
					return err
				}
			}
			return setComing(ctx, tx, pl.set)
		}); err != nil {
			return err
		}
		if err := s.step("set begun"); err != nil {
			return err
		}
	}
	undo := pl.undo
	pl.undo = nil
	return s.undelete(ctx, undo)
}

// dropPlans has everything be planned anew. Hold mu.
func (s *Store) dropPlans() {
	s.tables++
	s.placing, s.planned = nil, nil
}

// touch notes that the record of k is about to be another one: old is what it
// was, nil for none.
func (pl *placing) touch(k key, old *record) {
	if _, ok := pl.before[k]; !ok && pl.before != nil {
		pl.before[k] = old
	}
	if pl.again != nil {
		// Also of a file that was flushed: a move flushes only names, and a key can
		// come to be that of another file.
		pl.again[k] = true
	}
}

// bringUp has the names of the plan be those of the files as they are, after changes
// in between. Hold mu.
func (s *Store) bringUp(ctx context.Context, pl *placing) error {
	var left, came []string
	for k, old := range pl.before {
		is := s.recs[k]
		server := "" // where the file is without a record
		if old == nil || is == nil {
			s.lines.Add(1)
			r, ok, err := oneRow(ctx, s.db, `key = ?`, k)
			if err != nil {
				return err
			}
			if ok && r.here {
				server = r.side.Path
			}
		}
		was, now := server, server
		if old != nil {
			was = old.To.Path
		}
		if is != nil {
			now = is.To.Path
		}
		if was == now {
			continue
		}
		if was != "" {
			left = append(left, was)
		}
		if now != "" {
			came = append(came, now)
		}
	}
	for _, p := range left {
		pl.names.remove(p)
	}
	for _, p := range came {
		pl.names.add(p)
	}
	clear(pl.before)
	return nil
}

// someTheirs reads the next lines of that table into out, those after a key, and
// notes the contents that are not here.
func someTheirs(ctx context.Context, q asker, after key, most int, out map[key]theirs, lacks map[string]bool) (n int, last key, err error) {
	rs, err := q.QueryContext(ctx, `SELECT w.key, w.path, w.mode, w.size, w.blob, w.commit_id, w.gone, w.blocked, t.size
		FROM theirs w LEFT JOIN text t ON t.blob = w.blob WHERE w.key > ? ORDER BY w.key LIMIT ?`, after, most)
	if err != nil {
		return 0, after, err
	}
	defer rs.Close()
	for last = after; rs.Next(); n++ {
		var t theirs
		var size sql.NullInt64
		if err := rs.Scan(&last, &t.side.Path, &t.side.Mode, &t.side.Size, &t.side.Blob, &t.side.Commit, &t.gone, &t.blocked, &size); err != nil {
			return n, last, scanned(err)
		}
		if size.Valid {
			t.side.Size = size.Int64
		} else {
			lacks[t.side.Blob] = true
		}
		out[last] = t
	}
	return n, last, rs.Err()
}

// someComing reads the next lines of the set, those after a name, and notes the
// contents that are not here. The size is that of the content when it is: a file
// that was only listed may have come without.
func someComing(ctx context.Context, q asker, after string, most int, out []File, lacks map[string]bool) (_ []File, last string, err error) {
	rs, err := q.QueryContext(ctx, `SELECT c.name, c.page, c.mode, c.size, c.blob, c.deleted, t.size
		FROM coming c LEFT JOIN text t ON t.blob = c.blob WHERE c.name > ? ORDER BY c.name LIMIT ?`, after, most)
	if err != nil {
		return out, after, err
	}
	defer rs.Close()
	for last = after; rs.Next(); {
		var f File
		var size sql.NullInt64
		if err := rs.Scan(&last, &f.Page, &f.Mode, &f.Size, &f.Blob, &f.Deleted, &size); err != nil {
			return out, last, scanned(err)
		}
		if f.Mode == modeFile {
			f.Mode = modeFile // one string for all
		}
		if !strings.HasPrefix(last, nowhere) {
			f.Path = last
		}
		if size.Valid {
			f.Size = size.Int64
		} else if !f.Deleted {
			lacks[f.Blob] = true
		}
		out = append(out, f)
	}
	return out, last, rs.Err()
}

var _ gitstore.Taker = (*Store)(nil)
