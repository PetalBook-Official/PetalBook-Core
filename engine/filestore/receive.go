package filestore

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"slices"
	"strings"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
)

// What the server has comes in two steps. Receive puts a set of files into
// copy.db, part by part, without a lock on the space and without touching a
// file; a part that was cut off is as if it had not come, and the next one goes
// on where the last whole one ended, also after a stop. Once all parts are here
// Place writes the files (place.go), which needs no network any more.

// File is a file of a set, as the server has it.
type File struct {
	// Path is "" for a page that is said to be nowhere.
	Path string
	// Page is the id of a page; of one that is gone, the id it had.
	Page string
	Mode string // as Git has it
	Blob string
	Size int64 // -1 when it is not known, of a file that is only listed
	// Deleted: there is no file at Path any more. That counts for this path
	// only: a page that moved is named at its new path as well.
	Deleted bool
	// Text is the content of a page or of the space's settings, nil when the
	// file is only listed.
	Text []byte
}

// Part is a part of a set.
type Part struct {
	// Commit is the server's commit the files are of.
	Commit string
	// Since is the commit the set begins from: Coming.Tip. "" is every file
	// there is, and what is not named is gone.
	Since string
	// After is where the part before ended, "" for the first one.
	After string
	// Back: the server does not have any more what the copy was told of it before,
	// so what the set replaces may be nowhere else. It is kept (Options.Kept). It is
	// said with the first part.
	Back bool
	// More are further files of a set that is whole: texts it came without.
	More bool
	// Read gives the files to put, and returns where the next part begins, "" when
	// this was the last. An error, also one of put, is a part that was cut off. A
	// Text belongs to the caller again when put returns.
	Read func(put func(File) error) (next string, err error)
}

// Coming is where a copy stands with what the server has.
type Coming struct {
	// Tip is the commit the copy is complete at, "" before the first.
	Tip string
	// Unsure: the server's side was read from the folder, or Also cannot say what
	// has to be asked for. Only a set of every file (Since "") is taken, with or
	// without texts.
	Unsure bool
	// Also are the ids of pages that an answer (Answered) has brought further than
	// Tip. What others did to them since may not differ from Tip, so the question
	// for what changed since Tip names them (space.ChangesRequest.Also), and they
	// are here until a set that was asked for with them is placed. Of a set that
	// is being received they are those it was begun with, for every part: an answer
	// that brings others gives the set up. A file
	// without an id cannot be named, and a question has room for
	// space.MaxChangesAsk: with more than that, the copy is Unsure.
	Also []string
	// Answers are the commits of the answers since Tip was reached, the newest last.
	// A server that does not have one of them in its history went back.
	Answers []string
	// Commit is that of the set that is being received or placed, "" when there
	// is none, and Since what it begins from.
	Commit, Since string
	// After is where its next part begins; Whole says that there is none. Files
	// is how many files are here of it.
	After string
	Whole bool
	Files int
	// Begun: files are being placed. Nothing else is received before that has
	// ended.
	Begun bool
}

var (
	// ErrPart: the part does not go on from what is here (Coming).
	ErrPart = errors.New("the part does not follow what was received before")
	// ErrPlacing: the set before this one has to be placed first.
	ErrPlacing = errors.New("the files received before are being written; nothing else is received until they are")
	// ErrUnsure: the set has to be of every file.
	ErrUnsure = errors.New("what the server has is not known for certain; every file has to be compared")
	// ErrBytes: a content is not the one that was announced.
	ErrBytes = errors.New("a file did not come as it was announced")

	errUnsound   = errors.New("the copy has to be put right first")
	errReceiving = errors.New("another set is being received")
)

// NeedTextError names the pages of a set that came without their text and are
// not here: they are asked for, and received as More.
type NeedTextError struct {
	Pages []string // by id
	Paths []string // of what has no id
}

func (e *NeedTextError) Error() string {
	return fmt.Sprintf("%d texts of the set are missing", len(e.Pages)+len(e.Paths))
}

