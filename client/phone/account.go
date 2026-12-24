package phone

import (
	"context"
	"errors"
	"io/fs"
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
// Signing out deletes it, in three steps, each of which may be cut off:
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

// SignOut deletes everything that is kept of the account on this device, also
// what is not sent, and closes the engine. The server is told if it answers
// within a few seconds, so Host still gives a token until SignOut returns. It
// needs no network. After an error the rest is deleted by the next Open of any
// account, or by Forget. Until it returns the account cannot be opened (ErrOpen),
// and a second SignOut is ErrClosed.
func (e *Engine) SignOut(ctx context.Context) error {
	e.mu.Lock()
	if e.closed || e.signingOut {
		e.mu.Unlock()
		return ErrClosed
	}
	e.signingOut = true
	e.claims++
	e.mu.Unlock()
	defer e.letGo()
	if err := mark(e.root); err != nil {
		e.mu.Lock()
		e.signingOut = false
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

// Forget is SignOut for an account that is not open. The server is not told.
func Forget(dir, origin, person string) error {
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
	defer release(root)
	if err := finishRemovals(dir, root); err != nil {
		return err
	}
	if _, err := os.Lstat(root); errors.Is(err, fs.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	if err := mark(root); err != nil {
		return err
	}
	return removeAccount(root)
}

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
