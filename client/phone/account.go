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
//	another name for it        whatever is left of it is no account's any more
//	all its files go
//
// Open and Forget finish what they find begun.

const (
	markName = "signed-out"
	// removedPrefix begins the name of a folder that is being deleted. The id of
	// an account has no such character.
	removedPrefix = "removed-"
	// farewell bounds what the server is told at a sign-out.
	farewell = 3 * time.Second
)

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
// the deleting has begun an error only delays it: the rest is deleted by the next
// Open of any account, or by Forget. Until it returns the account cannot be opened
// (ErrOpen), and a second SignOut is ErrClosed.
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
	return removeAccount(e.root)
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
// counts as unsent, so that only copies.DiscardThem deletes a damaged account.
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
	if err := finishRemovals(dir, root); err != nil {
		return err
	}
	if _, err := os.Lstat(root); errors.Is(err, fs.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	switch how {
	case copies.DiscardThem:
		if err := mark(root); err != nil {
			return err
		}
		return removeAccount(root)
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
	return nil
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
	dir := filepath.Dir(root)
	away := filepath.Join(dir, removedPrefix+filepath.Base(root))
	if err := spaces.RemoveAll(away); err != nil {
		return err
	}
	if err := osfile.Rename(root, away); err != nil {
		return err
	}
	if err := osfile.SyncDir(dir); err != nil {
		return err
	}
	step("renamed")
	return spaces.RemoveAll(away)
}

// finishRemovals ends the sign-outs that were cut short, but for those of
// accounts this process has open. mine is the one that the caller holds.
func finishRemovals(dir, mine string) error {
	list, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	var failed error
	for _, d := range list {
		p := filepath.Join(dir, d.Name())
		if !d.IsDir() {
			continue
		}
		if name, ok := strings.CutPrefix(d.Name(), removedPrefix); ok {
			if owner := filepath.Join(dir, name); owner != mine && !claim(owner) {
				continue // its sign-out is under way
			} else if owner != mine {
				defer release(owner)
			}
			failed = errors.Join(failed, spaces.RemoveAll(p))
			continue
		}
		if _, err := os.Lstat(filepath.Join(p, markName)); errors.Is(err, fs.ErrNotExist) {
			continue
		} else if err != nil {
			failed = errors.Join(failed, err)
			continue
		}
		if p != mine {
			if !claim(p) {
				continue
			}
			defer release(p)
		}
		failed = errors.Join(failed, removeAccount(p))
	}
	return failed
}

// step, a test's, is told where a sign-out is.
var step = func(string) {}
