package main

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"

	"github.com/spf13/cobra"

	"petalbook.app/core/client/cmdenv"
	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/datalock"
	"petalbook.app/core/client/drafts"
	"petalbook.app/core/client/localapi"
	"petalbook.app/core/client/localstate"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/webui"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/locale"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/webdist"
)

type serveConfig struct {
	space, listen, name, stateDir, committer string
	// data is the data directory of an engine that serves several spaces
	// (--data); exclusive with space, stateDir and name.
	data string
	// maxOpen and spaceIdle are how many spaces stay open and for how long
	// after their last use (--max-open, --space-idle); spaceTick is how often
	// the idle ones are looked for (the manager's default when 0; tests
	// shorten it).
	maxOpen int
	// lockWait is how long to wait for another process that holds the
	// directory (--lock-wait).
	lockWait  time.Duration
	spaceIdle time.Duration
	spaceTick time.Duration
	// now, a test's, is the clock that says when a space was last used
	// (time.Now when nil); the timers keep the real one.
	now func() time.Time
	// openHook, a test's, is told the id of every space the manager opens.
	openHook func(id string)
	// syncEvery is how often open spaces that sync with a repository of their
	// own do so (--sync-every; 0 turns the timer off); syncTick and syncFinal
	// are tests' (how often the timer looks, and the deadline of the last sync
	// before a space closes).
	syncEvery, syncTick, syncFinal time.Duration
	// closeHook, a test's, is told the id of every connected space that is closed.
	closeHook func(id string)
	// copiesHook, a test's, is given the copies of servers' spaces: nothing
	// connects an account yet but a test.
	copiesHook func(*copies.Service)
	// allowLocalRemote lets a repository be a path or a file:// address
	// (hidden --allow-local-remote, for tests).
	allowLocalRemote      bool
	commitIdle, commitMax time.Duration
	draftIdle, draftMax   time.Duration
	// draftTick is how often due drafts are looked for (tests shorten it).
	draftTick time.Duration
	// inbox is the folder quick notes go to; "" is Inbox, or with --data the
	// inbox of lang for the spaces it makes.
	inbox string
	// lang is the language of the first space's name, and with --data of
	// its inbox (--lang, else LC_ALL, LC_MESSAGES or LANG); "" is en-US. Any form locale.Resolve reads.
	lang         string
	nameSet      bool
	allowOrigins []string
	logger       *slog.Logger
	// git is the git program to use instead of what PATH finds (--git).
	git string
	// appLaunch is the shell-child mode (--app-launch, launch.go); stdin and
	// stdout are the shell's pipes, and gateClock is the gate's clock (tests).
	appLaunch bool
	stdin     io.Reader
	stdout    io.Writer
	gateClock func() time.Time
	// onReady is told the address once the engine is accepting requests.
	onReady func(addr net.Addr)
}

