package spaces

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
	"unicode/utf8"

	"petalbook.app/core/engine/locale"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/osfile"
)

// Errors of the service besides the registry's. Callers compare with
// errors.Is or errors.As.
var (
	// ErrExternalPath: the files of a space kept in a folder the person owns
	// are not the engine's to delete.
	ErrExternalPath = errors.New("the space's folder is the person's own, not the engine's to delete")
)

// InvalidError is a request the engine refuses for what it asks, with the
// reason in words for the person.
type InvalidError struct{ Msg string }

func (e *InvalidError) Error() string { return e.Msg }

func invalid(format string, a ...any) error { return &InvalidError{Msg: fmt.Sprintf(format, a...)} }

// Layout is where a data directory keeps things:
//
//	<dir>/.petalbook-lock    held while an engine runs (client/datalock)
//	<dir>/local.db          the registry and the person's state
//	<dir>/spaces/<id>/      spaces the engine made
//	<dir>/state/<id>/       index and journal of a space, never inside its folder
//	<dir>/kept/<id>/        what of a space cannot be made again (on a phone)
type Layout struct{ Dir string }

// SpacesDir is the folder of the spaces the engine made.
func (l Layout) SpacesDir() string { return filepath.Join(l.Dir, "spaces") }

// StateRoot is the folder that holds the state folders.
func (l Layout) StateRoot() string { return filepath.Join(l.Dir, "state") }

// StateDir is where a space's index and journal are kept.
func (l Layout) StateDir(id string) string { return filepath.Join(l.StateRoot(), id) }

// KeptDir is where a space without Git has its older versions, and what was taken
// out of it and may come back.
func (l Layout) KeptDir(id string) string { return filepath.Join(l.Dir, "kept", id) }

// Root is the folder of a space: its own place under the data directory, or
// the folder that was adopted.
func (l Layout) Root(e Entry) string {
	if e.Path != "" {
		return e.Path
	}
	return filepath.Join(l.SpacesDir(), e.ID)
}

// Managed says whether the engine made the folder of a space, and so may
// delete it when asked to.
func (l Layout) Managed(e Entry) bool { return e.Path == "" }

// ServiceOptions configures a Service.
type ServiceOptions struct {
	Layout   Layout
	Registry *Registry
	Manager  *Manager
	// Make opens a space for the first time: it makes the folder a space (the
	// repository, space.yml) with the name of the entry when that is not "".
	// The service closes it again at once.
	Make Opener
	// Sealed says that nobody but the app can get at the folders, as on a phone, and
	// that the pages are nowhere else (sealed.go): there are no adopted folders and no
	// paths to show, removing a space always deletes its files, and Recover is called
	// before the first request.
	Sealed bool
	// Forget, with Sealed, deletes what is kept of a removed space elsewhere (its
	// to-dos). It is called again, by the next Recover, until it succeeds.
	Forget func(ctx context.Context, id string) error
	// Inbox is the inbox of a space made without one (userstate's default when "").
	Inbox string
	// RemoveWait is how long removing a space waits for its users (30 s when 0).
	RemoveWait time.Duration
	// Now is the clock (time.Now when nil).
	Now    func() time.Time
	Logger *slog.Logger
	// Step, a test's, is told where a making, or a removal with Sealed, is.
	Step func(name string)
}

// Service makes, renames and removes the spaces of a data directory. The
// manager opens them; the registry says which there are. Changes are one at a
// time. It is safe for concurrent use.
type Service struct {
	opt ServiceOptions
	reg *Registry
	mgr *Manager
	now func() time.Time
	log *slog.Logger
	mu  sync.Mutex
}

