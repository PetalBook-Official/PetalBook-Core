package filestore

import (
	"context"
	"database/sql"
	"errors"
	"io"
	"io/fs"
	"path/filepath"
	"slices"
	"strings"
	"syscall"

	"modernc.org/sqlite"
	sqlite3 "modernc.org/sqlite/lib"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/convert"
	"petalbook.app/core/internal/osfile"
)

// openOrRebuild opens copy.db. One that is damaged, or of another layout, is set
// aside and built anew. Hold mu.
func (s *Store) openOrRebuild(ctx context.Context) error {
	db, err := s.openCopy(ctx)
	if err == nil {
		s.db = db
		var filled string
		if filled, err = getState(ctx, db, stateFilled); err == nil && filled == "" {
			err = s.fillFromFolder(ctx, db, s.open)
		}
	}
	if unusable(err) {
		s.opt.Log("the database of the copy cannot be used", "error", err)
		return s.rebuild(ctx, nil)
	}
	if err != nil {
		s.closeDB()
	}
	return err // a full disk, or a file that cannot be read yet: not damage
}

// rebuild sets copy.db aside and builds a new one from the folder, on the device
// and without a network. Nothing that is not sent is in it. The files are as the
// records say, but for those of open, the change that is being noted, and those
// of Begin. Hold mu.
func (s *Store) rebuild(ctx context.Context, open []gitstore.Noted) error {
	open = slices.Concat(s.open, open)
	s.opt.Log("the database of the copy is built anew from the folder")
	s.unsound.Store(true) // until it is there
	s.closeDB()
	s.dropPlans()
	if err := setAside(s.dbPath()); err != nil {
		return err
	}
	db, err := s.openCopy(ctx)
	if err != nil {
		return err
	}
	s.db = db
	err = s.fillFromFolder(ctx, db, open)
	if NoRoom(err) {
		if err := dropOld(s.dbPath()); err != nil {
			return err
		}
		err = s.fillFromFolder(ctx, db, open)
	}
	if err != nil {
		return err
	}
	s.unsound.Store(false)
	return nil
}

func (s *Store) closeDB() {
	if s.db != nil {
		s.db.Close()
		s.db = nil
	}
}

// sound calls f, and once more with a database built anew when f finds this one
// damaged. Hold mu.
func (s *Store) sound(ctx context.Context, open []gitstore.Noted, f func() error) error {
	if s.db == nil { // it could not be built the last time
		if err := s.rebuild(ctx, open); err != nil {
			return err
		}
	}
	err := f()
	if !unusable(err) {
		return err
	}
	s.opt.Log("the database of the copy cannot be used", "error", err)
	if err := s.rebuild(ctx, open); err != nil {
		return err
	}
	return f()
}

// stateFilled says that what the folder had when the database was made is in it:
// a stop before that has it filled again.
const stateFilled = "filled"

// unusable says whether an error is about what is in the database, and will be
// the same the next time.
func unusable(err error) bool {
	var ve *versionsError
	if errors.As(err, &ve) {
		return false
	}
	if errors.Is(err, errLayout) || errors.Is(err, errDamaged) {
		return true
	}
	var se *sqlite.Error
	if !errors.As(err, &se) {
		return false
	}
	if se.Code() == sqlite3.SQLITE_IOERR_SHORT_READ {
		return true // the file ends before it should
	}
	code := se.Code() & 0xff
	// An error of the question itself (no such column) is one too: the questions
	// are tried by every test, so it is the tables that are not as they were made.
	return code == sqlite3.SQLITE_CORRUPT || code == sqlite3.SQLITE_NOTADB || code == sqlite3.SQLITE_ERROR
}

// NoRoom says whether an error is that the disk is full.
func NoRoom(err error) bool {
	var se *sqlite.Error
	return errors.Is(err, syscall.ENOSPC) || errors.As(err, &se) && se.Code()&0xff == sqlite3.SQLITE_FULL
}

// Newer says whether an error is that a later version of the app made a database that
// cannot be made again. It is whole, and that version reads it.
func Newer(err error) bool { return errors.Is(err, convert.ErrNewer) }

