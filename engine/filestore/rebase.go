package filestore

import (
	"context"
	"database/sql"
	"fmt"
	"os"
	"path"
	"slices"
	"strings"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

// A change says of each file what it began from, and the server may not have that:
// it went back to an older state, or this device was never sure of it. Then what is
// unsent begins again from what the server has now:
//
//	the server has now                     what is unsent becomes
//
//	what is here                           nothing: it has arrived
//	the content the change began from      the same change, from the commit of now
//	no such page                           a new page, under its own id
//	another content, and it is
//	    edited here                        a new page that names the first one
//	                                       (merge.ConflictCopy); that follows the server
//	    only moved here                    the move
//	    deleted here                       nothing: the page comes back
//
// The id of such a new page is made of the first one and the text, so a text makes
// one page however often it comes to this. When there is a page with that id, the
// text has arrived.

// Name says which unsent file is meant: a page by its id, another file by its path.
type Name struct{ Page, Path string }

func (n Name) key() key {
	if n.Page != "" {
		return pageKey(n.Page)
	}
	return fileKey(n.Path)
}

// rebased is what becomes of a record.
type rebased struct {
	key  key
	next *record // nil: the record goes
	made *record // a new page or file that has the text
	row  *row    // of the table file, nil for none
	// theirs waits for the next Place, nil for nothing.
	theirs *side
	// text is put into the database: that of what is in the folder.
	text []byte
}

// Rebase has what is unsent of these files (nil for all) begin from what the server
// has at Coming.Tip. The copy has to be complete there: nothing Also, not Unsure and
// no set, or it is ErrUnsure.
//
// change is "", or a change on its way that the server made and that cannot be
// settled, as what it held is not known here. It ends with this. The server may have
// had what these files are here, and others may have undone it since: so an edit does
// not go again by itself, and is a new page.
//
// Stopped anywhere, it is done again with the same result: the new pages come first,
// then what the database says, then the records, and the change last. The files
// follow with the next PutRight and Place.
func (s *Store) Rebase(ctx context.Context, files []Name, change string) error {
	if err := s.mayWrite(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return errClosed
	}
	if s.db == nil || s.Unsound() {
		return errUnsound
	}
	err := s.rebase(ctx, files, change)
	if unusable(err) {
		s.unsound.Store(true)
	}
	return err
}

func (s *Store) rebase(ctx context.Context, files []Name, change string) error {
	tip, err := s.complete(ctx)
	if err != nil {
		return err
	}
	var keys []key
	for _, n := range files {
		keys = append(keys, n.key())
	}
	if files == nil {
		for k := range s.recs {
			keys = append(keys, k)
		}
	}
	slices.Sort(keys)
	keys = slices.Compact(keys)
	free, err := s.freePaths(ctx)
	if err != nil {
		return err
	}
	var all []*rebased
	for _, k := range keys {
		if s.recs[k] == nil {
			continue
		}
		for id, named := range s.sent {
			if named[k] && id != change {
				return ErrOnItsWay
			}
		}
		b, err := s.rebaseOne(ctx, k, tip, change != "" && files != nil, free)
		if err != nil {
			return err
		}
		all = append(all, b)
	}
	if len(all) > 0 {
		s.dropPlans()
		if err := s.writeRebased(ctx, all); err != nil {
			return err
		}
	}
	if change == "" {
		return nil
	}
	return s.endWay(change)
}

// complete is the tip when all that is known of the server is of it.
func (s *Store) complete(ctx context.Context) (tip string, err error) {
	set, err := getComing(ctx, s.db)
	if err != nil {
		return "", err
	}
	unsure, err := getState(ctx, s.db, stateUnsure)
	if err != nil {
		return "", err
	}
	if tip, err = getState(ctx, s.db, stateTip); err != nil {
		return "", err
	}
	ahead := 0
	if err := s.db.QueryRowContext(ctx, `SELECT COUNT(*) FROM ahead`).Scan(&ahead); err != nil {
		return "", scanned(err)
	}
	if set.Commit != "" || unsure != "" || tip == "" || ahead > 0 {
		return "", ErrUnsure
	}
	return tip, nil
}

// serverSide is what the server has of k, the zero side for nothing.
func serverSide(ctx context.Context, q asker, k key) (side, error) {
	if t, ok, err := oneTheirs(ctx, q, k); err != nil || ok {
		if t.gone {
			return side{}, err
		}
		return t.side, err
	}
	r, _, err := oneRow(ctx, q, `key = ?`, k)
	return r.side, err
}

// rebaseOne works out what becomes of the record of k. Hold mu.
func (s *Store) rebaseOne(ctx context.Context, k key, tip string, taken bool, free func(string) string) (*rebased, error) {
	r, err := s.readRecord(k)
	if err != nil {
		return nil, err
	}
	is, err := serverSide(ctx, s.db, k)
	if err != nil {
		return nil, err
	}
	if !is.none() {
		is.Commit, is.Change = tip, ""
	}
	b := &rebased{key: k}
	content := func() error { // of what is here
		if r.to == nil && !r.To.none() && !(r.InFolder && is.none()) {
			var err error
			r.to, _, err = s.byID(ctx, s.db, r.To.Blob)
			return err
		}
		return nil
	}
	server := func(sd side) *row {
		here := inFolder(sd.Path, sd.Mode)
		if !here && !r.To.none() {
			_, err := os.Lstat(s.abs(r.To.Path))
			here = err == nil
		}
		return &row{key: k, side: sd, here: here}
	}
	edited := r.To.Blob != r.From.Blob
	switch {
	case is.none() && r.To.none():
	case is.none():
		if err := content(); err != nil {
			return nil, err
		}
		r.From, r.from = side{}, nil
		b.next = r
	case is.same(r.To):
		b.row = server(is)
	case is.Blob == r.From.Blob && !taken && (r.To.none() || r.To.Path != r.From.Path || is.Path == r.From.Path):
		// Where only the server has it elsewhere, the edit would move it back.
		r.From = is
		b.next, b.row = r, server(is)
	case r.To.none():
		b.theirs = &is
	case !edited && !taken && inFolder(is.Path, is.Mode):
		// The file is written with the next PutRight.
		r.From, r.from = is, nil
		r.To = side{Path: r.To.Path, Blob: is.Blob, Mode: is.Mode, Size: is.Size}
		r.to = nil
		b.next, b.row = r, server(is)
	default:
		if err := content(); err != nil {
			return nil, err
		}
		if edited && r.to != nil {
			if b.made, err = s.asNew(ctx, r, free); err != nil {
				return nil, err
			}
		}
		// The folder has what is here until the server's takes its place.
		b.row, b.theirs, b.text = server(r.To), &is, r.to
		b.row.side.Commit = ""
	}
	if b.next != nil {
		b.next.Version++
	}
	return b, nil
}

// asNew is the text of a record as a file of its own, nil when it is one already,
// here or at the server. Hold mu.
func (s *Store) asNew(ctx context.Context, r *record, free func(string) string) (*record, error) {
	n := &record{Space: r.Space, Owner: r.Owner, Version: 1, To: side{Mode: modeFile}, to: r.to}
	at := r.To.Path
	if r.Page != "" {
		cp := merge.ConflictCopy(merge.Page{ID: r.Page, Path: at, Data: r.to})
		k := pageKey(cp.ID)
		if s.recs[k] != nil || s.held[k.fileName()] != nil {
			return nil, nil
		}
		if is, err := serverSide(ctx, s.db, k); err != nil || !is.none() {
			return nil, err
		}
		n.Page, n.to, at = cp.ID, cp.Data, cp.Path
	}
	n.To.Path, n.To.Blob, n.To.Size = free(at), gitstore.BlobID(n.to), int64(len(n.to))
	if n.Page == "" {
		n.File = n.To.Path
	}
	return n, nil
}

// freePaths gives the paths of new files: one that nothing has, here or at the
// server, on any system. Hold mu.
func (s *Store) freePaths(ctx context.Context) (func(p string) string, error) {
	all, err := s.view(ctx, "")
	if err != nil {
		return nil, err
	}
	taken := newNames(page.NameKey)
	for _, r := range all {
		taken.add(r.side.Path)
	}
	waiting, err := allTheirs(ctx, s.db)
	if err != nil {
		return nil, err
	}
	for _, t := range waiting {
		if !t.gone {
			taken.add(t.side.Path)
		}
	}
	return func(p string) string {
		ext := path.Ext(p)
		stem := strings.TrimSuffix(path.Base(p), ext)
		for n := 1; ; n++ {
			q := path.Join(path.Dir(p), page.NumberedName(stem, ext, n))
			if x := taken.at[page.NameKey(q)]; x != nil && (x.file != "" || len(x.dirs) > 0) {
				continue
			}
			if _, err := os.Lstat(s.abs(q)); err == nil {
				continue
			}
			taken.add(q)
			return q
		}
	}, nil
}

// writeRebased carries it out. Hold mu.
func (s *Store) writeRebased(ctx context.Context, all []*rebased) error {
	next := map[key]*record{}
	var made, kept, over []key
	for _, b := range all {
		if b.made != nil {
			k := b.made.key()
			if next[k] != nil {
				continue
			}
			next[k], made = b.made, append(made, k)
		}
		if b.next != nil {
			next[b.key], kept = b.next, append(kept, b.key)
		} else {
			over = append(over, b.key)
		}
	}
	if err := s.writeAll(append(slices.Clone(made), kept...), next); err != nil {
		return err
	}
	put := func(ks []key) error {
		for _, k := range ks {
			if err := osfile.Rename(s.recordPath(k)+newExt, s.recordPath(k)); err != nil {
				return err
			}
			s.remember(next[k])
		}
		return nil
	}
	if err := s.step("rebased records written"); err != nil {
		return err
	}
	// The folder is behind the records from here on, until PutRight.
	s.halfway.Store(true)
	if err := put(made); err != nil {
		return err
	}
	if err := osfile.SyncDir(s.opt.Unsent); err != nil {
		return err
	}
	if err := s.step("rebased texts placed"); err != nil {
		return err
	}
	if err := inTx(ctx, s.db, func(tx *sql.Tx) error {
		for _, b := range all {
			if err := s.noteRebased(ctx, tx, b); err != nil {
				return fmt.Errorf("%s: %w", b.key, err)
			}
		}
		return nil
	}); err != nil {
		return err
	}
	if err := s.step("rebased noted"); err != nil {
		return err
	}
	if err := put(kept); err != nil {
		return err
	}
	for _, k := range over {
		if err := os.Remove(s.recordPath(k)); err != nil && !gone(err) {
			return err
		}
		s.forget(k)
	}
	if err := osfile.SyncDir(s.opt.Unsent); err != nil {
		return err
	}
	return s.step("rebased records placed")
}

func (s *Store) noteRebased(ctx context.Context, tx *sql.Tx, b *rebased) error {
	if b.text != nil {
		if err := putText(ctx, tx, b.row.side.Blob, b.text); err != nil {
			return err
		}
	}
	var err error
	if b.row != nil {
		err = putRow(ctx, tx, *b.row)
	} else {
		_, err = tx.ExecContext(ctx, `DELETE FROM file WHERE key = ?`, b.key)
	}
	if err != nil {
		return err
	}
	if b.theirs != nil {
		return putTheirs(ctx, tx, b.key, theirs{side: *b.theirs})
	}
	return dropTheirs(ctx, tx, b.key)
}