// NewService returns the service of a data directory.
func NewService(opt ServiceOptions) *Service {
	if opt.Registry == nil || opt.Manager == nil || opt.Make == nil {
		panic("spaces: a service needs a registry, a manager and an opener")
	}
	if opt.RemoveWait <= 0 {
		opt.RemoveWait = 30 * time.Second
	}
	if opt.Inbox == "" {
		opt.Inbox = locale.WordsFor("", "").Inbox
	}
	s := &Service{opt: opt, reg: opt.Registry, mgr: opt.Manager, now: opt.Now, log: opt.Logger}
	if s.now == nil {
		s.now = time.Now
	}
	if s.log == nil {
		s.log = slog.Default()
	}
	return s
}

// Layout is where the data directory keeps things.
func (s *Service) Layout() Layout { return s.opt.Layout }

// Sealed is ServiceOptions.Sealed.
func (s *Service) Sealed() bool { return s.opt.Sealed }

// Root is the folder of an entry.
func (s *Service) Root(e Entry) string { return s.opt.Layout.Root(e) }

// cleanName checks and trims a display name.
func cleanName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", invalid("The name must not be empty.")
	}
	if utf8.RuneCountInString(name) > space.MaxNameRunes || strings.ContainsAny(name, "\r\n") {
		return "", invalid("The name must be one line of at most %d characters.", space.MaxNameRunes)
	}
	return name, nil
}

func cleanInbox(inbox string) (string, error) {
	if err := space.ValidInbox(inbox); err != nil {
		return "", invalid("%s", strings.TrimSuffix(err.Error(), "."))
	}
	return inbox, nil
}

// newID makes an id no registered space and no folder of the engine has.
// Called with mu held.
func (s *Service) newID() string {
	for {
		id := page.NewID(s.now())
		if _, taken := s.reg.Get(id); taken {
			continue
		}
		if _, err := os.Lstat(s.opt.Layout.Root(Entry{ID: id})); err == nil {
			continue // an orphan folder of an earlier run: never touched
		}
		return id
	}
}

// Create makes a space in its own place under the data directory.
func (s *Service) Create(ctx context.Context, name, inbox string) (Entry, error) {
	return s.create(ctx, name, inbox, nil)
}

// CreateFrom makes a space in its own place under the data directory out of
// what fill puts in the folder before it is opened for the first time (a clone
// of a repository). fill is given the id and the folder and returns the name
// the space is to have ("" leaves it to what the folder says, or the default).
// The name given here is optional.
func (s *Service) CreateFrom(ctx context.Context, name, inbox string, fill func(ctx context.Context, id, root string) (string, error)) (Entry, error) {
	return s.create(ctx, name, inbox, fill)
}

