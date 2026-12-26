package space

import (
	"context"
	"errors"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/internal/osfile"
)

// The parts of the committer and of Open for a space kept without a repository
// (gitstore.Keeper): each transaction of the journal is noted in the store
// before a file is touched, and its noting is ended, on the disk, before it is
// answered.

// keptTxs is what the committer knows of the transactions noted in the store.
type keptTxs struct {
	keep gitstore.Keeper // nil in a space with a repository
	open map[uint64]gitstore.Noting
	// left are transactions whose files may be written in part, or whose end is
	// not on the disk: no change is made before they are put right.
	left map[uint64]leftTx
	// told is Space.OnKept's.
	told func()
}

// leftTx is a transaction to put right: made whole, or, with undo, taken back
// and given up in the journal.
type leftTx struct {
	n    gitstore.Noting // nil when nothing is noted of it
	undo bool
}

func newKeptTxs(st gitstore.Store) keptTxs {
	k, _ := st.(gitstore.Keeper)
	return keptTxs{keep: k, open: map[uint64]gitstore.Noting{}, left: map[uint64]leftTx{}}
}

// noted are the files of a transaction for the store. The folder of a move is
// none: its files are there one by one.
func noted(recs []jrec, tx uint64, read func(r jrec) ([]byte, error)) []gitstore.Noted {
	var out []gitstore.Noted
	for _, r := range recs {
		if r.Op != "p" || r.Tx != tx || r.Dir {
			continue
		}
		n := gitstore.Noted{Path: r.Path, From: r.From, ID: r.Rev, Old: r.Old}
		if !r.Ref && r.Rev != "" {
			n.Data = func() ([]byte, error) { return read(r) }
		} else if r.Ref {
			n.Size = r.Size
		}
		out = append(out, n)
	}
	return out
}

// contentGone is the first of the files whose content the journal had and has no
// more, as its staged file is not there or holds something else, or that did not
// get its name before the stop (Noted.Size).
func contentGone(root string, files []gitstore.Noted) (string, error) {
	for _, f := range files {
		if f.Data == nil {
			if f.Size > 0 && revOf(filepath.Join(root, filepath.FromSlash(f.Path))) != f.ID {
				return f.Path, errors.New("the file had not got its name")
			}
			continue
		}
		data, err := f.Data()
		if err == nil && gitstore.BlobID(data) != f.ID {
			return f.Path, errors.New("the content does not match the record")
		} else if errors.Is(err, fs.ErrNotExist) || errors.Is(err, io.EOF) || errors.Is(err, io.ErrUnexpectedEOF) {
			return f.Path, err
		}
	}
	return "", nil
}

var errPutRight = errors.New("a change before this one is not in place yet")

// mayNote refuses a change while one before it is not in place. Hold mu.
func (c *committer) mayNote() error {
	if len(c.kept.left) > 0 {
		return unavailable(errPutRight, "the space is being put right after a change that was cut short; try again in a minute")
	}
	return nil
}

// note notes the transaction tx, just journaled, in the store. Hold mu.
func (c *committer) note(tx uint64, b *txBuild) error {
	k := &c.kept
	if k.keep == nil {
		return nil
	}
	read, done := b.reader()
	defer done()
	n, err := k.keep.Note(context.Background(), noted(b.files(), tx, read))
	if err != nil {
		if n != nil {
			k.left[tx] = leftTx{n, true}
		}
		return err
	}
	k.open[tx] = n
	return nil
}

// giveUp says in the journal that tx, which was refused, is not to be made. While
// that cannot be said no other change is made: the next start would make this one
// over it. Hold mu.
func (c *committer) giveUp(tx uint64, why error) {
	l, left := c.kept.left[tx]
	if left && l.n != nil {
		return // its noting is taken back first (mend)
	}
	if err := c.j.append([]jrec{{Op: "k", Tx: tx}}); err != nil {
		c.log.Error("a change that failed is in the journal, and may be made at the next start", "transaction", tx, "error", errors.Join(why, err))
		if c.kept.keep != nil {
			c.kept.left[tx] = leftTx{undo: true}
		}
	}
}

