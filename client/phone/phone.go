// Package phone is the engine of an account as an app has it: one signed-in
// person of one server, whose chosen spaces are kept on the device and can be
// read without a network. An app on a phone has it built in; on a computer it
// runs as "petalbook-engine account". What crosses to the app are strings,
// bytes, whole numbers and a few small interfaces, so that each system adds
// nothing but how they cross over (package wire).
//
// Everything of an account is in one folder of its own (account.go). Nothing on
// the device is asked in the name of another person, and signing out is deleting
// that folder.
//
// Without Options.Writes the spaces can only be read.
package phone

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/diskuse"
	"petalbook.app/core/client/localapi"
	"petalbook.app/core/client/localstate"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/locale"
	"petalbook.app/core/engine/space"
)

// DefaultCacheLimit bounds the attachments kept of an account, in bytes.
const DefaultCacheLimit = 500 << 20

// Host is what the app gives the engine. Its methods are called from any
// thread, also several at once.
type Host interface {
	// Token is the access token to send now. fresh says that the one before was
	// refused, and asks for another. ErrNotNow says that it cannot be read yet,
	// and nothing is concluded from that. *Ended says that the server refused
	// this person's sign-in for good, with its words about the copies, which are
	// acted on: the engine cannot tell whose they are. Any other error is no token
	// now, and it is asked for again later. The engine keeps a token in memory
	// only.
	Token(ctx context.Context, fresh bool) (string, error)
}

// Ended is the end of a sign-in, as the server said it.
type Ended = copies.Ended

var (
	// ErrNotNow: before the first unlock after a start of the device neither the
	// sign-in nor the files can be read.
	ErrNotNow = errors.New("the sign-in cannot be read before the device was unlocked")
	// ErrOtherPerson: the token is of somebody else than the folder.
	ErrOtherPerson = errors.New("the sign-in is of another person")
	// ErrOpen: there is one engine for an account at a time.
	ErrOpen = errors.New("the account is open already")
	// ErrClosed: the engine was closed, or the account signed out.
	ErrClosed = errors.New("the engine is closed")
	// ErrLeft: the account is signed out, but not all of its files could be
	// deleted, as when another program holds one. The next Open of any account and
	// the next Forget try again.
	ErrLeft = errors.New("not all files of the account are deleted yet")
)

// Options configure Open.
type Options struct {
	// Dir is a private folder of the app, which the app leaves out of backups.
	// It is the same for all accounts.
	Dir string
	// Origin is the server's address, Person the id of the person there, and Name
	// what they are called.
	Origin, Person, Name string
	Host                 Host
	// Transport carries the requests, the app's own; nil for Go's. It ends a
	// request when its context ends.
	Transport http.RoundTripper
	Client    copies.Client
	// Device is the name the server shows for this device.
	Device string
	// CacheLimit bounds the attachments, in bytes (DefaultCacheLimit when 0).
	CacheLimit int64
	// Writes lets the person write in the spaces that are kept, also without a
	// network, and sends it. It stays off until all of that is built.
	Writes bool
	// Metered is what Engine.Metered is told, as the engine opens.
	Metered bool
	// FreeDisk says how many bytes the app may still write (what the file system
	// says when nil).
	FreeDisk func() (int64, error)
	// Changed is told that State is another now, at most twice a second and never
	// within a call of the app's. It may call the engine, Close and SignOut too:
	// they do not wait for it, so one call may still run when they return.
	Changed func()
	Logger  *slog.Logger

	openState func(ctx context.Context, path string) (*localstate.State, error) // a test's, for localstate.Open
}

// Engine is an open account. It is safe for concurrent use.
type Engine struct {
	desk
	opt     Options
	account string // its id here
	root    string // its folder
	state   *localstate.State
	mgr     *spaces.Manager
	copies  *copies.Service
	sign    *signIn
	files   *parts
	room    *diskuse.Meter
	news    chan struct{} // something changed

	// The rest is under mu. leaving: a sign-out was asked for, and may still be refused. signingOut:
	// the folder is only to be deleted.
	leaving, signingOut bool
	// claims are those who need that nobody else opens the folder: the open
	// engine, and a sign-out until all is deleted.
	claims int
	over   chan struct{} // closed when Close is done
	err    error         // of Close
}

