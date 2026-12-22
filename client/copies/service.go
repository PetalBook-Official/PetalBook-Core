package copies

import (
	"cmp"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"log/slog"
	mrand "math/rand/v2"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/osfile"
	"petalbook.app/core/internal/secretfile"
)

// Defaults of Options.
const (
	DefaultInterval    = time.Minute
	DefaultJitter      = 0.15
	DefaultCommitDelay = 10 * time.Second
	DefaultFinal       = 5 * time.Second
	DefaultCacheLimit  = 1 << 30

	maxBackoff = 30 * time.Minute
	// endedEvery is how often a credential that ended is asked about.
	endedEvery = time.Hour
	// farthest is the longest that anything waits: a due time beyond it is a
	// clock that was set back.
	farthest = time.Hour
	// spareDisk is what a first copy leaves free, and lowDisk what is needed to
	// fetch anything.
	spareDisk = 1 << 30
	lowDisk   = 64 << 20
	// fetchesAtOnce is how many copies of an account sync at a time.
	fetchesAtOnce = 2
)

// Options configures a Service.
type Options struct {
	DB       DB
	Registry *spaces.Registry
	Manager  *spaces.Manager
	Layout   spaces.Layout
	// Inbox is the inbox of a copy until its own settings are read.
	Inbox string
	// Device is the name the server shows for this device (the machine's when
	// "").
	Device string
	// Interval is how often a credential asks where its copies are, Jitter how
	// far, as a share of it, that moves either way (negative for none), and
	// CommitDelay how long after a commit here it asks.
	Interval, CommitDelay time.Duration
	Jitter                float64
	// Final bounds the last sending when the service closes.
	Final time.Duration
	// CacheLimit bounds the attachments kept of an account, in bytes.
	CacheLimit int64
	// Transport carries the requests (http.DefaultTransport when nil).
	Transport http.RoundTripper
	// NetTimeout bounds a Git command that talks to a server.
	NetTimeout time.Duration
	// Unsafe accepts a server over http anywhere. For tests only.
	Unsafe bool
	// FreeDisk says how many bytes may still be written at a folder.
	FreeDisk func(dir string) (int64, error)
	Now      func() time.Time
	Logger   *slog.Logger
}

// credential is one way to reach an account.
type credential struct {
	credRow
	src     Credential
	up      Upstream
	due     time.Time
	fails   int
	running bool
	// notBefore is what the server asked for with Retry-After.
	notBefore time.Time
}

type account struct {
	Account
	install string
	creds   []*credential
	// offline: the last request did not reach the server.
	offline bool
	// personalTried: the person's own space was looked for since the start.
	personalTried bool
	fetches       chan struct{}
	first         chan struct{}
	cache         *cache
	owed          []string // removals the server has not been told of
}

// copyState is a copy and what is known of it only while the service runs.
type copyState struct {
	row
	// op is held by whoever works on the copy: one sync, one removal.
	op chan struct{}
	// dirty: the space has a commit, or may have one, that nobody has looked
	// at yet for something to send. sending: there is a saved change.
	dirty, sending bool
	syncing        bool
	due            time.Time // not before, after a failure
	notBefore      time.Time // nor by hand: Retry-After
	fails          int
	failed         string // what the last sync hit, "" when it did not
	quotaAt        string // the commit at which the server had no room for more
	conflicts      int
	kept           bool // to be released, but for what is unsent in it
}

// Service keeps the copies. It is safe for concurrent use.
//
// Locks, in the order they are taken: a copy's op, the space (the manager's,
// then the engine's own), wmu, mu. mu guards the maps and what they hold and is
// never held while anything is waited for.
type Service struct {
	opt Options
	now func() time.Time
	log *slog.Logger

	wmu sync.Mutex // one change of the rows at a time: file and memory in one order

	mu       sync.Mutex
	accounts map[string]*account
	copies   map[string]*copyState
	looping  bool
	closed   bool

	wake chan struct{}
	stop context.Context
	end  context.CancelFunc
	wg   sync.WaitGroup

	// step, a test's, is told where the work is; it stops there by a panic.
	step func(name string)
	// manual, a test's: no loop is started, the test calls poll.
	manual bool
	// partFiles is maxPartFiles, but in a test.
	partFiles int
}

var (
	// ErrNoAccount: there is no such account.
	ErrNoAccount = errors.New("no such account")
	// ErrNoCopy: there is no such copy.
	ErrNoCopy = errors.New("no such copy")
	// ErrClosed: the service is closing.
	ErrClosed = errors.New("the copies are being closed")
)

// ReadOnlyError refuses a change to a copy that may only be read.
type ReadOnlyError struct{ Reason string }

func (e *ReadOnlyError) Error() string {
	return "this copy can only be read now (" + e.Reason + ")"
}