func newServe() *cobra.Command {
	var c serveConfig
	cmd := &cobra.Command{
		Use:   "serve",
		Short: "Serve one space, or the spaces of a data directory, over HTTP on this machine",
		Long: `Serve the space in --space DIR, or the several spaces of the data directory
--data DIR, over the HTTP API, with the web app, on a loopback address: nobody
signs in, and nothing beyond this machine can reach it.

With --data the engine keeps its spaces in DIR (spaces it makes in DIR/spaces,
its state in DIR/state, the list of spaces and what is the person's own in
DIR/local.db), opens a space when a request needs it and closes it after
--space-idle, and makes a first space, "My notes" ("我的笔记" with --lang zh-CN), on the first start. Only
one engine may use a data directory, or a space, at a time: a second one waits
up to --lock-wait for the first to stop, then exits.

The space is a Git repository. A page written is committed a few seconds
later by a background committer (--commit-idle, --commit-max), and when the
engine stops. What is typed into the web app is kept as a draft beside the
space and written to the page's file once it is left alone (--draft-idle,
--draft-max); drafts not yet due when the engine stops wait for the next run.`,
		Args: cobra.NoArgs,
		RunE: func(cmd *cobra.Command, _ []string) error {
			c.nameSet = cmd.Flags().Changed("name")
			if !cmd.Flags().Changed("lang") {
				c.lang = envLang(os.Getenv)
			}
			c.logger = slog.New(slog.NewTextHandler(cmd.ErrOrStderr(), nil))
			c.stdin, c.stdout = cmd.InOrStdin(), cmd.OutOrStdout()
			ctx, stop := signal.NotifyContext(cmd.Context(), os.Interrupt, syscall.SIGTERM)
			defer stop()
			return runServe(ctx, c)
		},
	}
	f := cmd.Flags()
	f.StringVar(&c.space, "space", "", "directory of the space (created if missing); exclusive with --data")
	f.StringVar(&c.data, "data", "", "data directory of an engine that serves several spaces (created if missing); exclusive with --space, --state-dir and --name")
	f.IntVar(&c.maxOpen, "max-open", spaces.DefaultMaxOpen, "with --data: how many spaces stay open; opening another closes the one unused longest")
	f.DurationVar(&c.spaceIdle, "space-idle", spaces.DefaultIdle, "with --data: close a space this long after it was last used")
	f.DurationVar(&c.syncEvery, "sync-every", spaces.DefaultSyncEvery, "with --data: how often an open space that is connected to a repository of its own syncs with it; 0 syncs only at open, by hand and at close")
	f.DurationVar(&c.lockWait, "lock-wait", defaultLockWait, "how long to wait for another process that is using the directory to stop, before giving up")
	f.BoolVar(&c.allowLocalRemote, "allow-local-remote", false, "accept a path or file:// address as a repository (for tests)")
	_ = f.MarkHidden("allow-local-remote")
	f.StringVar(&c.listen, "listen", "127.0.0.1:8080", "loopback address to listen on")
	f.StringVar(&c.name, "name", space.DefaultName, "display name; used when the space is created, otherwise space.yml decides unless this is given")
	f.StringVar(&c.stateDir, "state-dir", "", "where the index and the engine's state are kept (default: <space>/.git/petalbook-state)")
	f.StringVar(&c.committer, "committer", space.DefaultCommitter, "Git committer and author of the commits, \"Name <email>\"")
	f.DurationVar(&c.commitIdle, "commit-idle", space.DefaultCommitIdle, "commit this long after the last file write")
	f.DurationVar(&c.commitMax, "commit-max", space.DefaultCommitMax, "commit at most this long after the first uncommitted write")
	f.DurationVar(&c.draftIdle, "draft-idle", drafts.DefaultIdle, "write a draft to its file after this long without changes")
	f.DurationVar(&c.draftMax, "draft-max", drafts.DefaultMax, "write a draft to its file at most this long after it was first stored")
	f.StringVar(&c.inbox, "inbox", "", "the folder quick notes go to (with --data: of the spaces made without one, by --lang; with --space always Inbox unless given)")
	f.StringVar(&c.lang, "lang", "", "language of the first space's name and its inbox, en-US or zh-CN (default: from LC_ALL, LC_MESSAGES or LANG, else en-US)")
	f.StringVar(&c.git, "git", "", "absolute path of the git program to use instead of the one PATH finds")
	f.BoolVar(&c.appLaunch, "app-launch", false, "run as the child of a desktop shell (see docs/api.md)")
	_ = f.MarkHidden("app-launch")
	f.StringSliceVar(&c.allowOrigins, "allow-origin", nil, "an origin besides the engine's own that may call the API, e.g. http://localhost:5173 for a dev server that proxies here (repeatable, or comma-separated)")
	return cmd
}

// backend is what an engine serves from: one space or a data directory's
// several, opened by openFixed or openData, and how to close it.
type backend struct {
	opts localapi.LocalOptions
	// fields are what the start-up log line says of it.
	fields []any
	// shutdown closes what was opened, after the handlers' background work has
	// stopped, and returns the first error. It is called once.
	shutdown func(ctx context.Context) error
}

