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
	"maps"
	mrand "math/rand/v2"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/index"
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
	// othersEvery is how often the other sign-ins of an account are asked about
	// a copy that its own does not reach and that stays for what is in it.
	othersEvery = time.Hour
	// farthest is the longest that anything waits: a due time beyond it is a
	// clock that was set back.
	farthest = time.Hour
	// spareDisk is what a first copy leaves free, and lowDisk what is needed to
	// fetch anything.
	spareDisk = 1 << 30
	lowDisk   = 64 << 20
	// savedWait is how long after the window's last save to the space of a copy the
	// server is asked about it (Saved): it commits what was saved 5 seconds after the
	// last write, and gives only what is committed. Saves that go on are not waited
	// for longer than savedMost.
	savedWait = 6 * time.Second
	savedMost = 30 * time.Second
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
	// Client is what every request says of the app.
	Client Client
	// Interval is how often a credential asks where its copies are, Jitter how
	// far, as a share of it, that moves either way (negative for none), and
	// CommitDelay how long after a commit here it asks.
	Interval, CommitDelay time.Duration
	Jitter                float64
	// Final bounds the last sending when the service closes. A move of the
	// files that has begun by then is let end.
	Final time.Duration
	// CacheLimit bounds the attachments kept of an account, in bytes.
	CacheLimit int64
	// Transport carries the requests (http.DefaultTransport when nil).
	Transport http.RoundTripper
	// NetTimeout is how long a server may be silent in the middle of a fetch
	// before that is given up (a minute when 0). A slow one that goes on is
	// waited for.
	NetTimeout time.Duration
	// Unsafe accepts a server over http anywhere. For tests only.
	Unsafe bool
	// FreeDisk says how many bytes may still be written at a folder.
	FreeDisk func(dir string) (int64, error)
	Now      func() time.Time
	// Running is how long the engine has been running, by a clock that nobody
	// can set.
	Running func() time.Duration
	Logger  *slog.Logger
	// Stores gives what keeps a copy whose files are in root and whose state is
	// in state, on a device without Git (space.Options.Store). nil: the Git
	// repository in root. It is the one place where that is chosen. With look it
	// is only to be looked at, and the space may be open: it changes nothing
	// (filestore.Options.Look).
	//
	// Such a copy is filled from the answers of Upstream.Changes, not by a fetch
	// (take.go), keeps no attachment but in the cache, and can only be read
	// without Writes.
	Stores func(id, root, state string, look bool) gitstore.Store
	// Writes lets a person write in the copies that Stores keeps, and sends what
	// they wrote. It is off until all of that is built. A copy with Git is
	// written in whatever it says.
	Writes bool
	// SameIDs gives a copy the id that its space has on the server, where nothing
	// but the copies of one account is kept. Without it a copy gets an id of its
	// own, since two accounts may keep one space.
	SameIDs bool
	// Beside are the folders that such a store has elsewhere: they go with the
	// copy.
	Beside func(id string) []string
	// Credentials, when set, gives what the accounts of ConnectWith are reached
	// with: the secret stays where the app keeps it, and none is written here.
	Credentials func(origin, person string) Credential
	// Changed, when set, is told that something of List or Accounts may be
	// another now. It is called often, with locks held: it only takes note.
	Changed func()
	// Watch is told which copy has something else on the disk.
	Watch Watcher
	// IndexLimits bound the memory of a rebuild of an index, on a phone.
	IndexLimits index.Limits
	// Metered is what Service.Metered is told, as the service starts.
	Metered bool
	disk    disk // a test's
}

// credential is one way to reach an account.
type credential struct {
	credRow
	src     Credential
	up      Upstream
	due     time.Time
	fails   int
	running bool
	again   bool // there was a hint while it was running
	// notBefore is what the server asked for with Retry-After.
	notBefore time.Time
	// failed is why the server does not say where the copies are, when it is
	// there and does not, and reason one of the Reasons for it, if any.
	failed, reason string
	// signedIn counts the sign-ins it has stood for, as far as is known, and tookUp
	// are the copies that were taken up since the last of them (credRow.Pending).
	signedIn int
	tookUp   map[string]bool
	// after is the last copy, by id, that the server spoke of before it refused a
	// later part of the question; "" when the next question begins with the first.
	// stalled is where a question got no further, which the ones after it have to
	// pass before they count as getting on; "" when all of them were answered.
	after, stalled string
	// endedBefore: it had ended when the service started, and no copy was
	// registered with it since to hear of a removal (hearEnded).
	endedBefore bool
	// othersAt is when it may be asked again about copies of other sign-ins,
	// after othersFails failures.
	othersAt    time.Time
	othersFails int
}

type account struct {
	Account
	install string
	creds   []*credential
	// offline: the last request did not reach the server.
	offline bool
	fetches chan struct{}
	first   chan struct{}
	cache   *cache
	// trimDue is when the cache is looked through next (trim.go), trimming that it is.
	trimDue  time.Time
	trimming bool
	owed     []string // removals the server has not been told of
	// leaving: it is being signed out. Nobody writes in its copies and nothing
	// new begins. quiet: nothing is sent or fetched either. gone: that is done,
	// but for the rows.
	leaving, quiet, gone bool
	// work ends with the account; busy are those that use it.
	work context.Context
	end  context.CancelFunc
	busy sync.WaitGroup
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
	again          bool      // there was a hint while it was syncing
	due            time.Time // not before, after a failure
	notBefore      time.Time // nor by hand: Retry-After
	fails          int
	failed         string // what the last sync hit, "" when it did not
	// unanswered: it did not for want of a connection, or the server was not
	// to be had (503). A network that is back may mend that.
	unanswered bool
	// Of a first copy, for a metered network (metered.go). own: there is something
	// of the person's in it that is not sent (unsentAtStart). whole: every file is
	// here, and what is left is to place them. waits: a try found that it needs the
	// network for more.
	own, whole, waits bool
	// quotaAt is the commit at which the server had no room for more; without Git
	// it is the store's Mark then, and quotaDate and quotaRan say when that was.
	quotaAt   string
	quotaDate time.Time
	quotaRan  time.Duration
	// filesDue is when the bytes of added files are sent again that did not get
	// through, zero when there are none, and filesFails how often they did not.
	filesDue      time.Time
	filesFails    int
	conflicts     int
	conflictPages []Conflict // what these were, of a copy without Git
	progress      Progress   // of what is being taken in, without Git
	taken         int        // how often something was, without Git
	kept          bool       // to be released, but for what is unsent in it
	why           string     // one of the Reasons for failed, or ""
	askedOthers   time.Time  // when the other sign-ins were last asked about it
	// goneAt is how long the engine had been running at the last answer that
	// was counted in Gone, nil before the first of this run.
	goneAt *time.Duration
	// asideAt is the same for what is kept beside it (kept.go).
	asideAt *time.Duration
	// halfway: a move of the files failed and could not be put right yet.
	halfway bool
	// unknown: the last word of the server on the space is one this version does
	// not know.
	unknown bool
	// cancel stops the work that holds op, and stopping counts who waits for
	// it to be over because the copy is to go.
	cancel   context.CancelFunc
	stopping int
	// uncounted: something was written since the last count of what is not sent;
	// counting: one is under way, or about to be (Recount). countAgain: one failed,
	// and another try waits its time; countFails is how many failed in a row.
	uncounted, counting, countAgain bool
	countFails                      int
	// exported is what the copy held when it was exported to be signed out.
	exported string
	// savedDue is when the server is asked about this copy because the window saved
	// to its space, zero when it did not, and savedFirst the first save that this is
	// for. savedAgain: it was asked, and had nothing new yet.
	savedDue, savedFirst time.Time
	savedAgain           bool
}