// New loads the accounts and copies. Nothing runs until Start.
func New(ctx context.Context, opt Options) (*Service, error) {
	if opt.Interval <= 0 {
		opt.Interval = DefaultInterval
	}
	if opt.Jitter == 0 {
		opt.Jitter = DefaultJitter
	}
	if opt.CommitDelay <= 0 {
		opt.CommitDelay = DefaultCommitDelay
	}
	if opt.Final <= 0 {
		opt.Final = DefaultFinal
	}
	if opt.CacheLimit <= 0 {
		opt.CacheLimit = DefaultCacheLimit
	}
	if opt.Transport == nil {
		opt.Transport = http.DefaultTransport
	}
	if opt.FreeDisk == nil {
		opt.FreeDisk = freeDisk
	}
	if opt.Device == "" {
		opt.Device, _ = os.Hostname()
	}
	if opt.Now == nil {
		opt.Now = time.Now
	}
	if opt.Logger == nil {
		opt.Logger = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	s := &Service{opt: opt, now: opt.Now, log: opt.Logger, accounts: map[string]*account{}, copies: map[string]*copyState{}, wake: make(chan struct{}, 1), partFiles: maxPartFiles}
	s.stop, s.end = context.WithCancel(context.Background())
	accounts, creds, err := loadAccounts(ctx, opt.DB.Q())
	if err != nil {
		return nil, err
	}
	for _, a := range accounts {
		ac, err := s.newAccount(ctx, a)
		if err != nil {
			return nil, err
		}
		s.accounts[a.ID] = ac
	}
	for _, c := range creds {
		if a := s.accounts[c.Account]; a != nil {
			a.creds = append(a.creds, s.credential(a, c))
		}
	}
	rows, err := loadCopies(ctx, opt.DB.Q())
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		if s.accounts[r.Account] == nil {
			continue
		}
		c := newCopy(r)
		if r.State != stateMaking {
			// What the last run left is told by files alone: no Git, nothing
			// opened.
			c.dirty = r.Looked == "" || headFile(s.root(r.ID)) != r.Looked || space.StateClean(opt.Layout.StateDir(r.ID)) != ""
			snd, err := getSend(ctx, opt.DB.Q(), r.ID)
			if err != nil {
				return nil, err
			}
			c.sending = snd != nil
		}
		s.copies[r.ID] = c
	}
	return s, nil
}

func newCopy(r row) *copyState { return &copyState{row: r, op: make(chan struct{}, 1)} }

func (s *Service) newAccount(ctx context.Context, a Account) (*account, error) {
	install, err := s.installID(a.ID)
	if err != nil {
		return nil, err
	}
	ac := &account{Account: a, install: install, fetches: make(chan struct{}, fetchesAtOnce), first: make(chan struct{}, 1)}
	if ac.cache, err = s.openCache(ctx, a.ID); err != nil {
		return nil, err
	}
	if ac.owed, err = confirms(ctx, s.opt.DB.Q(), a.ID); err != nil {
		return nil, err
	}
	return ac, nil
}

func (s *Service) credential(a *account, r credRow) *credential {
	c := &credential{credRow: r, src: &tokenFile{id: r.ID, path: s.tokenPath(a.ID, r.ID)}}
	c.up = s.dial(a.Origin, c.src)
	return c
}

func (s *Service) dial(origin string, src Credential) Upstream {
	return newHTTPUpstream(s.stop, origin, src, s.opt.Transport, s.now)
}

// Folders and files ----------------------------------------------------------

func (s *Service) accountDir(id string) string {
	return filepath.Join(s.opt.Layout.Dir, "accounts", id)
}

func (s *Service) tokenPath(account, id string) string {
	return filepath.Join(s.accountDir(account), "credentials", id)
}

func (s *Service) root(id string) string {
	return s.opt.Layout.Root(spaces.Entry{ID: id})
}

// installID is the id by which a server knows this installation, made the first
// time it is needed.
func (s *Service) installID(account string) (string, error) {
	p := filepath.Join(s.accountDir(account), "install")
	b, err := osfile.ReadFile(p)
	if id := strings.TrimSpace(string(b)); err == nil && len(id) == 32 {
		return id, nil
	} else if err != nil && !errors.Is(err, os.ErrNotExist) {
		return "", err
	}
	if err := secretfile.MkdirAll(s.accountDir(account)); err != nil {
		return "", err
	}
	id := randomID()
	return id, secretfile.Write(p, []byte(id+"\n"))
}

func randomID() string {
	var b [16]byte
	if _, err := rand.Read(b[:]); err != nil {
		panic("copies: no randomness: " + err.Error())
	}
	return hex.EncodeToString(b[:])
}

func accountID(origin, person string) string {
	sum := sha256.Sum256([]byte(origin + "\n" + person))
	return hex.EncodeToString(sum[:8])
}

// tokenFile is a token kept in a file of the account that runs the engine.
type tokenFile struct{ id, path string }

func (t *tokenFile) ID() string   { return t.id }
func (t *tokenFile) Kind() string { return CredentialToken }

func (t *tokenFile) Token(context.Context, bool) (string, error) {
	b, err := osfile.ReadFile(t.path)
	if err != nil {
		return "", errors.New("the token cannot be read")
	}
	if tok := strings.TrimSpace(string(b)); tok != "" {
		return tok, nil
	}
	return "", errors.New("there is no token")
}

