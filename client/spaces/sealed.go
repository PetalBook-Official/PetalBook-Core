package spaces

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

// The spaces of a phone's own pages (ServiceOptions.Sealed). Their folders are the
// truth, and the registry is a list of them: a folder that is in no list, as when the
// registry was lost, is a space again at the next start. So a space that is removed
// loses its folder first:
//
//	another name for its folder   from now on it is only deleted, whoever finds it
//	its row in the registry goes
//	its state, and what is kept of it, go, and its files
//	what is kept of it elsewhere goes (ServiceOptions.Forget)
//	the folder with the other name goes, last, as it says that there is more to do
//
// Each step may be cut off, and Recover finishes what it finds begun. A space that is
// being made has a file beside its folder until it is complete, right before it is in the
// registry, so that a half one, which nobody was told of, does not become a space.

const (
	// removedPrefix begins the name of the folder of a space that is being deleted; the
	// id follows.
	removedPrefix = ".removed-"
	// makingPrefix begins the name of the file beside a space that is being made.
	makingPrefix = ".making-"
)

func (s *Service) removedDir(id string) string {
	return filepath.Join(s.opt.Layout.SpacesDir(), removedPrefix+id)
}

// makingFile is there while a space is made.
func (s *Service) makingFile(id string) string {
	return filepath.Join(s.opt.Layout.SpacesDir(), makingPrefix+id)
}

// beginMaking makes the folder of a new space. It is on the disk before the registry
// knows of it.
func (s *Service) beginMaking(id, root string) error {
	if err := os.MkdirAll(filepath.Dir(root), 0o755); err != nil {
		return err
	}
	if err := os.WriteFile(s.makingFile(id), nil, 0o600); err != nil {
		return err
	}
	if err := os.Mkdir(root, 0o755); err != nil {
		return err
	}
	return osfile.SyncDir(filepath.Dir(root))
}

// dropHalf deletes what is there of a space whose making was cut short, unless it is
// one: it is in the registry, or, when that was lost, has a page or something kept.
// Older versions alone do not count: the store may have some from the making.
func (s *Service) dropHalf(id string) error {
	root := s.opt.Layout.Root(Entry{ID: id})
	_, whole := s.reg.Get(id)
	if !whole {
		var err error
		if whole, err = hasPages(root); err != nil {
			return err
		}
	}
	if !whole {
		list, err := os.ReadDir(s.opt.Layout.KeptDir(id))
		if err != nil && !errors.Is(err, fs.ErrNotExist) {
			return err
		}
		whole = slices.ContainsFunc(list, func(d fs.DirEntry) bool { return !strings.HasPrefix(d.Name(), "versions.db") })
	}
	if !whole {
		if err := errors.Join(RemoveAll(s.opt.Layout.StateDir(id)), RemoveAll(s.opt.Layout.KeptDir(id)), RemoveAll(root)); err != nil {
			return err
		}
	}
	return s.endMaking(id)
}

// endMaking takes the mark of a space that is whole, or gone, away.
func (s *Service) endMaking(id string) error {
	if err := os.Remove(s.makingFile(id)); err != nil {
		return err
	}
	return osfile.SyncDir(s.opt.Layout.SpacesDir())
}

func exists(name string) bool {
	_, err := os.Lstat(name)
	return err == nil
}

// removeSealed removes a space that is retired. An error says that nothing was
// removed, or, for want of room for the registry, that the next start goes on; the
// space cannot be opened then. Called with mu held.
func (s *Service) removeSealed(ctx context.Context, e Entry) (promoted string, err error) {
	away := s.removedDir(e.ID)
	err = RemoveAll(away)
	if err == nil {
		err = osfile.Rename(s.opt.Layout.Root(e), away)
	}
	if errors.Is(err, fs.ErrNotExist) { // the folder was lost before
		err = os.MkdirAll(away, 0o755)
	}
	if err != nil {
		s.mgr.Restore(e.ID)
		return "", err
	}
	if err := osfile.SyncDir(s.opt.Layout.SpacesDir()); err != nil {
		s.log.Warn("the removal of a space may have to be asked for again after a power cut", "space", e.ID, "error", err)
	}
	s.step("renamed")
	return s.finishRemoval(context.WithoutCancel(ctx), e.ID)
}

