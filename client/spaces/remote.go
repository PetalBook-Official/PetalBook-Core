package spaces

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"math/rand/v2"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/osfile"
)

// The person's own repository (docs/design/local-spaces.md, "Your own
// repository"): a space of a data directory may sync with one. The space
// itself does the syncing (space.EnableSync, space.Sync); this file is what
// keeps it connected across opens and closes, and when it syncs:
//
//   - the connection (address, branch, kind of credential) is a JSON document
//     in the registry's remote column, the credential itself a file under the
//     space's state folder (CredentialStore);
//   - a space that is opened with a connection syncs again at once, in the
//     background (the open does not wait for it);
//   - open spaces that sync do so again every Interval, a little earlier or
//     later for each so that they do not all go together;
//   - a space that is closed (idle, evicted, or at shutdown) first tries a last
//     sync with a short deadline, so what was written is on the repository
//     when the person puts the computer away. A space nobody has open is never
//     woken up to sync: what it has waits in Git for the next open.

// Defaults of RemoteOptions.
const (
	DefaultSyncEvery     = 5 * time.Minute
	DefaultSyncJitter    = 0.2
	DefaultFinalDeadline = 5 * time.Second
	DefaultBranch        = "main"
	// syncTimeout bounds one sync run by the timer or in the background.
	syncTimeout = 3 * time.Minute
)

// RemoteConfig is how a space is connected, as the registry keeps it.
type RemoteConfig struct {
	URL    string `json:"url"`
	Branch string `json:"branch"`
	// Credential is CredSSH or CredToken.
	Credential string `json:"credential"`
}

// ParseRemoteConfig reads the remote column of an entry; ok is false for a
// space that is not connected.
func ParseRemoteConfig(raw string) (RemoteConfig, bool) {
	var c RemoteConfig
	if raw == "" || json.Unmarshal([]byte(raw), &c) != nil || c.URL == "" {
		return RemoteConfig{}, false
	}
	if c.Branch == "" {
		c.Branch = DefaultBranch
	}
	return c, true
}

func (c RemoteConfig) json() string {
	b, _ := json.Marshal(c)
	return string(b)
}

// ConnectRequest is what a person gives to connect a space (or to join a
// repository): the address, the branch (DefaultBranch when empty) and the
// credential to reach it with.
type ConnectRequest struct {
	URL    string
	Branch string
	// Type is CredSSH or CredToken.
	Type string
	// Token and Username are for CredToken. An empty Token keeps the token the
	// space already has; an empty Username is "x-access-token".
	Token, Username string
}

// RemoteOptions configures a RemoteService.
type RemoteOptions struct {
	Registry *Registry
	Manager  *Manager
	// Service is what Join makes the new space with.
	Service *Service
	Creds   CredentialStore
	// Interval is how often open spaces sync (DefaultSyncEvery when 0; a
	// negative value turns the timer off, the other syncs stay).
	Interval time.Duration
	// Jitter is how far, as a share of Interval, a space's due time moves
	// either way (DefaultSyncJitter when 0; negative for none).
	Jitter float64
	// FinalDeadline bounds the last sync of a space that is being closed
	// (DefaultFinalDeadline when 0). A move of the files that has begun by then
	// is let end (space.Sync).
	FinalDeadline time.Duration
	// NetTimeout bounds each Git command that talks to the repository (the
	// space's default when 0).
	NetTimeout time.Duration
	// AllowLocal accepts a path or a file:// address as a repository. For tests
	// only: the engine's own setting is off.
	AllowLocal bool
	// Tick is how often the timer looks for spaces that are due (a fifth of
	// Interval, at least 10 ms, when 0).
	Tick time.Duration
	// Closed, a test's, is told the id of a connected space once it is closed.
	Closed func(id string)
	Now    func() time.Time
	Logger *slog.Logger
}

// RemoteInfo is what is known of a connected space.
type RemoteInfo struct {
	Config RemoteConfig
	// Public and Fingerprint are of the space's key (empty when it has none;
	// shown for an SSH connection). TokenUser is the user name of the token.
	Public, Fingerprint, TokenUser string
	// State is SyncOK, SyncOffline or SyncError; ErrorCode and Error say what
	// the last attempt hit. LastSync is when the repository was last reached
	// (zero before the first time).
	State, ErrorCode, Error string
	LastSync                time.Time
	HostKey                 string
	// Result is the last sync that moved something or had a conflict, and At
	// the time it ended; nil when there has been none since the space was
	// opened.
	Result *space.SyncResult
	At     time.Time
}