// headFile is the commit a repository is at, read from its files; "" when that
// does not tell.
func headFile(root string) string {
	gd := filepath.Join(root, ".git")
	b, err := osfile.ReadFile(filepath.Join(gd, "HEAD"))
	if err != nil {
		return ""
	}
	head := strings.TrimSpace(string(b))
	ref, ok := strings.CutPrefix(head, "ref: ")
	if !ok {
		return head
	}
	if b, err := osfile.ReadFile(filepath.Join(gd, filepath.FromSlash(ref))); err == nil {
		return strings.TrimSpace(string(b))
	}
	packed, err := osfile.ReadFile(filepath.Join(gd, "packed-refs"))
	if err != nil {
		return ""
	}
	for l := range strings.Lines(string(packed)) {
		if id, name, ok := strings.Cut(strings.TrimSpace(l), " "); ok && name == ref {
			return id
		}
	}
	return ""
}

// Rows -----------------------------------------------------------------------

// update changes the row of a copy, in the file and then in memory. with, when
// not nil, is part of the same transaction. Neither waits for anything: a
// change that began is finished though ctx ends.
func (s *Service) update(ctx context.Context, id string, f func(*row), with func(q userstate.Q) error) error {
	s.wmu.Lock()
	defer s.wmu.Unlock()
	s.mu.Lock()
	c := s.copies[id]
	var r row
	if c != nil {
		r = c.row
	}
	s.mu.Unlock()
	if c == nil {
		return ErrNoCopy
	}
	was := r
	f(&r)
	ctx = context.WithoutCancel(ctx)
	if with == nil && sameRow(was, r) {
		return nil
	}
	if err := s.opt.DB.Tx(ctx, "", func(q userstate.Q) error {
		if err := putCopy(ctx, q, r); err != nil || with == nil {
			return err
		}
		return with(q)
	}); err != nil {
		return err
	}
	s.mu.Lock()
	c.row = r
	s.mu.Unlock()
	return nil
}

func sameRow(a, b row) bool {
	if !slices.Equal(a.Held, b.Held) || a.Move != b.Move {
		return false
	}
	a.Held, b.Held = nil, nil
	return a.key() == b.key()
}

// key is a row without what cannot be compared.
func (r row) key() rowKey {
	return rowKey{r.ID, r.Account, r.Space, r.Credential, r.Name, r.Role, r.Branch, r.Assets, r.State, r.Reason, r.Shared, r.Looked, r.Removing,
		r.Personal, r.Confirm, r.MaxFile, r.Unsent, r.Synced, r.Created}
}

type rowKey struct {
	id, account, space, credential, name, role, branch, assets, state, reason, shared, looked, removing string
	personal, confirm                                                                                   bool
	maxFile                                                                                             int64
	unsent                                                                                              int
	synced, created                                                                                     time.Time
}

func (s *Service) row(id string) (row, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if c := s.copies[id]; c != nil {
		return c.row, true
	}
	return row{}, false
}

func (s *Service) get(id string) (*copyState, *account) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.copies[id]
	if c == nil {
		return nil, nil
	}
	return c, s.accounts[c.Account]
}

// credOf is the credential a copy is reached with, nil when it is gone.
func (s *Service) credOf(r row) *credential {
	s.mu.Lock()
	defer s.mu.Unlock()
	if a := s.accounts[r.Account]; a != nil {
		for _, c := range a.creds {
			if c.ID == r.Credential {
				return c
			}
		}
	}
	return nil
}