// runServe runs until ctx is canceled, then shuts down in one order whatever
// it serves: stop accepting requests and wait for those in flight; stop the
// handlers' background work (the drafts' sweeper among it); close the spaces,
// which commits what is pending; close the engine's state; release the data
// directory. It is the order of the single-user server (cmd/petalbook's
// runServe).
func runServe(ctx context.Context, c serveConfig) error {
	log := c.logger
	if log == nil {
		log = slog.Default()
	}
	if err := gitstore.SetProgram(c.git); err != nil {
		return fmt.Errorf("--git: %w", err)
	}
	if c.git != "" {
		if _, err := gitstore.CheckProgram(ctx); err != nil {
			return fmt.Errorf("--git: %w", err)
		}
	}
	switch {
	case c.data != "" && (c.space != "" || c.stateDir != "" || c.nameSet):
		return errors.New("--data serves several spaces and takes none of --space, --state-dir and --name")
	case c.data == "" && c.space == "":
		return errors.New("give the space's directory with --space, or a data directory with --data")
	case c.data != "" && c.maxOpen < 1:
		return errors.New("--max-open must be at least 1")
	case c.data != "" && c.spaceIdle <= 0:
		return errors.New("--space-idle must be longer than zero")
	case c.syncEvery < 0:
		return errors.New("--sync-every must not be negative")
	}
	var launchSecret string
	if c.appLaunch {
		defer outliveShell()()
		if !cmdenv.IsLoopback(c.listen) {
			return fmt.Errorf("--app-launch: refusing to listen on %s; listen on 127.0.0.1", c.listen)
		}
		var rest io.Reader
		var err error
		if launchSecret, rest, err = readLaunchSecret(c.stdin); err != nil {
			return err
		}
		// The shell closing its end is the order to stop: the same path as a
		// signal, so drafts are written and commits made.
		var cancel context.CancelFunc
		ctx, cancel = context.WithCancel(ctx)
		defer cancel()
		go func() {
			io.Copy(io.Discard, rest)
			cancel()
		}()
	}
	origins, err := cmdenv.ParseOrigins(c.allowOrigins)
	if err != nil {
		return err
	}
	if c.lang != "" && locale.Resolve(c.lang) == "" {
		return fmt.Errorf("--lang: %q is not a language PetalBook has; use en-US or zh-CN", c.lang)
	}
	if c.inbox != "" {
		if err := space.ValidInbox(c.inbox); err != nil {
			return fmt.Errorf("--inbox: %s", err.Error())
		}
	}
	if c.draftIdle < 0 || c.draftMax < 0 || (c.draftIdle > 0 && c.draftMax > 0 && c.draftMax < c.draftIdle) {
		return errors.New("--draft-max must not be shorter than --draft-idle")
	}
	// The directory is locked before anything is opened, and before the
	// address is taken: a restart's old process lets go of both when it stops.
	if c.lockWait < 0 {
		return errors.New("--lock-wait must not be negative")
	}
	lockDir, err := c.lockDir()
	if err != nil {
		return err
	}
	var releaseLock func() error
	if lockDir != "" {
		if releaseLock, err = datalock.Acquire(ctx, lockDir, c.lockWait, log); err != nil {
			return err
		}
		defer releaseLock()
	}
	// Listen next: a bad address should fail before the (possibly long) index
	// build. The engine has no sign-in, so it never listens beyond this machine.
	ln, err := net.Listen("tcp", c.listen)
	if err != nil {
		return err
	}
	defer ln.Close()
	if !cmdenv.IsLoopback(ln.Addr().String()) {
		return fmt.Errorf("refusing to listen on %s: the engine has no sign-in and serves this machine only; listen on 127.0.0.1", ln.Addr())
	}

	var b *backend
	if c.data != "" {
		b, err = c.openData(ctx, log)
	} else {
		b, err = c.openFixed(ctx, log, lockDir != "")
	}
	if err != nil {
		return err
	}
	if lockDir == "" {
		// A new space: opening made its repository, which is what is locked.
		// Two engines starting on one new folder at once is the one case this
		// cannot rule out.
		if releaseLock, err = datalock.Acquire(ctx, filepath.Join(c.space, ".git"), c.lockWait, log); err != nil {
			b.shutdown(context.Background())
			return err
		}
		defer releaseLock()
	}
	closeBackend := func() error {
		// Spaces still in use after this long are left as they are: what they
		// stored is safe in the write journal, which the next start replays.
		shutCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		return b.shutdown(shutCtx)
	}
	b.opts.Version, b.opts.AllowOrigins, b.opts.Logger = version, origins, log
	b.opts.DraftIdle, b.opts.DraftMax, b.opts.DraftTick = c.draftIdle, c.draftMax, c.draftTick
	api, err := localapi.NewLocal(ctx, b.opts)
	if err != nil {
		closeBackend()
		return err
	}
	webApp := webui.New(webdist.FS())
	if !webui.Built(webdist.FS()) {
		log.Warn("this binary has no web app built in; only the API is served")
	}
	var handler http.Handler = localapi.WithWebApp(api, webApp, localapi.HandlesPath)
	if c.appLaunch {
		g := newLaunchGate(launchSecret, handler)
		if c.gateClock != nil {
			g.now = c.gateClock
		}
		// The gate's own refusals are the engine's answers too.
		handler = http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			api.Mark(w, r)
			g.ServeHTTP(w, r)
		})
	}
	// Requests still running when the shutdown's grace ends are canceled,
	// and the git commands they run (a clone, a push) with them.
	reqCtx, cancelRequests := context.WithCancel(context.Background())
	defer cancelRequests()
	srv := &http.Server{
		BaseContext:       func(net.Listener) context.Context { return reqCtx },
		Handler:           handler,
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      5 * time.Minute, // a reindex of a large space is slow
		IdleTimeout:       2 * time.Minute,
	}
	browsers := "loopback addresses on the listen port"
	if len(origins) > 0 {
		browsers += ", plus " + strings.Join(origins, ", ")
	}
	log.Info("petalbook-engine serving", append([]any{"version", version}, append(b.fields, "listen", ln.Addr().String(), "browser origins", browsers)...)...)

	errc := make(chan error, 1)
	go func() { errc <- srv.Serve(ln) }()
	if c.appLaunch {
		if err := writeReady(c.stdout, ln.Addr().String()); err != nil {
			log.Error("telling the shell the engine is ready", "error", err)
		}
	}
	if c.onReady != nil {
		c.onReady(ln.Addr())
	}
	var serveErr error
	select {
	case <-ctx.Done():
		log.Info("shutting down")
		shutCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		serveErr = srv.Shutdown(shutCtx)
		cancel()
		cancelRequests()
	case err := <-errc:
		if !errors.Is(err, http.ErrServerClosed) {
			serveErr = err
		}
	}
	// The handlers' own background work, the drafts' sweeper with it, ends
	// before the state and the spaces it works on are closed. Drafts not yet
	// due stay in the state.
	api.Close()
	if err := closeBackend(); err != nil && serveErr == nil {
		serveErr = err
	}
	return serveErr
}