// openRoom is the free space below which an account that does not open is taken
// for one that has no room to: the database needs some to be read.
const openRoom = 1 << 20

// Open opens the folder of an account, or makes it. It asks no server, and goes
// on with what the last run left. Accounts whose sign-out was cut short are
// deleted first; what of them cannot be deleted stops nobody, but for ErrLeft: this
// account was signed out itself, and its folder cannot be moved away yet. Without
// room on the disk it is copies.ErrDiskFull.
func Open(ctx context.Context, o Options) (*Engine, error) {
	origin, err := copies.ParseOrigin(o.Origin, false)
	if err != nil {
		return nil, err
	}
	if o.Dir == "" || o.Person == "" || o.Host == nil {
		return nil, errors.New("a folder, a person and a host are needed")
	}
	if o.CacheLimit <= 0 {
		o.CacheLimit = DefaultCacheLimit
	}
	if o.Logger == nil {
		o.Logger = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	o.Origin = origin
	id := copies.AccountID(origin, o.Person)
	if err := os.MkdirAll(o.Dir, 0o700); err != nil {
		return nil, err
	}
	dir, err := filepath.EvalSymlinks(o.Dir)
	if err != nil {
		return nil, err
	}
	o.Dir = dir
	root := filepath.Join(dir, id)
	if !claim(root) {
		return nil, ErrOpen
	}
	var e *Engine
	if _, err = finishRemovals(dir, root, o.Logger); err == nil {
		if err = os.MkdirAll(root, 0o700); err == nil {
			e, err = open(ctx, o, root, true)
		}
		if err != nil && noRoom(o) {
			err = fmt.Errorf("%w: %w", copies.ErrDiskFull, err)
		}
	}
	if err != nil {
		release(root)
		return nil, err
	}
	return e, nil
}

func noRoom(o Options) bool {
	free, err := copies.FreeDisk(o.Dir)
	if o.FreeDisk != nil {
		free, err = o.FreeDisk()
	}
	return err == nil && free < openRoom
}

// open opens the folder root, which the caller has claimed and the engine gives
// up when it is closed. Without start it is for a look at what there is: nothing
// is noted of a sign-in, and nothing begins.
func open(ctx context.Context, o Options, root string, start bool) (_ *Engine, err error) {
	e := &Engine{opt: o, account: filepath.Base(root), root: root, news: make(chan struct{}, 1), claims: 1, over: make(chan struct{})}
	openState := localstate.Open
	if o.openState != nil {
		openState = o.openState
	}
	if e.state, err = openState(ctx, filepath.Join(e.root, "local.db")); err != nil {
		return nil, err
	}
	defer func() {
		if err != nil {
			if e.copies != nil {
				e.copies.Close(ctx)
			}
			if e.mgr != nil {
				e.mgr.CloseAll(ctx)
			}
			e.state.Close()
		}
	}()
	reg, err := spaces.Load(ctx, e.state)
	if err != nil {
		return nil, err
	}
	lay := spaces.Layout{Dir: e.root}
	e.sign = &signIn{e: e, turn: make(chan struct{}, 1)}
	e.mgr = spaces.New(spaces.Options{Registry: reg, MaxOpen: 4, Logger: o.Logger, Open: func(ctx context.Context, s spaces.Entry) (*space.Space, error) {
		// Nobody else writes in these folders, so none is looked through again for
		// a page that is not in the lists.
		so := space.Options{Root: lay.Root(s), Identity: &space.Identity{SpaceID: s.ID}, StateDir: lay.StateDir(s.ID), ResyncInterval: time.Hour, ServerKeeps: true, Logger: o.Logger}
		e.copies.OpenOptions(s, &so)
		sp, err := space.Open(so)
		if err == nil {
			e.copies.Attach(ctx, s, sp)
		}
		return sp, err
	}})
	beside := besides(e.root)
	e.room = e.meter(ctx, lay, beside)
	co := copies.Options{DB: e.state, Registry: reg, Manager: e.mgr, Layout: lay, Inbox: locale.WordsFor("", "").Inbox, Device: o.Device, Client: o.Client, CacheLimit: o.CacheLimit, Writes: o.Writes, SameIDs: true, Metered: o.Metered, Transport: o.Transport, Logger: o.Logger,
		Credentials: func(string, string) copies.Credential { return e.sign },
		Changed:     e.changed,
		Watch:       copies.Watcher{Changed: e.room.Mark, Going: e.room.Stop, Gone: e.room.Forget},
		IndexLimits: filestore.PhoneIndex,
		Beside:      beside,
		Stores:      storesOf(o, e.root)}
	if o.FreeDisk != nil {
		co.FreeDisk = func(string) (int64, error) { return o.FreeDisk() }
	}
	if e.copies, err = copies.New(ctx, co); err != nil {
		return nil, err
	}
	if start {
		if _, err := e.copies.ConnectWith(ctx, o.Origin, o.Person, o.Name); err != nil {
			return nil, err
		}
	}
	if e.api, err = localapi.NewLocal(ctx, localapi.LocalOptions{Spaces: e.mgr, State: e.state, MayWrite: func(id string) bool { return e.copies.MayWrite(id) == nil }, AutoCleanupTick: -1, MaxUpload: o.CacheLimit, Logger: o.Logger,
		AttachmentTypes: e.copies.TypesFor, KnownAttachmentTypes: e.copies.KnownTypes}); err != nil {
		return nil, err
	}
	e.files = &parts{api: e.api, log: o.Logger, may: e.mayAdd, added: e.copies.Recount,
		file: func(space, upload string) string { return filepath.Join(e.uploads(), space+"-"+upload) }}
	e.files.drop(e.uploads(), true)
	e.web, e.readOnly = e.routes(), !o.Writes
	e.stop, e.end = context.WithCancel(context.Background())
	go e.tell()
	if start {
		e.copies.Start()
		e.room.Start()
	}
	return e, nil
}

// besides are the folders of a space of an account besides its pages and its state.
func besides(root string) func(id string) []string {
	return func(id string) []string {
		return []string{filepath.Join(root, "unsent", id), filepath.Join(root, "kept", id)}
	}
}

// storesOf is what keeps the copies of the account in the folder account.
func storesOf(o Options, account string) func(id, root, state string, look bool) gitstore.Store {
	beside := besides(account)
	return func(id, root, state string, look bool) gitstore.Store {
		return filestore.New(filestore.Options{Root: root, State: state, Unsent: beside(id)[0], Kept: beside(id)[1], Space: id, Owner: o.Person, Look: look, Log: func(msg string, args ...any) { o.Logger.Warn(msg, args...) }})
	}
}

// signIn is the app's sign-in as the copies use it. A token is used only once
// the server has said that it is the person's of this folder: an app that mixes
// up two accounts gets an error, and no text of the one into the other.
type signIn struct {
	e *Engine

	turn   chan struct{} // held while a token is got and looked at
	mu     sync.Mutex
	sure   string // the token that is the person's
	other  string // the last one that is not
	locked bool
}

func (c *signIn) ID() string   { return copies.CredentialApp }
func (c *signIn) Kind() string { return copies.CredentialApp }

func (c *signIn) Token(ctx context.Context, fresh bool) (string, error) {
	select {
	case c.turn <- struct{}{}:
		defer func() { <-c.turn }()
	case <-ctx.Done():
		return "", ctx.Err()
	}
	for {
		tok, err := c.e.opt.Host.Token(ctx, fresh)
		c.mu.Lock()
		was := c.locked
		c.locked = errors.Is(err, ErrNotNow)
		sure, other := c.sure, c.other
		c.mu.Unlock()
		if was != errors.Is(err, ErrNotNow) {
			c.e.changed()
		}
		switch {
		case err != nil:
			return "", err
		case tok == "":
			return "", errors.New("the app has no token")
		case tok == sure:
			return tok, nil
		case tok == other:
			return "", ErrOtherPerson
		}
		who, err := c.e.copies.Whose(ctx, c.e.opt.Origin, tok)
		var ended *Ended
		var refused *copies.Refusal
		switch {
		case errors.As(err, &ended) && !fresh:
			fresh = true // it may only have run out
			continue
		case errors.As(err, &ended):
			// It may be another person's: what is to become of the copies then is not
			// said of these. When it is this person's, the app hears it as it asks for
			// the next token.
			return "", &Ended{Code: ended.Code, Msg: ended.Msg}
		case errors.As(err, &refused):
			// That is about this question, not about any space.
			return "", errors.New("the server does not say whose sign-in this is: " + refused.Code)
		case err != nil:
			return "", err
		}
		c.mu.Lock()
		if who.Person == c.e.opt.Person {
			c.sure, c.other = tok, ""
		} else {
			c.other, err = tok, ErrOtherPerson
		}
		c.mu.Unlock()
		if err != nil {
			c.e.opt.Logger.Error("the app gave the token of another person; nothing is asked with it")
			c.e.changed()
			return "", err
		}
		return tok, nil
	}
}

// Offer is a space of the server that may be kept.
type Offer struct {
	Space, Name, Role string
	Personal          bool
	// Size is about how many bytes the copy takes, without attachments, and 0
	// when the server has not measured the space.
	Size int64
	// Kept is the id of the copy there is, which is Space, "" for none.
	Kept string
}

// Spaces are the spaces that may be kept on the device. The server is asked.
func (e *Engine) Spaces(ctx context.Context) ([]Offer, error) {
	list, err := e.copies.Offers(ctx, e.account)
	if err != nil {
		return nil, err
	}
	here := map[string]string{}
	for _, s := range e.copies.List() {
		here[s.Space] = s.ID
	}
	out := make([]Offer, 0, len(list))
	for _, i := range list {
		if i.State != "" && i.State != copies.HeadOK && i.State != copies.HeadReadOnly && here[i.Space] == "" {
			continue // it could not be copied now
		}
		o := Offer{Space: i.Space, Name: i.Name, Role: i.Role, Personal: i.Personal, Kept: here[i.Space]}
		if i.Known {
			o.Size = i.RoomWithoutGit()
		}
		out = append(out, o)
	}
	return out, nil
}

// Keep keeps a space of the server on the device from now on, and answers with
// the id it has here: the same as on the server, since only this account is in
// the folder. State says how far the copy is.
func (e *Engine) Keep(ctx context.Context, space string) (id string, err error) {
	return e.copies.Keep(ctx, e.account, space)
}

// Drop deletes the copy with this id. It fails with copies.ErrUnsent when it may
// be the last one of its space (its reason is copies.ReasonGone), unless sure
// says that the person was told and wants it all the same.
func (e *Engine) Drop(ctx context.Context, id string, sure bool) error {
	return e.copies.Unkeep(ctx, id, sure)
}

// Export writes what of a copy is only on this device to dir, a new folder
// outside of Options.Dir (copies.Service.ExportUnsent). It needs neither a
// network nor access to the space, so it is what to offer before Drop for a copy
// that has something unsent and can send no more. Nothing is deleted by it, and texts
// kept beside the copy count as told of only once the page says so, after the person
// has saved the files (POST /device/api/copies/{space}/aside).
func (e *Engine) Export(ctx context.Context, id, dir string) error {
	e.mu.Lock()
	closed := e.closed
	e.mu.Unlock()
	if closed {
		return ErrClosed
	}
	if err := e.outside(dir); err != nil {
		return err
	}
	return e.copies.ExportUnsent(ctx, id, dir)
}

// SyncNow brings all copies in step now, and returns when that is done. What a
// server asked to wait for is still waited for.
func (e *Engine) SyncNow(ctx context.Context) error {
	var first error
	for _, s := range e.copies.List() {
		if err := e.copies.SyncNow(ctx, s.ID); err != nil && first == nil && !errors.Is(err, copies.ErrNoCopy) {
			first = err
		}
	}
	return first
}

// Reasons of State and SpaceState that only a phone has. The others are those of
// package copies.
const (
	ReasonPaused = "paused"
	// ReasonWaiting: it is tried again at Next.
	ReasonWaiting = "waiting"
	ReasonNotYet  = copies.ReasonNotYet
	// ReasonLocked: the sign-in cannot be read before the first unlock.
	ReasonLocked      = "locked"
	ReasonOtherPerson = "other_person"
)

// State is all there is to show.
type State struct {
	// Reason is why nothing is asked of the server: ReasonOtherPerson,
	// ReasonLocked, ReasonPaused or "".
	Reason string
	Spaces []SpaceState
}

// SpaceState is a space that is kept, or about to be.
type SpaceState struct {
	// ID is the space's id on the device, Space the one on the server. They are
	// the same.
	ID, Space, Name string
	Personal        bool
	// State is one of the States of package copies, and Reason says why, or what
	// it waits for. Error is for the log of a person who asks for help.
	State, Reason, Error string
	// Files of Of are here of a first copy; 0 of 0 when that is not known yet.
	Files, Of int
	// Unsent is how many pages and files have something the server does not have:
	// each once, also with a draft, and a deletion is one. Held are those of them
	// that the server does not take, and Conflicts the pages of which the server
	// has two versions since the last change that had any. They are numbers only,
	// since the State is asked for often: which ones they are is in
	// copies.Service.Unsent, and for the web app in /device/api/copies/{space}/unsent.
	Unsent, Held, Conflicts int
	// Aside is copies.Unsent.Aside.
	Aside int
	// Times in milliseconds since 1970, 0 for none: the last sync, until when a
	// copy is held that the server does not give any more, and the next try.
	Synced, KeptUntil, Next int64
}

// State says how things are, from memory: it never waits for anything.
func (e *Engine) State() State {
	var out State
	e.sign.mu.Lock()
	locked, other := e.sign.locked, e.sign.other != ""
	e.sign.mu.Unlock()
	switch {
	case other:
		out.Reason = ReasonOtherPerson
	case locked:
		out.Reason = ReasonLocked
	case e.copies.Paused():
		out.Reason = ReasonPaused
	}
	ms := func(t time.Time) int64 {
		if t.IsZero() {
			return 0
		}
		return t.UnixMilli()
	}
	for _, s := range e.copies.List() {
		st := SpaceState{ID: s.ID, Space: s.Space, Name: s.Name, Personal: s.Personal, State: s.State, Reason: s.Reason, Error: s.Error,
			Files: s.Progress.Files, Of: s.Progress.Of, Unsent: s.Unsent, Held: len(s.Held), Conflicts: s.Conflicts, Aside: s.Aside, Synced: ms(s.Synced), KeptUntil: ms(s.KeptUntil), Next: ms(s.Next)}
		if st.Reason == "" {
			switch {
			case out.Reason != "":
				st.Reason = out.Reason
			case st.Next > 0:
				st.Reason = ReasonWaiting
			case st.State == copies.StateOK && !e.opt.Writes:
				st.Reason = ReasonNotYet
			}
		}
		out.Spaces = append(out.Spaces, st)
	}
	return out
}

// changed takes note that State may be another.
func (e *Engine) changed() {
	select {
	case e.news <- struct{}{}:
	default:
	}
}

// tell has the app told of changes, one call at a time.
func (e *Engine) tell() {
	for {
		select {
		case <-e.stop.Done():
			return
		case <-e.news:
		}
		if e.opt.Changed != nil && e.stop.Err() == nil {
			e.opt.Changed()
		}
		select {
		case <-e.stop.Done():
			return
		case <-time.After(500 * time.Millisecond):
		}
	}
}

// Event is what the app says of itself and of the device.
type Event int

const (
	// InFront: the person looks at the app. A pause ends, and the server is
	// asked.
	InFront Event = iota
	// InBackground is Pause without waiting for it.
	InBackground
	// NetworkBack: there is a network again. That there is none needs no word:
	// a request finds out.
	NetworkBack
	// Unlocked: the device was unlocked for the first time since it started.
	Unlocked
	// SignedInAgain: the person signed in anew, so that Token gives the tokens of
	// another sign-in from now on. After Open, and after an *Ended, it needs no
	// word.
	SignedInAgain
)

// Metered tells the engine whether the network is metered, as mobile data is:
// the app says so whenever that changes, before NetworkBack when both do, and
// sends every request all the same. While it is, the first copy of a space
// waits, with the reason copies.ReasonWaitsForWifi; changes come and go, and an
// attachment that a person opens is fetched. It does not wait.
func (e *Engine) Metered(on bool) { e.copies.Metered(on) }

// Event tells the engine something. It does not wait.
func (e *Engine) Event(ev Event) {
	switch ev {
	case InFront:
		e.Resume()
		e.copies.Hint(copies.WindowSwitched)
	case InBackground:
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		_ = e.Pause(ctx)
	case NetworkBack:
		e.copies.Hint(copies.NetworkBack)
	case Unlocked:
		e.copies.Hint(copies.WindowSwitched)
	case SignedInAgain:
		if err := e.copies.SignedInAgain(context.Background(), e.account); err != nil {
			e.opt.Logger.Error("a new sign-in could not be noted; the next start does it", "error", err)
		}
	}
}

// Pause ends what is asked of the server and written to the copies, and lets
// nothing begin until Resume. When it returns nil all of that is over, and the
// system may stop the app. What is here can be read meanwhile.
func (e *Engine) Pause(ctx context.Context) error {
	e.room.Halt()
	return errors.Join(e.copies.Pause(ctx), e.room.Quiet(ctx))
}

// Resume goes on after a Pause, but not once a sign-out has begun.
func (e *Engine) Resume() {
	e.mu.Lock()
	defer e.mu.Unlock()
	if !e.closed && !e.signingOut {
		e.copies.Resume()
		e.room.Resume()
	}
}

// letGo gives up a claim on the folder, which is free after the last one.
func (e *Engine) letGo() {
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.claims--; e.claims == 0 {
		release(e.root)
	}
}

// Closed says whether Close has begun, whatever called it: a sign-out that got
// as far as deleting does.
func (e *Engine) Closed() bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	return e.closed
}

// whenClosed calls free once every space is closed: now, or, when CloseAll left some
// (its error is left), after the last of them.
func whenClosed(mgr *spaces.Manager, left error, free func()) {
	if left == nil {
		free()
		return
	}
	go func() {
		mgr.CloseAll(context.Background())
		free()
	}()
}

// Close ends all work and closes the files. The next Open goes on. When ctx ends first,
// the folder is ErrOpen until its last space is closed.
func (e *Engine) Close(ctx context.Context) error {
	e.mu.Lock()
	if e.closed {
		e.mu.Unlock()
		select {
		case <-e.over:
			return e.err
		case <-ctx.Done():
			return ctx.Err()
		}
	}
	e.closed = true
	e.mu.Unlock()
	e.end()
	e.busy.Wait()
	e.api.Close()
	e.room.Close()
	e.copies.Close(ctx)
	left := e.mgr.CloseAll(ctx)
	e.err = errors.Join(left, e.state.Close())
	whenClosed(e.mgr, left, e.letGo)
	close(e.over)
	return e.err
}