// lock takes a copy for one piece of work.
func (c *copyState) lock(ctx context.Context) error {
	select {
	case c.op <- struct{}{}:
		return nil
	default:
	}
	select {
	case c.op <- struct{}{}:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

func (c *copyState) unlock() { <-c.op }

func (s *Service) at(name string) {
	if s.step != nil {
		s.step(name)
	}
}

// Accounts -------------------------------------------------------------------

// Connect adds a way to reach a person's spaces on a server: a token they made
// there. Copies of the account that no other way reaches any more are taken up
// again with it, and the person's own space is kept, once.
func (s *Service) Connect(ctx context.Context, origin, token string) (Account, error) {
	origin, err := ParseOrigin(origin, s.opt.Unsafe)
	if err != nil {
		return Account{}, err
	}
	token = strings.TrimSpace(token)
	if token == "" || strings.ContainsAny(token, "\r\n\x00 ") {
		return Account{}, errors.New("that is not a token")
	}
	who, err := s.dial(origin, givenToken(token)).Session(ctx)
	if err != nil {
		return Account{}, err
	}
	id := accountID(origin, who.Person)
	// The same token again is the credential there is.
	s.mu.Lock()
	var again *credential
	if a := s.accounts[id]; a != nil {
		for _, c := range a.creds {
			if t, terr := c.src.Token(ctx, false); terr == nil && t == token {
				again = c
			}
		}
	}
	s.mu.Unlock()
	cr := credRow{Account: id, ID: randomID()[:16], Kind: CredentialToken}
	if again != nil {
		cr.ID = again.ID
	}
	// The file first: a row without its token could never be used.
	p := s.tokenPath(id, cr.ID)
	if err := secretfile.MkdirAll(s.accountDir(id)); err != nil {
		return Account{}, err
	}
	if err := secretfile.MkdirAll(filepath.Dir(p)); err != nil {
		return Account{}, err
	}
	if err := secretfile.Write(p, []byte(token+"\n")); err != nil {
		return Account{}, err
	}
	s.wmu.Lock()
	now := s.now().UnixMilli()
	err = s.opt.DB.Tx(context.WithoutCancel(ctx), "", func(q userstate.Q) error {
		if _, err := q.Exec(ctx, `INSERT INTO accounts(id, origin, person, name, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name`,
			id, origin, who.Person, who.Name, now); err != nil {
			return err
		}
		_, err := q.Exec(ctx, `INSERT INTO account_credentials(account, id, kind, created) VALUES (?, ?, ?, ?) ON CONFLICT (account, id) DO UPDATE SET state = 'ok', ended_copies = ''`, id, cr.ID, cr.Kind, now)
		return err
	})
	s.wmu.Unlock()
	if err != nil {
		return Account{}, err
	}
	s.mu.Lock()
	a := s.accounts[id]
	s.mu.Unlock()
	if a == nil {
		if a, err = s.newAccount(ctx, Account{ID: id, Origin: origin, Person: who.Person}); err != nil {
			return Account{}, err
		}
	}
	s.mu.Lock()
	if had := s.accounts[id]; had != nil {
		a = had
	}
	s.accounts[id] = a
	a.Name = who.Name
	cred := again
	if cred == nil {
		cred = s.credential(a, cr)
		a.creds = append(a.creds, cred)
	}
	cred.Ended, cred.EndedCopies, cred.due = false, "", time.Time{}
	out := a.Account
	s.mu.Unlock()
	if err := s.takeUp(ctx, a, cred); err != nil {
		// It is tried again with the next heads.
		s.log.Warn("the copies of an account could not all be taken up with its new sign-in", "account", id, "error", err)
	}
	s.keepPersonal(ctx, a, cred)
	s.Start()
	return out, nil
}

// givenToken is a token that is not kept yet.
type givenToken string

func (givenToken) ID() string                                    { return "" }
func (givenToken) Kind() string                                  { return CredentialToken }
func (t givenToken) Token(context.Context, bool) (string, error) { return string(t), nil }

// takeUp registers the copies of an account again through a new credential, as
// the server keys what it knows of them by the install, and reaches those with
// it that are not reached, or only for reading, now.
func (s *Service) takeUp(ctx context.Context, a *account, cred *credential) error {
	var first error
	for _, r := range s.rowsOf(a.ID) {
		if r.Credential == cred.ID && r.State == stateOK {
			continue
		}
		in, err := cred.up.Info(ctx, r.Space)
		var re *Refusal
		if errors.As(err, &re) && re.Code == SaysCopyRemoved {
			// Asked for while the copy had no way to be told.
			err = s.act(ctx, r.ID, decideHead(situation{Space: r.Space}, Head{Space: r.Space, State: HeadRemove}), false)
			first = cmp.Or(first, err)
			continue
		} else if errors.As(err, &re) {
			continue // not reached this way
		} else if err != nil {
			first = cmp.Or(first, err)
			continue
		}
		had := s.credOf(r)
		if had != nil && !had.Ended && had != cred && (r.State == stateOK || !in.Write) {
			continue
		}
		if err := cred.up.Register(ctx, r.Space, a.install, s.opt.Device); err != nil {
			first = cmp.Or(first, err)
			continue
		}
		if err := s.update(ctx, r.ID, func(r *row) {
			r.Credential, r.Role, r.MaxFile = cred.ID, in.Role, in.MaxFile
		}, nil); err != nil {
			first = cmp.Or(first, err)
		}
	}
	return first
}

func (s *Service) rowsOf(account string) []row {
	s.mu.Lock()
	defer s.mu.Unlock()
	var out []row
	for _, c := range s.copies {
		if c.Account == account {
			out = append(out, c.row)
		}
	}
	slices.SortFunc(out, func(a, b row) int { return strings.Compare(a.ID, b.ID) })
	return out
}

// Accounts are the accounts there are.
func (s *Service) Accounts() []Account {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Account, 0, len(s.accounts))
	for _, a := range s.accounts {
		out = append(out, a.Account)
	}
	slices.SortFunc(out, func(a, b Account) int { return strings.Compare(a.ID, b.ID) })
	return out
}

// The engine's side ------------------------------------------------------------

// OpenOptions are what a copy is opened with besides what every space is: ok is
// false for a space that is no copy.
func (s *Service) OpenOptions(e spaces.Entry, o *space.Options) {
	if !e.IsCopy() {
		return
	}
	o.NoServiceWrites = true
	id := e.ID
	o.WriteGate = func() error { return s.MayWrite(id) }
	if c, a := s.get(id); c != nil && a != nil {
		if r, _ := s.row(id); r.Assets != AssetsInSpace {
			o.Assets = &backend{s: s, a: a, id: id, space: r.Space}
		}
	}
}

// MayWrite is nil when a person may change the space now, and a *ReadOnlyError
// for a copy that they may only read.
func (s *Service) MayWrite(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.copies[id]
	if c == nil || c.State != stateReadOnly {
		return nil
	}
	return &ReadOnlyError{Reason: c.Reason}
}

// Attach is called with a copy that was just opened, before anyone has it.
// Whatever goes wrong only keeps it from syncing: what is in it can be read.
func (s *Service) Attach(ctx context.Context, e spaces.Entry, sp *space.Space) {
	if !e.IsCopy() {
		return
	}
	c, a := s.get(e.ID)
	if c == nil || a == nil {
		s.log.Warn("a copy of a server's space is not known any more; it does not sync", "space", e.ID)
		return
	}
	r, _ := s.row(e.ID)
	id := e.ID
	sp.OnCommitted(func([]string) { s.committed(id) })
	u := s.dial(a.Origin, nil).Fetch(r.Space)
	if err := sp.EnableSync(ctx, space.SyncOptions{URL: u, Branch: r.Branch, Partial: true, NetTimeout: s.opt.NetTimeout, AllowUnsafe: plain(a.Origin), Cred: s.gitToken(id, u)}); err != nil {
		s.log.Warn("a copy cannot sync", "space", id, "error", gitstore.Scrub(err.Error()))
	}
	if r.Move != nil {
		// Cut short by a crash: put right before anybody reads the files. When
		// it cannot be now, the next sync does it.
		if err := s.finishMove(ctx, id, sp); err != nil {
			s.log.Warn("a copy's files are still half way between two versions", "space", id, "error", err)
		}
	}
}

// plain says whether an account's server is spoken to without TLS, which
// ParseOrigin allows for this machine itself.
func plain(origin string) bool { return strings.HasPrefix(origin, "http://") }

// gitToken is what Git fetches a copy with: the token of whatever credential
// the copy is reached with when the command runs.
func (s *Service) gitToken(id, url string) gitstore.Credential {
	return gitstore.Token{Username: "petalbook", URL: url, NoRedirects: true, Get: func() (string, error) {
		r, ok := s.row(id)
		if !ok {
			return "", ErrNoCopy
		}
		c := s.credOf(r)
		if c == nil {
			return "", errors.New("the account has no sign-in")
		}
		return c.src.Token(s.stop, false)
	}}
}

// committed is told that a copy has a new commit of what was written here.
func (s *Service) committed(id string) {
	s.mu.Lock()
	c := s.copies[id]
	if c == nil {
		s.mu.Unlock()
		return
	}
	c.dirty = true
	soon := false
	if c.State == stateOK && !c.syncing {
		if a := s.accounts[c.Account]; a != nil {
			for _, cr := range a.creds {
				if at := s.now().Add(s.opt.CommitDelay); cr.ID == c.Credential && !cr.Ended && !cr.running && cr.fails == 0 && at.Before(cr.due) {
					cr.due, soon = at, true
				}
			}
		}
	}
	s.mu.Unlock()
	if soon {
		s.poke()
	}
}

// The loop -------------------------------------------------------------------

// Start begins to keep the copies in step, in the background, when there is an
// account; Connect calls it too.
func (s *Service) Start() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.looping || s.closed || len(s.accounts) == 0 || s.manual {
		return
	}
	s.looping = true
	s.wg.Add(1)
	go s.loop()
}