// fillFromFolder takes every file that has no record for what the server has,
// with its commit not confirmed. Of one that has a record the server's side is
// in the record. A new space has nothing in its folder.
//
// The files of open are those of changes that may have been written, in part, and
// have no record yet: what one had before the change is the server's. When its
// text is not there any more, its id is.
func (s *Store) fillFromFolder(ctx context.Context, db *sql.DB, open []gitstore.Noted) error {
	if err := s.step("filling"); err != nil {
		return err
	}
	if s.own != nil {
		s.own.behind.Store(true)
		s.own.fresh = true
	}
	return inTx(ctx, db, func(tx *sql.Tx) error {
		n := 0
		seen := map[key]bool{}
		put := func(k key, sd side, data []byte) error {
			n++
			if data != nil && s.own == nil { // an owner's are with the versions
				if err := putText(ctx, tx, sd.Blob, data); err != nil {
					return err
				}
			}
			if err := putRow(ctx, tx, row{key: k, side: sd, here: true}); err != nil || s.own == nil {
				return err
			}
			return s.saw(ctx, tx, sd.Path)
		}
		had := map[string]bool{} // the server's paths of what has a record
		for k, r := range s.recs {
			seen[k] = true
			if r.From.none() {
				continue
			}
			had[r.From.Path] = true
			from := r.From
			from.Commit, from.Change = "", ""
			if s.own != nil {
				if err := put(k, from, nil); err != nil {
					return err
				}
				continue
			}
			full, err := s.readRecord(k)
			if err != nil {
				return err
			}
			data := full.from
			if !full.FromText && r.From.Blob == r.To.Blob {
				if data = s.textAt(r.To.Path, from.Blob); data == nil {
					data = s.textAt(from.Path, from.Blob) // not moved yet
				}
				if data == nil {
					// An edit that is being undone: only its change has it.
					if data, err = textOf(open, from.Blob); err != nil {
						return err
					}
				}
			}
			if err := put(k, from, data); err != nil {
				return err
			}
		}
		// free is the key of a file with this content at p, false when a record or
		// another file is known by it.
		free := func(p string, data []byte) (key, bool) {
			k := keyOf(p, data)
			if s.held[k.fileName()] != nil {
				return k, false // it is not the server's
			}
			if seen[k] {
				k = fileKey(p)
			}
			return k, !seen[k] // else its record says that it is gone, or elsewhere
		}
		changing := map[string]bool{}
		for _, f := range open {
			from := f.From
			if from == "" {
				from = f.Path
			}
			first := !changing[from]
			_, known := s.at[from]
			if k, noted := s.at[f.Path]; noted && f.From != "" && k.page() != "" {
				known = true // moved, says its record; a file is another one at another path
			}
			changing[f.Path], changing[from] = true, true
			if !first || known || had[from] || f.Old == "" {
				continue
			}
			was := s.textAt(from, f.Old)
			if was == nil && f.From != "" {
				was = s.textAt(f.Path, f.Old)
			}
			if was == nil && s.own != nil {
				var err error
				if was, _, err = s.content(ctx, tx, f.Old); err != nil {
					return err
				}
			}
			like := was // for its id
			if like == nil && f.Data != nil && f.ID != "" {
				var err error
				if like, err = f.Data(); err != nil && !lost(err) {
					return err
				}
			}
			k, ok := free(from, like)
			if !ok {
				continue
			}
			seen[k] = true
			if err := put(k, side{Path: from, Blob: f.Old, Mode: modeFile, Size: int64(len(was))}, was); err != nil {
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
				if p == "assets" && s.own == nil {
					return filepath.SkipDir
				}
				return nil
			}
			if _, ok := s.at[p]; ok || changing[p] || !e.Type().IsRegular() || strings.Contains(e.Name(), tempMark) {
				return nil
			}
			if !keepsText(p) {
				k, sd, err := s.fileIn(p)
				if gone(err) || seen[k] {
					return nil
				} else if err != nil {
					return err
				}
				seen[k] = true
				return put(k, sd, nil)
			}
			data, err := osfile.ReadFile(file)
			if gone(err) {
				return nil
			} else if err != nil {
				return err
			}
			k, ok := free(p, data)
			if !ok {
				return nil
			}
			seen[k] = true
			return put(k, side{Path: p, Blob: gitstore.BlobID(data), Mode: modeFile, Size: int64(len(data))}, data)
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

// textOf is what one of the files is to hold when blob names that, else nil.
func textOf(files []gitstore.Noted, blob string) ([]byte, error) {
	for _, f := range files {
		if f.ID == blob && f.Data != nil {
			data, err := f.Data()
			if err == nil && gitstore.BlobID(data) == blob {
				return append([]byte{}, data...), nil
			}
			if lost(err) {
				err = nil
			}
			return nil, err
		}
	}
	return nil, nil
}

// lost says that a content the journal had is not there any more, or not all of
// it: the change is given up (engine/space, contentGone).
func lost(err error) bool {
	return gone(err) || errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF)
}

// textAt is what the file at p holds, nil when that is not what blob names.
func (s *Store) textAt(p, blob string) []byte {
	data, err := osfile.ReadFile(s.abs(p))
	if err != nil || gitstore.BlobID(data) != blob {
		return nil
	}
	if data == nil {
		data = []byte{}
	}
	return data
}
