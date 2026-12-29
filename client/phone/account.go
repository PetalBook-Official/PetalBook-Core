package phone

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/internal/osfile"
)

// The folder of an account, below Options.Dir under the id of the account:
//
//	local.db         the copies and their states, visits, drafts
//	accounts/<id>/   the id of this installation, and the attachments (cache/)
//	spaces/<space>/  the pages as files
//	state/<space>/   the index, and what the server has (copy.db)
//	unsent/<space>/  what is written here and not sent
//	kept/<space>/    files that were moved out of the way
//
// Signing out deletes it. First what is not sent is dealt with as the person
// chose, and nobody can write any more; cut off there, the account is as it was.
// Then come three steps, each of which may be cut off:
//
//	a mark in the folder       from now on it is only deleted, whoever opens it
//	another name for it        whatever is left of it is no account's any more, and
//	                           in nobody's way
//	all its files go
//
// Open and Forget finish what they find begun. An account that is open may delete
// the folder of another the same way (storage.go).

const (
	markName = "signed-out"
	// removedPrefix begins the name of a folder that is being deleted; the id of
	// the account follows, which has no "-", and a number when something is left of
	// an earlier one.
	removedPrefix = "removed-"
	// farewell bounds what the server is told at a sign-out.
	farewell = 3 * time.Second
)

// removeTree is spaces.RemoveAll, but for a test.
var removeTree = spaces.RemoveAll

// inUse are the folders that this process has open.
var (
	inUseMu sync.Mutex
	inUse   = map[string]bool{}
)

func claim(root string) bool {
	inUseMu.Lock()
	defer inUseMu.Unlock()
	if inUse[root] {
		return false
	}
	inUse[root] = true
	return true
}

func release(root string) {
	inUseMu.Lock()
	defer inUseMu.Unlock()
	delete(inUse, root)
}

// SignOut deletes everything that is kept of the account on this device, and
// closes the engine. how is what the person chose for what is not sent
// (copies.Leaving); to be sent, drafts are written to their pages first. Without a choice, and whenever something is left that the
// choice does not cover, it is copies.ErrUnsent: then, as after any error but one
// of the deleting itself, nothing was deleted and the engine goes on. exportTo is
// for copies.ExportFirst: a new folder outside of Options.Dir that the person can
// get at, since all else is deleted right after; it gets a folder for each space.
//
// The server is told if it answers within a few seconds, so Host still gives a
// token until SignOut returns. But for copies.SendFirst it needs no network. Once
// the deleting has begun an error only delays it, and is ErrLeft: the rest is
// deleted by the next Open of any account, or by Forget. An end of ctx before that
// ends the sign-out, and nothing is deleted. Until it returns, and the last space
// that was in use is closed, the account cannot be opened (ErrOpen), and a second
// SignOut is ErrClosed.
func (e *Engine) SignOut(ctx context.Context, how copies.Leaving, exportTo string) error {
	e.mu.Lock()
	if e.closed || e.leaving {
		e.mu.Unlock()
		return ErrClosed
	}
	e.leaving = true
	e.claims++
	e.mu.Unlock()
	defer e.letGo()
	if err := e.leave(ctx, how, exportTo); err != nil {
		e.mu.Lock()
		e.leaving = false
		e.mu.Unlock()
		return err
	}
	step("marked")
	short, cancel := context.WithTimeout(ctx, farewell)
	defer cancel()
	if err := e.Pause(short); err == nil {
		e.copies.LetGo(short, e.account)
	}
	step("told")
	// Whatever does not close in order is deleted all the same.
	last, stop := context.WithTimeout(context.WithoutCancel(ctx), farewell)
	defer stop()
	if err := e.Close(last); err != nil {
		e.opt.Logger.Warn("an account that is signed out did not close in order", "error", err)
	}
	step("closed")
	return left(removeAccount(e.root))
}