func (s *Service) loop() {
	defer s.wg.Done()
	t := time.NewTimer(0)
	defer t.Stop()
	for {
		select {
		case <-s.stop.Done():
			return
		case <-t.C:
		case <-s.wake:
		}
		wait := min(s.poll().Sub(s.now()), farthest)
		t.Reset(max(wait, time.Second))
	}
}

func (s *Service) poke() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}

// Hint is news from outside that something is worth doing now.
type Hint int

const (
	// NetworkBack: the device has a network again.
	NetworkBack Hint = iota
	// WindowSwitched: the person went back to the server's own pages, where
	// what they wrote here should be.
	WindowSwitched
)

// Hint makes the accounts that wait ask now. What a server asked to wait for is
// still waited for.
func (s *Service) Hint(h Hint) {
	s.mu.Lock()
	now := s.now()
	for _, a := range s.accounts {
		for _, c := range a.creds {
			if !c.Ended && (h == WindowSwitched || a.offline) {
				c.due, c.fails = now, 0
				if c.notBefore.After(now) {
					c.due = c.notBefore
				}
			}
		}
	}
	s.mu.Unlock()
	s.poke()
}

// poll starts what is due and says when it wants to be called next.
func (s *Service) poll() time.Time {
	now := s.now()
	next := now.Add(farthest)
	type todo struct {
		a *account
		c *credential
	}
	var heads []todo
	var making, removing []string
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return next
	}
	for id, c := range s.copies {
		if c.due.Sub(now) > farthest {
			c.due = now.Add(farthest)
		}
		if c.syncing || c.due.After(now) {
			if c.due.After(now) && (c.State == stateMaking || c.Removing != "") && c.due.Before(next) {
				next = c.due
			}
			continue
		}
		switch {
		case c.Removing != "":
			c.syncing = true
			removing = append(removing, id)
		case c.State == stateMaking && c.Reason != ReasonNames:
			c.syncing = true
			making = append(making, id)
		}
	}
	for _, a := range s.accounts {
		for _, c := range a.creds {
			if c.due.Sub(now) > farthest {
				c.due = now.Add(farthest)
			}
			if c.running || !s.wantedLocked(a, c) {
				continue
			}
			if c.due.After(now) {
				if c.due.Before(next) {
					next = c.due
				}
				continue
			}
			c.running = true
			heads = append(heads, todo{a, c})
		}
	}
	s.mu.Unlock()
	for _, id := range removing {
		s.background(func() { s.finish(id, s.resumeRemoval(s.stop, id)) })
	}
	for _, id := range making {
		s.background(func() { s.finish(id, s.make(s.stop, id)) })
	}
	for _, h := range heads {
		s.background(func() { s.round(s.stop, h.a, h.c) })
	}
	return next
}