// openFixed opens the one space of --space, and the state file beside its
// index. locked says the engine holds the space's lock (datalock.SpaceDir).
func (c serveConfig) openFixed(ctx context.Context, log *slog.Logger, locked bool) (*backend, error) {
	fresh := c.freshSpace()
	sp, err := space.Open(space.Options{Root: c.space, Name: c.openName(fresh), StateDir: c.stateDir, Committer: c.committer,
		CommitIdle: c.commitIdle, CommitMax: c.commitMax, Logger: log,
		// No other engine uses the folder, so the locks Git left in a crash
		// are stale, unless the person's own git is at work there.
		ClearStaleGitLocksIfNoGit: locked})
	if err != nil {
		return nil, err
	}
	// What is the person's own, not the space's, is kept in a file beside the
	// space's index. It is opened after the space and closed before it.
	state, err := localstate.Open(ctx, filepath.Join(sp.StateDir(), "local.db"))
	if err != nil {
		sp.Close()
		return nil, err
	}
	created, err := state.Created(ctx, time.Now())
	if err != nil {
		state.Close()
		sp.Close()
		return nil, err
	}
	return &backend{
		opts:   localapi.LocalOptions{Space: sp, State: state, Inbox: c.fixedInbox(), Created: created},
		fields: []any{"space", sp.Root(), "name", sp.Name()},
		shutdown: func(context.Context) error {
			var first error
			if err := state.Close(); err != nil {
				log.Error("closing the engine's state", "error", err)
				first = err
			}
			if err := sp.Close(); err != nil {
				log.Error("closing the space", "error", err)
				if first == nil {
					first = err
				}
			}
			return first
		},
	}, nil
}

