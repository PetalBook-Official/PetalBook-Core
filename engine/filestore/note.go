package filestore

import (
	"bytes"
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/osfile"
)

// The files of the folder of records, beside the records:
//
//	*.new    a record being written
//	*.prev   what a record was before the change that is being made. While it is
//	         there the journal of the space has an open entry, which is noted
//	         again at the next start. Without the record beside it, the stop came
//	         between the two renames, and it is the record.
//	*.sent   a change on its way to the server (way.go)
//	*.bad-N  a record that cannot be read; its page is left as it is
const (
	newExt  = ".new"
	prevExt = ".prev"
	badMark = ".bad-"
)

// noteWorkers is how many records are flushed at a time: flushes that wait
// together are one write of the file system's log.
const noteWorkers = 8

func (s *Store) recordPath(k key) string { return filepath.Join(s.opt.Unsent, k.fileName()) }

func (s *Store) readRecord(k key) (*record, error) {
	data, err := osfile.ReadFile(s.recordPath(k))
	if err != nil {
		return nil, err
	}
	return decodeRecord(data)
}

// errMoved: the page was changed since the look began.
var errMoved = errors.New("the space was changed since it was looked at")

// withTexts is the record of k with its texts, as it is known. Hold mu.
func (s *Store) withTexts(k key) (*record, error) {
	if !s.opt.Look {
		return s.readRecord(k)
	}
	// The open space may be writing it anew.
	is := s.recs[k]
	for try := 0; ; try++ {
		found := false
		var busy error
		for _, name := range []string{k.fileName(), k.fileName() + prevExt} {
			r, err := s.recordIn(name)
			if gone(err) {
				continue
			} else if osfile.InUse(err) {
				// On Windows a file that is being removed cannot be opened.
				busy = err
				continue
			} else if err != nil {
				return nil, err
			}
			if r.Version == is.Version && r.From == is.From && r.To == is.To {
				return r, nil
			}
			found = true
		}
		if try == 100 && busy != nil {
			return nil, busy
		}
		if try == 100 || found && busy == nil {
			return nil, errMoved
		}
		time.Sleep(time.Millisecond)
	}
}

// loadRecords reads what is not sent, as a stop left it. Hold mu.
func (s *Store) loadRecords() error {
	s.recs, s.at, s.held = map[key]*record{}, map[string]key{}, map[string]error{}
	if err := s.loadWays(); err != nil {
		return err
	}
	es, err := os.ReadDir(s.opt.Unsent)
	if err != nil {
		return err
	}
	have := map[string]bool{}
	for _, e := range es {
		have[e.Name()] = true
	}
	changed := false
	for name := range have {
		file := filepath.Join(s.opt.Unsent, name)
		switch {
		case strings.HasSuffix(name, newExt):
			err = os.Remove(file)
		case strings.HasSuffix(name, prevExt):
			// The journal has the change that was being made. The record before it
			// goes only when the one after it can be read.
			rec := strings.TrimSuffix(name, prevExt)
			if have[rec] {
				if _, err := s.recordIn(rec); err == nil || errors.Is(err, errNewerRecord) {
					if err := os.Remove(file); err != nil {
						return err
					}
					changed = true
					continue
				} else if !errors.Is(err, errRecord) {
					return err
				}
				if err := s.keepAside(filepath.Join(s.opt.Unsent, rec), rec); err != nil {
					return err
				}
				if s.own != nil {
					s.own.distrust = true
				}
			}
			err = osfile.Rename(file, filepath.Join(s.opt.Unsent, rec))
			have[rec] = true
		default:
			continue
		}
		if err != nil {
			return err
		}
		changed = true
	}
	bad := map[string]string{} // damaged ones that were set aside, with the record's name
	for name := range have {
		if rec, _, ok := strings.Cut(name, badMark); ok {
			bad[name] = rec
			continue
		}
		if !strings.HasSuffix(name, recordExt) {
			continue
		}
		r, err := s.recordIn(name)
		if errors.Is(err, errNewerRecord) {
			s.held[name] = err
			s.opt.Log("a record of what is not sent was written by a newer version; it is left as it is", "record", name)
			continue
		} else if err != nil && !errors.Is(err, errRecord) {
			return err // it is there: not to be read now is not to be damaged
		} else if err != nil {
			if s.own != nil {
				// The page is as its file is, and copy.db may not say that.
				s.opt.Log("a record of a change cannot be read; the page is taken as its file is", "record", name, "error", err)
				if err := s.keepAside(filepath.Join(s.opt.Unsent, name), name); err != nil {
					return err
				}
				s.own.distrust, changed = true, true
				continue
			}
			s.opt.Log("a record of what is not sent cannot be read; its page is left as it is", "record", name, "error", err)
			if err := s.putAsideRecord(name); err != nil {
				return err
			}
			s.held[name] = errRecord
			changed = true
			continue
		}
		s.remember(r)
	}
	good := map[string]bool{}
	for k := range s.recs {
		good[k.fileName()] = true
	}
	for name, rec := range bad {
		if !good[rec] {
			if s.held[rec] == nil {
				s.held[rec] = errRecord
			}
			continue
		}
		// The page has a record that can be read: it is not held for this one.
		if err := s.keepAside(filepath.Join(s.opt.Unsent, name), name); err != nil {
			return err
		}
		changed = true
	}
	if changed {
		return osfile.SyncDir(s.opt.Unsent)
	}
	return nil
}