// leave settles what is not sent and marks the folder. After an error all is as
// it was.
func (e *Engine) leave(ctx context.Context, how copies.Leaving, exportTo string) error {
	if how == copies.ExportFirst {
		if err := e.outside(exportTo); err != nil {
			return err
		}
	}
	if how != copies.DiscardThem {
		if err := e.unlisted(); err != nil {
			return err
		}
	}
	if how == copies.SendFirst {
		for _, c := range e.copies.List() {
			if e.copies.MayWrite(c.ID) == nil && c.State != copies.StateMaking {
				e.commitDrafts(ctx, c.ID)
			}
		}
	}
	stay, err := e.copies.Leave(ctx, e.account, how, exportTo)
	if errors.Is(err, copies.ErrNoAccount) && len(e.copies.List()) == 0 {
		stay, err = func() {}, nil // cut off before it was noted: nothing is kept
	} else if err != nil {
		return err
	}
	step("settled")
	if err := ctx.Err(); err != nil {
		stay()
		return err
	}
	if err := mark(e.root); err != nil {
		os.Remove(filepath.Join(e.root, markName)) // or the next start would delete it
		stay()
		return err
	}
	e.mu.Lock()
	e.signingOut = true
	e.mu.Unlock()
	return nil
}

// outside refuses a folder for an export that would be deleted with an account.
func (e *Engine) outside(dir string) error {
	if !filepath.IsAbs(dir) {
		return errors.New("an export needs a folder")
	}
	// Of a folder that is not there yet, the one it will be made in counts.
	at := filepath.Clean(dir)
	for {
		if real, err := filepath.EvalSymlinks(at); err == nil {
			at = real
			break
		} else if !errors.Is(err, fs.ErrNotExist) || at == filepath.Dir(at) {
			return err
		}
		at = filepath.Dir(at)
	}
	if rel, err := filepath.Rel(filepath.Dir(e.root), at); err == nil && filepath.IsLocal(rel) {
		return errors.New("an export cannot go where the accounts are kept")
	}
	return nil
}

// unlisted is copies.ErrUnsent when there is something unsent, or kept, of a
// space that is in no list any more, as when local.db was lost.
func (e *Engine) unlisted() error {
	known := map[string]bool{}
	for _, c := range e.copies.List() {
		known[c.ID] = true
	}
	for _, name := range []string{"unsent", "kept"} {
		dir := filepath.Join(e.root, name)
		list, err := os.ReadDir(dir)
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		for _, d := range list {
			if known[d.Name()] {
				continue
			}
			if err := filepath.WalkDir(filepath.Join(dir, d.Name()), func(_ string, f fs.DirEntry, err error) error {
				if err == nil && !f.IsDir() {
					err = fmt.Errorf("%w: there is something of a space that is not known any more", copies.ErrUnsent)
				}
				return err
			}); err != nil {
				return err
			}
		}
	}
	return nil
}