// comingSet is the line of the table state about the set.
type comingSet struct {
	Commit string `json:"commit"`
	Since  string `json:"since,omitempty"`
	After  string `json:"after,omitempty"`
	Parts  int    `json:"parts"` // that are here whole
	Files  int    `json:"files"` // of these parts
	Whole  bool   `json:"whole,omitempty"`
	Begun  bool   `json:"begun,omitempty"`
	Back   bool   `json:"back,omitempty"`
}

const (
	stateComing = "coming"
	// stateLoose says that the files of a first copy are being written and not
	// flushed: until it goes, each is compared at a start.
	stateLoose = "loose"
)

func getComing(ctx context.Context, q asker) (c comingSet, err error) {
	v, err := getState(ctx, q, stateComing)
	if err != nil || v == "" {
		return c, err
	}
	if err := json.Unmarshal([]byte(v), &c); err != nil {
		return c, fmt.Errorf("%w: %w", errDamaged, err)
	}
	return c, nil
}

// dropSet gives up the set that is being received. The texts that came stay until
// they are swept.
func dropSet(ctx context.Context, q asker) error {
	if _, err := q.ExecContext(ctx, `DELETE FROM coming`); err != nil {
		return err
	}
	_, err := q.ExecContext(ctx, `DELETE FROM state WHERE name = ?`, stateComing)
	return err
}

func setComing(ctx context.Context, q asker, c comingSet) error {
	v, err := json.Marshal(c)
	if err != nil {
		return err
	}
	return setState(ctx, q, stateComing, string(v))
}

// change has f change the database, outside a change of the space: damage that
// is found is left for PutRight, which may read the folder.
func (s *Store) change(ctx context.Context, f func(tx *sql.Tx) error) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	switch {
	case s.closed:
		return errClosed
	case s.db == nil || s.unsound.Load():
		return errUnsound
	}
	s.tables++
	err := inTx(ctx, s.db, f)
	if unusable(err) {
		s.unsound.Store(true)
	}
	return err
}

// Coming says where the copy stands.
func (s *Store) Coming(ctx context.Context) (c Coming, err error) {
	err = s.use(ctx, func() error {
		set, err := getComing(ctx, s.db)
		if err != nil {
			return err
		}
		c = Coming{Commit: set.Commit, Since: set.Since, After: set.After, Whole: set.Whole, Files: set.Files, Begun: set.Begun}
		if c.Tip, err = getState(ctx, s.db, stateTip); err != nil {
			return err
		}
		answers, err := getState(ctx, s.db, stateAnswers)
		if err != nil {
			return err
		}
		c.Answers = strings.Fields(answers)
		if len(c.Answers) == 0 {
			c.Answers = nil
		}
		v, err := getState(ctx, s.db, stateUnsure)
		if c.Unsure = v != ""; c.Unsure || err != nil {
			return err
		}
		c.Also, err = aheadOf(ctx, s.db)
		return err
	})
	return c, err
}

// How much of a part is held before it is written down.
const (
	receiveFiles = 100
	receiveBytes = 1 << 20
)