// errRecord: what a record's file holds is no record.
var errRecord = errors.New("the record cannot be used")

// recordIn is the record in the file of this name: errRecord or errNewerRecord
// when that holds none, another error when it could not be read now.
func (s *Store) recordIn(name string) (*record, error) {
	data, err := osfile.ReadFile(filepath.Join(s.opt.Unsent, name))
	if err != nil {
		return nil, err
	}
	r, err := decodeRecord(data)
	if err == nil && r.key().fileName() != strings.TrimSuffix(name, prevExt) {
		err = errors.New("it is of another page than its name says")
	}
	if err != nil && !errors.Is(err, errNewerRecord) {
		err = fmt.Errorf("%w: %w", errRecord, err)
	}
	return r, err
}

// lookAtRecords is loadRecords for a look: nothing is changed. The open space may
// be writing them, so a file that is gone since the folder was read, or that is
// being removed, has it read again. Hold mu.
func (s *Store) lookAtRecords() error {
	for try := 0; ; try++ {
		err := s.lookOnce()
		if !gone(err) && !osfile.InUse(err) || try == 100 {
			return err
		}
		if _, derr := os.Stat(s.opt.Unsent); gone(derr) {
			return nil // nothing was ever written here
		}
		time.Sleep(time.Millisecond)
	}
}

func (s *Store) lookOnce() error {
	s.recs, s.at, s.held = map[key]*record{}, map[string]key{}, map[string]error{}
	if err := s.loadWays(); err != nil {
		return err
	}
	es, err := os.ReadDir(s.opt.Unsent)
	if err != nil {
		return err
	}
	in := map[string]string{} // by the record's name, the file that has it
	for _, e := range es {
		name := e.Name()
		if rec, _, ok := strings.Cut(name, badMark); ok {
			s.held[rec] = errRecord
		} else if strings.HasSuffix(name, recordExt) {
			in[name] = name
		} else if rec, ok := strings.CutSuffix(name, prevExt); ok && in[rec] == "" {
			in[rec] = name // its name comes after the record's
		}
	}
	for rec, name := range in {
		r, err := s.recordIn(name)
		if errors.Is(err, errRecord) || errors.Is(err, errNewerRecord) {
			s.held[rec] = err
		} else if err != nil {
			return err
		} else {
			s.remember(r)
			delete(s.held, rec)
		}
	}
	return nil
}

func (s *Store) putAsideRecord(name string) error {
	from := filepath.Join(s.opt.Unsent, name)
	for i := 1; ; i++ {
		to := fmt.Sprintf("%s%s%d", from, badMark, i)
		if _, err := os.Lstat(to); err == nil {
			continue
		}
		return osfile.Rename(from, to)
	}
}

// remember takes a record into what is known, without its texts. Hold mu.
func (s *Store) remember(r *record) {
	k := r.key()
	s.forget(k)
	c := *r
	c.from, c.to = nil, nil
	s.recs[k] = &c
	if !c.To.none() {
		s.at[c.To.Path] = k
	}
}

