package filestore

import (
	"context"
	"database/sql"
	"errors"
	"os"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/osfile"
)

// An attachment that is added here is a file of the folder until the server has
// it. Then it is as every other attachment, which the store only lists: who has the
// store may take the file elsewhere, and let go of the one in the folder.

// Beside are the attachments in the folder that the server has, by their paths,
// with their contents' ids.
func (s *Store) Beside(ctx context.Context) (out []gitstore.TreeEntry, err error) {
	err = s.use(ctx, func() error {
		rs, err := rows(ctx, s.db, `WHERE path > 'assets/' AND path < 'assets0' AND here = 1`)
		if err != nil {
			return err
		}
		for _, r := range rs {
			if s.recs[r.key] == nil && !s.onItsWay(r.key) {
				out = append(out, gitstore.TreeEntry{Mode: r.side.Mode, Type: "blob", ID: r.side.Blob, Path: r.side.Path})
			}
		}
		return nil
	})
	return out, err
}

// LetGo deletes one of Beside from the folder. The file goes first: after a stop
// in between Beside names it still. A path that is none of them is left alone. Call
// it under the space's lock.
func (s *Store) LetGo(ctx context.Context, p string) error {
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
	k := fileKey(p)
	r, ok, err := oneRow(ctx, s.db, `key = ?`, k)
	if err != nil || !ok || !r.here || r.side.Path != p || inFolder(p, r.side.Mode) || s.recs[k] != nil || s.onItsWay(k) {
		return err
	}
	if set, err := getComing(ctx, s.db); err != nil {
		return err
	} else if set.Begun {
		return ErrPlacing
	}
	s.dropPlans()
	if err := os.Remove(s.abs(p)); err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	s.dropEmpty(p)
	if err := s.step("attachment let go"); err != nil {
		return err
	}
	if err := osfile.SyncDir(s.opt.Root); err != nil {
		return err
	}
	r.here = false
	return inTx(ctx, s.db, func(tx *sql.Tx) error { return putRow(ctx, tx, r) })
}
