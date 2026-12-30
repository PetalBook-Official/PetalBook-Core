package phone

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	_ "time/tzdata" // iOS has no zones that Go finds, and a to-do has one

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localapi"
	"petalbook.app/core/client/localstate"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/todos"
	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/locale"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/convert"
	"petalbook.app/core/internal/osfile"
)

// The pages of a device without an account (docs/api.md, "A phone without an
// account"). They are nowhere else, so nothing here deletes one but the person's
// word:
//
//	local.db        the list of the spaces, drafts, favorites
//	todos.db        the to-dos (client/todos); cannot be made again
//	handover.json   what was copied to which account (handover.go)
//	spaces/<id>/    pages and attachments, plain files
//	state/<id>/     can be made again from the files: the journal, copy.db, the index;
//	                and the parts of a file that is being added
//	kept/<id>/      cannot be made again: older versions, and what was removed
//
// The folders of spaces/ are the truth: a lost or damaged local.db is made anew, and
// they are registered again. Nothing here knows of a server, and nothing opens a
// connection.

// LocalOptions configure OpenLocal.
type LocalOptions struct {
	// Dir is the folder of the local pages, never inside that of the accounts
	// (Options.Dir), whose folders are deleted at a sign-out. It belongs in the
	// device's own backup, but for state/.
	Dir string
	// Lang is the language of the app, for the names of the first space and its inbox.
	Lang string
	// FreeDisk is as Options.FreeDisk.
	FreeDisk func() (int64, error)
	Logger   *slog.Logger

	// now, a test's, is the clock of the versions.
	now func() time.Time
}

// Local is the open engine of the local pages. It is safe for concurrent use.
type Local struct {
	desk
	opt    LocalOptions
	root   string
	state  *localstate.State
	mgr    *spaces.Manager
	svc    *spaces.Service
	files  *parts
	todos  *todos.Store
	record *handover
	spare  spare
	room   *localapi.DeviceRoom
	// stores has the store of every space that was opened, by its id.
	stores sync.Map
	// paused is how many have paused and not resumed.
	paused  atomic.Int32
	pauseMu sync.Mutex // with room, which is halted while paused is not 0

	over chan struct{} // closed when Close is done
	err  error         // of Close
}

// keepFree is how much is left free on the device when a file is added.
const keepFree = 64 << 20

// localStep, a test's, is told where the making or the removal of a space is.
var localStep func(dir, step string)

// localStore is what keeps a space of the device's own.
func (l *Local) localStore(id string) *filestore.Own {
	lay, log := spaces.Layout{Dir: l.root}, l.opt.Logger
	return filestore.NewOwn(filestore.Options{Root: lay.Root(spaces.Entry{ID: id}), State: lay.StateDir(id), Unsent: filepath.Join(lay.StateDir(id), "unsent"), Kept: lay.KeptDir(id), Now: l.opt.now,
		Log: func(msg string, args ...any) { log.Warn(msg, append(args, "space", id)...) }})
}

// OpenLocal opens the folder of the local pages, or makes it, and asks nobody. It goes
// on with what the last run left: a removal of a space is finished, and a space that is
// in no list is in it again. Once, on the first start, it makes a space with an inbox,
// named in the language of the app. A folder that is open already is ErrOpen. Without
// room on the disk it opens all the same, and is copies.ErrDiskFull only when what the
// device has cannot be read then.
func OpenLocal(ctx context.Context, o LocalOptions) (*Local, error) {
	if o.Dir == "" {
		return nil, errors.New("a folder is needed")
	}
	if o.Logger == nil {
		o.Logger = slog.New(slog.DiscardHandler)
	}
	if err := os.MkdirAll(o.Dir, 0o700); err != nil {
		return nil, fullOr(err)
	}
	dir, err := filepath.EvalSymlinks(o.Dir)
	if err != nil {
		return nil, err
	}
	if o.FreeDisk == nil {
		o.FreeDisk = func() (int64, error) { return copies.FreeDisk(dir) }
	}
	if !claim(dir) {
		return nil, ErrOpen
	}
	l := &Local{opt: o, root: dir, over: make(chan struct{}), spare: spare{file: filepath.Join(dir, "state", spareName), free: o.FreeDisk}}
	if err := l.open(ctx); err != nil {
		release(dir)
		if free, ferr := o.FreeDisk(); ferr == nil && free < openRoom {
			err = fmt.Errorf("%w: %w", copies.ErrDiskFull, err)
		}
		return nil, fullOr(err)
	}
	return l, nil
}