func (s *Store) forget(k key) {
	for _, pl := range []*placing{s.placing, s.planned} {
		if pl != nil {
			pl.touch(k, s.recs[k])
		}
	}
	if old := s.recs[k]; old != nil {
		if s.at[old.To.Path] == k {
			delete(s.at, old.To.Path)
		}
		delete(s.recs, k)
	}
}

// noting is a change that is noted and not done.
type noting struct {
	s     *Store
	paths []string        // of its files, before and after
	was   map[key]*record // what the records were, nil for none
	next  map[key]*record // what they are, with their texts: an owner's, for the versions
	over  bool
}

// planned is what the records are to be, while a change is put together.
type planned struct {
	s    *Store
	next map[key]*record
	at   map[string]key // by path: the keys of next, "" for a path left
}

// lookup is Store.lookup with the change made. Hold mu.
func (p *planned) lookup(ctx context.Context, path string) (row, bool, error) {
	if k, ok := p.at[path]; ok {
		if k == "" {
			return row{}, false, nil
		}
		return row{key: k, side: p.next[k].To, here: true}, true, nil
	}
	return p.s.lookup(ctx, path)
}

// record is the one of k to change, begun from the server's side when there is
// none.
func (p *planned) record(ctx context.Context, k key) (*record, error) {
	if r := p.next[k]; r != nil {
		return r, nil
	}
	if err := p.s.held[k.fileName()]; errors.Is(err, errNewerRecord) {
		return nil, fmt.Errorf("the page has a change that a newer version of the app made: %w", err)
	}
	r := &record{Space: p.s.opt.Space, Owner: p.s.opt.Owner, Page: k.page()}
	if r.Page == "" {
		r.File = strings.TrimPrefix(string(k), "f:")
	}
	switch old := p.s.recs[k]; {
	case old != nil:
		full, err := p.s.readRecord(k)
		if err != nil {
			return nil, err
		}
		r = full
		if r.from == nil && !r.From.none() && p.s.own == nil {
			// It only moved so far; its text may be another one now, and then the one
			// before has to be in the record.
			if r.from, _, err = getText(ctx, p.s.db, r.From.Blob); err != nil {
				return nil, err
			}
		}
	default:
		had, ok, err := oneRow(ctx, p.s.db, `key = ?`, k)
		if err != nil {
			return nil, err
		}
		if ok {
			r.From, r.To = had.side, had.side
			r.To.Commit, r.To.Change = "", ""
			if p.s.own != nil {
				break // the versions have the text
			}
			if r.from, ok, err = getText(ctx, p.s.db, had.side.Blob); err != nil {
				return nil, err
			} else if !ok {
				r.from = nil
			}
		}
	}
	r.Version++
	p.next[k] = r
	return r, nil
}

// set makes the record of k say that the file is at to with data, nil when only
// the file has that.
func (p *planned) set(ctx context.Context, k key, to side, data []byte) error {
	r, err := p.record(ctx, k)
	if err != nil {
		return err
	}
	if !r.To.none() && p.keyAt(r.To.Path) == k {
		p.at[r.To.Path] = ""
	}
	if to.Mode == "" {
		if to.Mode = r.From.Mode; to.Mode == "" {
			to.Mode = modeFile
		}
	}
	r.InFolder = data == nil && r.InFolder && to.Blob == r.To.Blob
	r.To, r.to = to, data
	if !to.none() {
		p.at[to.Path] = k
	}
	return nil
}

func (p *planned) keyAt(path string) key {
	if k, ok := p.at[path]; ok {
		return k
	}
	return p.s.at[path]
}

// drop makes the record of k say that the file is gone.
func (p *planned) drop(ctx context.Context, k key, path string) error {
	r, err := p.record(ctx, k)
	if err != nil {
		return err
	}
	r.To, r.to, r.InFolder = side{}, nil, false
	p.at[path] = ""
	return nil
}

// newKey is the key for a file that nothing is known of. A page that has the id
// of another one that is here is known by its path.
func (p *planned) newKey(ctx context.Context, path string, data []byte) (key, error) {
	k := keyOf(path, data)
	if k.page() == "" {
		return k, nil
	}
	r := p.next[k]
	if r == nil {
		r = p.s.recs[k]
	}
	if r != nil {
		if r.To.none() {
			return k, nil // it was deleted, and comes back
		}
		return fileKey(path), nil
	}
	if p.s.held[k.fileName()] != nil {
		return k, nil // it moved, says a record that cannot be read
	}
	_, ok, err := oneRow(ctx, p.s.db, `key = ?`, k)
	if ok {
		return fileKey(path), err
	}
	return k, err
}