// wantedLocked says whether a credential has anything to ask for.
func (s *Service) wantedLocked(a *account, c *credential) bool {
	if !a.personalDone && !a.personalTried && !c.Ended {
		return true
	}
	if len(a.owed) > 0 {
		return true
	}
	for _, r := range s.copies {
		if r.Account == a.ID && r.Credential == c.ID && r.State != stateMaking {
			return true
		}
	}
	return false
}

func (s *Service) background(f func()) {
	s.spawn(func() {
		f()
		s.poke()
	})
}

// spawn runs f beside, unless the service is closing; Close waits for it.
func (s *Service) spawn(f func()) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return false
	}
	s.wg.Add(1)
	go func() {
		defer s.wg.Done()
		f()
	}()
	return true
}

// finish notes how a piece of work on a copy ended, and when it may be tried
// again.
func (s *Service) finish(id string, err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.copies[id]
	if c == nil {
		return
	}
	c.syncing = false
	now := s.now()
	if err == nil {
		c.fails, c.failed, c.due, c.notBefore = 0, "", time.Time{}, time.Time{}
		if a := s.accounts[c.Account]; a != nil {
			a.offline = false
			if c.dirty && c.State == stateOK { // written while it synced
				for _, cr := range a.creds {
					if at := now.Add(s.opt.CommitDelay); cr.ID == c.Credential && !cr.Ended && cr.fails == 0 && at.Before(cr.due) {
						cr.due = at
					}
				}
			}
		}
		return
	}
	if s.stop.Err() != nil {
		return
	}
	c.failed = gitstore.Scrub(err.Error())
	var u *Unavailable
	wait := time.Duration(0)
	if errors.As(err, &u) {
		wait = min(u.RetryAfter, farthest)
	}
	c.notBefore = now.Add(wait)
	if isOffline(err) {
		if a := s.accounts[c.Account]; a != nil {
			a.offline = true
		}
		// Tried again with the next heads that gets through.
		c.due = c.notBefore
		if c.State == stateMaking || c.Removing != "" {
			c.due = now.Add(max(wait, s.jittered()))
		}
		return
	}
	c.due = now.Add(max(wait, backoff(s.opt.Interval, c.fails)))
	c.fails++
	s.log.Warn("a copy did not sync", "space", id, "error", c.failed)
}

// backoff is how long is waited after fails failures and one more.
func backoff(every time.Duration, fails int) time.Duration {
	d := every
	for range min(fails, 20) {
		d *= 2
	}
	return min(d, maxBackoff)
}

func (s *Service) jittered() time.Duration {
	j := max(0, s.opt.Jitter)
	return time.Duration(float64(s.opt.Interval) * (1 + j*(2*mrand.Float64()-1)))
}

// round asks once where the copies of a credential are and does what follows.
func (s *Service) round(ctx context.Context, a *account, cred *credential) {
	jobs, err := s.heads(ctx, a, cred, "", false)
	s.mu.Lock()
	cred.running = false
	cred.due = s.nextAsk(a, cred, err)
	s.mu.Unlock()
	s.confirmRemovals(ctx, a, cred)
	if err != nil {
		return
	}
	s.keepPersonal(ctx, a, cred)
	for _, j := range s.order(jobs) {
		s.background(func() { s.finish(j.id, s.actIn(ctx, a, j)) })
	}
}

// nextAsk is when a credential asks again after err. Hold mu.
func (s *Service) nextAsk(a *account, cred *credential, err error) time.Time {
	now := s.now()
	var u *Unavailable
	switch {
	case cred.Ended:
		a.offline = false
		return now.Add(endedEvery)
	case err == nil:
		a.offline, cred.fails, cred.notBefore = false, 0, time.Time{}
		return now.Add(s.jittered())
	case errors.As(err, &u):
		a.offline = u.Offline
		cred.notBefore = now.Add(min(u.RetryAfter, farthest))
		if u.Offline {
			return now.Add(max(min(u.RetryAfter, farthest), s.jittered()))
		}
	}
	d := max(backoff(s.opt.Interval, cred.fails), cred.notBefore.Sub(now))
	cred.fails++
	return now.Add(d)
}