// fullOr is err, as copies.ErrDiskFull when it is one of a full disk.
func fullOr(err error) error {
	if filestore.NoRoom(err) && !errors.Is(err, copies.ErrDiskFull) {
		return fmt.Errorf("%w: %w", copies.ErrDiskFull, err)
	}
	return err
}

func (l *Local) open(ctx context.Context) (err error) {
	log, lay := l.opt.Logger, spaces.Layout{Dir: l.root}
	l.spare.give() // opening the databases takes some room
	defer func() {
		if err != nil {
			if l.mgr != nil {
				l.mgr.CloseAll(ctx)
			}
			if l.room != nil {
				l.room.Close()
			}
			if l.state != nil {
				l.state.Close()
			}
			l.todos.Close()
		}
	}()
	// Before the spaces: a removal that is finished takes its to-dos along. Without them
	// the pages open all the same, and the next one who asks for a to-do tries again.
	l.todos = todos.New(filepath.Join(l.root, "todos.db"), log)
	if err := l.todos.Open(ctx); err != nil {
		log.Error("the to-dos could not be opened", "error", err)
	}
	reg, err := l.openState(ctx)
	if err != nil {
		return err
	}
	l.room = localapi.NewDeviceRoom(ctx, localapi.DeviceRoomOptions{Registry: reg, Layout: lay, Store: l.state, Logger: log, FreeDisk: l.opt.FreeDisk,
		Base: []string{"local.db", "local.db-wal", "local.db-shm", "todos.db", "todos.db-wal", "todos.db-shm", "handover.json", filepath.Join("state", spareName)}})
	// Nobody else writes in these folders, so none is looked through again for a page
	// that is not in the lists.
	open := func(named bool) spaces.Opener {
		return func(_ context.Context, s spaces.Entry) (*space.Space, error) {
			store := l.localStore(s.ID)
			o := space.Options{Root: lay.Root(s), Identity: &space.Identity{SpaceID: s.ID}, StateDir: lay.StateDir(s.ID), Store: store,
				ResyncInterval: time.Hour, Index: filestore.PhoneIndex, Logger: log}
			if named {
				o.Name = s.Name
			}
			// The databases of a space take some room only to be opened.
			l.spare.give()
			defer l.spare.take()
			l.stores.Store(s.ID, store)
			sp, err := space.Open(o)
			if err == nil {
				sp.OnKept(func() { l.room.Mark(s.ID) })
				if named {
					l.room.Mark(s.ID)
				}
			}
			if filestore.Newer(err) {
				err = &space.UnavailableError{Msg: localapi.NewerMessage, Err: err} // answered as "newer"
			}
			return sp, err
		}
	}
	words := locale.WordsFor(locale.Resolve(l.opt.Lang), locale.Default)
	l.mgr = spaces.New(spaces.Options{Registry: reg, MaxOpen: 4, Logger: log, Open: open(false)})
	so := spaces.ServiceOptions{Layout: lay, Registry: reg, Manager: l.mgr, Make: open(true), Sealed: true, Forget: l.todos.Forget, Inbox: words.Inbox, Logger: log}
	if at := localStep; at != nil {
		so.Step = func(step string) { at(l.root, step) }
	}
	l.svc = spaces.NewService(so)
	left, err := l.svc.Recover(ctx)
	if err != nil {
		return err
	}
	if _, err := l.svc.CleanOrphans(); err != nil {
		log.Warn("looking for the state of spaces that are gone", "error", err)
	}
	if err := l.todos.Sweep(ctx, func(id string) bool { _, ok := reg.Get(id); return ok }, time.Now()); err != nil {
		log.Warn("looking for to-dos of spaces that are missing", "error", err)
	}
	// The first start makes the first space, once: removing every space later does not
	// make another. A start that stopped between the two finds it.
	seeded, err := l.state.Seeded(ctx)
	if err != nil {
		return err
	}
	if !seeded && left == 0 {
		if reg.Len() == 0 {
			if _, err := l.svc.Create(ctx, words.PersonalSpace, words.Inbox); err != nil {
				return fmt.Errorf("making the first space: %w", err)
			}
		}
		if err := l.state.MarkSeeded(ctx); err != nil {
			return err
		}
	}
	created, err := l.state.Created(ctx, time.Now())
	if err != nil {
		return err
	}
	if l.api, err = localapi.NewLocal(ctx, localapi.LocalOptions{Spaces: l.mgr, Manage: l.svc, State: l.state, Created: created, Todos: l.todos, Storage: l.room, FileRoom: l.fileRoom, Logger: log}); err != nil {
		return err
	}
	l.record = &handover{file: filepath.Join(l.root, "handover.json"), log: log, fail: l.api.Fail, unsaved: l.unsaved}
	// Not in "uploads", which the space clears as it opens.
	l.files = &parts{api: l.api, log: log, may: l.mayAdd, file: func(space, upload string) string {
		return filepath.Join(lay.StateDir(space), "parts", upload)
	}}
	for _, s := range reg.List() {
		l.files.drop(filepath.Join(lay.StateDir(s.ID), "parts"), true)
	}
	l.web = l.routes()
	l.stop, l.end = context.WithCancel(context.Background())
	l.spare.take()
	if err := osfile.SyncDir(l.root); err != nil {
		log.Warn("the names in the folder of the local pages may not be on the disk", "error", err)
	}
	l.room.Start()
	return nil
}

