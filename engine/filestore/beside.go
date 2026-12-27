package filestore

import (
	"context"
	"database/sql"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/osfile"
)

// An attachment that is added here is a file of the folder until the server has
// it. Then it is as every other attachment, which the store only lists: who has the
// store may take the file elsewhere, and let go of the one in the folder.

// Beside are the attachments in the folder that the server has, by their paths,
// with their contents' ids. One that was added again since it had gone from the
// folder is among them, though its row does not say that it is here.
func (s *Store) Beside(ctx context.Context) (out []gitstore.TreeEntry, err error) {
	var there []string
	err = filepath.WalkDir(s.abs("assets"), func(file string, e fs.DirEntry, err error) error {
		if gone(err) {
			return nil
		} else if err != nil {
			return err
		}
		if e.Type().IsRegular() && !strings.Contains(e.Name(), tempMark) {
			rel, err := filepath.Rel(s.opt.Root, file)
			there = append(there, filepath.ToSlash(rel))
			return err
		}
		return nil
	})
	if err != nil || len(there) == 0 {
		return nil, err
	}
	err = s.use(ctx, func() error {
		for _, p := range there {
			k := fileKey(p)
			if s.recs[k] != nil || s.onItsWay(k) {
				continue
			}
			r, ok, err := oneRow(ctx, s.db, `key = ?`, k)
			if err != nil {
				return err
			}
			if !ok || r.side.Path != p {
				continue
			}
			if !r.here {
				// Its name has a part of the sum of its content, but nothing compared them.
				if id, err := gitstore.BlobIDOf(s.abs(p)); err != nil || id != r.side.Blob {
					continue
				}
			}
			out = append(out, gitstore.TreeEntry{Mode: r.side.Mode, Type: "blob", ID: r.side.Blob, Path: p})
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
	if err != nil || !ok || r.side.Path != p || inFolder(p, r.side.Mode) || s.recs[k] != nil || s.onItsWay(k) {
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

// SetAside takes an attachment that was added here, and that the server does not take,
// out of the space: its file goes into Options.Kept, and it is unsent no more. A path
// that is nothing of the kind is left alone. After a stop in between the record is
// there still, and it can be called again. Call it under the space's lock.
func (s *Store) SetAside(ctx context.Context, p string) error {
	if err := s.mayWrite(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return errClosed
	}
	k := fileKey(p)
	r := s.recs[k]
	if r == nil || !r.From.none() || r.To.Path != p || !strings.HasPrefix(p, "assets/") || s.onItsWay(k) || s.isNoting(k) {
		return nil
	}
	s.dropPlans()
	if r.InFolder {
		if err := s.keepAside(s.abs(p), p); err != nil && !gone(err) {
			return err
		}
	} else {
		full, err := s.readRecord(k)
		if err != nil {
			return err
		}
		if err := s.keepText(p, full.to); err != nil {
			return err
		}
		if err := os.Remove(s.abs(p)); err != nil && !gone(err) {
			return err
		}
	}
	s.dropEmpty(p)
	if err := s.step("attachment set aside"); err != nil {
		return err
	}
	if err := osfile.SyncDir(s.opt.Root); err != nil {
		return err
	}
	if err := os.Remove(s.recordPath(k)); err != nil && !gone(err) {
		return err
	}
	s.forget(k)
	return osfile.SyncDir(s.opt.Unsent)
}