// Receive puts a part into the database. It is there whole when Receive returns
// without an error, and else not at all. No lock is held while Read waits.
func (s *Store) Receive(ctx context.Context, p Part) error {
	if err := s.mayWrite(ctx); err != nil {
		return err
	}
	if !s.receiving.CompareAndSwap(false, true) {
		return errReceiving
	}
	defer s.receiving.Store(false)
	if p.Commit == "" {
		return ErrPart
	}
	var set comingSet
	err := s.change(ctx, func(tx *sql.Tx) (err error) {
		if set, err = getComing(ctx, tx); err != nil {
			return err
		}
		tip, err := getState(ctx, tx, stateTip)
		if err != nil {
			return err
		}
		unsure, err := getState(ctx, tx, stateUnsure)
		if err != nil {
			return err
		}
		switch {
		case set.Begun:
			return ErrPlacing
		case p.More:
			if set.Commit != p.Commit || !set.Whole {
				return ErrPart
			}
		case p.After == "":
			if p.Since != "" && unsure != "" {
				return ErrUnsure
			} else if p.Since != "" && p.Since != tip {
				return ErrPart
			}
			set = comingSet{Commit: p.Commit, Since: p.Since, Back: p.Back}
			if err := setComing(ctx, tx, set); err != nil {
				return err
			}
		case set.Commit != p.Commit || set.Since != p.Since || set.Whole || set.After != p.After:
			return ErrPart
		}
		// What a part that was cut off left.
		_, err = tx.ExecContext(ctx, `DELETE FROM coming WHERE part > ?`, set.Parts)
		return err
	})
	if err != nil {
		return err
	}
	if err := s.step("part begun"); err != nil {
		return err
	}
	part := set.Parts + 1
	if p.More {
		part = set.Parts
	}
	var held []File
	size := 0
	write := func() error {
		err := s.change(ctx, func(tx *sql.Tx) error {
			if err := still(ctx, tx, set); err != nil {
				return err
			}
			for _, f := range held {
				if f.Text != nil {
					if err := putText(ctx, tx, f.Blob, f.Text); err != nil {
						return err
					}
				}
				name := f.Path
				if name == "" {
					name = nowhere + f.Page
				}
				if _, err := tx.ExecContext(ctx, `INSERT OR REPLACE INTO coming (name, page, mode, size, blob, deleted, part) VALUES (?, ?, ?, ?, ?, ?, ?)`,
					name, f.Page, f.Mode, f.Size, f.Blob, f.Deleted, part); err != nil {
					return err
				}
			}
			return nil
		})
		held, size = held[:0], 0
		if err != nil {
			return err
		}
		return s.step("files received")
	}
	came := 0
	next, err := p.Read(func(f File) error {
		if err := checkFile(&f); err != nil {
			return err
		}
		came++
		if f.Text != nil {
			f.Text = append([]byte{}, f.Text...)
		}
		held, size = append(held, f), size+len(f.Text)
		if len(held) < receiveFiles && size < receiveBytes {
			return nil
		}
		return write()
	})
	if err != nil {
		return err
	}
	if err := write(); err != nil {
		return err
	}
	if p.More {
		return nil
	}
	if next != "" && next <= p.After {
		return fmt.Errorf("%w: it ends where it began", ErrPart)
	}
	if err := s.change(ctx, func(tx *sql.Tx) error {
		if err := still(ctx, tx, set); err != nil {
			return err
		}
		set.Parts, set.After, set.Whole, set.Files = part, next, next == "", set.Files+came
		return setComing(ctx, tx, set)
	}); err != nil {
		return err
	}
	return s.step("part received")
}

// nowhere begins the name of a line about a page that has no path. No path has
// this byte.
const nowhere = "\x00"

func checkFile(f *File) error {
	if !page.ValidID(f.Page) {
		f.Page = ""
	}
	switch {
	case strings.Contains(f.Path, "\x00") || f.Path != "" && (path.Clean("/"+f.Path) != "/"+f.Path) || f.Path == "" && (f.Page == "" || !f.Deleted):
		return fmt.Errorf("%w: %q is no path", ErrBytes, f.Path)
	case f.Deleted:
		f.Mode, f.Blob, f.Size, f.Text = "", "", 0, nil
		return nil
	case len(f.Blob) != 40:
		return fmt.Errorf("%w: %s has no id", ErrBytes, f.Path)
	case f.Text != nil && (int64(len(f.Text)) != f.Size || gitstore.BlobID(f.Text) != f.Blob):
		return fmt.Errorf("%w: %s", ErrBytes, f.Path)
	}
	if f.Text == nil && f.Blob == emptyBlob {
		f.Text = []byte{} // known without being sent: the file that keeps a folder
	}
	return nil
}

var emptyBlob = gitstore.BlobID(nil)