// Forget is SignOut for an account that is not open. The server is not told, and
// nothing can be sent: copies.SendFirst is as no choice. What cannot be looked at
// counts as unsent, so that only copies.DiscardThem deletes a damaged account. It
// is ErrLeft while anything of a signed-out account of this person remains.
func Forget(ctx context.Context, dir, origin, person string, how copies.Leaving, exportTo string) error {
	origin, err := copies.ParseOrigin(origin, false)
	if err != nil {
		return err
	}
	if dir, err = filepath.EvalSymlinks(dir); errors.Is(err, fs.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	root := filepath.Join(dir, copies.AccountID(origin, person))
	if !claim(root) {
		return ErrOpen
	}
	held := true
	defer func() {
		if held {
			release(root)
		}
	}()
	rest, err := finishRemovals(dir, root, slog.New(slog.DiscardHandler))
	if err != nil {
		return err
	}
	if _, err := os.Lstat(root); errors.Is(err, fs.ErrNotExist) {
		return left(rest)
	} else if err != nil {
		return err
	}
	switch how {
	case copies.DiscardThem:
		if err := markGone(root); err != nil {
			return err
		}
		return left(errors.Join(rest, removeAccount(root)))
	case copies.SendFirst:
		how = copies.NotAsked
	}
	e, err := open(ctx, Options{Dir: dir, Origin: origin, Person: person, Host: nobody{}, CacheLimit: DefaultCacheLimit, Logger: slog.New(slog.DiscardHandler)}, root, false)
	if err != nil {
		return fmt.Errorf("%w, as far as can be said: %w", copies.ErrUnsent, err)
	}
	held = false // the engine gives it up
	if err := e.SignOut(ctx, how, exportTo); err != nil {
		last, stop := context.WithTimeout(context.WithoutCancel(ctx), farewell)
		defer stop()
		return errors.Join(err, e.Close(last))
	}
	return left(rest)
}

// markGone marks the folder of an account that the caller has claimed, to be
// deleted with all that is in it: from then on it counts as gone.
func markGone(root string) error {
	step("chosen")
	if err := mark(root); err != nil {
		return err
	}
	step("marked")
	return nil
}

// left is ErrLeft with what kept the files, nil for nothing.
func left(err error) error {
	if err == nil {
		return nil
	}
	return fmt.Errorf("%w: %w", ErrLeft, err)
}

// nobody is the Host of an account that is only looked at.
type nobody struct{}

func (nobody) Token(context.Context, bool) (string, error) { return "", ErrNotNow }

// mark says in the folder of an account that it is only to be deleted.
func mark(root string) error {
	f, err := os.OpenFile(filepath.Join(root, markName), os.O_CREATE|os.O_WRONLY, 0o600)
	if err != nil {
		return err
	}
	return errors.Join(f.Sync(), f.Close(), osfile.SyncDir(root))
}

func removeAccount(root string) error {
	away, err := setAside(root)
	if err != nil {
		return err
	}
	return removeTree(away)
}

// setAside gives the folder of a marked account the name of one that is being
// deleted. away is that name, "" when the folder still has its own.
func setAside(root string) (away string, err error) {
	dir := filepath.Dir(root)
	name := removedPrefix + filepath.Base(root)
	away = filepath.Join(dir, name)
	for n := 2; ; n++ { // a name that nothing is left of
		if _, err := os.Lstat(away); errors.Is(err, fs.ErrNotExist) {
			break
		} else if err != nil {
			return "", err
		}
		away = filepath.Join(dir, fmt.Sprintf("%s-%d", name, n))
	}
	if err := osfile.Rename(root, away); err != nil {
		return "", err
	}
	if err := osfile.SyncDir(dir); err != nil {
		return away, err
	}
	step("renamed")
	return away, nil
}

// finishRemovals ends the sign-outs that were cut short, but for those of
// accounts this process has open. mine is the one that the caller holds. rest is
// why something of a signed-out account of mine remains; what remains of others is
// only logged. err is that mine is signed out itself and could not even be renamed,
// so that it cannot be opened (ErrLeft), or that it cannot be known.
func finishRemovals(dir, mine string, log *slog.Logger) (rest, err error) {
	list, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	for _, d := range list {
		if !d.IsDir() {
			continue
		}
		p := filepath.Join(dir, d.Name())
		owner, remove := p, removeAccount
		if name, ok := strings.CutPrefix(d.Name(), removedPrefix); ok {
			name, _, _ = strings.Cut(name, "-")
			owner, remove = filepath.Join(dir, name), removeTree
		} else if _, err := os.Lstat(filepath.Join(p, markName)); errors.Is(err, fs.ErrNotExist) {
			continue
		} else if err != nil {
			if p == mine {
				return nil, err
			}
			log.Warn("it cannot be seen whether an account is signed out", "error", err)
			continue
		}
		if owner != mine && !claim(owner) {
			continue // it is open, or its sign-out is under way
		}
		failed := remove(p)
		if owner != mine {
			release(owner)
		}
		if failed == nil {
			continue
		}
		log.Warn("not all files of an account that is signed out could be deleted; the next start tries again", "error", failed)
		if owner == mine {
			rest = errors.Join(rest, failed)
		}
	}
	if _, err := os.Lstat(filepath.Join(mine, markName)); err == nil {
		return nil, fmt.Errorf("%w: %w", ErrLeft, rest)
	} else if !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	return rest, nil
}

// step, a test's, is told where a sign-out is.
var step = func(string) {}