// add takes a file of the change in.
func (p *planned) add(ctx context.Context, f gitstore.Noted) error {
	var data []byte
	if f.Data != nil && f.ID != "" {
		var err error
		if data, err = f.Data(); err != nil {
			return err
		}
		if gitstore.BlobID(data) != f.ID {
			return fmt.Errorf("the content of %s is not the one the change names", f.Path)
		}
		if data == nil {
			data = []byte{}
		}
	}
	if f.ID == "" {
		had, ok, err := p.lookup(ctx, f.Path)
		if err != nil || !ok {
			return err // nobody's file: nothing to say of it
		}
		return p.drop(ctx, had.key, f.Path)
	}
	from := f.From
	if from == "" {
		from = f.Path
	}
	had, ok, err := p.lookup(ctx, from)
	if err != nil {
		return err
	}
	if !ok && f.From != "" {
		// Noted already, before a stop.
		if had, ok, err = p.lookup(ctx, f.Path); err != nil {
			return err
		}
		from = f.Path
		// And what is known by its path, and went from there, with it.
		if k := fileKey(f.From); p.s.own != nil && p.next[k] == nil && p.s.recs[k] != nil && p.s.recs[k].To.none() {
			if _, err := p.record(ctx, k); err != nil {
				return err
			}
		}
	}
	to := side{Path: f.Path, Blob: f.ID, Size: int64(len(data))}
	if data == nil {
		// Unchanged, or in the file already: at its new place, the folder has
		// moved.
		if ok && had.side.Blob == f.ID {
			to.Size, to.Mode = had.side.Size, had.side.Mode
			switch r := p.next[had.key]; {
			case r != nil && r.To.Blob == f.ID:
				data = r.to
			default:
				if data, _, err = p.s.text(ctx, had); err != nil {
					return err
				}
				if data == nil && p.s.own != nil && keepsText(f.Path) { // the versions are new
					if data = p.s.textAt(from, f.ID); data == nil {
						data = p.s.textAt(f.Path, f.ID)
					}
				}
			}
		} else if f.Size > 0 && !ok || p.s.own != nil && !keepsText(f.Path) {
			k := fileKey(f.Path)
			to.Size = f.Size
			if err := p.set(ctx, k, to, nil); err != nil {
				return err
			}
			p.next[k].InFolder = true
			return nil
		} else {
			// A file nobody knew, that lay in the folder: as it is.
			b, err := osfile.ReadFile(p.s.abs(f.Path))
			if gone(err) {
				return nil
			} else if err != nil {
				return err
			}
			to.Blob, to.Size = gitstore.BlobID(b), int64(len(b))
			if isPage(f.Path) {
				data = b
			}
		}
	}
	switch {
	case !ok:
		k, err := p.newKey(ctx, f.Path, data)
		if err != nil {
			return err
		}
		return p.set(ctx, k, to, data)
	case had.key.page() == "" && from != f.Path:
		// What is known by its path is another one at another path.
		if err := p.drop(ctx, had.key, from); err != nil {
			return err
		}
		return p.set(ctx, fileKey(f.Path), to, data)
	}
	return p.set(ctx, had.key, to, data)
}