// finishRemoval goes on with a removal from where the folder has its other name. The
// space must be retired, and is served again never: only its id is let go of.
func (s *Service) finishRemoval(ctx context.Context, id string) (promoted string, err error) {
	away := s.removedDir(id)
	// The folder itself stays: it says that there is more to do.
	files := func() (err error) {
		list, _ := os.ReadDir(away)
		for _, f := range list {
			err = errors.Join(err, RemoveAll(filepath.Join(away, f.Name())))
		}
		return errors.Join(err, RemoveAll(s.opt.Layout.StateDir(id)), RemoveAll(s.opt.Layout.KeptDir(id)))
	}
	if promoted, err = s.reg.Delete(ctx, id); err != nil && !errors.Is(err, ErrNotFound) {
		// A full disk takes no change of the registry either: the files make room for it.
		s.log.Warn("a removed space could not be taken off the list before its files", "space", id, "error", err)
		if err := files(); err != nil {
			s.log.Debug("before the second try", "error", err)
		}
		if promoted, err = s.reg.Delete(ctx, id); err != nil && !errors.Is(err, ErrNotFound) {
			return "", fmt.Errorf("the space is removed, but is still in the list until the next start: %w", err)
		}
	}
	s.step("forgotten")
	s.mgr.Restore(id)
	err = files()
	if err == nil {
		s.step("state gone")
		if s.opt.Forget != nil {
			err = s.opt.Forget(ctx, id)
		}
	}
	if err == nil {
		s.step("all gone")
		err = RemoveAll(away)
	}
	if err != nil {
		s.log.Warn("not all of a removed space could be deleted; the next start tries again", "space", id, "error", err)
	}
	return promoted, nil
}

// Recover puts the registry in line with the folders, before any space is served:
// removals that were cut short are finished, spaces that were half made are deleted,
// and a folder that is not in the registry is registered, with the name and the inbox its files say. left is how many could not
// be registered: their files stay as they are, and the next start tries again. err is
// that the disk has no room, or that the folders cannot be listed.
func (s *Service) Recover(ctx context.Context) (left int, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	list, err := os.ReadDir(s.opt.Layout.SpacesDir())
	if errors.Is(err, fs.ErrNotExist) {
		return 0, nil
	} else if err != nil {
		return 0, err
	}
	var lost []string
	half := map[string]bool{}
	for _, d := range list {
		if id, ok := strings.CutPrefix(d.Name(), makingPrefix); ok && page.ValidID(id) {
			if err := s.dropHalf(id); err != nil {
				s.log.Warn("a space that was half made could not be deleted; the next start tries again", "space", id, "error", err)
				half[id] = true
			}
		}
	}
	for _, d := range list {
		if id, ok := strings.CutPrefix(d.Name(), removedPrefix); ok && page.ValidID(id) {
			if err := s.mgr.Retire(ctx, id); err != nil {
				return 0, err
			}
			if _, err := s.finishRemoval(ctx, id); err != nil {
				s.log.Warn("a removed space is still in the list", "space", id, "error", err)
			}
			continue
		}
		if _, ok := s.reg.Get(d.Name()); ok || !d.IsDir() || !page.ValidID(d.Name()) || half[d.Name()] || !exists(filepath.Join(s.opt.Layout.SpacesDir(), d.Name())) {
			continue
		}
		lost = append(lost, d.Name())
	}
	// The first of them may become the space with the preferences: the one that has
	// some, else the oldest.
	slices.SortFunc(lost, func(a, b string) int {
		pa, pb := s.hasPrefs(a), s.hasPrefs(b)
		switch {
		case pa && !pb:
			return -1
		case pb && !pa:
			return 1
		}
		return strings.Compare(a, b)
	})
	for _, id := range lost {
		root := s.opt.Layout.Root(Entry{ID: id})
		if _, err := s.makeAndRegister(ctx, Entry{ID: id, Created: s.madeAt(root)}, false, true); err != nil {
			if filestore.NoRoom(err) {
				return 0, err
			}
			left++
			s.log.Error("a space that is in no list could not be opened; the next start tries again", "space", id, "error", err)
			continue
		}
		s.log.Warn("a space that was in no list is in it again", "space", id)
	}
	return left, nil
}

func (s *Service) hasPrefs(id string) bool {
	return exists(filepath.Join(s.opt.Layout.Root(Entry{ID: id}), ".petalbook", "prefs.yml"))
}

// madeAt is about when a space was made: no file says it.
func (s *Service) madeAt(root string) time.Time {
	at := s.now()
	for _, name := range []string{root, filepath.Join(root, ".petalbook")} {
		if fi, err := os.Stat(name); err == nil && fi.ModTime().Before(at) {
			at = fi.ModTime()
		}
	}
	return at
}

// hasPages says whether a folder has a page.
func hasPages(root string) (bool, error) {
	err := filepath.WalkDir(root, func(_ string, d fs.DirEntry, err error) error {
		if err == nil && !d.IsDir() && strings.HasSuffix(d.Name(), ".md") {
			return errPage
		}
		return err
	})
	if errors.Is(err, errPage) {
		return true, nil
	} else if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	return false, err
}

var errPage = errors.New("there is a page")

// step, a test's, is told where a making or a removal is.
func (s *Service) step(name string) {
	if s.opt.Step != nil {
		s.opt.Step(name)
	}
}
