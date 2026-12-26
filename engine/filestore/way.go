package filestore

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"

	"petalbook.app/core/internal/osfile"
)

// A change that is sent stands in a file of its own beside the records, from
// before the first byte goes until the server's answer is dealt with: its id, and
// exactly what goes of each page, so that it can be sent again the same. The
// server may have it already, whatever the person does here meanwhile. So as long
// as it names a page, the record of that page stays, also when the page is again
// as the server had it.
//
//	petalbook-change <form> <sha256 of all that follows this line>\n
//	{the head, as JSON}\n
//	<the records, one after the other; the text as the server had it is only in
//	those of pages that begin from an earlier change, as no commit has it>
const (
	wayMagic = "petalbook-change"
	wayForm  = 1
	wayExt   = ".sent"
)

type wayHead struct {
	ID    string `json:"id"`
	Tip   string `json:"tip,omitempty"` // the commit the copy was at
	Keys  []key  `json:"keys"`          // of what it names, as far as is known when it is damaged
	Sizes []int  `json:"sizes"`         // of the records
}

// Change is a change that is on its way.
type Change struct {
	ID string
	// Tip is the commit the copy was at (Coming.Tip) when Send wrote the change
	// down: while it is there still, no answer to the change is Old.
	Tip   string
	Pages []OnItsWay
	// Damaged: it cannot be sent again. The server may have it; Settled ends it
	// once that is dealt with. Pages has what can still be told, without texts.
	Damaged bool
}

// OnItsWay is one page or file of a change that is on its way, as it was sent.
type OnItsWay struct {
	Page    string // the id, "" for what is no page
	Version int64
	From    string // the path the server had it at, "" for a new one
	Base    string // the content the server had, by its id
	Commit  string // the commit that is from, "" when it is not confirmed
	// BaseChange is set when no commit has that content: the page was changed
	// again after it was sent, and the server had merged what was sent. It is the
	// id of that earlier change, Commit the commit made for it, From the path and
	// BaseText the text it was sent with. "" and nil for every other.
	BaseChange string
	BaseText   []byte
	Path       string // "" for one that is deleted
	Blob       string // the content it has, also without Text
	Text       []byte // nil for one that is deleted, one that only moved, and what is in the folder only
	InFolder   bool   // the content is new, and the file at Path has it
}

// ErrOnItsWay: a page is part of a change that has no answer yet.
var ErrOnItsWay = errors.New("the page is part of a change that is on its way")

func (s *Store) wayPath(id string) string { return filepath.Join(s.opt.Unsent, id+wayExt) }

func wayID(id string) bool {
	return id != "" && len(id) <= 64 && strings.Trim(id, "abcdefghijklmnopqrstuvwxyz0123456789-") == ""
}

// Send writes down that the change id (small letters, digits and "-") goes to
// the server with what is unsent at these paths, as Unsent names them. It is on
// the disk when Send returns; only then may it go.
func (s *Store) Send(ctx context.Context, id string, paths []string) error {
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
	if _, ok := s.sent[id]; ok {
		return ErrOnItsWay
	}
	if s.db == nil || s.unsound.Load() {
		return errUnsound
	}
	tip, err := getState(ctx, s.db, stateTip)
	if err != nil {
		return err
	}
	by := make(map[string][]key, len(s.recs))
	for k, r := range s.recs {
		by[r.at()] = append(by[r.at()], k)
	}
	named := map[key]bool{}
	for _, p := range paths {
		if len(by[p]) == 0 {
			return fmt.Errorf("%s has nothing that is not sent", p)
		}
		for _, k := range by[p] {
			named[k] = true
		}
	}
	head := wayHead{ID: id, Tip: tip, Keys: slices.Sorted(maps.Keys(named))}
	var all []byte
	for _, k := range head.Keys {
		if s.isNamed(k) {
			return ErrOnItsWay
		}
		r, err := s.readRecord(k)
		if err != nil {
			return err
		}
		if err := s.wholeBase(ctx, r); err != nil {
			return err
		}
		data, err := r.encode()
		if err != nil {
			return err
		}
		head.Sizes, all = append(head.Sizes, len(data)), append(all, data...)
	}
	line, err := json.Marshal(head)
	if err != nil {
		return err
	}
	body := append(append(line, '\n'), all...)
	file := s.wayPath(id)
	err = func() error {
		if err := os.WriteFile(file+newExt, append(fmt.Appendf(nil, "%s %d %x\n", wayMagic, wayForm, sha256.Sum256(body)), body...), 0o600); err != nil {
			return err
		}
		if err := osfile.WriteOut(file + newExt); err != nil {
			return err
		}
		if err := s.step("change written"); err != nil {
			return err
		}
		if err := osfile.Rename(file+newExt, file); err != nil {
			return err
		}
		return osfile.SyncDir(s.opt.Unsent)
	}()
	if err != nil {
		os.Remove(file + newExt)
		os.Remove(file)
		return err
	}
	s.sent[id] = named
	return s.step("change on its way")
}

// wholeBase has the record of a page say all that a server needs to know of where
// it begins: the commit, or the text too when that is of an earlier change. Hold
// mu.
func (s *Store) wholeBase(ctx context.Context, r *record) error {
	if r.From.Change == "" {
		r.FromText, r.from = false, nil
		return nil
	}
	if r.from == nil { // the page only moved since
		data, ok, err := s.byID(ctx, s.db, r.From.Blob)
		if err != nil {
			return err
		} else if !ok {
			// It goes as if that commit had it, and the server says that it has not.
			r.From.Change = ""
		}
		r.from = data
	}
	r.FromText = r.from != nil
	return nil
}