// Note is gitstore.Keeper's.
func (s *Store) Note(ctx context.Context, files []gitstore.Noted) (gitstore.Noting, error) {
	if err := s.mayWrite(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	var p *planned
	err := s.sound(ctx, files, func() (err error) { p, err = s.plan(ctx, files); return err })
	if err != nil {
		return nil, err
	}
	if s.own != nil {
		if err := errors.Join(s.keepRemoved(p.next), s.keepReplaced(ctx, p.next)); err != nil {
			return nil, err
		}
	}
	return s.write(p, files)
}

// plan is what the records are to be after a change of these files. Nothing is
// written. Hold mu.
func (s *Store) plan(ctx context.Context, files []gitstore.Noted) (*planned, error) {
	if err := s.step("journaled"); err != nil {
		return nil, err
	}
	p := &planned{s: s, next: map[key]*record{}, at: map[string]key{}}
	for _, f := range files {
		if err := p.add(ctx, f); err != nil {
			return nil, err
		}
	}
	return p, nil
}

// write writes the records of a change. Hold mu.
func (s *Store) write(p *planned, files []gitstore.Noted) (gitstore.Noting, error) {
	n := &noting{s: s, was: map[key]*record{}}
	if s.own != nil {
		n.next = p.next
	}
	s.notings[n] = true
	for _, f := range files {
		n.paths = append(n.paths, f.Path)
		if f.From != "" {
			n.paths = append(n.paths, f.From)
		}
	}
	keys := make([]key, 0, len(p.next))
	for k := range p.next {
		keys = append(keys, k)
	}
	slices.Sort(keys)
	// All of them are written, and on the disk, before the first takes its
	// place: what fails for want of room fails here, with nothing changed.
	if err := s.writeAll(keys, p.next); err != nil {
		n.ended()
		return nil, err
	}
	if err := s.step("records written"); err != nil {
		n.ended()
		return nil, err
	}
	for _, k := range keys {
		file := s.recordPath(k)
		var err error
		if s.recs[k] != nil {
			err = osfile.Rename(file, file+prevExt)
		}
		if err == nil {
			n.was[k] = s.recs[k]
			err = s.step("record moved")
		}
		if err == nil {
			err = osfile.Rename(file+newExt, file)
		}
		if err != nil {
			return n.failed(err)
		}
		s.remember(p.next[k])
		if err := s.step("record placed"); err != nil {
			return n.failed(err)
		}
	}
	if err := osfile.WriteOut(s.opt.Unsent); err != nil {
		return n.failed(err)
	}
	if err := s.step("records placed"); err != nil {
		return n.failed(err)
	}
	return n, nil
}

// failed takes back what was noted so far, or hands it over for that.
func (n *noting) failed(err error) (gitstore.Noting, error) {
	if uerr := n.undo(); uerr != nil {
		return n, errors.Join(err, uerr)
	}
	return nil, err
}

// writeAll writes the records under their temporary names.
func (s *Store) writeAll(keys []key, next map[key]*record) error {
	todo := make(chan key)
	errs := make([]error, min(noteWorkers, len(keys)))
	var wg sync.WaitGroup
	for i := range errs {
		wg.Go(func() {
			for k := range todo {
				if errs[i] == nil {
					errs[i] = s.writeNew(k, next[k])
				}
			}
		})
	}
	for _, k := range keys {
		todo <- k
	}
	close(todo)
	wg.Wait()
	err := errors.Join(errs...)
	if err != nil {
		for _, k := range keys {
			os.Remove(s.recordPath(k) + newExt)
		}
	}
	return err
}

func (s *Store) writeNew(k key, r *record) error { return s.writeRecord(s.recordPath(k)+newExt, r) }

// writeRecord writes a record into a file, whole.
func (s *Store) writeRecord(file string, r *record) error {
	same := r.From.Blob == r.To.Blob
	r.FromText, r.ToText = r.from != nil && !same, r.to != nil && !same
	data, err := r.encode()
	if err != nil {
		return err
	}
	f, err := os.OpenFile(file, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	if _, err = f.Write(data); err != nil {
		f.Close()
		return err
	}
	if err := f.Close(); err != nil {
		return err
	}
	// Not File.Sync: on Apple's systems that empties the whole drive's cache.
	// The page's own flush, and the journal's, come after this one and do that.
	return osfile.WriteOut(file)
}

// Done is gitstore.Noting's: the files are written.
func (n *noting) Done(ctx context.Context) error {
	s := n.s
	s.mu.Lock()
	defer s.mu.Unlock()
	if n.over {
		return nil
	}
	if err := s.step("files written"); err != nil {
		return err
	}
	if err := s.flushNames(n.paths); err != nil {
		return err
	}
	if err := s.step("names flushed"); err != nil {
		return err
	}
	for k := range n.was {
		file := s.recordPath(k)
		if err := os.Remove(file + prevExt); err != nil && !gone(err) {
			return err
		}
		if s.own != nil {
			continue
		}
		if r := s.recs[k]; r != nil && s.ended(k, r) {
			// The edit was undone. If the name comes back after a power cut, the
			// record says that it is finished.
			if err := os.Remove(file); err != nil && !gone(err) {
				return err
			}
			s.forget(k)
		}
		if err := s.letGo(k.fileName()); err != nil {
			return err
		}
	}
	if s.own != nil {
		if err := s.finish(ctx, slices.Collect(maps.Keys(n.was)), n.next); err != nil {
			return err
		}
	}
	// What went is gone for good, before the journal's entry is ended. On Apple's
	// systems this is also what has the drive write the records of a change that
	// wrote no file.
	if err := osfile.SyncDir(s.opt.Unsent); err != nil {
		return err
	}
	n.ended()
	return s.step("records ended")
}

// letGo moves a damaged record out of the way of the one the person has made
// anew by saving the page again. Hold mu.
func (s *Store) letGo(name string) error {
	if s.held[name] == nil {
		return nil
	}
	bad, _ := filepath.Glob(filepath.Join(s.opt.Unsent, name+badMark+"*"))
	for _, f := range bad {
		if err := s.keepAside(f, filepath.Base(f)); err != nil {
			return err
		}
	}
	delete(s.held, name)
	return nil
}

// Undo is gitstore.Noting's.
func (n *noting) Undo(context.Context) error {
	n.s.mu.Lock()
	defer n.s.mu.Unlock()
	if n.over {
		return nil
	}
	return n.undo()
}

func (n *noting) undo() error {
	s := n.s
	for k, was := range n.was {
		file := s.recordPath(k)
		if was != nil {
			if err := osfile.Rename(file+prevExt, file); err != nil && !gone(err) {
				return err
			}
			s.remember(was)
		} else {
			if err := os.Remove(file); err != nil && !gone(err) {
				return err
			}
			s.forget(k)
		}
		os.Remove(file + newExt)
	}
	n.ended()
	return osfile.WriteOut(s.opt.Unsent)
}

func (n *noting) ended() {
	n.over = true
	delete(n.s.notings, n)
}

// isNoting says whether a change of the record of k is being made. Hold mu.
func (s *Store) isNoting(k key) bool {
	for n := range s.notings {
		if _, ok := n.was[k]; ok {
			return true
		}
	}
	return false
}

// rebase has the record that the change would be taken back to begin from what was
// sent, as the record itself does (Store.rebaseRecords). Hold mu.
func (n *noting) rebase(f *settling) error {
	was := n.was[f.key]
	if was == nil || was.From != f.was.From {
		return nil
	}
	name := f.key.fileName() + prevExt
	r, err := n.s.recordIn(name)
	if gone(err) {
		return nil
	} else if err != nil {
		return err
	}
	r.From, r.from = f.is, f.text
	file := filepath.Join(n.s.opt.Unsent, name)
	if err := n.s.writeRecord(file+newExt, r); err != nil {
		os.Remove(file + newExt)
		return err
	}
	if err := osfile.Rename(file+newExt, file); err != nil {
		return err
	}
	c := *r
	c.from, c.to = nil, nil
	n.was[f.key] = &c
	return nil
}

// --- putting right ------------------------------------------------------------

// PutRight is gitstore.Keeper's.
func (s *Store) PutRight(ctx context.Context) (moved []string, err error) {
	if err := s.mayWrite(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.unsound.Load() {
		if err := s.rebuild(ctx, nil); err != nil {
			return nil, err
		}
	}
	err = s.sound(ctx, nil, func() error {
		put := s.putRight
		if s.own != nil {
			put = s.putRightOwn
		}
		more, err := put(ctx)
		moved = append(moved, more...)
		return err
	})
	if err == nil {
		s.open, s.righted = nil, true
		s.halfway.Store(false)
	}
	return moved, err
}

func (s *Store) putRight(ctx context.Context) (moved []string, err error) {
	s.dropPlans()
	// A batch that was placed in part: all its paths are looked at.
	noted, err := noted(ctx, s.db)
	if err != nil {
		return moved, err
	}
	loose, err := getState(ctx, s.db, stateLoose)
	if err != nil {
		return moved, err
	}
	all, err := s.view(ctx, "")
	if err != nil {
		return moved, err
	}
	want := make(map[string]row, len(all))
	for _, r := range all {
		want[r.side.Path] = r
	}
	// What nobody knows goes out of the way first: its name may be one that is
	// needed.
	strays, err := s.strays(want)
	if err != nil {
		return moved, err
	}
	for _, p := range strays {
		if blob, ok := noted[p]; ok && blob != "" && s.textAt(p, blob) != nil {
			// The server took it away, or moved it.
			if err := os.Remove(s.abs(p)); err != nil && !gone(err) {
				return moved, err
			}
			s.dropEmpty(p)
			moved = append(moved, p)
			if err := s.step("file gone"); err != nil {
				return moved, err
			}
			continue
		}
		s.opt.Log("a file of the space that nobody made was moved aside", "path", p)
		if err := s.keepAside(s.abs(p), p); err != nil {
			return moved, err
		}
		moved = append(moved, p)
		if err := s.step("stray moved"); err != nil {
			return moved, err
		}
	}
	for _, r := range all {
		if !r.here || s.held[r.key.fileName()] != nil {
			continue
		}
		_, inBatch := noted[r.side.Path]
		ok, err := s.asNoted(r, s.recs[r.key] != nil || loose != "" || inBatch)
		if err != nil {
			return moved, err
		}
		if ok {
			continue
		}
		data, have, err := s.text(ctx, r)
		if err != nil {
			return moved, err
		}
		if !have {
			if rec := s.recs[r.key]; rec != nil && rec.InFolder && rec.From.none() && s.isOpen(r.side.Path) {
				// The change was cut short before the file had its name.
				if err := os.Remove(s.recordPath(r.key)); err != nil && !gone(err) {
					return moved, err
				}
				s.forget(r.key)
				if err := osfile.SyncDir(s.opt.Unsent); err != nil {
					return moved, err
				}
				continue
			}
			s.opt.Log("a file of the space is damaged, and is kept nowhere else on this device", "path", r.side.Path)
			continue
		}
		if err := s.place(r.side, data); err != nil {
			return moved, err
		}
		s.opt.Log("a file of the space was not as it was noted; it was written again", "path", r.side.Path)
		moved = append(moved, r.side.Path)
		if err := s.step("file put right"); err != nil {
			return moved, err
		}
	}
	if len(moved) > 0 {
		if err := s.settled(moved); err != nil {
			return moved, err
		}
	}
	if len(noted) > 0 {
		// Those that were right may not be on the disk.
		if loose == "" {
			if err := s.settled(slices.Collect(maps.Keys(noted))); err != nil {
				return moved, err
			}
		}
		if _, err := s.db.ExecContext(ctx, `DELETE FROM move`); err != nil {
			return moved, err
		}
		// All of them are others than before the batch.
		for p := range noted {
			if !slices.Contains(moved, p) {
				moved = append(moved, p)
			}
		}
		if err := s.step("batch over"); err != nil {
			return moved, err
		}
	}
	// Not before the files are right: they are compared with their records.
	_, err = s.dropFinished()
	return moved, err
}

// isOpen says whether a change that a stop cut short is about the file at p. Hold
// mu.
func (s *Store) isOpen(p string) bool {
	return slices.ContainsFunc(s.open, func(f gitstore.Noted) bool { return f.Path == p })
}

// noted are the paths of the batch that is being placed, with the content each
// had.
func noted(ctx context.Context, q asker) (map[string]string, error) {
	rs, err := q.QueryContext(ctx, `SELECT path, blob FROM move`)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	out := map[string]string{}
	for rs.Next() {
		var p, blob string
		if err := rs.Scan(&p, &blob); err != nil {
			return nil, scanned(err)
		}
		out[p] = blob
	}
	return out, rs.Err()
}

// settled has the names of files on the disk, and all that was given to it
// before (osfile.HandOver).
func (s *Store) settled(ps []string) error {
	if err := s.flushNames(ps); err != nil {
		return err
	}
	if err := osfile.SyncDir(s.opt.Root); err != nil {
		return &gitstore.FlushError{Err: err}
	}
	return nil
}

// asNoted says whether a file is what it is to be. Its content is read when
// whole is set; else its size says enough: it was flushed before it was noted.
func (s *Store) asNoted(r row, whole bool) (bool, error) {
	fi, err := os.Lstat(s.abs(r.side.Path))
	if gone(err) {
		return false, nil
	} else if err != nil {
		return false, err
	}
	if !fi.Mode().IsRegular() || fi.Size() != r.side.Size {
		return false, nil
	}
	if !whole {
		return true, nil
	}
	id, err := gitstore.BlobIDOf(s.abs(r.side.Path)) // a film is not read into memory
	return id == r.side.Blob, err
}

// tempMark is in the name of every file that is being written, here and in
// engine/space (its tempPattern).
const tempMark = "petalbook-w-"

func tempName(dir string) string {
	var b [8]byte
	rand.Read(b[:])
	return filepath.Join(dir, "."+tempMark+hex.EncodeToString(b[:]))
}

// place writes a file of the space whole, under its name.
func (s *Store) place(to side, data []byte) error {
	file := s.abs(to.Path)
	dir := filepath.Dir(file)
	if s.folds() {
		if _, err := s.spell(to.Path); err != nil {
			return err
		}
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	if fi, err := os.Lstat(file); err == nil && fi.IsDir() {
		// A folder is where the file belongs: emptied by a move, or it is not
		// ours to take away.
		if err := os.Remove(file); err != nil {
			return err
		}
	}
	mode := os.FileMode(0o644)
	if to.Mode == "100755" {
		mode = 0o755
	}
	tmp, err := writeTempIn(dir, data, mode, true)
	if err != nil {
		return err
	}
	if err = osfile.Rename(tmp, file); err != nil {
		os.Remove(tmp)
	}
	return err
}

// writeTempIn writes a file of the space under a name of its own.
func writeTempIn(dir string, data []byte, mode os.FileMode, flush bool) (tmp string, err error) {
	tmp = tempName(dir)
	f, err := os.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
	if err != nil {
		return "", err
	}
	_, err = f.Write(data)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil && flush {
		err = osfile.WriteOut(tmp)
	}
	if err != nil {
		os.Remove(tmp)
		return "", err
	}
	return tmp, nil
}

// strays are the files of the folder that nothing here knows. Those of a page
// whose record cannot be read are none, and neither are attachments beside the
// pages nor what is being written.
func (s *Store) strays(want map[string]row) (out []string, err error) {
	err = filepath.WalkDir(s.opt.Root, func(file string, e os.DirEntry, err error) error {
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
		if strings.Contains(e.Name(), tempMark) {
			if !s.righted {
				os.Remove(file) // nobody writes yet: a stop left it
			}
			return nil
		}
		if _, ok := want[p]; ok || s.own != nil && !e.Type().IsRegular() {
			return nil
		}
		if len(s.held) > 0 {
			data, _ := osfile.ReadFile(file)
			if s.held[keyOf(p, data).fileName()] != nil || s.held[fileKey(p).fileName()] != nil {
				return nil
			}
		}
		out = append(out, p)
		return nil
	})
	return out, err
}

// keepAside moves a file into Options.Kept, under the day and its path p.
func (s *Store) keepAside(file, p string) error {
	day := filepath.Join(s.opt.Kept, s.opt.Now().UTC().Format("2006-01-02"))
	for i := 1; ; i++ {
		to := filepath.Join(day, fmt.Sprint(i), filepath.FromSlash(p))
		if _, err := os.Lstat(to); err == nil {
			continue
		}
		if err := makeDir(filepath.Dir(to)); err != nil {
			return err
		}
		if err := osfile.Rename(file, to); err != nil {
			return err
		}
		return osfile.WriteOut(filepath.Dir(to))
	}
}

// keepText writes a text into Options.Kept, under the day and its path p, once.
func (s *Store) keepText(p string, data []byte) error {
	day := filepath.Join(s.opt.Kept, s.opt.Now().UTC().Format("2006-01-02"))
	for i := 1; ; i++ {
		to := filepath.Join(day, fmt.Sprint(i), filepath.FromSlash(p))
		if had, err := osfile.ReadFile(to); err == nil && bytes.Equal(had, data) {
			return nil // before a stop
		} else if _, err := os.Lstat(to); err == nil {
			continue
		}
		dir := filepath.Dir(to)
		if err := makeDir(dir); err != nil {
			return err
		}
		tmp, err := writeTempIn(dir, data, 0o600, true)
		if err != nil {
			return err
		}
		if err := osfile.Rename(tmp, to); err != nil {
			os.Remove(tmp)
			return err
		}
		return osfile.WriteOut(dir)
	}
}