// abortKept is Abort and AbortAll of a space kept without a repository: what was
// noted is taken back, and then the journal says so.
func (c *committer) abortKept(txs ...uint64) {
	k := &c.kept
	c.mu.Lock()
	defer c.mu.Unlock()
	for _, tx := range txs {
		delete(c.txs, tx)
		if n := k.open[tx]; n != nil {
			delete(k.open, tx)
			if err := n.Undo(context.Background()); err != nil {
				c.log.Error("a change that failed could not be taken back yet", "transaction", tx, "error", err)
				k.left[tx] = leftTx{n, true}
			}
		}
		c.giveUp(tx, nil)
	}
}

// noteDone ends the noting of tx: its files are written. What cannot be put on
// the disk now is before the next change (mend); what was answered is in the
// records either way.
func (c *committer) noteDone(tx uint64) {
	k := &c.kept
	c.mu.Lock()
	defer c.mu.Unlock()
	n := k.open[tx]
	delete(k.open, tx)
	if n == nil {
		return
	}
	err := n.Done(context.Background())
	if err == nil {
		// On the disk: the server's text may be next to come here, and the next
		// start must not bring this one back over it.
		err = c.j.append([]jrec{{Op: "a", Tx: tx}})
	}
	if err != nil {
		c.log.Error("a change is not in place on the disk yet; it is put right before the next one", "transaction", tx, "error", err)
		k.left[tx] = leftTx{n, false}
	}
	if k.told != nil {
		k.told() // it is in the records either way
	}
}

// OnKept sets what is told of every change of a space kept without a repository
// once it is noted for good; not of what the space takes in. f runs under the
// space's lock and must return quickly. nil removes it.
func (s *Space) OnKept(f func()) {
	if s.cm == nil {
		return
	}
	s.cm.mu.Lock()
	defer s.cm.mu.Unlock()
	s.cm.kept.told = f
}

// leave keeps tx for mend: its writing stopped part way. Hold mu.
func (c *committer) leave(tx uint64) {
	if n := c.kept.open[tx]; n != nil {
		delete(c.kept.open, tx)
		c.kept.left[tx] = leftTx{n, false}
	}
}