// Service keeps the copies. It is safe for concurrent use.
//
// Locks, in the order they are taken: a copy's op, the space (the manager's,
// then the engine's own), asideMu, countMu, wmu, mu. mu guards the maps and what they hold and is
// never held while anything is waited for.
type Service struct {
	opt Options
	now func() time.Time
	log *slog.Logger

	asideMu sync.Mutex // one look at what is kept beside a copy at a time (kept.go)
	countMu sync.Mutex // one count of what is not sent at a time (unsent.go)

	wmu sync.Mutex // one change of the rows at a time: file and memory in one order

	mu       sync.Mutex
	accounts map[string]*account
	copies   map[string]*copyState
	looping  bool
	closed   bool
	// left are the signed-out accounts of which files are still there: they were
	// in use. They are tried again at leftDue, after leftFails failures.
	left      map[string]bool
	agreed    map[string]string // by copy: the mark a person was shown (seen.go), "" for none
	leftDue   time.Time
	leftFails int
	clearing  bool
	// paused, and the work there is (pause.go): run ends with a pause, and quiet
	// is closed when doing is 0.
	paused bool
	doing  int
	quiet  chan struct{}
	run    context.Context
	halt   context.CancelCauseFunc
	// metered: the network is (metered.go). cheap ends when it becomes so.
	metered bool
	cheap   context.Context
	cut     context.CancelCauseFunc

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
	// roomLeft, a test's, is taken from the free space a join is told of.
	roomLeft int64
	// system is runtime.GOOS, but in a test.
	system string
	// disk moves and deletes what is taken off the device.
	disk disk
}

// disk is how folders go. A test stands in for a system that moves and deletes
// nothing that is open.
type disk struct {
	rename func(from, to string) error
	remove func(path string) error // with all that is in it; nothing there is no error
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
	if opt.NetTimeout <= 0 {
		opt.NetTimeout = time.Minute
	}
	if opt.Transport == nil {
		opt.Transport = http.DefaultTransport
	}
	if opt.FreeDisk == nil {
		opt.FreeDisk = FreeDisk
	}
	if opt.Device == "" {
		opt.Device, _ = os.Hostname()
	}
	if opt.Now == nil {
		opt.Now = time.Now
	}
	if opt.Running == nil {
		start := time.Now()
		opt.Running = func() time.Duration { return time.Since(start) }
	}
	if opt.Logger == nil {
		opt.Logger = slog.New(slog.NewTextHandler(io.Discard, nil))
	}
	if opt.disk.rename == nil {
		opt.disk = disk{rename: osfile.Rename, remove: spaces.RemoveAll}
	}
	s := &Service{opt: opt, now: opt.Now, log: opt.Logger, accounts: map[string]*account{}, copies: map[string]*copyState{}, left: map[string]bool{}, agreed: map[string]string{}, wake: make(chan struct{}, 1), partFiles: maxPartFiles,
		system: runtime.GOOS, disk: opt.disk}
	s.stop, s.end = context.WithCancel(context.Background())
	s.run, s.halt = context.WithCancelCause(s.stop)
	s.cheap, s.cut = context.WithCancelCause(s.stop)
	if s.metered = opt.Metered; s.metered {
		s.cut(errMetered)
	}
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
			cred := s.credential(a, c)
			cred.endedBefore = c.Ended
			a.creds = append(a.creds, cred)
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
			if opt.Stores != nil {
				c.dirty, c.sending = s.unsentAtStart(r.ID)
			} else {
				c.dirty = s.leftUnsent(r)
				snd, err := getSend(ctx, opt.DB.Q(), r.ID)
				if err != nil {
					return nil, err
				}
				c.sending = snd != nil
			}
		} else {
			c.own = s.ownIn(r.ID)
		}
		s.copies[r.ID] = c
		if r.Removing != "" {
			// Nobody is given what the last run left of it.
			if err := opt.Manager.Retire(ctx, r.ID); err != nil {
				return nil, err
			}
		}
	}
	s.sweep()
	return s, nil
}

// sweep deletes the tokens, and whatever else is kept for an account, that no
// row names: the process ended between the two.
func (s *Service) sweep() {
	dir := filepath.Join(s.opt.Layout.Dir, "accounts")
	es, _ := os.ReadDir(dir)
	for _, e := range es {
		a := s.accounts[e.Name()]
		if a == nil {
			if err := s.disk.remove(filepath.Join(dir, e.Name())); err != nil {
				s.log.Warn("what is left of an account that was signed out cannot be deleted yet", "error", err)
				s.left[e.Name()] = true
			}
			continue
		}
		toks := filepath.Dir(s.tokenPath(a.ID, "x"))
		files, _ := os.ReadDir(toks)
		for _, f := range files {
			if s.credLocked(a, f.Name()) == nil {
				if err := os.Remove(filepath.Join(toks, f.Name())); err != nil {
					s.log.Warn("a token that is not used cannot be deleted", "error", err)
				}
			}
		}
	}
}

func newCopy(r row) *copyState { return &copyState{row: r, op: make(chan struct{}, 1)} }

func (s *Service) newAccount(ctx context.Context, a Account) (*account, error) {
	install, err := s.installID(a.ID)
	if err != nil {
		return nil, err
	}
	ac := &account{Account: a, install: install, fetches: make(chan struct{}, fetchesAtOnce), first: make(chan struct{}, 1)}
	ac.work, ac.end = context.WithCancel(s.stop)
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
	if s.opt.Credentials != nil {
		c.src = s.opt.Credentials(a.Origin, a.Person)
	}
	c.up = s.dial(a.Origin, c.src, a.install)
	return c
}