// openData opens a data directory: it opens the
// state file, which holds the registry of spaces, and starts the manager that
// opens the spaces when a request needs one. It opens no space itself, bar the
// first start's "My notes" while it is made.
func (c serveConfig) openData(ctx context.Context, log *slog.Logger) (*backend, error) {
	dir, err := filepath.Abs(c.data)
	if err != nil {
		return nil, err
	}
	state, err := localstate.Open(ctx, filepath.Join(dir, "local.db"))
	if err != nil {
		return nil, err
	}
	var mgr *spaces.Manager
	ok := false
	defer func() {
		if !ok {
			if mgr != nil {
				mgr.CloseAll(context.Background())
			}
			state.Close()
		}
	}()
	reg, err := spaces.Load(ctx, state)
	if err != nil {
		return nil, err
	}
	lay := spaces.Layout{Dir: dir}
	// open makes the Space of an entry. A space that is already registered
	// keeps the name its space.yml says (the registry only caches it); one
	// being made is given its name.
	var remote *spaces.RemoteService
	var held *copies.Service // the copies of servers' spaces
	room := localapi.NewDeviceRoom(ctx, localapi.DeviceRoomOptions{Registry: reg, Layout: lay, Store: state, Logger: log,
		Base: []string{"local.db", "local.db-wal", "local.db-shm"}})
	open := func(named bool) spaces.Opener {
		return func(ctx context.Context, e spaces.Entry) (*space.Space, error) {
			if !named && c.openHook != nil {
				c.openHook(e.ID)
			}
			o := space.Options{Root: lay.Root(e), Identity: &space.Identity{SpaceID: e.ID}, StateDir: lay.StateDir(e.ID),
				Committer: c.committer, CommitIdle: c.commitIdle, CommitMax: c.commitMax, Logger: log,
				// The data directory's lock (taken by runServe) says no other engine is here, so
				// the locks Git left in a crash are stale.
				ClearStaleGitLocks: true}
			if named {
				o.Name = e.Name
			}
			held.OpenOptions(e, &o)
			sp, err := space.Open(o)
			if err != nil {
				return nil, err
			}
			if !named && remote != nil {
				// A space connected to a repository of its own syncs again; the
				// first sync runs in the background and does not hold the open.
				remote.Attach(ctx, e, sp)
			}
			held.Attach(ctx, e, sp)
			if !e.IsCopy() {
				sp.OnCommitted(func([]string) { room.Mark(e.ID) })
				if named {
					room.Mark(e.ID)
				}
			}
			return sp, nil
		}
	}
	mgr = spaces.New(spaces.Options{Registry: reg, Open: open(false), MaxOpen: c.maxOpen, Idle: c.spaceIdle, Tick: c.spaceTick, Now: c.now, Logger: log,
		// A space is synced one last time, briefly, before it is closed.
		Close: func(sp *space.Space) error { return remote.CloseSpace(sp) }})
	svc := spaces.NewService(spaces.ServiceOptions{Layout: lay, Registry: reg, Manager: mgr, Make: open(true), Inbox: c.inboxName(), Logger: log})
	syncEvery := c.syncEvery
	if syncEvery == 0 {
		syncEvery = -1 // the timer is off; the other syncs stay
	}
	creds := spaces.NewFileCredentials(lay)
	remote = spaces.NewRemoteService(spaces.RemoteOptions{Registry: reg, Manager: mgr, Service: svc, Creds: creds,
		Interval: syncEvery, Tick: c.syncTick, FinalDeadline: c.syncFinal, AllowLocal: c.allowLocalRemote, Closed: c.closeHook, Logger: log})
	// With no account it asks nothing and keeps nothing running.
	if held, err = copies.New(ctx, copies.Options{DB: state, Registry: reg, Manager: mgr, Layout: lay, Inbox: c.inboxName(), Final: c.syncFinal, Logger: log,
		Client: copies.Client{Platform: "desktop", OS: copies.ClientOS(runtime.GOOS), Engine: version}}); err != nil {
		return nil, err
	}
	timerCtx, stopTimer := context.WithCancel(context.Background())
	timerDone := make(chan struct{})
	go func() {
		defer close(timerDone)
		remote.Run(timerCtx)
	}()
	defer func() {
		if !ok {
			stopTimer()
			<-timerDone
		}
	}()
	if n, err := svc.CleanOrphans(); err != nil {
		log.Warn("looking for the state of spaces that are gone", "error", err)
	} else if n > 0 {
		log.Info("removed the state of spaces that are no longer registered", "folders", n)
	}
	// The first start makes the first space, once: removing every space later
	// does not make another. A start that stopped between making it and
	// saying so finds a space and only says so.
	seeded, err := state.Seeded(ctx)
	if err != nil {
		return nil, err
	}
	if !seeded {
		if reg.Len() == 0 {
			if _, err := svc.Create(ctx, c.words().PersonalSpace, c.inboxName()); err != nil {
				return nil, fmt.Errorf("making the first space: %w", err)
			}
		}
		if err := state.MarkSeeded(ctx); err != nil {
			return nil, err
		}
	}
	created, err := state.Created(ctx, time.Now())
	if err != nil {
		return nil, err
	}
	ok = true
	held.Start()
	room.Start()
	if c.copiesHook != nil {
		c.copiesHook(held)
	}
	return &backend{
		opts: localapi.LocalOptions{Spaces: mgr, MayWrite: func(id string) bool { return held.MayWrite(id) == nil }, AttachmentTypes: held.TypesFor, KnownAttachmentTypes: held.KnownTypes, Manage: svc, Remote: remote, Storage: room, State: state, Inbox: c.inbox, Created: created,
			// Publishing to GitHub Pages goes with the token the space syncs with.
			Pages: &localapi.PagesOptions{Record: pagesRecords{dir: lay.StateDir}, Token: func(id string) (string, error) {
				_, tok, ok, err := creds.Token(id)
				if err != nil || !ok {
					return "", errors.New("the space has no token")
				}
				return tok, nil
			}}},
		fields: []any{"data", dir, "spaces", reg.Len()},
		shutdown: func(ctx context.Context) error {
			var first error
			stopTimer() // a sync of it ends, and lets go of its space
			room.Close()
			copiesDone := make(chan struct{})
			go func() {
				defer close(copiesDone)
				held.Close(ctx)
			}()
			// The copies send what they have before the spaces are closed. But a
			// git that has begun to move files is let end, however long it takes,
			// and the other spaces are not to wait for that: they are closed
			// meanwhile, and the space it is of when it is done.
			final := time.NewTimer(cmp.Or(c.syncFinal, copies.DefaultFinal) + time.Second)
			defer final.Stop()
			select {
			case <-copiesDone:
			case <-final.C:
			}
			if err := mgr.CloseAll(ctx); err != nil {
				log.Error("closing the spaces", "error", err)
				first = err
			}
			for _, done := range []chan struct{}{timerDone, copiesDone} {
				select {
				case <-done:
				case <-ctx.Done():
				}
			}
			if err := state.Close(); err != nil {
				log.Error("closing the engine's state", "error", err)
				if first == nil {
					first = err
				}
			}
			return first
		},
	}, nil
}