// openState opens local.db with the list of the spaces. A damaged one is set aside,
// never deleted, and another is made: Recover finds the spaces.
func (l *Local) openState(ctx context.Context) (*spaces.Registry, error) {
	path := filepath.Join(l.root, "local.db")
	if err := localstate.Tidy(path); err != nil {
		return nil, err
	}
	try := func() (reg *spaces.Registry, err error) {
		if l.state, err = localstate.Open(ctx, path); err != nil {
			l.state = nil
			return nil, err
		}
		if err = l.state.Check(ctx); err == nil {
			if reg, err = spaces.Load(ctx, l.state); err == nil {
				return reg, nil
			}
		}
		l.state.Close()
		l.state = nil
		return nil, err
	}
	reg, err := try()
	if !localstate.Damaged(err) {
		return reg, err
	}
	to, aerr := localstate.SetAside(path)
	if aerr != nil {
		return nil, errors.Join(err, aerr)
	}
	l.opt.Logger.Error("the list of the spaces was damaged and is set aside; it is made again from the folders", "file", filepath.Base(to), "error", err)
	return try()
}

// Handle answers a request for /device/api/..., as Engine.Handle does.
func (l *Local) Handle(ctx context.Context, r Request) (*Response, error) { return l.handle(ctx, r) }

// routes is what Handle asks: the engine's own routes, but for those that take a file,
// which comes in parts here, and the record of what was copied to an account.
func (l *Local) routes() http.Handler {
	mux := http.NewServeMux()
	mux.Handle("/", l.api)
	mux.HandleFunc(added[0], l.files.take)
	mux.HandleFunc(added[1], inParts(l.files.addAsset))
	mux.HandleFunc("POST /api/spaces/{space}/import", inParts(func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		l.files.add(w, r, "import?"+q.Get("folder")+"?"+q.Get("name"), "application/octet-stream", "")
	}))
	mux.HandleFunc("PUT /api/spaces/{space}/icon", inParts(l.putIcon))
	mux.HandleFunc("GET /api/handover/{account}", l.record.get)
	mux.HandleFunc("PUT /api/handover/{account}", l.record.put)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodGet || r.Method == http.MethodHead {
			mux.ServeHTTP(w, r)
			return
		}
		if _, pattern := mux.Handler(r); pattern == "/" && l.spare.wanted(r) {
			l.spare.give()
			defer l.spare.take()
		}
		mux.ServeHTTP(w, r)
		if l.paused.Load() > 0 {
			// The last words of a page that is left come after the app has said so.
			if err := l.fold(context.WithoutCancel(r.Context())); err != nil {
				l.opt.Logger.Warn("what was written while the app was left is not all in the files", "error", err)
			}
		}
	})
}

// mayAdd is parts.may: only the limit of an import, the largest of all, and the disk
// say no before the file is here. The route it is for has the rest to say.
func (l *Local) mayAdd(_ context.Context, w http.ResponseWriter, id, _ string, size, toWrite int64) bool {
	if _, ok := l.mgr.Get(id); !ok {
		localapi.WriteError(w, http.StatusNotFound, "not_found", "No such space.")
		return false
	}
	if size > localapi.DefaultMaxImport {
		localapi.TooLarge(w, localapi.DefaultMaxImport, size, "")
		return false
	}
	if err := l.fileRoom(toWrite); err != nil {
		l.api.Fail(w, err)
		return false
	}
	return true
}