// dial is a server with a credential. install is what the account knows this
// installation by, "" while it is only asked whose the credential is.
func (s *Service) dial(origin string, src Credential, install string) Upstream {
	h := newHTTPUpstream(s.stop, origin, src, s.opt.Transport, s.now)
	h.says, h.install = s.opt.Client.header(), install
	return h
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

// AccountID is the id here of a person of a server, whose origin ParseOrigin gave.
func AccountID(origin, person string) string {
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
	switch {
	case r.Removing != "":
		tellOf(s.opt.Watch.Going, id)
	case was.Shared != r.Shared || was.Looked != r.Looked || was.Unsent != r.Unsent || was.Removing != "":
		tellOf(s.opt.Watch.Changed, id)
	}
	s.changed()
	return nil
}

func sameRow(a, b row) bool {
	if !slices.Equal(a.Held, b.Held) || a.Aside.New != b.Aside.New || !slices.Equal(a.Aside.Days, b.Aside.Days) || a.Move != b.Move {
		return false
	}
	a.Held, b.Held = nil, nil
	return a.key() == b.key()
}

// key is a row without what cannot be compared.
func (r row) key() rowKey {
	return rowKey{r.ID, r.Account, r.Space, r.Credential, r.Name, r.Role, r.Branch, r.Assets, r.State, r.Reason, r.Shared, r.Looked, r.Removing,
		r.Personal, r.Confirm, r.MaxFile, r.Unsent, r.Synced, r.Created, r.Gone, strings.Join(r.Types, " "), r.Rules}
}

type rowKey struct {
	id, account, space, credential, name, role, branch, assets, state, reason, shared, looked, removing string
	personal, confirm                                                                                   bool
	maxFile                                                                                             int64
	unsent                                                                                              int
	synced, created                                                                                     time.Time
	gone                                                                                                goneCount
	types, rules                                                                                        string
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

// errStopped: the work was stopped because its copy is to go.
var errStopped = errors.New("the copy is being removed")

// hold is lock for work that a removal may stop: by the end of the context it
// gives. done lets go of the copy.
func (s *Service) hold(ctx context.Context, c *copyState) (held context.Context, done func(), err error) {
	if err := c.lock(ctx); err != nil {
		return ctx, nil, err
	}
	held, cancel := context.WithCancelCause(ctx)
	s.mu.Lock()
	defer s.mu.Unlock()
	if c.stopping > 0 {
		cancel(nil)
		c.unlock()
		return ctx, nil, errStopped
	}
	c.cancel = func() { cancel(errStopped) }
	return held, func() {
		s.mu.Lock()
		c.cancel = nil
		s.mu.Unlock()
		cancel(nil)
		c.unlock()
	}, nil
}

// stopped is err, or errStopped, ErrPaused or errMetered when that is why there
// is one.
func stopped(held context.Context, err error) error {
	if err == nil {
		return nil
	}
	if why := context.Cause(held); why == errStopped || why == ErrPaused || why == errMetered {
		return why
	}
	return err
}

// takeOver is lock that stops whatever is being done with the copy.
func (s *Service) takeOver(ctx context.Context, c *copyState) error {
	s.mu.Lock()
	c.stopping++
	if c.cancel != nil {
		c.cancel()
	}
	s.mu.Unlock()
	err := c.lock(ctx)
	s.mu.Lock()
	c.stopping--
	s.mu.Unlock()
	return err
}

func (s *Service) isLeaving(a *account) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return a.leaving
}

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
	who, err := s.dial(origin, givenToken(token), "").Session(ctx)
	if err != nil {
		return Account{}, err
	}
	id := AccountID(origin, who.Person)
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
	s.wmu.Lock()
	s.mu.Lock()
	leaving := s.accounts[id] != nil && s.accounts[id].leaving
	s.mu.Unlock()
	if leaving {
		s.wmu.Unlock()
		return Account{}, errors.New("the account is just being signed out")
	}
	s.mu.Lock()
	left := s.left[id]
	s.mu.Unlock()
	if left {
		// Signed out a moment ago, and something of that is still in use: the
		// rest goes, and what stays has no row and goes with the next start.
		if err := s.disk.remove(s.accountDir(id)); err != nil {
			s.log.Warn("something of an earlier sign-in is still in use", "error", err)
		}
	}
	// The file first: a row without its token could never be used.
	p := s.tokenPath(id, cr.ID)
	if err := errors.Join(secretfile.MkdirAll(s.accountDir(id)), secretfile.MkdirAll(filepath.Dir(p)), secretfile.Write(p, []byte(token+"\n"))); err != nil {
		s.wmu.Unlock()
		return Account{}, err
	}
	s.at("token written")
	now := s.now().UnixMilli()
	err = s.opt.DB.Tx(context.WithoutCancel(ctx), "", func(q userstate.Q) error {
		if _, err := q.Exec(ctx, `INSERT INTO accounts(id, origin, person, name, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name`,
			id, origin, who.Person, who.Name, now); err != nil {
			return err
		}
		return putSignIn(ctx, q, cr, now)
	})
	if err != nil && again == nil {
		err = errors.Join(err, os.Remove(p))
	}
	if err == nil {
		s.mu.Lock()
		delete(s.left, id) // the folder is one of an account again
		s.mu.Unlock()
	}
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
	cred.signedInLocked()
	out := a.Account
	s.mu.Unlock()
	s.takeUpPending(ctx, a, cred)
	// What the new sign-in does not reach either is looked at now, not when the
	// ended one is due: the server may not know the space any more.
	s.mu.Lock()
	for _, c := range a.creds {
		if c.Ended {
			c.due = time.Time{}
		}
	}
	s.mu.Unlock()
	s.poke()
	s.Start()
	return out, nil
}

// ConnectWith is Connect for the app's own sign-in: the account is noted, and
// reached with what Options.Credentials gives for it. No server is asked. When
// the account is there it goes on. Its sign-in is taken for a new one each time:
// nothing tells here whether it is, and what a new one has to do costs one small
// request for each copy.
func (s *Service) ConnectWith(ctx context.Context, origin, person, name string) (Account, error) {
	origin, err := ParseOrigin(origin, s.opt.Unsafe)
	if err != nil {
		return Account{}, err
	}
	if person == "" || s.opt.Credentials == nil {
		return Account{}, errors.New("that is not a sign-in of the app")
	}
	id := AccountID(origin, person)
	cr := credRow{Account: id, ID: CredentialApp, Kind: CredentialApp}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	now := s.now().UnixMilli()
	if err := s.opt.DB.Tx(context.WithoutCancel(ctx), "", func(q userstate.Q) error {
		if _, err := q.Exec(ctx, `INSERT INTO accounts(id, origin, person, name, created) VALUES (?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name`,
			id, origin, person, name, now); err != nil {
			return err
		}
		return putSignIn(ctx, q, cr, now)
	}); err != nil {
		return Account{}, err
	}
	s.mu.Lock()
	a := s.accounts[id]
	s.mu.Unlock()
	if a == nil {
		if a, err = s.newAccount(ctx, Account{ID: id, Origin: origin, Person: person}); err != nil {
			return Account{}, err
		}
	}
	s.mu.Lock()
	s.accounts[id] = a
	a.Name = name
	cred := s.credLocked(a, cr.ID)
	if cred == nil {
		cred = s.credential(a, cr)
		a.creds = append(a.creds, cred)
	}
	cred.signedInLocked()
	out := a.Account
	s.mu.Unlock()
	s.poke()
	return out, nil
}

// Whose asks a server whose token this is. Nothing is kept of it.
func (s *Service) Whose(ctx context.Context, origin, token string) (Session, error) {
	return s.dial(origin, givenToken(token), "").Session(ctx)
}

// Offers are the spaces of the server that an account may keep.
func (s *Service) Offers(ctx context.Context, accountID string) ([]Info, error) {
	ctx, done, err := s.begin(ctx)
	if err != nil {
		return nil, err
	}
	defer done()
	s.mu.Lock()
	var cred *credential
	if a := s.accounts[accountID]; a != nil {
		if i := slices.IndexFunc(a.creds, func(c *credential) bool { return !c.Ended }); i >= 0 {
			cred = a.creds[i]
		}
	}
	s.mu.Unlock()
	if cred == nil {
		return nil, noSignIn()
	}
	list, err := cred.up.List(ctx)
	return list, stopped(ctx, err)
}