// Sent are the changes that have no answer yet, by their ids. One that cannot be
// read is among them, and is Damaged.
func (s *Store) Sent(ctx context.Context) (out []Change, err error) {
	if err := s.ready(ctx); err != nil {
		return nil, err
	}
	s.mu.RLock()
	defer s.mu.RUnlock()
	for id, keys := range s.sent {
		head, rs, err := readWay(s.wayPath(id))
		c := Change{ID: id, Tip: head.Tip}
		if errors.Is(err, errWay) {
			c.Damaged = true
			for _, k := range slices.Sorted(maps.Keys(keys)) {
				w := OnItsWay{Page: k.page()}
				if w.Page == "" {
					w.Path = strings.TrimPrefix(string(k), "f:")
				}
				c.Pages = append(c.Pages, w)
			}
		} else if err != nil {
			return nil, err
		}
		for _, r := range rs {
			c.Pages = append(c.Pages, OnItsWay{Page: r.Page, Version: r.Version, From: r.From.Path, Base: r.From.Blob, Commit: r.From.Commit,
				BaseChange: r.From.Change, BaseText: r.from, Path: r.To.Path, Blob: r.To.Blob, Text: r.to, InFolder: r.InFolder})
		}
		out = append(out, c)
	}
	slices.SortFunc(out, func(a, b Change) int { return strings.Compare(a.ID, b.ID) })
	return out, nil
}

// Settled ends the change id without an answer: it never came to the server, and
// what it named is unsent as before. Records that say nothing more go. One that
// has its answer is ended by Answered.
func (s *Store) Settled(ctx context.Context, id string) error {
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
	return s.endWay(id)
}

// endWay has a change not be on its way any more. Hold mu.
func (s *Store) endWay(id string) error {
	if err := os.Remove(s.wayPath(id)); err != nil && !gone(err) {
		return err
	}
	// Before a record goes: a name that comes back would have it missing.
	if err := osfile.SyncDir(s.opt.Unsent); err != nil {
		return err
	}
	if err := s.loadWays(); err != nil {
		return err
	}
	if err := s.step("change settled"); err != nil {
		return err
	}
	_, err := s.dropFinished()
	return err
}

// at is where the page is, or was when it is deleted.
func (r *record) at() string {
	if r.To.none() {
		return r.From.Path
	}
	return r.To.Path
}

// onItsWay says that the record of k has to stay. A change that cannot be read
// may name any page.
func (s *Store) onItsWay(k key) bool { return s.unsent().onItsWay(k) }

func (u unsent) onItsWay(k key) bool { return u.wayBad || u.isNamed(k) }

// isNamed says that a change on its way is known to name k.
func (s *Store) isNamed(k key) bool { return s.unsent().isNamed(k) }

func (u unsent) isNamed(k key) bool {
	for _, keys := range u.sent {
		if keys[k] {
			return true
		}
	}
	return false
}

// ended says that a record says nothing any more, and may go. Hold mu.
func (s *Store) ended(k key, r *record) bool { return r.finished() && !s.onItsWay(k) }

// dropFinished removes the records that say nothing any more. Hold mu.
func (s *Store) dropFinished() (some bool, err error) {
	for k, r := range s.recs {
		if !s.ended(k, r) {
			continue
		}
		if err := os.Remove(s.recordPath(k)); err != nil && !gone(err) {
			return some, err
		}
		s.forget(k)
		some = true
	}
	if some {
		return true, osfile.SyncDir(s.opt.Unsent)
	}
	return false, nil
}

// loadWays finds out what is on its way. A file that cannot be read may name any
// page: no record goes then. Hold mu.
func (s *Store) loadWays() error {
	s.sent, s.wayBad = map[string]map[key]bool{}, false
	es, err := os.ReadDir(s.opt.Unsent)
	if err != nil {
		return err
	}
	for _, e := range es {
		id, ok := strings.CutSuffix(e.Name(), wayExt)
		if !ok {
			continue
		}
		head, rs, err := readWay(filepath.Join(s.opt.Unsent, e.Name()))
		if err == nil && head.ID != id {
			err = fmt.Errorf("%w: it is of another change than its name says", errWay)
		}
		if errors.Is(err, errWay) {
			s.opt.Log("a change that is on its way cannot be read; nothing that is not sent is given up", "file", e.Name(), "error", err)
			s.wayBad = true
			s.sent[id] = map[key]bool{}
			for _, k := range head.Keys {
				s.sent[id][k] = true
			}
			continue
		} else if err != nil {
			return err
		}
		keys := make(map[key]bool, len(rs))
		for _, r := range rs {
			keys[r.key()] = true
		}
		s.sent[id] = keys
	}
	return nil
}

// errWay: what a file holds is no change that can be read.
var errWay = errors.New("the change on its way cannot be read")

// readWay reads a change. With errWay head has what can be read of it.
func readWay(file string) (head wayHead, rs []*record, err error) {
	data, err := osfile.ReadFile(file)
	if err != nil {
		return head, nil, err
	}
	first, body, _ := bytes.Cut(data, []byte("\n"))
	parts := strings.Split(string(first), " ")
	sum := sha256.Sum256(body)
	line, all, _ := bytes.Cut(body, []byte("\n"))
	if json.Unmarshal(line, &head) != nil {
		head = wayHead{}
	}
	if len(parts) != 3 || parts[0] != wayMagic || parts[1] != strconv.Itoa(wayForm) || parts[2] != hex.EncodeToString(sum[:]) {
		return head, nil, errWay
	}
	for _, n := range head.Sizes {
		if n < 0 || n > len(all) {
			return head, nil, errWay
		}
		r, err := decodeRecord(all[:n])
		if err != nil {
			return head, nil, fmt.Errorf("%w: %w", errWay, err)
		}
		rs, all = append(rs, r), all[n:]
	}
	return head, rs, nil
}