// words are the server's words in the language of --lang.
func (c serveConfig) words() locale.Words {
	return locale.WordsFor(locale.Resolve(c.lang), locale.Default)
}

// inboxName is the folder quick notes go to: --inbox, else the inbox of the
// language.
func (c serveConfig) inboxName() string {
	if c.inbox != "" {
		return c.inbox
	}
	return c.words().Inbox
}

// freshSpace says whether the folder of --space has no space.yml yet: a space
// that is about to be made, which the language may name.
func (c serveConfig) freshSpace() bool {
	_, err := os.Stat(filepath.Join(c.space, ".petalbook", "space.yml"))
	return err != nil
}

// openName is the name a space opened from --space is given: --name when it
// was given; else, for a new space, the name of a personal space in the
// language; else "", which leaves the name space.yml has.
func (c serveConfig) openName(fresh bool) string {
	switch {
	case c.nameSet:
		return c.name
	case fresh:
		return c.words().PersonalSpace
	}
	return ""
}

// fixedInbox is the inbox of a space opened from --space: --inbox when given,
// else Inbox, whatever the language. The language names a new space, but the
// first start writes space.yml, so an inbox that followed it would be another
// folder on the second start.
func (c serveConfig) fixedInbox() string {
	if c.inbox != "" {
		return c.inbox
	}
	return locale.WordsFor("", "").Inbox
}

// envLang is the language the environment names, by POSIX: the first of
// LC_ALL, LC_MESSAGES and LANG that is set and not empty decides. "C", "POSIX"
// or a value that is no language PetalBook has give "", and the next variable
// is not looked at.
func envLang(getenv func(string) string) string {
	for _, k := range []string{"LC_ALL", "LC_MESSAGES", "LANG"} {
		if v := getenv(k); v != "" {
			return locale.Resolve(v)
		}
	}
	return ""
}

// defaultLockWait is how long a second engine waits for the first one that
// uses its directory (a restart's old process, still shutting down).
const defaultLockWait = 60 * time.Second

// lockDir is the directory whose lock this engine takes, made if need be: the
// data directory with --data, otherwise the space's (datalock.SpaceDir).
func (c serveConfig) lockDir() (string, error) {
	if c.data != "" {
		dir, err := filepath.Abs(c.data)
		if err != nil {
			return "", err
		}
		return dir, os.MkdirAll(dir, 0o700)
	}
	return datalock.SpaceDir(c.space)
}