// fileRoom is localapi.LocalOptions.FileRoom.
func (l *Local) fileRoom(size int64) error {
	if free, err := l.opt.FreeDisk(); err == nil && free-size < keepFree {
		return fmt.Errorf("%d bytes are free, and %d are to be written: %w", free, size, syscall.ENOSPC)
	}
	return nil
}

// Pause writes every waiting draft to its page and folds the databases' logs into
// their files, so that a backup, an export or a copy to an account finds the latest
// text. Until as many calls of Resume, what is still written is brought there at once
// too. A draft that cannot be written stays, and is in the error; the call counts all
// the same, unless it is ErrClosed.
func (l *Local) Pause(ctx context.Context) error {
	if !l.enter() {
		return ErrClosed
	}
	defer l.busy.Done()
	l.pauseMu.Lock()
	l.paused.Add(1)
	l.room.Halt()
	l.pauseMu.Unlock()
	err := l.room.Quiet(ctx) // first: it may write its numbers down
	return errors.Join(err, l.fold(ctx))
}

// Resume ends one Pause. One too many does nothing.
func (l *Local) Resume() {
	l.pauseMu.Lock()
	defer l.pauseMu.Unlock()
	if l.paused.Load() > 0 && l.paused.Add(-1) == 0 {
		l.room.Resume()
	}
}

func (l *Local) fold(ctx context.Context) error {
	ids, err := l.drafted(ctx)
	errs := []error{err}
	for _, id := range ids {
		errs = append(errs, butNewer(l.api.CommitDrafts(ctx, id)))
	}
	// A space that is closed has folded its own.
	l.mgr.EachOpen(func(s spaces.Entry, _ *space.Space) {
		if store, ok := l.stores.Load(s.ID); ok {
			errs = append(errs, store.(*filestore.Own).Fold(ctx))
		}
	})
	return errors.Join(append(errs, butNewer(l.todos.Fold(ctx)), l.state.Fold(ctx))...)
}

// butNewer is the error of one space or of the to-dos, but nil for one of a newer version:
// nothing of this run is in it to be folded, and the whole place is not to seem newer.
func butNewer(err error) error {
	if errors.Is(err, convert.ErrNewer) {
		return nil
	}
	return err
}

// drafted are the spaces that have a draft.
func (l *Local) drafted(ctx context.Context) (ids []string, err error) {
	rows, err := l.state.Q().Query(ctx, `SELECT DISTINCT space_id FROM drafts`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		if _, ok := l.mgr.Get(id); ok {
			ids = append(ids, id)
		}
	}
	return ids, rows.Err()
}

// unsaved are the pages with a draft, the last one written first.
func (l *Local) unsaved(ctx context.Context) (texts []UnsavedText, err error) {
	rows, err := l.state.Q().Query(ctx, `SELECT space_id, page_id, meta FROM drafts ORDER BY updated DESC, page_id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() && len(texts) < maxUnsaved {
		var t UnsavedText
		var header string
		if err := rows.Scan(&t.Space, &t.Page, &header); err != nil {
			return nil, err
		}
		if _, ok := l.mgr.Get(t.Space); !ok {
			continue
		}
		// One that cannot be read has no title, and is named all the same.
		var meta page.Meta
		if meta.UnmarshalJSON([]byte(header)) == nil {
			t.Title = meta.Title()
		}
		texts = append(texts, t)
	}
	return texts, rows.Err()
}

// Close ends all work and closes the files. Drafts that wait stay for the next
// OpenLocal. When ctx ends first, the folder is ErrOpen until its last space is closed.
func (l *Local) Close(ctx context.Context) error {
	l.mu.Lock()
	if l.closed {
		l.mu.Unlock()
		select {
		case <-l.over:
			return l.err
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	l.closed = true
	l.mu.Unlock()
	l.end()
	l.busy.Wait()
	l.api.Close()
	l.room.Close()
	left := l.mgr.CloseAll(ctx)
	l.err = errors.Join(left, l.todos.Close(), l.state.Close())
	whenClosed(l.mgr, left, func() { release(l.root) })
	close(l.over)
	return l.err
}
