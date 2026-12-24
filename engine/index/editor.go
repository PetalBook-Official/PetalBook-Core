package index

import (
	"context"
	"database/sql"
	"errors"
	"time"
)

// Editor is who last changed a page in Git and when: the name the commit's
// author has there, never the address.
type Editor struct {
	Name string
	At   time.Time
}

// SetEditors records the last editor of pages, by path. A path that is no page
// of the index is left out. The value stays with the page row through a
// rewrite and a rename (the row is updated, not replaced, see upsert), and
// through a rebuild, which only forgets how far they were read (EditorsMark):
// the caller reads them all from Git again (space.fillEditors).
func (x *Index) SetEditors(by map[string]Editor) error {
	if len(by) == 0 {
		return nil
	}
	x.wmu.Lock()
	defer x.unlockWrite()
	ctx := context.Background()
	tx, err := x.wdb.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	st, err := tx.PrepareContext(ctx, `UPDATE pages SET editor = ?, edited_at = ? WHERE path = ?`)
	if err != nil {
		return err
	}
	defer st.Close()
	for p, e := range by {
		if _, err := st.ExecContext(ctx, e.Name, e.At.Unix(), p); err != nil {
			return err
		}
	}
	return x.commit(tx)
}

// EditorOf is the last editor of the page at a path: one row read, no Git. It
// reports false when none is known (a page not committed yet, or one whose
// history has not been read).
func (x *Index) EditorOf(rel string) (Editor, bool, error) {
	var e Editor
	var at int64
	err := x.one(func(db querier) error {
		return db.QueryRow(`SELECT editor, edited_at FROM pages WHERE path = ?`, rel).Scan(&e.Name, &at)
	})
	if errors.Is(err, sql.ErrNoRows) {
		return Editor{}, false, nil
	}
	if err != nil {
		return Editor{}, false, err
	}
	if at == 0 {
		return Editor{}, false, nil
	}
	e.At = time.Unix(at, 0).UTC()
	return e, true, nil
}

// PagePaths are the paths of all the pages, for the read of their editors from
// Git to know when it has seen them all.
func (x *Index) PagePaths() (map[string]bool, error) {
	out := map[string]bool{}
	err := x.one(func(db querier) error {
		rows, err := db.Query(`SELECT path FROM pages`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p string
			if err := rows.Scan(&p); err != nil {
				return err
			}
			out[p] = true
		}
		return rows.Err()
	})
	return out, err
}

// EditorsMark is how far the editors were read from Git: the commit that was
// the tip then, and what the caller noted of the history then ("" for both
// when they never were, or after a rebuild).
func (x *Index) EditorsMark() (commit, log string, err error) {
	err = x.one(func(db querier) error {
		rows, err := db.Query(`SELECT key, value FROM meta WHERE key IN ('editors_commit', 'editors_log')`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var k, v string
			if err := rows.Scan(&k, &v); err != nil {
				return err
			}
			if k == "editors_commit" {
				commit = v
			} else {
				log = v
			}
		}
		return rows.Err()
	})
	return
}

// SetEditorsMark records how far the editors were read (see EditorsMark).
func (x *Index) SetEditorsMark(commit, log string) error {
	x.wmu.Lock()
	defer x.unlockWrite()
	ctx := context.Background()
	tx, err := x.wdb.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	for k, v := range map[string]string{"editors_commit": commit, "editors_log": log} {
		if _, err := tx.ExecContext(ctx, `INSERT INTO meta(key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`, k, v); err != nil {
			return err
		}
	}
	return x.commit(tx)
}