// mend puts right what the changes before left undone. Call it under the space's
// lock, before a change takes a name or writes anything. moved are the files that
// were not as they should be, also with an error.
func (c *committer) mend(ctx context.Context) (moved []string, err error) {
	if c == nil || c.kept.keep == nil {
		return nil, nil
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if len(c.kept.left) == 0 && !c.kept.keep.Unsound() {
		return nil, nil
	}
	for tx, l := range c.kept.left {
		if !l.undo {
			continue
		}
		if l.n != nil {
			if err := l.n.Undo(ctx); err != nil {
				return nil, err
			}
		}
		if err := c.j.append([]jrec{{Op: "k", Tx: tx}}); err != nil {
			return nil, err
		}
		delete(c.kept.left, tx)
	}
	if moved, err = c.kept.keep.PutRight(ctx); err != nil {
		return moved, err
	}
	for tx, l := range c.kept.left {
		if err := l.n.Done(ctx); err != nil {
			return moved, err
		}
		if err := c.j.append([]jrec{{Op: "a", Tx: tx}}); err != nil {
			return moved, err
		}
		delete(c.kept.left, tx)
		if c.kept.told != nil {
			c.kept.told()
		}
	}
	return moved, nil
}

// recoverKept finishes what a stop left of a space kept without a repository:
// the open transactions of the journal are noted again, the files are made what
// the records say, and the journal is emptied. The journal's new texts win over
// whatever the files hold: nobody else writes them. An error leaves everything
// for the next start.
func recoverKept(ctx context.Context, keep gitstore.Keeper, h *healer, root string, recs []jrec, jrn *journal, log *slog.Logger) error {
	over := map[uint64]bool{}
	for _, r := range recs {
		if r.Op == "a" || r.Op == "k" {
			over[r.Tx] = true
		}
	}
	jrn.flushName = true
	// Names that were taken for a change that was not journaled are given back,
	// and folder moves finished or taken back, as in every space. No file is
	// written yet (Ref): what the server has may have to be read from them.
	names := slices.Clone(recs)
	for i, r := range names {
		names[i].Ref = r.Ref || r.Op == "p" && !r.Dir
	}
	recoverJournal(h, root, names)
	takeBackCopies(root, recs)
	var open []gitstore.Noted
	for _, r := range recs {
		if r.Op == "x" && !over[r.Tx] {
			open = append(open, noted(recs, r.Tx, jrec.content)...)
		}
	}
	if err := keep.Begin(ctx, open); err != nil {
		return err
	}
	var notings []gitstore.Noting
	var ends []jrec
	for _, r := range recs {
		if r.Op != "x" || over[r.Tx] {
			continue
		}
		files := noted(recs, r.Tx, jrec.content)
		if p, err := contentGone(root, files); err != nil {
			// Damage of the disk, or an upload that was cut short. It was not
			// answered, and trying again gives nothing: the space opens without it.
			log.Error("a change an earlier run journaled cannot be finished; it is given up", "path", p, "transaction", r.Tx, "error", err)
			ends = append(ends, jrec{Op: "k", Tx: r.Tx})
			continue
		}
		n, err := keep.Note(ctx, files)
		if err != nil {
			return err
		}
		notings = append(notings, n)
		ends = append(ends, jrec{Op: "a", Tx: r.Tx})
		// What the change was to take away goes, and is not kept as a file
		// nobody knows.
		for _, f := range files {
			at := filepath.Join(root, filepath.FromSlash(f.Path))
			if f.From != "" {
				dropOldName(filepath.Join(root, filepath.FromSlash(f.From)), at, f.Old)
			} else if f.ID == "" && f.Old != "" && revOf(at) == f.Old {
				os.Remove(at)
			}
		}
	}
	moved, err := keep.PutRight(ctx)
	if err != nil {
		return err
	}
	for _, n := range notings {
		if err := n.Done(ctx); err != nil {
			return err
		}
	}
	if len(moved) > 0 || len(notings) > 0 {
		log.Info("finished what an earlier run left of the space", "changes", len(notings), "files", len(moved))
	}
	if len(recs) == 0 {
		return osfile.SyncDir(filepath.Dir(jrn.path)) // it may just have been made
	}
	// They are over in this journal too, before a shorter one takes its place:
	// were this one to come back, they would be made again over later changes.
	if err := jrn.append(ends); err != nil {
		return err
	}
	return jrn.trim(jrn.lastSeq(), nil)
}

// takeBackCopies gives back the names moves took ("mr") that recoverJournal does
// not know for second names of their pages, as they are copies: Android gives
// apps no hard links, and a backup that is put back has none. Only where nobody
// else writes files: elsewhere the copy may be a person's. It holds what the page
// at its old place holds, so no text goes with it.
func takeBackCopies(root string, recs []jrec) {
	given := map[uint64]bool{}
	for _, r := range recs {
		if r.Op == "k" {
			given[r.Tx] = true
		}
	}
	written := map[string]bool{} // by a transaction after the record looked at
	for _, r := range slices.Backward(recs) {
		switch {
		case r.Op == "p" && !given[r.Tx]:
			written[r.Path] = true
		case r.Op == "mr" && !written[r.To] && fs.ValidPath(r.From) && fs.ValidPath(r.To) && !strings.EqualFold(r.From, r.To):
			from, to := filepath.Join(root, filepath.FromSlash(r.From)), filepath.Join(root, filepath.FromSlash(r.To))
			if fi, err := os.Lstat(to); err != nil || !fi.Mode().IsRegular() || !listedPath(from) || !listedPath(to) {
				continue
			}
			// One file under both names is no copy: a file system can take two ways to write a name for the same.
			was, err := os.Lstat(from)
			if now, e := os.Lstat(to); err != nil || e != nil || os.SameFile(was, now) {
				continue
			}
			if id := revOf(from); id != "" && revOf(to) == id {
				os.Remove(to)
			}
		}
	}
}
