package filestore

import (
	"context"
	"database/sql"
	"errors"
	"io/fs"
	"path/filepath"
	"strings"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/osfile"
)

// openOrRebuild opens copy.db. One that is damaged, or of another layout, is
// kept under another name and built anew from the folder, on the device and
// without a network. Nothing that is not sent is in it. Hold mu.
func (s *Store) openOrRebuild(ctx context.Context) (*sql.DB, error) {
	db, made, err := openDB(ctx, s.dbPath())
	if err != nil && !unusable(err) {
		return nil, err // a full disk, or a file that cannot be read yet: not damage
	}
	if err != nil {
		s.opt.Log("the database of the copy cannot be used and is built anew from the folder", "error", err)
		if err := setAside(s.dbPath()); err != nil {
			return nil, err
		}
		if db, made, err = openDB(ctx, s.dbPath()); err != nil {
			return nil, err
		}
	}
	filled, err := getState(ctx, db, stateFilled)
	if err == nil && (made || filled == "") {
		err = s.fillFromFolder(ctx, db)
	}
	if err != nil {
		db.Close()
		return nil, err
	}
	return db, nil
}

// stateFilled says that what the folder had when the database was made is in it:
// a stop before that has it filled again.
const stateFilled = "filled"

// unusable says whether an error is about what is in the database, and will be
// the same the next time.
func unusable(err error) bool {
	if errors.Is(err, errLayout) {
		return true
	}
	var se *sqlite.Error
	if !errors.As(err, &se) {
		return false
	}
	code := se.Code() & 0xff
	return code == sqlite3.SQLITE_CORRUPT || code == sqlite3.SQLITE_NOTADB
}

// fillFromFolder takes every file that has no record for what the server has,
// with its commit not confirmed. Of one that has a record the server's side is
// in the record. A new space has nothing in its folder.
func (s *Store) fillFromFolder(ctx context.Context, db *sql.DB) error {
	return inTx(ctx, db, func(tx *sql.Tx) error {
		n := 0
		seen := map[key]bool{}
		for k, r := range s.recs {
			seen[k] = true
			if r.From.none() {
				continue
			}
			from := r.From
			from.Commit = ""
			if err := putRow(ctx, tx, row{key: k, side: from, here: true}); err != nil {
				return err
			}
			n++
			full, err := s.readRecord(k)
			if err != nil {
				return err
			}
			switch {
			case full.FromText:
				err = putText(ctx, tx, from.Blob, full.from)
			case r.From.Blob == r.To.Blob:
				var data []byte
				if data, err = osfile.ReadFile(s.abs(r.To.Path)); err == nil && gitstore.BlobID(data) == from.Blob {
					err = putText(ctx, tx, from.Blob, data)
				} else if gone(err) {
					err = nil
				}
			}
			if err != nil {
				return err
			}
		}
		err := filepath.WalkDir(s.opt.Root, func(file string, e fs.DirEntry, err error) error {
			if gone(err) {
				return nil
			} else if err != nil {
				return err
			}
			rel, err := filepath.Rel(s.opt.Root, file)
			if err != nil {
				return err
			}
			p := filepath.ToSlash(rel)
			if e.IsDir() {
				if p == "assets" {
					return filepath.SkipDir
				}
				return nil
			}
			if _, ok := s.at[p]; ok || !e.Type().IsRegular() || strings.Contains(e.Name(), tempMark) {
				return nil
			}
			data, err := osfile.ReadFile(file)
			if gone(err) {
				return nil
			} else if err != nil {
				return err
			}
			k := keyOf(p, data)
			if s.held[k.fileName()] != nil {
				return nil // it is not the server's
			}
			if seen[k] {
				k = fileKey(p)
			}
			if seen[k] {
				return nil // its record says that it is gone, or elsewhere
			}
			seen[k] = true
			id := gitstore.BlobID(data)
			if err := putText(ctx, tx, id, data); err != nil {
				return err
			}
			n++
			return putRow(ctx, tx, row{key: k, side: side{Path: p, Blob: id, Mode: modeFile, Size: int64(len(data))}, here: true})
		})
		if err != nil {
			return err
		}
		if n > 0 || s.opt.Tip != "" {
			err = errors.Join(setState(ctx, tx, stateUnsure, "1"), setState(ctx, tx, stateTip, s.opt.Tip))
		}
		return errors.Join(err, setState(ctx, tx, stateFilled, "1"))
	})
}