// givenToken is a token that is not kept yet.
type givenToken string

func (givenToken) ID() string                                    { return "" }
func (givenToken) Kind() string                                  { return CredentialToken }
func (t givenToken) Token(context.Context, bool) (string, error) { return string(t), nil }

// signedInLocked: the credential stands for another sign-in from now on, or may.
func (c *credential) signedInLocked() {
	c.Ended, c.EndedCopies, c.Pending, c.due = false, "", true, time.Time{}
	c.signedIn++
	c.tookUp = nil
	c.after, c.stalled, c.endedBefore = "", "", false
}

// takeUpPending does what a sign-in that may be new has still to do, if anything.
// What fails is made again with the next round, or after the next start.
func (s *Service) takeUpPending(ctx context.Context, a *account, cred *credential) {
	s.mu.Lock()
	pending, of := cred.Pending, cred.signedIn
	s.mu.Unlock()
	if !pending {
		return
	}
	err := s.takeUp(ctx, a, cred, of)
	if err == nil {
		err = s.tookAllUp(ctx, cred, of)
	}
	if stopped(ctx, err) == ErrPaused {
		return
	}
	if err != nil {
		s.log.Warn("the copies of an account could not all be taken up with its new sign-in", "account", a.ID, "error", err)
	}
}

// tookAllUp notes that the copies are taken up with the sign-in numbered of,
// unless there is a newer one by now.
func (s *Service) tookAllUp(ctx context.Context, cred *credential, of int) error {
	s.wmu.Lock()
	defer s.wmu.Unlock()
	s.mu.Lock()
	newer := cred.signedIn != of
	s.mu.Unlock()
	if newer {
		return nil
	}
	if _, err := s.opt.DB.Q().Exec(context.WithoutCancel(ctx), `UPDATE account_credentials SET pending = 0 WHERE account = ? AND id = ?`, cred.Account, cred.ID); err != nil {
		return err
	}
	s.mu.Lock()
	cred.Pending, cred.tookUp = false, nil
	s.mu.Unlock()
	return nil
}

// takeUp registers the copies of an account again through a new sign-in, the one
// numbered of, as a server tells a sign-in of a removal only for what was
// registered with it. It reaches those with it that are not reached, or only for
// reading, now.
func (s *Service) takeUp(ctx context.Context, a *account, cred *credential, of int) error {
	var first error
	for _, r := range s.rowsOf(a.ID) {
		s.mu.Lock()
		done := cred.signedIn == of && cred.tookUp[r.ID]
		s.mu.Unlock()
		if done || r.Removing != "" || r.Credential == cred.ID && r.State == stateMaking { // which registers by itself
			continue
		}
		err := s.takeUpOne(ctx, a, cred, r)
		if err == nil {
			s.mu.Lock()
			if cred.signedIn == of {
				if cred.tookUp == nil {
					cred.tookUp = map[string]bool{}
				}
				cred.tookUp[r.ID] = true
			}
			s.mu.Unlock()
			continue
		}
		first = cmp.Or(first, err)
		if errors.As(err, new(*Unavailable)) || errors.As(err, new(*Ended)) || ctx.Err() != nil {
			break // the next one would meet the same
		}
	}
	return first
}