// job is a copy and what the server's answer means for it.
type job struct {
	id string
	v  verdict
}

// order marks the copies as being worked on and puts them in the order they are
// done in: one a person has open, then one with something to send, then the one
// that waited longest.
func (s *Service) order(jobs []job) []job {
	open := map[string]bool{}
	for _, id := range s.opt.Manager.OpenIDs() {
		open[id] = true
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := s.now()
	var out []job
	for _, j := range jobs {
		if c := s.copies[j.id]; c != nil && !c.syncing && (!c.due.After(now) || j.v.Remove == removeCopy) {
			c.syncing = true
			out = append(out, j)
		}
	}
	rank := func(j job) int {
		c := s.copies[j.id]
		switch {
		case open[j.id]:
			return 0
		case c.dirty || c.sending:
			return 1
		}
		return 2
	}
	slices.SortStableFunc(out, func(a, b job) int {
		return cmp.Or(cmp.Compare(rank(a), rank(b)), s.copies[a.id].Synced.Compare(s.copies[b.id].Synced))
	})
	return out
}

// actIn is act with one of the account's turns.
func (s *Service) actIn(ctx context.Context, a *account, j job) error {
	select {
	case a.fetches <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	defer func() { <-a.fetches }()
	return s.act(ctx, j.id, j.v, false)
}

// heads asks for the copies of a credential (one only, when only is not "") and
// says what is to be done.
func (s *Service) heads(ctx context.Context, a *account, cred *credential, only string, byHand bool) ([]job, error) {
	var rows []row
	kept := map[string]bool{}
	s.mu.Lock()
	for _, c := range s.copies {
		kept[c.ID] = c.kept
		if c.Account == a.ID && c.Credential == cred.ID && c.State != stateMaking && c.Removing == "" && (only == "" || only == c.ID) {
			rows = append(rows, c.row)
		}
	}
	s.mu.Unlock()
	slices.SortFunc(rows, func(a, b row) int { return strings.Compare(a.ID, b.ID) })
	var jobs []job
	for part := range slices.Chunk(rows, MaxHeads) {
		ask := make([]Ask, len(part))
		for i, r := range part {
			ask[i] = Ask{Space: r.Space, Unsent: r.Unsent}
		}
		heads, err := cred.up.Heads(ctx, ask)
		var ended *Ended
		if errors.As(err, &ended) {
			return nil, s.ended(ctx, a, cred, ended)
		} else if err != nil {
			return nil, err
		}
		by := map[string]Head{}
		for _, h := range heads {
			by[h.Space] = h
		}
		for _, r := range part {
			h, ok := by[r.Space]
			if !ok {
				s.log.Warn("the server did not say where a copy is; nothing is done", "space", r.ID)
				continue
			}
			sit := s.situation(r, byHand)
			v := decideHead(sit, h)
			if v.Remove == releaseCopy || h.State == HeadOff {
				sit.Other = s.other(ctx, a, r)
				v = decideHead(sit, h)
			}
			if !v.Known {
				s.log.Warn("the server said something of a copy that is not understood; nothing is done", "space", r.ID, "state", h.State)
				continue
			}
			if !idle(r, v, kept[r.ID]) || byHand {
				jobs = append(jobs, job{r.ID, v})
			}
			if h.Role != "" && h.Role != r.Role {
				if err := s.update(ctx, r.ID, func(r *row) { r.Role = h.Role }, nil); err != nil {
					return nil, err
				}
			}
		}
	}
	if len(rows) == 0 && cred.Ended {
		// Nothing left to ask for but whether it is still ended.
		if _, err := cred.up.Session(ctx); err != nil {
			var ended *Ended
			if errors.As(err, &ended) {
				return nil, s.ended(ctx, a, cred, ended)
			}
			return nil, err
		}
	}
	if cred.Ended {
		if err := s.setEnded(ctx, cred, false, ""); err != nil {
			return nil, err
		}
	}
	return jobs, nil
}

func (s *Service) situation(r row, byHand bool) situation {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.copies[r.ID]
	return situation{Space: r.Space, Shared: r.Shared, Unsent: c != nil && (c.dirty || c.sending), ByHand: byHand}
}

// SyncNow brings a copy in step now, by a person's hand: nothing but what the
// server asked to wait for is waited for.
func (s *Service) SyncNow(ctx context.Context, id string) error {
	c, a := s.get(id)
	if c == nil {
		return ErrNoCopy
	}
	r, _ := s.row(id)
	s.mu.Lock()
	wait := c.notBefore.Sub(s.now())
	busy := c.syncing
	if !busy {
		c.syncing = true
	}
	s.mu.Unlock()
	if wait > 0 {
		if !busy {
			s.mu.Lock()
			c.syncing = false
			s.mu.Unlock()
		}
		return &Unavailable{RetryAfter: wait, Err: errors.New("the server asked to wait")}
	}
	err := s.syncNow(ctx, a, r)
	if !busy {
		s.finish(id, err)
	}
	return err
}

func (s *Service) syncNow(ctx context.Context, a *account, r row) error {
	switch {
	case r.Removing != "":
		return s.resumeRemoval(ctx, r.ID)
	case r.State == stateMaking:
		return s.make(ctx, r.ID)
	}
	for {
		cred := s.credOf(r)
		if cred == nil {
			return noSignIn()
		}
		jobs, err := s.heads(ctx, a, cred, r.ID, true)
		for _, j := range jobs {
			err = cmp.Or(err, s.act(ctx, j.id, j.v, true))
		}
		now, ok := s.row(r.ID)
		if other := s.credOf(now); err == nil || !ok || !cred.Ended || other == nil || other == cred || other.Ended {
			return err
		}
		r = now // the sign-in ended, and another reaches the copy
	}
}

// Close stops the loop, sends what is not sent yet, for a short time, and
// waits. The spaces are closed after it (the manager does that): nothing is
// lost when the time is too short, the next start goes on.
func (s *Service) Close(ctx context.Context) {
	// What was saved in the last seconds is in no commit yet, and goes too.
	s.opt.Manager.EachOpen(func(e spaces.Entry, sp *space.Space) {
		if e.IsCopy() {
			if err := sp.Flush(); err != nil {
				s.log.Warn("the last changes of a copy are not in a commit yet", "space", e.ID, "error", err)
			}
		}
	})
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	s.closed = true
	var last []string
	for id, c := range s.copies {
		if a := s.accounts[c.Account]; c.State == stateOK && (c.dirty || c.sending || c.syncing) && c.Removing == "" && !a.offline && !c.due.After(s.now()) {
			if cr := s.credLocked(a, c.Credential); cr != nil && !cr.Ended {
				last = append(last, id)
			}
		}
	}
	s.mu.Unlock()
	ctx, cancel := context.WithTimeout(ctx, s.opt.Final)
	defer cancel()
	var wg sync.WaitGroup
	for _, id := range last {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := s.SyncNow(ctx, id); err != nil {
				s.log.Info("a copy was closed with changes that are not sent yet; the next start sends them", "space", id, "error", err)
			}
		}()
	}
	wg.Wait()
	s.end()
	s.wg.Wait()
	for _, a := range s.accounts {
		a.cache.flush(context.WithoutCancel(ctx))
	}
}

func (s *Service) credLocked(a *account, id string) *credential {
	for _, c := range a.creds {
		if c.ID == id {
			return c
		}
	}
	return nil
}

// Status is a copy as it is shown.
type Status struct {
	ID, Account, Space, Name string
	Personal                 bool
	Role                     string
	// State is one of the States.
	State string
	// Reason says why, for a copy that is read-only, or that was not made.
	Reason string
	// Error is what the last sync hit, "" when it did not.
	Error     string
	Unsent    int
	Held      []Held
	Conflicts int
	Synced    time.Time
}

// The states of a Status.
const (
	StateMaking   = "making"
	StateSyncing  = "syncing"
	StateOK       = "ok"
	StateUnsent   = "unsent"
	StateOffline  = "offline"
	StateReadOnly = "readonly"
	StateRemoving = "removing"
	StateError    = "error"
)

// List are the copies there are, from memory.
func (s *Service) List() []Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]Status, 0, len(s.copies))
	for _, c := range s.copies {
		out = append(out, s.statusLocked(c))
	}
	slices.SortFunc(out, func(a, b Status) int {
		return cmp.Or(strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)), strings.Compare(a.ID, b.ID))
	})
	return out
}