func (s *Service) create(ctx context.Context, name, inbox string, fill func(ctx context.Context, id, root string) (string, error)) (Entry, error) {
	var err error
	if fill == nil || strings.TrimSpace(name) != "" {
		if name, err = cleanName(name); err != nil {
			return Entry{}, err
		}
	}
	explicit := inbox != ""
	if !explicit {
		inbox = s.opt.Inbox
	}
	if inbox, err = cleanInbox(inbox); err != nil {
		return Entry{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	e := Entry{ID: s.newID(), Name: name, Inbox: inbox, Created: s.now()}
	id, root := e.ID, s.opt.Layout.Root(e)
	undo := func() {
		os.RemoveAll(s.opt.Layout.StateDir(id))
		RemoveAll(root)
		if s.opt.Sealed {
			os.RemoveAll(s.opt.Layout.KeptDir(id))
			os.Remove(s.makingFile(id))
		}
	}
	if s.opt.Sealed {
		err = s.beginMaking(id, root)
	} else {
		err = os.MkdirAll(root, 0o755)
	}
	if err != nil {
		undo()
		return Entry{}, err
	}
	if fill != nil {
		given, err := fill(ctx, id, root)
		if err != nil {
			undo()
			return Entry{}, err
		}
		if e.Name, err = optionalName(given); err != nil {
			undo()
			return Entry{}, err
		}
	}
	// What a space that came with its files (a copy of a repository) says is its
	// inbox; the engine's word is for a space that has none of its own.
	e, err = s.makeAndRegister(ctx, e, explicit, fill != nil)
	if err != nil {
		undo()
		return Entry{}, err
	}
	return e, nil
}

// optionalName is cleanName for a name that may be empty.
func optionalName(name string) (string, error) {
	if strings.TrimSpace(name) == "" {
		return "", nil
	}
	return cleanName(name)
}

// makeAndRegister opens the folder of e once, so that it is a space, closes it,
// and enters it in the registry with the name the space has. The inbox is the
// space's own when its space.yml says (a key wins over what was asked for).
// With no key the space is new here: e.Inbox is used and written (a space made
// by the engine writes it unless it is Inbox; one that was asked for is always
// written), except for a space that came with its files (existing: an adopted
// folder, a copy of a repository) that nothing asked for, which is Inbox and
// is left as it is.
func (s *Service) makeAndRegister(ctx context.Context, e Entry, explicit, existing bool) (Entry, error) {
	sp, err := s.opt.Make(ctx, e)
	if err != nil {
		return Entry{}, err
	}
	e.Name = sp.Name()
	switch own, has := sp.Inbox(); {
	case has:
		e.Inbox = own
	case existing && !explicit:
		e.Inbox = space.DefaultInbox
	case explicit || e.Inbox != space.DefaultInbox:
		if err := sp.SetInbox(space.Author{}, e.Inbox); err != nil {
			sp.Close()
			return Entry{}, err
		}
	}
	if err := sp.Close(); err != nil {
		return Entry{}, err
	}
	if s.opt.Sealed && exists(s.makingFile(e.ID)) {
		// It is complete: a finished space never has the mark of a half one.
		if err := s.endMaking(e.ID); err != nil {
			return Entry{}, err
		}
	}
	s.step("made")
	return s.reg.Insert(ctx, e)
}

// Adopt makes the folder at path a space, as it is: the engine makes it a Git
// repository and writes .petalbook/ in it if it has neither. name and inbox
// are optional (the space's own name, else the default).
func (s *Service) Adopt(ctx context.Context, path, name, inbox string) (Entry, error) {
	if strings.TrimSpace(name) != "" {
		var err error
		if name, err = cleanName(name); err != nil {
			return Entry{}, err
		}
	}
	explicit := inbox != ""
	if !explicit {
		inbox = s.opt.Inbox
	}
	inbox, err := cleanInbox(inbox)
	if err != nil {
		return Entry{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	resolved, err := s.checkAdoptPath(path)
	if err != nil {
		return Entry{}, err
	}
	e := Entry{ID: s.newID(), Path: resolved, Name: name, Inbox: inbox, Created: s.now()}
	id := e.ID
	e, err = s.makeAndRegister(ctx, e, explicit, true)
	if err != nil {
		os.RemoveAll(s.opt.Layout.StateDir(id))
		return Entry{}, err
	}
	return e, nil
}

// checkAdoptPath says whether the folder at path may become a space and
// returns its absolute path with links resolved.
func (s *Service) checkAdoptPath(path string) (string, error) {
	if strings.TrimSpace(path) == "" {
		return "", invalid("Say which folder to use.")
	}
	if !filepath.IsAbs(path) {
		return "", invalid("The folder must be given by its full path.")
	}
	resolved, err := filepath.EvalSymlinks(filepath.Clean(path))
	if err != nil {
		if errors.Is(err, fs.ErrNotExist) {
			return "", invalid("There is no such folder.")
		}
		return "", invalid("The folder cannot be used: %s", errMessage(err))
	}
	fi, err := os.Stat(resolved)
	if err != nil {
		return "", invalid("The folder cannot be used: %s", errMessage(err))
	}
	if !fi.IsDir() {
		return "", invalid("That is a file, not a folder.")
	}
	if filepath.Dir(resolved) == resolved {
		return "", invalid("A whole drive or the root of the file system cannot be a space; choose a folder in it.")
	}
	if home, err := os.UserHomeDir(); err == nil && home != "" {
		if sameFile(resolved, home) || within(home, resolved) {
			return "", invalid("Your home folder cannot be a space; choose a folder in it.")
		}
	}
	for _, e := range s.reg.List() {
		if root := s.opt.Layout.Root(e); sameFile(resolved, root) {
			return "", ErrPathTaken
		}
	}
	for _, e := range s.reg.List() {
		root := s.opt.Layout.Root(e)
		if within(resolved, root) {
			return "", invalid("That folder is inside the space %q.", e.Name)
		}
		if within(root, resolved) {
			return "", invalid("That folder holds the space %q.", e.Name)
		}
	}
	if dir := s.opt.Layout.Dir; sameFile(resolved, dir) || within(resolved, dir) || within(dir, resolved) {
		return "", invalid("That folder is where the engine keeps its own data, or holds it.")
	}
	return resolved, nil
}

func errMessage(err error) string {
	var pe *fs.PathError
	if errors.As(err, &pe) {
		return pe.Err.Error()
	}
	return err.Error()
}

func sameFile(a, b string) bool {
	fa, err := os.Stat(a)
	if err != nil {
		return false
	}
	fb, err := os.Stat(b)
	if err != nil {
		return false
	}
	return os.SameFile(fa, fb)
}

// within says whether child is parent or below it, by what the two are in the
// file system and not by how they are spelled: a file system that ignores case
// and a path through a link are the same place.
func within(child, parent string) bool {
	pi, err := os.Stat(parent)
	if err != nil {
		return false
	}
	for cur := child; ; {
		if ci, err := os.Stat(cur); err == nil && os.SameFile(ci, pi) {
			return true
		}
		up := filepath.Dir(cur)
		if up == cur {
			return false
		}
		cur = up
	}
}

// Update changes the name and the inbox of a space, each when not nil. The
// name and the inbox are written to the space's space.yml, which stays the
// truth; the registry caches them. It returns the entry as it is after.
func (s *Service) Update(ctx context.Context, id string, name, inbox *string) (Entry, error) {
	var newName, newInbox string
	var err error
	if name != nil {
		if newName, err = cleanName(*name); err != nil {
			return Entry{}, err
		}
	}
	if inbox != nil {
		if newInbox, err = cleanInbox(*inbox); err != nil {
			return Entry{}, err
		}
	}
	e, ok := s.reg.Get(id)
	if !ok {
		return Entry{}, ErrNotFound
	}
	if e.IsCopy() {
		return Entry{}, ErrCopy
	}
	if inbox == nil {
		newInbox = e.Inbox
	}
	if name == nil {
		newName = e.Name
	}
	if newName != e.Name || inbox != nil {
		sp, release, err := s.mgr.Acquire(ctx, id)
		if err != nil {
			return Entry{}, err
		}
		if newName != e.Name {
			err = sp.SetName(space.Author{}, newName)
			newName = sp.Name()
		}
		if err == nil && inbox != nil {
			// Written whenever the request carries one, also when it is what the registry has:
			// the file may never have said.
			err = sp.SetInbox(space.Author{}, newInbox)
		}
		release()
		if err != nil {
			return Entry{}, err
		}
	}
	// Opening the space may have refreshed the registry from its file: compare with what it has now.
	if cur, ok := s.reg.Get(id); ok && (newName != cur.Name || newInbox != cur.Inbox) {
		if err := s.reg.UpdateNameInbox(ctx, id, newName, newInbox); err != nil {
			return Entry{}, err
		}
	}
	e, _ = s.reg.Get(id)
	return e, nil
}

// Remove takes a space out of the registry: the space is closed (what is
// pending is committed), its rows in the person's state are deleted, and its
// state folder goes. The folder of its pages stays, unless deleteFiles is
// set, which only a folder the engine made allows (ErrExternalPath). It waits
// for the space's users, and gives ErrInUse when they do not leave in time.
// The returned id is the space that became the personal one when this was it
// ("" when none did). With Options.Sealed the files always go, and a removal that
// has begun is finished, by the next Recover at the latest.
func (s *Service) Remove(ctx context.Context, id string, deleteFiles bool) (promoted string, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	e, ok := s.reg.Get(id)
	if !ok {
		return "", ErrNotFound
	}
	if e.IsCopy() {
		return "", ErrCopy
	}
	if deleteFiles && !s.opt.Layout.Managed(e) {
		return "", ErrExternalPath
	}
	wait, cancel := context.WithTimeout(ctx, s.opt.RemoveWait)
	defer cancel()
	if err := s.mgr.Retire(wait, id); err != nil {
		return "", err
	}
	if s.opt.Sealed {
		return s.removeSealed(ctx, e)
	}
	defer s.mgr.Restore(id)
	if promoted, err = s.reg.Delete(ctx, id); err != nil {
		return "", err
	}
	if err := RemoveAll(s.opt.Layout.StateDir(id)); err != nil {
		// Derived data of a space that is gone: the next start removes it.
		s.log.Warn("removing the state of a removed space", "space", id, "error", err)
	}
	if deleteFiles {
		if err := RemoveAll(s.opt.Layout.Root(e)); err != nil {
			return promoted, fmt.Errorf("the space is removed, but its files could not be deleted: %w", err)
		}
	}
	return promoted, nil
}

// CleanOrphans deletes the state folders that belong to no registered space
// (a crash between the registry change and the folder's removal leaves one).
// Folders of pages are never touched. It returns how many it removed.
func (s *Service) CleanOrphans() (int, error) {
	list, err := os.ReadDir(s.opt.Layout.StateRoot())
	if errors.Is(err, fs.ErrNotExist) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	n := 0
	for _, d := range list {
		if _, ok := s.reg.Get(d.Name()); ok {
			continue
		}
		if s.opt.Sealed && (!d.IsDir() || exists(filepath.Join(s.opt.Layout.SpacesDir(), d.Name()))) {
			continue // no space's, or of one that could not be registered again yet
		}
		if err := os.RemoveAll(filepath.Join(s.opt.Layout.StateRoot(), d.Name())); err != nil {
			s.log.Warn("removing the state of a space that is not registered", "folder", d.Name(), "error", err)
			continue
		}
		n++
	}
	return n, nil
}

// RemoveAll deletes a folder tree. Git's pack files are read only, and
// Windows refuses to delete a read-only file; a folder without write access
// refuses on the other systems: the bits are cleared and it is tried again. On
// Windows a file that is open cannot be deleted either: a scanner looks at it,
// or a Git that was stopped is not quite gone. That is waited for, a moment.
func RemoveAll(path string) error {
	err := removeAll(path)
	for wait, end := 10*time.Millisecond, time.Now().Add(removeRetry); osfile.InUse(err) && time.Now().Before(end); wait = min(2*wait, 200*time.Millisecond) {
		time.Sleep(wait)
		err = removeAll(path)
	}
	return err
}

// removeRetry is how long RemoveAll waits for others to be done with a file.
const removeRetry = 2 * time.Second

func removeAll(path string) error {
	err := os.RemoveAll(path)
	if err == nil {
		return nil
	}
	filepath.WalkDir(path, func(p string, d fs.DirEntry, err error) error {
		// A link is never changed: Chmod would change what it points to,
		// which may be outside the space. Deleting the link needs no bits.
		if d == nil || d.Type()&fs.ModeSymlink != 0 {
			return nil
		}
		if d.IsDir() {
			os.Chmod(p, 0o700)
		} else if err == nil {
			os.Chmod(p, 0o600)
		}
		return nil
	})
	return os.RemoveAll(path)
}