// syncRec is what the service remembers of a connected, open space.
type syncRec struct {
	sp                    *space.Space
	state                 string
	code, msg             string
	last, attempt, due    time.Time
	result                *space.SyncResult
	resultAt              time.Time
	paused                bool
	failedAt              time.Time
	finalTried, finalDone bool
}

// RemoteService connects spaces to the person's own repositories and keeps
// them in sync.
type RemoteService struct {
	opt RemoteOptions
	reg *Registry
	mgr *Manager
	now func() time.Time
	log *slog.Logger

	mu   sync.Mutex
	recs map[string]*syncRec
	ids  map[*space.Space]string
	// connecting: one connect, disconnect or key change per space at a time.
	opMu sync.Mutex
}

// NewRemoteService returns the service; Run starts its timer.
func NewRemoteService(opt RemoteOptions) *RemoteService {
	if opt.Registry == nil || opt.Manager == nil || opt.Creds == nil {
		panic("spaces: a remote service needs a registry, a manager and credentials")
	}
	if opt.Interval == 0 {
		opt.Interval = DefaultSyncEvery
	}
	if opt.Jitter == 0 {
		opt.Jitter = DefaultSyncJitter
	}
	if opt.FinalDeadline <= 0 {
		opt.FinalDeadline = DefaultFinalDeadline
	}
	r := &RemoteService{opt: opt, reg: opt.Registry, mgr: opt.Manager, now: opt.Now, log: opt.Logger,
		recs: map[string]*syncRec{}, ids: map[*space.Space]string{}}
	if r.now == nil {
		r.now = time.Now
	}
	if r.log == nil {
		r.log = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	return r
}

// scrub removes the space's secrets and the user information of addresses from
// text about to be shown or logged.
func (r *RemoteService) scrub(id, s string) string {
	for _, sec := range r.opt.Creds.Secrets(id) {
		if len(sec) >= 3 {
			s = strings.ReplaceAll(s, sec, "***")
		}
	}
	return gitstore.Scrub(s)
}

// scrubErr is err with the secrets of the space removed from what it says.
func (r *RemoteService) scrubErr(id string, err error) error {
	if err == nil {
		return nil
	}
	var se *space.SyncError
	if errors.As(err, &se) {
		return &space.SyncError{Code: se.Code, Msg: r.scrub(id, se.Msg)}
	}
	var inv *InvalidError
	if errors.As(err, &inv) {
		return err
	}
	if msg := r.scrub(id, err.Error()); msg != err.Error() {
		return errors.New(msg)
	}
	return err
}

// checkURL validates an address and returns it as Git is to be given it.
func (r *RemoteService) checkURL(raw string) (gitstore.Remote, error) {
	rm, err := gitstore.ParseURL(raw, gitstore.Policy{Hosts: []string{"*"}, AllowUnsafe: r.opt.AllowLocal})
	if err != nil {
		var ue *gitstore.URLError
		var he *gitstore.HostError
		switch {
		case errors.As(err, &ue):
			return rm, invalid("%s", ue.Msg)
		case errors.As(err, &he):
			return rm, invalid("%s", err.Error())
		}
		return rm, err
	}
	return rm, nil
}

// check validates a request: the address, the branch and that the credential
// fits the address (a key for ssh, a token for https).
func (r *RemoteService) check(req ConnectRequest) (RemoteConfig, error) {
	rm, err := r.checkURL(req.URL)
	if err != nil {
		return RemoteConfig{}, err
	}
	branch := strings.TrimSpace(req.Branch)
	if branch == "" {
		branch = DefaultBranch
	}
	if err := gitstore.ValidBranch(branch); err != nil {
		return RemoteConfig{}, invalid("%s", strings.TrimSuffix(err.Error(), "."))
	}
	switch req.Type {
	case CredSSH, CredToken:
	default:
		return RemoteConfig{}, invalid("The credential type must be ssh or token.")
	}
	switch {
	case rm.Scheme == "ssh" && req.Type != CredSSH:
		return RemoteConfig{}, invalid("An ssh address is reached with the space's key, not a token.")
	case rm.Scheme == "https" && req.Type != CredToken:
		return RemoteConfig{}, invalid("An https address is reached with an access token, not a key.")
	}
	return RemoteConfig{URL: rm.URL, Branch: branch, Credential: req.Type}, nil
}

// syncOptions are what EnableSync is given for a connection.
func (r *RemoteService) syncOptions(id string, c RemoteConfig) (space.SyncOptions, error) {
	cred, err := r.opt.Creds.Credential(id, c.Credential, c.URL)
	if err != nil {
		return space.SyncOptions{}, err
	}
	return space.SyncOptions{URL: c.URL, Branch: c.Branch, Cred: cred, NetTimeout: r.opt.NetTimeout, AllowUnsafe: r.opt.AllowLocal}, nil
}

func (r *RemoteService) track(id string, sp *space.Space) *syncRec {
	r.mu.Lock()
	defer r.mu.Unlock()
	rec := r.recs[id]
	if rec == nil || rec.sp != sp {
		rec = &syncRec{sp: sp, state: SyncOK}
		r.recs[id] = rec
	}
	r.ids[sp] = id
	return rec
}

// Attach is called after a space has been opened: when it is connected it syncs
// again (EnableSync goes over no network) and a sync starts in the background.
func (r *RemoteService) Attach(ctx context.Context, e Entry, sp *space.Space) {
	cfg, ok := ParseRemoteConfig(e.Remote)
	if !ok {
		return
	}
	o, err := r.syncOptions(e.ID, cfg)
	if err == nil {
		err = sp.EnableSync(ctx, o)
	}
	rec := r.track(e.ID, sp)
	if err != nil {
		r.log.Warn("a space could not be connected to its repository again", "space", e.ID, "error", r.scrubErr(e.ID, err))
		r.mu.Lock()
		rec.state, rec.code, rec.msg, rec.paused = SyncError, space.SyncOther, "The repository could not be set up again; connect it once more.", true
		r.mu.Unlock()
		return
	}
	r.mu.Lock()
	rec.state = e.Sync
	if rec.state != SyncOffline && rec.state != SyncError {
		rec.state = SyncOK
	}
	rec.due = r.nextDue()
	r.mu.Unlock()
	go r.background(ctx, e.ID)
}

// background runs one sync of a space that was just opened, holding the space
// open while it does.
func (r *RemoteService) background(ctx context.Context, id string) {
	sp, release, err := r.mgr.Acquire(ctx, id)
	if err != nil {
		return
	}
	defer release()
	r.runSync(ctx, id, sp)
}

// nextDue is when a space syncs next, from now. Hold mu.
func (r *RemoteService) nextDue() time.Time {
	iv := r.opt.Interval
	if iv <= 0 {
		return time.Time{}
	}
	j := r.opt.Jitter
	if j < 0 {
		j = 0
	}
	f := 1 + j*(2*rand.Float64()-1)
	return r.now().Add(time.Duration(float64(iv) * f))
}

// retryable says whether the same sync may work later without the person doing
// anything: the timer does not repeat what only they can fix.
func retryable(code string) bool {
	switch code {
	case space.SyncAuth, space.SyncHostKey, space.SyncUnrelated, space.SyncCase, space.SyncNoBranch:
		return false
	}
	return true
}

// runSync syncs an open space once and records what came of it. It is the one
// place a sync's outcome is noted: the registry's state, the rec, the log.
func (r *RemoteService) runSync(ctx context.Context, id string, sp *space.Space) (space.SyncResult, error) {
	ctx, cancel := context.WithTimeout(ctx, syncTimeout)
	defer cancel()
	return r.syncAndNote(ctx, id, sp)
}

func (r *RemoteService) syncAndNote(ctx context.Context, id string, sp *space.Space) (space.SyncResult, error) {
	res, err := sp.Sync(ctx)
	err = r.scrubErr(id, err)
	r.note(ctx, id, sp, res, err)
	return res, err
}

// note records the outcome of a sync: what the service remembers, the state the
// registry lists, the log.
func (r *RemoteService) note(ctx context.Context, id string, sp *space.Space, res space.SyncResult, err error) {
	if err != nil && ctx.Err() != nil {
		// Canceled by its caller (the engine shutting down, a request that
		// went away): nothing was learned about the repository. Counted as a
		// failure it would skip the last sync before the space is closed, and
		// what was written last would wait for the next open.
		r.log.Debug("a sync was canceled", "space", id, "error", err)
		return
	}
	if err == nil && sp != nil {
		// A pull may have changed the inbox in space.yml.
		if rerr := r.reg.RefreshInbox(ctx, id, sp); rerr != nil {
			r.log.Warn("could not refresh the inbox of a space from its files", "space", id, "error", rerr)
		}
	}
	rec := r.track(id, sp)
	r.mu.Lock()
	now := r.now()
	rec.attempt = now
	rec.due = r.nextDue()
	state := SyncOK
	if err != nil {
		state = SyncError
		var se *space.SyncError
		rec.msg, rec.code = err.Error(), space.SyncOther
		if errors.As(err, &se) {
			rec.code = se.Code
		}
		if rec.code == space.SyncOffline {
			state = SyncOffline
		}
		if soon := now.Add(time.Minute); rec.code == space.SyncBusy && rec.due.After(soon) {
			rec.due = soon // another git is at work, or a dead one's lock is not old enough yet; nothing goes over the network for it
		}
		rec.failedAt = now
		rec.paused = !retryable(rec.code)
	} else {
		rec.msg, rec.code, rec.paused = "", "", false
		rec.last = now
		if res.State != space.SyncEqual || res.ConflictPages > 0 {
			cp := res
			rec.result, rec.resultAt = &cp, now
		}
	}
	rec.state = state
	r.mu.Unlock()
	if e, ok := r.reg.Get(id); ok && e.Sync != state {
		if rerr := r.reg.SetSync(context.WithoutCancel(ctx), id, state); rerr != nil && !errors.Is(rerr, ErrNotFound) {
			r.log.Warn("recording the sync state of a space", "space", id, "error", rerr)
		}
	}
	if err != nil {
		r.log.Warn("a space did not sync", "space", id, "error", err)
	} else if res.State != space.SyncEqual {
		r.log.Info("a space synced", "space", id, "state", string(res.State), "pushed", res.Pushed, "pulled", res.Pulled, "conflicts", res.ConflictPages)
	}
}

// Info says how a space is connected and what is known of it; ok is false for
// a space that is not connected. It goes over no network.
func (r *RemoteService) Info(id string, sp *space.Space) (RemoteInfo, bool) {
	e, ok := r.reg.Get(id)
	if !ok {
		return RemoteInfo{}, false
	}
	cfg, ok := ParseRemoteConfig(e.Remote)
	if !ok {
		return RemoteInfo{}, false
	}
	info := RemoteInfo{Config: cfg, State: e.Sync, HostKey: r.opt.Creds.HostKey(id)}
	if info.State != SyncOffline && info.State != SyncError {
		info.State = SyncOK
	}
	info.Public, info.Fingerprint, _, _ = r.opt.Creds.PublicKey(id)
	if user, _, ok, _ := r.opt.Creds.Token(id); ok {
		info.TokenUser = user
		if user == "" {
			info.TokenUser = "x-access-token"
		}
	}
	r.mu.Lock()
	if rec := r.recs[id]; rec != nil && rec.sp == sp {
		info.State, info.ErrorCode, info.Error = rec.state, rec.code, rec.msg
		info.LastSync = rec.last
		if rec.result != nil {
			cp := *rec.result
			info.Result, info.At = &cp, rec.resultAt
		}
	}
	r.mu.Unlock()
	return info, true
}

// ErrNotConnected: the space is not connected to a repository of its own.
var ErrNotConnected = errors.New("the space is not connected to a repository")

// Key makes the key of a space, or with rotate replaces it, and returns its
// public half. A key that a connection uses is not replaced: the repository
// would refuse the new one and the space would stop syncing.
func (r *RemoteService) Key(id string, rotate bool) (public, fingerprint string, err error) {
	r.opMu.Lock()
	defer r.opMu.Unlock()
	if e, ok := r.reg.Get(id); ok && e.IsCopy() {
		return "", "", ErrCopy
	}
	if rotate {
		if e, ok := r.reg.Get(id); ok {
			if cfg, on := ParseRemoteConfig(e.Remote); on && cfg.Credential == CredSSH {
				return "", "", ErrKeyInUse
			}
		}
	}
	return r.opt.Creds.MakeKey(id, rotate)
}

// ErrKeyInUse: the space is connected with its key, so it is not replaced.
var ErrKeyInUse = errors.New("the space is connected with this key; disconnect it first")

// Connect connects the space to the repository, or changes the repository or
// the credential of a space that is connected, and syncs once before it
// answers. When that first sync fails nothing is changed: the space stays as
// it was, connected as before or not connected. (What a partial sync did to
// the pages is not undone: nothing is ever lost by it.)
func (r *RemoteService) Connect(ctx context.Context, id string, sp *space.Space, req ConnectRequest) (RemoteInfo, error) {
	r.opMu.Lock()
	defer r.opMu.Unlock()
	cfg, err := r.check(req)
	if err != nil {
		return RemoteInfo{}, err
	}
	e, ok := r.reg.Get(id)
	if !ok {
		return RemoteInfo{}, ErrNotFound
	}
	if e.IsCopy() {
		return RemoteInfo{}, ErrCopy
	}
	prev, wasConnected := ParseRemoteConfig(e.Remote)
	creds := r.opt.Creds
	// The credential of the request, kept where Git finds it. What it replaces
	// is remembered, to be put back if the first sync fails.
	var undoCred func()
	switch req.Type {
	case CredToken:
		oldUser, oldTok, had, _ := creds.Token(id)
		if req.Token == "" && !had {
			return RemoteInfo{}, invalid("An access token is needed.")
		}
		if req.Token != "" {
			if err := creds.SetToken(id, req.Username, req.Token); err != nil {
				return RemoteInfo{}, invalid("%s", r.scrub(id, err.Error()))
			}
			undoCred = func() {
				if had {
					creds.SetToken(id, oldUser, oldTok)
				} else {
					creds.Delete(id, CredToken)
				}
			}
		}
	case CredSSH:
		if _, _, has, _ := creds.PublicKey(id); !has {
			return RemoteInfo{}, invalid("Make the space's key first, add it to the repository, then connect.")
		}
	}
	rollback := func() {
		if undoCred != nil {
			undoCred()
		}
		if wasConnected {
			if o, err := r.syncOptions(id, prev); err == nil {
				sp.EnableSync(context.WithoutCancel(ctx), o)
			}
		} else {
			sp.DisableSync()
		}
	}
	o, err := r.syncOptions(id, cfg)
	if err != nil {
		rollback()
		return RemoteInfo{}, invalid("%s", r.scrub(id, err.Error()))
	}
	if err := sp.EnableSync(ctx, o); err != nil {
		rollback()
		return RemoteInfo{}, r.scrubErr(id, err)
	}
	r.track(id, sp)
	res, err := sp.Sync(ctx)
	if err != nil {
		rollback()
		return RemoteInfo{}, r.scrubErr(id, err)
	}
	r.note(ctx, id, sp, res, nil)
	if err := r.reg.SetRemote(ctx, id, cfg.json(), SyncOK); err != nil {
		rollback()
		return RemoteInfo{}, err
	}
	if wasConnected && prev.Credential != cfg.Credential {
		creds.Delete(id, prev.Credential) // the other kind is not needed any more
	}
	info, _ := r.Info(id, sp)
	return info, nil
}

// Disconnect makes the space a plain local one again with everything it has.
// Nothing is changed in the repository; the credentials are deleted.
func (r *RemoteService) Disconnect(ctx context.Context, id string, sp *space.Space) error {
	r.opMu.Lock()
	defer r.opMu.Unlock()
	e, ok := r.reg.Get(id)
	if !ok {
		return ErrNotFound
	}
	if _, on := ParseRemoteConfig(e.Remote); !on {
		return ErrNotConnected
	}
	if err := sp.DisableSync(); err != nil {
		return err
	}
	if err := r.reg.SetRemote(ctx, id, "{}", SyncLocal); err != nil {
		return err
	}
	r.mu.Lock()
	delete(r.recs, id)
	r.mu.Unlock()
	if err := r.opt.Creds.Delete(id, ""); err != nil {
		r.log.Warn("deleting the credentials of a disconnected space", "space", id, "error", err)
	}
	return nil
}

// SyncNow syncs a connected, open space now, and says what it did.
func (r *RemoteService) SyncNow(ctx context.Context, id string, sp *space.Space) (RemoteInfo, space.SyncResult, error) {
	if _, ok := r.Info(id, sp); !ok {
		return RemoteInfo{}, space.SyncResult{}, ErrNotConnected
	}
	res, err := r.runSync(ctx, id, sp)
	info, _ := r.Info(id, sp)
	return info, res, err
}

// CloseSpace is what the manager closes a space with: a last sync of a
// connected one, with a short deadline (which a git that is moving the files by
// then outlasts, see space.Sync; skipped when the repository could not
// be reached a moment ago, so a closed laptop lid does not make shutting down
// slow), then the space's own Close, which commits what is pending.
func (r *RemoteService) CloseSpace(sp *space.Space) error {
	r.mu.Lock()
	id, tracked := r.ids[sp]
	var skip bool
	if tracked {
		rec := r.recs[id]
		skip = rec != nil && rec.state != SyncOK && r.now().Sub(rec.failedAt) < time.Minute
	}
	r.mu.Unlock()
	if tracked && !skip && sp.Syncs() {
		ctx, cancel := context.WithTimeout(context.Background(), r.opt.FinalDeadline)
		_, err := r.syncAndNote(ctx, id, sp)
		cancel()
		if err != nil {
			r.log.Info("the last sync before closing a space did not finish; what it has waits for the next open", "space", id)
		}
	}
	err := sp.Close()
	r.mu.Lock()
	if tracked {
		delete(r.ids, sp)
		if rec := r.recs[id]; rec != nil && rec.sp == sp {
			delete(r.recs, id)
		}
	}
	r.mu.Unlock()
	if tracked && r.opt.Closed != nil {
		r.opt.Closed(id)
	}
	return err
}

// Run is the timer: it syncs the open spaces that are connected, each when it
// is due, until ctx ends. It opens nothing.
func (r *RemoteService) Run(ctx context.Context) {
	if r.opt.Interval <= 0 {
		return
	}
	tick := r.opt.Tick
	if tick <= 0 {
		tick = max(r.opt.Interval/5, 10*time.Millisecond)
	}
	t := time.NewTicker(tick)
	defer t.Stop()
	for {
		select {
		case <-t.C:
			r.sweep(ctx)
		case <-ctx.Done():
			return
		}
	}
}

func (r *RemoteService) sweep(ctx context.Context) {
	var due []string
	now := r.now()
	r.mu.Lock()
	for id, rec := range r.recs {
		if !rec.paused && !rec.due.IsZero() && !now.Before(rec.due) {
			due = append(due, id)
		}
	}
	r.mu.Unlock()
	for _, id := range due {
		if ctx.Err() != nil {
			return
		}
		sp, release, ok := r.mgr.AcquireOpen(id)
		if !ok {
			continue // closed meanwhile: it is not woken for this
		}
		r.mu.Lock()
		rec := r.recs[id]
		still := rec != nil && rec.sp == sp && sp.Syncs()
		r.mu.Unlock()
		if still {
			r.runSync(ctx, id, sp)
		}
		release()
	}
}

// Join makes a new space of the repository: the repository is cloned into a
// folder of the data directory, which becomes the space, and the space is
// connected to it with the token. A repository that is empty, or has no such
// branch, gives a new space that is connected and pushes what it is given. When
// anything fails the space is not left behind.
func (r *RemoteService) Join(ctx context.Context, name, inbox string, req ConnectRequest) (Entry, error) {
	if r.opt.Service == nil {
		return Entry{}, errors.New("spaces: the remote service has no space service")
	}
	if req.Type != CredToken {
		return Entry{}, invalid("To join an existing repository, use its https address and an access token. (To use a key, make the space first, then connect it.)")
	}
	if strings.TrimSpace(req.Token) == "" {
		return Entry{}, invalid("An access token is needed.")
	}
	cfg, err := r.check(req)
	if err != nil {
		return Entry{}, err
	}
	var scrubTok = func(err error) error {
		if err == nil {
			return nil
		}
		return errors.New(strings.ReplaceAll(gitstore.Scrub(err.Error()), req.Token, "***"))
	}
	e, err := r.opt.Service.CreateFrom(ctx, name, inbox, func(ctx context.Context, id, root string) (string, error) {
		cred := gitstore.Token{Username: req.Username, URL: cfg.URL, Get: func() (string, error) { return req.Token, nil }}
		repo := gitstore.Open(gitstore.Options{Dir: root, Cred: cred, NetTimeout: r.opt.NetTimeout, AllowUnsafe: r.opt.AllowLocal, Flush: true})
		if err := repo.Init(ctx, DefaultBranch); err != nil {
			return "", scrubTok(err)
		}
		if err := repo.SetRemote(ctx, cfg.URL); err != nil {
			return "", scrubTok(err)
		}
		has, err := repo.HasBranch(ctx, cfg.Branch)
		if err != nil {
			return "", netFailure(req.Token, err)
		}
		given := strings.TrimSpace(name)
		if !has {
			return given, nil
		}
		if err := repo.Fetch(ctx, cfg.Branch, true); err != nil {
			return "", netFailure(req.Token, err)
		}
		tip := repo.RemoteTip(ctx, cfg.Branch)
		if tip == "" {
			return "", &space.SyncError{Code: space.SyncNoBranch, Msg: "the repository has no such branch"}
		}
		files, err := repo.TrackedFiles(ctx, tip)
		if err != nil {
			return "", scrubTok(err)
		}
		if err := repo.ResetHard(ctx, tip); err != nil {
			return "", scrubTok(err)
		}
		// Nothing notes this move: a crash before the space is registered leaves a
		// folder nobody uses. Once it is, a file that is not there is one the
		// person deleted, so all are on the disk before.
		if err := errors.Join(repo.FlushFiles(ctx, files, false), osfile.SyncDir(filepath.Dir(root))); err != nil {
			return "", scrubTok(err)
		}
		if _, err := os.Stat(filepath.Join(root, ".petalbook", "space.yml")); err == nil {
			return "", nil // the repository is a space already: it keeps its name
		}
		if given == "" {
			given = nameOfURL(cfg.URL)
		}
		return given, nil
	})
	if err != nil {
		return Entry{}, err
	}
	fail := func(err error) (Entry, error) {
		if _, rerr := r.opt.Service.Remove(context.WithoutCancel(ctx), e.ID, true); rerr != nil {
			r.log.Warn("removing a space whose repository could not be joined", "space", e.ID, "error", rerr)
		}
		return Entry{}, err
	}
	sp, release, err := r.mgr.Acquire(ctx, e.ID)
	if err != nil {
		return fail(err)
	}
	defer release()
	if _, err := r.Connect(ctx, e.ID, sp, req); err != nil {
		release()
		return fail(err)
	}
	e, _ = r.reg.Get(e.ID)
	return e, nil
}

// netFailure turns the failure of a command that talks to the repository into
// the SyncError the API maps, with the token taken out of what it says.
func netFailure(token string, err error) error {
	msg := "could not reach the repository"
	var ne *gitstore.NetError
	if errors.As(err, &ne) {
		msg = ne.Msg
	}
	code := space.SyncOther
	switch gitstore.KindOf(err) {
	case gitstore.KindOffline:
		code = space.SyncOffline
	case gitstore.KindAuth:
		code = space.SyncAuth
	case gitstore.KindHostKey:
		code = space.SyncHostKey
	}
	if len(token) >= 3 {
		msg = strings.ReplaceAll(msg, token, "***")
	}
	return &space.SyncError{Code: code, Msg: gitstore.Scrub(msg)}
}

// nameOfURL is a name for a space made of a repository: the last part of its
// address, without ".git".
func nameOfURL(raw string) string {
	p := raw
	if u, err := url.Parse(raw); err == nil && u.Path != "" {
		p = u.Path
	}
	p = strings.TrimSuffix(strings.TrimRight(p, "/"), ".git")
	if i := strings.LastIndexAny(p, "/:"); i >= 0 {
		p = p[i+1:]
	}
	p = strings.TrimSpace(path.Base(p))
	if p == "" || p == "." || p == "/" {
		return space.DefaultName
	}
	return p
}