func (s *Service) statusLocked(c *copyState) Status {
	st := Status{ID: c.ID, Account: c.Account, Space: c.Space, Name: c.Name, Personal: c.Personal, Role: c.Role, Reason: c.Reason, Error: c.failed,
		Unsent: c.Unsent, Held: slices.Clone(c.Held), Conflicts: c.conflicts, Synced: c.Synced}
	a := s.accounts[c.Account]
	switch {
	case c.Removing != "":
		st.State, st.Reason = StateRemoving, c.Removing
	case c.State == stateMaking:
		st.State = StateMaking
		if c.Reason != "" {
			st.State = StateError
		}
	case c.syncing:
		st.State = StateSyncing
	case c.State == stateReadOnly:
		st.State = StateReadOnly
	case a != nil && a.offline:
		st.State = StateOffline
	case c.failed != "":
		st.State = StateError
	case c.dirty || c.sending || c.Unsent > 0:
		st.State = StateUnsent
	default:
		st.State = StateOK
	}
	return st
}

// newID is an id no space here has.
func (s *Service) newID() string {
	for {
		id := page.NewID(s.now())
		if _, taken := s.opt.Registry.Get(id); taken {
			continue
		}
		if _, taken := s.row(id); taken {
			continue
		}
		if _, err := os.Lstat(s.root(id)); err == nil {
			continue
		}
		return id
	}
}