// inFolder says whether a file of the server's is written into the folder: a
// page, the settings of the space, and what keeps a folder that has no page.
// Everything else is only listed.
func inFolder(p, mode string) bool {
	if mode != "100644" && mode != "100755" {
		return false
	}
	return isPage(p) || strings.HasPrefix(p, ".petalbook/") || path.Base(p) == ".gitkeep"
}

// keepReplaced is how long the text of a page stays after a newer one of the
// server's took its place: somebody may have the page open, and a save on the
// old text is merged with it (engine/space, mergeBase).
const keepReplaced = 7 * 24 * time.Hour

// Waiting is the server's newer version of a file that is left alone here.
type Waiting struct {
	Page string // the id, "" for what is no page
	Path string // where the server has it; of one that is gone, where it is here
	// Commit is the server's commit it is from, and Blob its content ("" when it
	// is gone), which ReadBlobsByID has.
	Commit, Blob string
	Deleted      bool
	// Blocked: no unsent text is the reason but its name, which cannot be on
	// this disk beside another one, or is none here.
	Blocked bool
}

// Waiting are the files whose newer version was not taken in, by path and page.
func (s *Store) Waiting(ctx context.Context) (out []Waiting, err error) {
	err = s.use(ctx, func() error {
		all, err := allTheirs(ctx, s.db)
		if err != nil {
			return err
		}
		for k, t := range all {
			w := Waiting{Page: k.page(), Path: t.side.Path, Commit: t.side.Commit, Blob: t.side.Blob, Deleted: t.gone}
			w.Blocked = s.recs[k] == nil && s.held[k.fileName()] == nil && t.blocked
			out = append(out, w)
		}
		return nil
	})
	slices.SortFunc(out, func(a, b Waiting) int { return strings.Compare(a.Path+"\x00"+a.Page, b.Path+"\x00"+b.Page) })
	return out, err
}

// theirs is a line of that table.
type theirs struct {
	side    side
	gone    bool
	blocked bool
}

func allTheirs(ctx context.Context, q asker) (map[key]theirs, error) {
	rs, err := q.QueryContext(ctx, `SELECT key, path, mode, size, blob, commit_id, gone, blocked FROM theirs`)
	if err != nil {
		return nil, err
	}
	defer rs.Close()
	out := map[key]theirs{}
	for rs.Next() {
		var k key
		var t theirs
		if err := rs.Scan(&k, &t.side.Path, &t.side.Mode, &t.side.Size, &t.side.Blob, &t.side.Commit, &t.gone, &t.blocked); err != nil {
			return nil, scanned(err)
		}
		out[k] = t
	}
	return out, rs.Err()
}

// oneTheirs is the line of k, ok false when nothing waits for it.
func oneTheirs(ctx context.Context, q asker, k key) (t theirs, ok bool, err error) {
	err = q.QueryRowContext(ctx, `SELECT path, mode, size, blob, commit_id, gone, blocked FROM theirs WHERE key = ?`, k).
		Scan(&t.side.Path, &t.side.Mode, &t.side.Size, &t.side.Blob, &t.side.Commit, &t.gone, &t.blocked)
	if errors.Is(err, sql.ErrNoRows) {
		return theirs{}, false, nil
	}
	return t, err == nil, scanned(err)
}

func putTheirs(ctx context.Context, q asker, k key, t theirs) error {
	_, err := q.ExecContext(ctx, `INSERT OR REPLACE INTO theirs (key, path, mode, size, blob, commit_id, gone, blocked) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
		k, t.side.Path, t.side.Mode, t.side.Size, t.side.Blob, t.side.Commit, t.gone, t.blocked)
	return err
}

func dropTheirs(ctx context.Context, q asker, k key) error {
	_, err := q.ExecContext(ctx, `DELETE FROM theirs WHERE key = ?`, k)
	return err
}

// still fails when the set that is being received is another one by now: the
// database was built anew, and has nothing of it, or it is being placed.
func still(ctx context.Context, q asker, set comingSet) error {
	if now, err := getComing(ctx, q); err != nil {
		return err
	} else if now != set {
		return fmt.Errorf("%w: what came before is not here any more", ErrPart)
	}
	return nil
}