func (s *Service) takeUpOne(ctx context.Context, a *account, cred *credential, r row) error {
	var in Info
	var err error
	if r.Credential == cred.ID && r.State == stateOK {
		in.Role, in.MaxFile, in.AttachmentTypes = r.Role, r.MaxFile, r.Types
		err = cred.up.Register(ctx, r.Space, a.install, s.opt.Device)
	} else {
		in, err = cred.up.Info(ctx, r.Space)
		if err == nil {
			had := s.credOf(r)
			if had != nil && !had.Ended && had != cred && (r.State == stateOK || !in.Write) {
				return nil
			}
			// Only this names the install: a removal that was asked for while the
			// copy had no way to be told is said now.
			err = cred.up.Register(ctx, r.Space, a.install, s.opt.Device)
		} else if re := (*Refusal)(nil); errors.As(err, &re) && re.Status == http.StatusNotFound {
			// The removal of a copy may have been asked for before its space was
			// deleted or taken away.
			if rerr := cred.up.Register(ctx, r.Space, a.install, s.opt.Device); rerr != nil {
				err = rerr
			}
		}
	}
	var re *Refusal
	if errors.As(err, &re) && re.Code == SaysCopyRemoved {
		return s.act(ctx, r.ID, removalAsked, false)
	} else if errors.As(err, &re) {
		return nil // not reached this way
	} else if err != nil {
		return err
	}
	return s.update(ctx, r.ID, func(r *row) {
		r.Credential, r.Role, r.MaxFile, r.Types = cred.ID, in.Role, in.MaxFile, in.AttachmentTypes
	}, nil)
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

// store is what keeps a copy, for a look at it beside the open space; done ends
// the look.
func (s *Service) store(id string) (st gitstore.Store, done func()) {
	if s.opt.Stores == nil {
		return gitstore.Open(gitstore.Options{Dir: s.root(id)}), func() {}
	}
	st = s.opt.Stores(id, s.root(id), s.opt.Layout.StateDir(id), true)
	return st, func() {
		if c, ok := st.(io.Closer); ok {
			c.Close()
		}
	}
}

// OpenOptions are what a copy is opened with besides what every space is: ok is
// false for a space that is no copy.
func (s *Service) OpenOptions(e spaces.Entry, o *space.Options) {
	if !e.IsCopy() {
		return
	}
	o.NoServiceWrites = true
	o.Index = s.opt.IndexLimits
	id := e.ID
	if s.opt.Stores != nil {
		o.StateDir = s.opt.Layout.StateDir(id)
		o.Store = s.opt.Stores(id, s.root(id), o.StateDir, false)
	}
	o.WriteGate = func() error { return s.MayWrite(id) }
	if c, a := s.get(id); c != nil && a != nil {
		// A store without Git only lists the attachments, wherever they are.
		if r, _ := s.row(id); r.Assets != AssetsInSpace || s.opt.Stores != nil {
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
	switch {
	case c == nil:
	case s.accounts[c.Account] != nil && s.accounts[c.Account].leaving:
		return &ReadOnlyError{Reason: ReasonSignedOut}
	case c.Removing != "":
		// Its space may be open still, when somebody had it for too long.
		return &ReadOnlyError{Reason: c.Removing}
	case c.State == stateReadOnly:
		return &ReadOnlyError{Reason: c.Reason}
	case c.halfway:
		return &ReadOnlyError{Reason: ReasonMoving} // a page may be half of one
	case s.opt.Stores != nil && !s.opt.Writes:
		return &ReadOnlyError{Reason: ReasonNotYet}
	}
	return nil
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
	id := e.ID
	if s.opt.Stores != nil {
		if s.opt.Writes {
			sp.OnKept(func() {
				s.committed(id)
				s.Recount(id)
			})
			// The last run may have ended before it was counted.
			if st, ok := sp.Taker().(receiver); !ok {
			} else if err := s.count(ctx, id, st, func(*row) {}); err != nil {
				s.log.Warn("what is not sent of a copy could not be counted", "space", id, "error", err)
				s.countLater(id, c)
			}
		}
		return // what the server has comes by TakeIn
	}
	r, _ := s.row(id)
	sp.OnCommitted(func([]string) { s.committed(id) })
	u := s.dial(a.Origin, nil, a.install).Fetch(r.Space)
	if err := sp.EnableSync(ctx, space.SyncOptions{URL: u, Branch: r.Branch, Partial: true, NetTimeout: s.opt.NetTimeout, StallTimeout: s.opt.NetTimeout, AllowUnsafe: plain(a.Origin), Cred: s.gitToken(id, u)}); err != nil {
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

// committed is told that a copy has a new commit of what was written here, or,
// without Git, a change that is in its place.
func (s *Service) committed(id string) {
	tellOf(s.opt.Watch.Changed, id)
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
				if at := s.now().Add(s.opt.CommitDelay); cr.ID == c.Credential && !cr.Ended && !cr.running && cr.fails == 0 && at.Before(cr.due) && !at.Before(cr.notBefore) {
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
// account, or something left of one; Connect calls it too.
func (s *Service) Start() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.looping || s.closed || len(s.accounts) == 0 && len(s.left) == 0 || s.manual {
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

// askNow makes it due, but for what the server asked to wait for.
func (c *credential) askNow(now time.Time) {
	c.due, c.fails = now, 0
	if c.notBefore.After(now) {
		c.due = c.notBefore
	}
}

// Hint makes the accounts that wait ask now. With NetworkBack a first copy that
// got no answer is also tried now when its account is not taken to be offline.
// What a server asked to wait for is still waited for. What is being asked at this
// moment may have begun without the network that is back now: when it fails, it is
// asked again at once, and so is a first copy that gets a 503.
func (s *Service) Hint(h Hint) {
	s.mu.Lock()
	now := s.now()
	for _, a := range s.accounts {
		for _, c := range a.creds {
			c.again = c.running
		}
		for _, c := range s.copies {
			if c.Account == a.ID {
				c.again = c.syncing
				if !c.filesDue.IsZero() && h == NetworkBack {
					c.filesDue, c.filesFails = now, 0
				}
			}
		}
		if h != WindowSwitched && !a.offline {
			for _, c := range s.copies {
				if c.Account == a.ID && c.State == stateMaking && c.unanswered {
					c.due = c.notBefore
				}
			}
			continue
		}
		for _, c := range a.creds {
			if !c.Ended {
				c.askNow(now)
			}
		}
		for _, c := range s.copies {
			if c.Account == a.ID && c.State == stateMaking {
				c.due = c.notBefore // a first copy asks for itself
			}
		}
	}
	s.mu.Unlock()
	s.poke()
}

// Saved is told that something in the space of a copy was just saved to the
// server, from this device: it is fetched as soon as the server has committed it, and
// not with the next minute, so that it is here when the network goes. However often
// that is said, the server is asked once in savedWait at most.
func (s *Service) Saved(id string) error {
	s.mu.Lock()
	c := s.copies[id]
	if c == nil {
		s.mu.Unlock()
		return ErrNoCopy
	}
	now := s.now()
	if c.savedDue.IsZero() || c.savedAgain || now.Before(c.savedFirst) {
		c.savedFirst, c.savedAgain = now, false
	}
	c.savedDue = now.Add(savedWait)
	if most := c.savedFirst.Add(savedMost); most.Before(c.savedDue) {
		c.savedDue = most
	}
	s.mu.Unlock()
	s.poke()
	return nil
}

// savedLocked is the sign-in to ask with about a copy the window saved to, nil when
// that is not to be done now; the minute's question brings it then.
func (s *Service) savedLocked(a *account, c *copyState, now time.Time) *credential {
	cr := s.credLocked(a, c.Credential)
	if cr == nil || cr.Ended || cr.Pending || cr.notBefore.After(now) || c.State == stateMaking || c.Removing != "" || c.halfway {
		return nil
	}
	return cr
}

// fetchSaved asks where one copy is, which is marked as being worked on, and does
// what follows. What goes wrong with the question is left to the minute's, but for a
// time the server names.
func (s *Service) fetchSaved(ctx context.Context, a *account, cred *credential, id string) {
	jobs, err := s.heads(ctx, a, cred, id, false)
	if err == nil && len(jobs) > 0 {
		s.finish(id, stopped(ctx, s.actIn(ctx, a, jobs[0])))
		return
	}
	defer s.changed()
	s.mu.Lock()
	defer s.mu.Unlock()
	if c := s.copies[id]; c != nil {
		c.syncing, c.again = false, false
		// Its commit takes longer: once more, and then it is the minute's.
		if err == nil && c.savedDue.IsZero() && !c.savedAgain {
			c.savedDue, c.savedAgain = s.now().Add(savedWait), true
		}
	}
	if err == nil {
		a.offline = false
	}
	var u *Unavailable
	if errors.As(err, &u) && u.RetryAfter > 0 {
		if at := s.now().Add(min(u.RetryAfter, farthest)); at.After(cred.notBefore) {
			cred.notBefore = at
			if cred.due.Before(at) {
				cred.due = at
			}
		}
	}
}

// poll starts what is due and says when it wants to be called next.
func (s *Service) poll() time.Time {
	now := s.now()
	next := now.Add(farthest)
	type todo struct {
		a *account
		c *credential
	}
	type saved struct {
		todo
		id string
	}
	var heads []todo
	var fetching []saved
	var making, removing, repairing []string
	var trims []*account
	s.mu.Lock()
	if s.closed || s.paused {
		s.mu.Unlock()
		return next
	}
	run := s.run
	for id, c := range s.copies {
		if a := s.accounts[c.Account]; a != nil && a.leaving {
			continue
		}
		if c.due.Sub(now) > farthest {
			c.due = now.Add(farthest)
		}
		if c.syncing || c.due.After(now) {
			if c.due.After(now) && (c.State == stateMaking || c.Removing != "" || c.halfway) && c.due.Before(next) {
				next = c.due
			}
			continue
		}
		switch {
		case c.Removing != "":
			c.syncing = true
			removing = append(removing, id)
		case c.State == stateMaking && c.Reason != ReasonNames && !(s.metered && c.waits):
			c.syncing = true
			making = append(making, id)
		case c.halfway:
			// It needs no server, and nobody can write until it is done.
			c.syncing = true
			repairing = append(repairing, id)
		case c.savedDue.IsZero():
		case c.savedDue.After(now) && c.savedDue.Sub(now) <= savedMost:
			if c.savedDue.Before(next) {
				next = c.savedDue
			}
		default:
			c.savedDue = time.Time{}
			if a := s.accounts[c.Account]; a != nil {
				if cr := s.savedLocked(a, c, now); cr != nil {
					c.syncing = true
					fetching = append(fetching, saved{todo{a, cr}, id})
				}
			}
		}
	}
	clear := false
	if len(s.left) > 0 && !s.clearing {
		if s.leftDue.Sub(now) > farthest {
			s.leftDue = now.Add(farthest)
		}
		if clear = !s.leftDue.After(now); clear {
			s.clearing = true
		} else if s.leftDue.Before(next) {
			next = s.leftDue
		}
	}
	for _, a := range s.accounts {
		if a.leaving {
			continue
		}
		if a.trimDue.Sub(now) > trimEvery {
			a.trimDue = now.Add(trimEvery)
		}
		if a.trimDue.After(now) {
			if a.trimDue.Before(next) {
				next = a.trimDue
			}
		} else if !a.trimming {
			a.trimming = true
			a.busy.Add(1)
			trims = append(trims, a)
		}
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
	s.doing += len(removing) + len(making) + len(repairing) + len(heads) + len(fetching) + len(trims)
	if clear {
		s.doing++
	}
	s.mu.Unlock()
	if clear {
		s.background(s.clearLeft)
	}
	for _, id := range removing {
		s.background(func() { s.finish(id, stopped(run, s.resumeRemoval(run, id))) })
	}
	for _, id := range making {
		s.background(func() { s.finish(id, stopped(run, s.make(run, id))) })
	}
	for _, id := range repairing {
		s.background(func() { s.finish(id, stopped(run, s.repair(run, id))) })
	}
	for _, h := range heads {
		s.background(func() { s.round(run, h.a, h.c) })
	}
	for _, a := range trims {
		s.background(func() { defer a.busy.Done(); s.trimNow(run, a) })
	}
	for _, f := range fetching {
		s.background(func() { s.fetchSaved(run, f.a, f.c, f.id) })
	}
	return next
}

// wantedLocked says whether a credential has anything to ask for.
func (s *Service) wantedLocked(a *account, c *credential) bool {
	if len(a.owed) > 0 || c.Pending {
		return true
	}
	for _, r := range s.copies {
		if r.Account == a.ID && r.Credential == c.ID && r.State != stateMaking {
			return true
		}
	}
	return false
}

// background does a piece of work that is counted in doing already.
func (s *Service) background(f func()) {
	if !s.spawn(func() {
		f()
		s.did()
		s.poke()
	}) {
		s.did()
	}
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

// spawnFor is spawn for work that uses what is kept of an account: it is over
// before that is deleted.
func (s *Service) spawnFor(a *account, f func()) bool {
	s.mu.Lock()
	if a.gone {
		s.mu.Unlock()
		return false
	}
	a.busy.Add(1)
	s.mu.Unlock()
	if !s.spawn(func() { defer a.busy.Done(); f() }) {
		a.busy.Done()
		return false
	}
	return true
}

// finish notes how a piece of work on a copy ended, and when it may be tried
// again.
func (s *Service) finish(id string, err error) {
	defer s.changed()
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.copies[id]
	if c == nil {
		return
	}
	again := c.again
	c.syncing, c.again = false, false
	now := s.now()
	if err == nil || errors.As(err, new(*lateFiles)) {
		c.fails, c.failed, c.why, c.due, c.notBefore, c.unanswered = 0, "", "", time.Time{}, time.Time{}, false
		if a := s.accounts[c.Account]; a != nil {
			a.offline = false
			if c.dirty && c.State == stateOK { // written while it synced
				for _, cr := range a.creds {
					if at := now.Add(s.opt.CommitDelay); cr.ID == c.Credential && !cr.Ended && cr.fails == 0 && at.Before(cr.due) && !at.Before(cr.notBefore) {
						cr.due = at
					}
				}
			}
		}
		return
	}
	if s.stop.Err() != nil || errors.Is(err, errStopped) || errors.Is(err, ErrPaused) {
		return
	}
	if errors.Is(err, errMetered) {
		c.waits, c.whole = true, false
		return
	}
	c.unanswered = unanswered(err)
	if errors.Is(err, errNotUnderstood) { // shown for as long as it is said
		c.due = now.Add(backoff(s.opt.Interval, c.fails))
		c.fails++
		c.failed, c.why = "", ""
		if a := s.accounts[c.Account]; a != nil {
			a.offline = false // it has answered
		}
		return
	}
	c.failed, c.why = gitstore.Scrub(err.Error()), reasonOf(err)
	var re *Refusal
	if errors.As(err, &re) && re.Status == http.StatusForbidden && c.State == stateReadOnly {
		c.failed, c.why = "", "" // it says so by being read-only
	}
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
		if a := s.accounts[c.Account]; again && a != nil {
			c.due = c.notBefore
			for _, cr := range a.creds {
				if cr.ID == c.Credential && !cr.Ended && !cr.running {
					cr.askNow(now)
				}
			}
		}
		return
	}
	next := backoff(s.opt.Interval, c.fails)
	if c.halfway {
		next = s.opt.Interval // nobody can write until it is put right, which needs no server
	}
	c.due = now.Add(max(wait, next))
	if again && c.State == stateMaking && c.unanswered {
		c.due = c.notBefore // the network came back while it was asked
	}
	c.fails++
	s.log.Warn("a copy did not sync", "space", id, "error", c.failed)
}

// reasonOf is the Reason for an error, "" when there is none.
func reasonOf(err error) string {
	var re *Refusal
	switch {
	case errors.As(err, &re) && (re.Status == http.StatusUpgradeRequired || re.Code == SaysTooOld):
		return ReasonTooOld
	case errors.Is(err, ErrDiskFull):
		return ReasonSpace
	case errors.As(err, new(*NamesError)):
		return ReasonNames
	case errors.Is(err, errQuota):
		return ReasonServerFull
	}
	return ""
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
	s.mu.Lock()
	of, from := cred.signedIn, cred.after
	s.mu.Unlock()
	s.takeUpPending(ctx, a, cred)
	jobs, err := s.heads(ctx, a, cred, "", false)
	defer s.changed()
	s.mu.Lock()
	cred.running = false
	if stopped(ctx, err) == ErrPaused {
		cred.after, cred.stalled = "", "" // nothing is done of what was answered
		s.mu.Unlock()
		return
	}
	further := err != nil && cred.after != from && cred.after > cred.stalled
	switch {
	case err == nil:
		cred.stalled = ""
	case further:
		cred.fails = 0
	case cred.after == from && from != "":
		// The rest is refused, it may be for long: the next question begins with the
		// first part again, or nothing would be heard of those copies meanwhile.
		cred.after, cred.stalled = "", from
	}
	cred.failed, cred.reason = whyNoHeads(cred, err)
	cred.due = s.nextAsk(a, cred, err, further)
	if cred.again && isOffline(err) || cred.signedIn != of {
		cred.askNow(s.now())
	}
	cred.again = false
	s.mu.Unlock()
	s.confirmRemovals(ctx, a, cred)
	// Also when a later part of the question was refused.
	for _, j := range s.order(ctx, jobs) {
		s.background(func() { s.finish(j.id, stopped(ctx, s.actIn(ctx, a, j))) })
	}
}

// shownAfter is how many times in a row the server has to fail before that is
// shown.
const shownAfter = 3

// whyNoHeads is what is shown of a heads call that ended with err: nothing when
// the server cannot be reached, which is shown as such.
func whyNoHeads(cred *credential, err error) (failed, reason string) {
	var u *Unavailable
	var re *Refusal
	switch {
	case err == nil || cred.Ended:
	case errors.As(err, &re), errors.As(err, &u) && !u.Offline && cred.fails+1 >= shownAfter:
		return gitstore.Scrub(err.Error()), reasonOf(err)
	}
	return "", ""
}

// nextAsk is when a credential asks again after err; further says that more was
// answered before it than ever since all was. Hold mu.
func (s *Service) nextAsk(a *account, cred *credential, err error, further bool) time.Time {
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
	if further && cred.notBefore.After(now) {
		return cred.notBefore // the rest is asked for when the server said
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
// that waited longest. It counts them in doing; there are none when ctx has ended
// with a pause.
func (s *Service) order(ctx context.Context, jobs []job) []job {
	open := map[string]bool{}
	for _, id := range s.opt.Manager.OpenIDs() {
		open[id] = true
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if ctx.Err() != nil || s.paused {
		return nil
	}
	now := s.now()
	var out []job
	for _, j := range jobs {
		c := s.copies[j.id]
		if c == nil || s.accounts[c.Account] != nil && s.accounts[c.Account].leaving {
			continue
		}
		// A removal does not wait for a sync that may take hours: it stops it.
		if j.v.Remove == removeCopy || !c.syncing && !c.due.After(now) {
			c.syncing = true
			out = append(out, j)
		}
	}
	s.doing += len(out)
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

// hearEnded registers a copy once more, of rows, with a credential that had ended
// before the start: a removal that was asked for since is in the refusal.
func (s *Service) hearEnded(ctx context.Context, a *account, cred *credential, rows []row) error {
	s.mu.Lock()
	hear := cred.endedBefore && cred.Ended && len(rows) > 0
	s.mu.Unlock()
	if !hear {
		return nil
	}
	err := cred.up.Register(ctx, rows[0].Space, a.install, s.opt.Device)
	var ended *Ended
	if err != nil && !errors.As(err, &ended) && !errors.As(err, new(*Refusal)) {
		return err // asked again with the next round
	}
	s.mu.Lock()
	cred.endedBefore = false
	s.mu.Unlock()
	if ended != nil {
		return s.ended(ctx, a, cred, ended)
	}
	return nil // it is good again; heads says where the copies are
}

// heads asks for the copies of a credential (one only, when only is not "") and
// says what is to be done. They are asked for in parts: when the server refuses
// one, what it said of those before is given with the error, and the next call
// asks for the rest, and for what has something to send. When that brings nothing
// new, the one after it begins with the first part (round).
func (s *Service) heads(ctx context.Context, a *account, cred *credential, only string, byHand bool) ([]job, error) {
	var rows []row
	kept, asked := map[string]bool{}, map[string]time.Time{}
	s.mu.Lock()
	of, after := cred.signedIn, cred.after
	for _, c := range s.copies {
		kept[c.ID], asked[c.ID] = c.kept, c.askedOthers
		if c.Account == a.ID && c.Credential == cred.ID && c.State != stateMaking && c.Removing == "" && (only == c.ID || only == "" && (c.ID > after || c.toSend(s.now()))) {
			rows = append(rows, c.row)
		}
	}
	s.mu.Unlock()
	slices.SortFunc(rows, func(a, b row) int { return strings.Compare(a.ID, b.ID) })
	if err := s.hearEnded(ctx, a, cred, rows); err != nil {
		return nil, err
	}
	answered := func(last string) {
		s.mu.Lock()
		defer s.mu.Unlock()
		if only == "" && cred.signedIn == of {
			cred.after = last
		}
	}
	var jobs []job
	for part := range slices.Chunk(rows, MaxHeads) {
		ask := make([]Ask, len(part))
		for i, r := range part {
			ask[i] = Ask{Space: r.Space, Unsent: r.Unsent}
		}
		heads, err := cred.up.Heads(ctx, ask)
		var ended *Ended
		if errors.As(err, &ended) {
			answered("")
			return nil, s.ended(ctx, a, cred, ended)
		} else if err != nil {
			return jobs, err
		}
		by := map[string]Head{}
		for _, h := range heads {
			by[h.Space] = h
		}
		// What this sign-in does not reach another one may: all are asked at
		// once, and for copies that only stay for what is in them seldom.
		now := s.now()
		var elsewhere []row
		rest := map[string]bool{}
		for i, r := range part {
			h, ok := by[r.Space]
			if !ok {
				continue
			}
			if r, err = s.heard(ctx, r, h); err != nil {
				return jobs, err
			}
			if r, err = s.heardRules(ctx, cred, r, h); err != nil {
				return jobs, err
			}
			part[i] = r
			if asksOthers(h.State) {
				v := decideHead(s.situation(r, byHand), h)
				if at := asked[r.ID]; !byHand && (kept[r.ID] || v.Remove == keepCopy) && idle(r, v, true) && !at.After(now) && now.Sub(at) < othersEvery {
					rest[r.ID] = true
					continue
				}
				elsewhere = append(elsewhere, r)
			}
		}
		others := s.others(ctx, a, elsewhere)
		for _, r := range part {
			if rest[r.ID] {
				continue
			}
			h, ok := by[r.Space]
			if !ok {
				s.log.Warn("the server did not say where a copy is; nothing is done", "space", r.ID)
				continue
			}
			sit := s.situation(r, byHand)
			sit.Other = others[r.ID] // reachNone when nobody was asked
			v := decideHead(sit, h)
			if !v.Known {
				s.log.Warn("the server said something of a copy that is not understood; nothing is done", "space", r.ID, "state", h.State)
				continue // heard has noted it, to be shown
			}
			if !idle(r, v, kept[r.ID]) || byHand {
				jobs = append(jobs, job{r.ID, v})
			} else if r.Unsent > 0 {
				s.Recount(r.ID) // a draft ends without a word when it is as the page
			}
			if h.Role != "" && h.Role != r.Role {
				if err := s.update(ctx, r.ID, func(r *row) { r.Role = h.Role }, nil); err != nil {
					return jobs, err
				}
			}
		}
		after = max(after, part[len(part)-1].ID)
		answered(after)
	}
	answered("")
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
		// The person signed in again, it may be, and nothing else says so.
		if err := s.signedInAgain(ctx, cred); err != nil {
			return nil, err
		}
	}
	return jobs, nil
}

func (s *Service) situation(r row, byHand bool) situation {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.copies[r.ID]
	return situation{Space: r.Space, Shared: r.Shared, Unsent: c != nil && c.toSend(s.now()), ByHand: byHand,
		Gone: r.Reason == ReasonGone, Waited: r.Gone.over()}
}

// SyncNow brings a copy in step now, by a person's hand: nothing but what the
// server asked to wait for is waited for.
func (s *Service) SyncNow(ctx context.Context, id string) error {
	ctx, done, err := s.begin(ctx)
	if err != nil {
		return err
	}
	defer done()
	c, a := s.get(id)
	if c == nil {
		return ErrNoCopy
	}
	r, _ := s.row(id)
	s.mu.Lock()
	if wait := c.notBefore.Sub(s.now()); wait > 0 {
		s.mu.Unlock()
		return &Unavailable{RetryAfter: wait, Err: errors.New("the server asked to wait")}
	}
	busy := c.syncing
	c.syncing = true
	s.mu.Unlock()
	err = stopped(ctx, s.syncNow(ctx, a, r))
	if !busy {
		s.finish(id, err)
		// The loop passes over what is being worked on, and may sleep for long.
		s.poke()
	}
	if errors.Is(err, errMetered) {
		return nil // it waits, which is no failure
	}
	return err
}

func (s *Service) syncNow(ctx context.Context, a *account, r row) error {
	switch {
	case r.Removing != "":
		return s.resumeRemoval(ctx, r.ID)
	case r.State == stateMaking:
		if err := s.make(ctx, r.ID); err != nil {
			return err
		}
		s.mu.Lock()
		c := s.copies[r.ID]
		more := c != nil && c.State != stateMaking && (c.dirty || c.sending)
		if more {
			r = c.row
		}
		s.mu.Unlock()
		if !more {
			return nil
		}
	}
	for {
		cred := s.credOf(r)
		if cred == nil {
			return noSignIn()
		}
		s.takeUpPending(ctx, a, cred)
		jobs, err := s.heads(ctx, a, cred, r.ID, true)
		if err == nil {
			s.mu.Lock()
			cred.failed, cred.reason = "", ""
			s.mu.Unlock()
		}
		for _, j := range jobs {
			err = cmp.Or(err, s.act(ctx, j.id, j.v, true))
		}
		if err == nil && s.notUnderstood(r.ID) {
			err = errNotUnderstood
		}
		now, ok := s.row(r.ID)
		if other := s.credOf(now); err == nil || !ok || !cred.Ended || other == nil || other == cred || other.Ended {
			return err
		}
		r = now // the sign-in ended, and another reaches the copy
	}
}

// errNotUnderstood: the server is later than this version, and nothing is done
// until it says something that is known.
var errNotUnderstood = errors.New("the server says something of this space that only a later version of the app knows")

func (s *Service) notUnderstood(id string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.copies[id]
	return c != nil && c.unknown
}

// Close stops the loop, sends what is not sent yet, for a short time, and
// waits. The spaces are closed after it (the manager does that): nothing is
// lost when the time is too short, the next start goes on.
func (s *Service) Close(ctx context.Context) {
	// What was saved in the last seconds is in no commit yet, and goes too.
	// One is held at a time: a commit waits for a git that is moving the files,
	// and no other space is to be kept from closing by that.
	s.mu.Lock()
	ids := slices.Sorted(maps.Keys(s.copies))
	s.mu.Unlock()
	for _, id := range ids {
		sp, release, ok := s.opt.Manager.AcquireOpen(id)
		if !ok {
			continue
		}
		if err := sp.Flush(); err != nil {
			s.log.Warn("the last changes of a copy are not in a commit yet", "space", id, "error", err)
		}
		release()
	}
	s.mu.Lock()
	if s.closed {
		s.mu.Unlock()
		return
	}
	s.closed = true
	var last []string
	for id, c := range s.copies {
		if a := s.accounts[c.Account]; c.State == stateOK && (c.dirty || c.sending || c.syncing) && c.Removing == "" && !a.offline && !c.due.After(s.now()) {
			if cr := s.credLocked(a, c.Credential); cr != nil && !cr.Ended && !s.paused {
				last = append(last, id)
			}
		}
	}
	s.mu.Unlock()
	// Stopped, not given a deadline: a deadline also kills a git that is moving
	// the files (gitstore lets it end otherwise). They would be left half moved,
	// and on Windows, where nothing asks a git to end, its locks with them: the
	// next start could not let anybody write until those are old.
	sending, cancel := context.WithCancel(context.WithoutCancel(ctx))
	defer cancel()
	defer context.AfterFunc(ctx, cancel)()
	defer time.AfterFunc(s.opt.Final, cancel).Stop()
	var wg sync.WaitGroup
	for _, id := range last {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if err := s.SyncNow(sending, id); err != nil {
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
	Error string
	// Unsent is how many pages and files have something the server does not have.
	// Without Git it is the number of Items of Unsent, with the drafts.
	Unsent int
	// Held are those of them that the server does not take, and Conflicts how many
	// pages the last change with a conflict had one in, since the start.
	Held      []Held
	Conflicts int
	// Aside is how many files are kept beside the copy that the person was not told
	// of yet (Unsent.Aside).
	Aside  int
	Synced time.Time
	// Progress is how far a first copy without Git is, while StateMaking.
	Progress Progress
	// KeptUntil is, for ReasonGone and ReasonUnshared, the date until which the copy is held as
	// things stand: later when the device is off meanwhile. It is zero when that
	// is over and the copy is still there: for what is unsent in it, or until the
	// server has said it once more.
	KeptUntil time.Time
	// Next is when it is tried again, of one that waits after a failure or
	// because the server asked for it, and zero else.
	Next time.Time
}

// Progress is how many files are here of how many, 0 of 0 when that is not known.
type Progress struct{ Files, Of int }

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
		Unsent: c.Unsent, Held: slices.Clone(c.Held), Conflicts: c.conflicts, Aside: c.Aside.New, Synced: c.Synced}
	if (c.Reason == ReasonGone || c.Reason == ReasonUnshared) && c.Gone.held() && !c.Gone.over() {
		st.KeptUntil = c.Gone.until(s.now())
	}
	a := s.accounts[c.Account]
	next := c.due
	if a != nil && c.State != stateMaking {
		if cr := s.credLocked(a, c.Credential); cr != nil && (cr.fails > 0 || a.offline || cr.notBefore.After(s.now())) && cr.due.After(next) {
			next = cr.due
		}
	}
	if next.After(s.now()) {
		st.Next = next
	}
	if c.unknown && c.Removing == "" {
		st.Error = errNotUnderstood.Error()
	}
	if s.waitsForWifi(c) {
		st.Reason, st.Error, st.Next = ReasonWaitsForWifi, "", time.Time{}
	}
	switch {
	case c.Removing != "":
		st.State, st.Reason = StateRemoving, c.Removing
	case c.State == stateMaking:
		st.State, st.Progress = StateMaking, c.progress
		if c.Reason != "" {
			st.State = StateError
		}
	case c.syncing:
		st.State = StateSyncing
		st.Reason = cmp.Or(st.Reason, c.why) // until this one has ended
	case c.State == stateReadOnly:
		st.State = StateReadOnly
	case a != nil && a.offline:
		st.State = StateOffline
	case c.unknown:
		st.State = StateError
		st.Reason = cmp.Or(st.Reason, ReasonTooOld)
	case c.failed != "":
		st.State = StateError
		st.Reason = cmp.Or(st.Reason, c.why)
	case a != nil && s.credLocked(a, c.Credential) != nil && s.credLocked(a, c.Credential).failed != "":
		cr := s.credLocked(a, c.Credential)
		st.State, st.Error, st.Reason = StateError, cr.failed, cr.reason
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
