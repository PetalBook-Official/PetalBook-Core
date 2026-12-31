// Package drafts keeps what people are typing apart from the page files. A
// draft is one user's unsaved version of one page, stored in the state
// database; it becomes the file, and a Git commit, when the user commits it or
// when a sweeper finds it has been left long enough.
//
// It is of the client set (internal/boundary): the server and the client-only
// engine both run it, each on its own database and its own spaces, which it
// knows only through DB and Spaces.
package drafts

import (
	"context"
	"errors"
	"fmt"
	"hash/fnv"
	"log/slog"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// Defaults of docs/api.md.
const (
	DefaultIdle = 2 * time.Minute
	DefaultMax  = 10 * time.Minute
	DefaultTick = 15 * time.Second

	// SweepBatch is how many due drafts one sweep takes; more wait for the next
	// tick. (Named for the tests of a host, which fill more than a batch.)
	SweepBatch = 50
	batch      = SweepBatch
	// retryAfter is how long a draft that failed for a reason that may pass
	// (disk, Git) waits before the sweeper tries again.
	retryAfter = time.Minute
	// maxRounds bounds how many batches one sweep takes while they are full of
	// drafts that were only refused (see denied). A refused draft costs a cached
	// membership check and one UPDATE that moves its due time out by
	// deniedRetry, so it leaves the due set at once; but it is taken from the
	// same oldest-first window as every due draft, and without more rounds
	// thousands of them would hold the real ones back for batch-sized steps of
	// one tick each. With 20 rounds a sweep clears up to 1000 of them before
	// anything else is late by more than a tick; N refused drafts cost N cheap
	// checks and N small UPDATEs every deniedRetry, not every tick.
	maxRounds = 20
	// deniedRetry is how long a draft whose author may no longer write in the
	// space waits before the sweeper looks again. The draft is kept untouched
	// (nothing is applied, nothing deleted), so it can still be listed and
	// exported; looking again costs a cached membership check, so a person who
	// is given the role back sees it applied within this time without the
	// sweeper spinning on it meanwhile.
	DeniedRetry = 10 * time.Minute
	deniedRetry = DeniedRetry
	// A draft whose space follows a remote that cannot be reached is kept, not
	// held, and tried again after a delay that doubles each time up to a limit.
	unavailableBase = 30 * time.Second
	unavailableMax  = 10 * time.Minute
	// maxBackoffs bounds the memory of those delays.
	maxBackoffs = 10_000
)

// Config sets the timing.
type Config struct {
	Idle, Max, Tick time.Duration
	Now             func() time.Time // default time.Now
	// OpensFull has New succeed on a disk that takes nothing: the due times stay as
	// they were.
	OpensFull bool
}

// Draft is a stored draft.
type Draft struct {
	Version string
	BaseRev string
	Meta    page.Meta
	Body    string
	Updated time.Time
	// Stale: the file has left the draft's base and the draft cannot be merged
	// with it. In a *Conflict it only says that the file has left the base.
	Stale bool
	// Merged: the header and body are the draft's merged with what others saved
	// since its base, and BaseRev is the file's rev (Get, GetMany). TextRev is
	// then the rev that text stands for: what is typed on it goes out on it when
	// the draft has been applied meanwhile.
	Merged  bool
	TextRev string
}

// Conflict is the answer when the draft on the server is not the one the
// caller meant: Draft is what there is (nil when there is none), Current the
// page as the file has it.
type Conflict struct {
	Draft   *Draft
	Current *space.Page
	// Committed is set when there is no draft because the server applied it
	// and the file has not changed since.
	Committed *Committed
}

func (*Conflict) Error() string { return "the draft on the server is not the one expected" }

// DB is where the drafts are kept: the server's state database, or the
// engine's own file. Both run the statements of client/userstate.
type DB interface {
	Q() userstate.Q
}

// Spaces are the spaces the drafts are of, as the service needs them: the
// server's spaces (*spaces.Manager), or the engine's one space.
type Spaces interface {
	// Acquire opens a space for the sweeper; release gives it back.
	Acquire(ctx context.Context, spaceID string) (sp *space.Space, release func(), err error)
	// MayWrite says whether a person may still write a page of a space, by what
	// they are in the space or by what the page is open to: a draft of someone who
	// may not is kept, and not applied.
	MayWrite(ctx context.Context, userID, spaceID, pageID string) (bool, error)
	// AuthorByID is who a write by a person is credited to.
	AuthorByID(ctx context.Context, userID string) (space.Author, error)
}

// Service is safe for concurrent use.
type Service struct {
	db     DB
	spaces Spaces
	cfg    Config
	log    *slog.Logger
	now    func() time.Time
	// locks serialize work on one page's drafts (a user's store, commit and
	// save against each other, the sweeper, and the page's deletion) without a
	// lock per page: a page hashes to one of these.
	locks [64]sync.Mutex
	// hook, if set, is called before the sweeper applies a draft (tests).
	hook func(spaceID, pageID, userID string)
	// afterSave, if set, is called when a file has been written and the
	// draft's bookkeeping is still to do (tests).
	afterSave func()
	// beforeLock, if set, is called by Put just before it takes the lock (tests).
	beforeLock func()
	// backoff counts, per draft, the failed attempts because the remote was
	// unavailable. It is only a delay: a restart forgets it.
	bmu     sync.Mutex
	backoff map[string]int
	// applied is the last draft the server applied for each (space, page,
	// user), for the editor that finds its draft gone (see Committed).
	applied *applied
	// writing has an entry for every page whose file is being written right now
	// (see fileCall and enter), nowApplying one for every draft that is being
	// applied, with its version (see applying).
	pmu         sync.Mutex
	writing     map[string]chan struct{}
	nowApplying map[string]string
	// unlooked says that the database may have drafts that were being applied
	// when a process ended (see settle).
	unlooked atomic.Bool
	// fileLimit is files.maxBytes for a person (their tenant's), for the
	// commits the sweeper makes with no request to carry it (see SetFileLimit).
	fmu       sync.Mutex
	fileLimit func(ctx context.Context, userID string) int64
	guard     func(ctx context.Context, sp *space.Space, d Applying) error
}

// Applying is a draft that is about to be written into its page.
type Applying struct {
	SpaceID, PageID, UserID string
	BaseRev                 string
	Meta                    page.Meta
	Body                    string
}

// WaitError is a guard's answer for a draft that may be written later.
type WaitError struct {
	For time.Duration
	Err error
}

func (e *WaitError) Error() string { return e.Err.Error() }
func (e *WaitError) Unwrap() error { return e.Err }

// SetGuard gives the service a last question before a draft is written, by the
// sweeper or by a commit: the host looks at what the draft changes, for a person
// who may write the page and not everything in it. The sweeper puts off a draft
// whose answer is a *WaitError, and holds one with any other; Commit gives the
// error back. The draft is kept.
func (s *Service) SetGuard(f func(ctx context.Context, sp *space.Space, d Applying) error) {
	s.fmu.Lock()
	s.guard = f
	s.fmu.Unlock()
}

func (s *Service) guarded(ctx context.Context, sp *space.Space, d *userstate.Draft) error {
	s.fmu.Lock()
	f := s.guard
	s.fmu.Unlock()
	if f == nil {
		return nil
	}
	var meta page.Meta
	if err := meta.UnmarshalJSON([]byte(d.Meta)); err != nil {
		return err
	}
	return f(ctx, sp, Applying{SpaceID: d.SpaceID, PageID: d.PageID, UserID: d.UserID, BaseRev: d.BaseRev, Meta: meta, Body: d.Body})
}

// SetFileLimit gives the service the largest file a write by a person may make
// (files.maxBytes of their tenant), for the drafts the sweeper commits on its
// own: they are judged as a commit by the person is (the server binds it). A
// draft over it is not written and is kept, held.
func (s *Service) SetFileLimit(f func(ctx context.Context, userID string) int64) {
	s.fmu.Lock()
	s.fileLimit = f
	s.fmu.Unlock()
}

// New returns the service and brings the due times of waiting drafts in line
// with cfg, so changed flags apply to drafts an earlier run stored.
func New(ctx context.Context, db DB, sp Spaces, cfg Config, log *slog.Logger) (*Service, error) {
	if cfg.Idle <= 0 {
		cfg.Idle = DefaultIdle
	}
	if cfg.Max <= 0 {
		cfg.Max = DefaultMax
	}
	if cfg.Tick <= 0 {
		cfg.Tick = DefaultTick
	}
	if cfg.Max < cfg.Idle {
		return nil, errors.New("the draft maximum must not be shorter than the idle time")
	}
	if log == nil {
		log = slog.New(slog.DiscardHandler)
	}
	if err := userstate.RescheduleDrafts(ctx, db.Q(), cfg.Idle, cfg.Max); err != nil && !(cfg.OpensFull && filestore.NoRoom(err)) {
		return nil, err
	}
	now := cfg.Now
	if now == nil {
		now = time.Now
	}
	svc := &Service{db: db, spaces: sp, cfg: cfg, log: log, now: now, backoff: map[string]int{}, applied: newApplied(appliedCap, appliedTTL), writing: map[string]chan struct{}{}, nowApplying: map[string]string{}}
	svc.unlooked.Store(true)
	return svc, nil
}

// lock is the lock of a page. It is per page, not per draft, so that deleting
// a page can keep every user's stores out while it removes their drafts.
func (s *Service) lock(spaceID, pageID, _ string) *sync.Mutex {
	h := fnv.New32a()
	h.Write([]byte(spaceID + "\x00" + pageID))
	return &s.locks[h.Sum32()%uint32(len(s.locks))]
}

// bookkeeping returns a context for what must be finished once a file has been
// written: not canceled when the client goes away or the server is stopping,
// but bounded. Without it a dropped request leaves a draft that is already in
// the file, which later shows up as a false conflict.
func bookkeeping(ctx context.Context) (context.Context, context.CancelFunc) {
	return context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
}

// fileCall runs f, which writes the page's file. The lock l is shared by many
// pages, and f may take long (it waits for the network when the space follows a
// remote, and it may have to merge), so l is not held meanwhile: typing in the
// other pages must keep being stored. The page itself stays excluded (see enter): a draft stored
// for it while its file is being written would be stored on the rev that is
// about to be replaced, and the person would later be asked to choose between
// their own older and newer text.
func (s *Service) fileCall(l *sync.Mutex, spaceID, pageID string, f func()) {
	key := spaceID + "\x00" + pageID
	done := make(chan struct{})
	s.pmu.Lock()
	s.writing[key] = done
	s.pmu.Unlock()
	l.Unlock()
	defer func() {
		l.Lock()
		s.pmu.Lock()
		delete(s.writing, key)
		s.pmu.Unlock()
		close(done)
	}()
	f()
}

// enter is called with the lock l of these pages held, at the start of everything
// that reads or changes their drafts: it waits until no write of a file of theirs
// is going on (fileCall), so each of them sees the file and
// the drafts as they are after it.
func (s *Service) enter(l *sync.Mutex, spaceID string, pageIDs ...string) {
	for {
		done := s.beingWritten(spaceID, pageIDs)
		if done == nil {
			return
		}
		l.Unlock()
		<-done
		l.Lock()
	}
}

// beingWritten is closed when a file of these pages is written that is being
// written now, and nil for none.
func (s *Service) beingWritten(spaceID string, pageIDs []string) chan struct{} {
	s.pmu.Lock()
	defer s.pmu.Unlock()
	if len(s.writing) == 0 {
		return nil
	}
	for _, id := range pageIDs {
		if done := s.writing[spaceID+"\x00"+id]; done != nil {
			return done
		}
	}
	return nil
}

// rebased makes d the draft that the changes of the file since its base lead to:
// based on the file's rev, with the header and body rewritten or merged.
// The header matters: a draft saved with the old name of a renamed tag would
// write it back.
func (d *Draft) rebased(rev string, meta page.Meta, body string) {
	d.BaseRev, d.Meta, d.Body, d.Stale = rev, meta, body, false
}

func toDraft(d *userstate.Draft, currentRev string) (*Draft, error) {
	var meta page.Meta
	if err := meta.UnmarshalJSON([]byte(d.Meta)); err != nil {
		return nil, err
	}
	return &Draft{Version: d.Version, BaseRev: d.BaseRev, Meta: meta, Body: d.Body, Updated: d.Updated, Stale: d.BaseRev != currentRev || d.Applying}, nil
}

// Stored is the answer to storing a draft.
type Stored struct {
	Version string
	BaseRev string
	Updated time.Time
	Stale   bool
}

// Put stores or replaces the user's draft of a page. prev is the version it
// replaces, "" when the caller knows of none; if the draft on the server is not
// that one the answer is a *Conflict and nothing is stored. The checks are
// those of saving the page; the file is not touched. It answers
// space.ErrNotFound for a page that does not exist and *space.InvalidError for
// content that a save would refuse.
func (s *Service) Put(ctx context.Context, sp *space.Space, spaceID, userID, pageID, prev, baseRev string, meta page.Meta, body string) (*Stored, error) {
	return s.PutText(ctx, sp, spaceID, userID, pageID, Text{Prev: prev, BaseRev: baseRev, Meta: meta, Body: body})
}

// maxMark is the longest mark a draft is stored with.
const maxMark = 200

// validMark says whether mark can end a version: "" for none, else characters
// that need no escaping in an address, and never the dot that comes before it.
func validMark(mark string) bool {
	if len(mark) > maxMark {
		return false
	}
	for i := 0; i < len(mark); i++ {
		c := mark[i]
		if (c < 'a' || c > 'z') && (c < '0' || c > '9') && c != '-' && c != '_' {
			return false
		}
	}
	return true
}

// Text is what a store of a draft sends (docs/api.md, "Drafts").
type Text struct {
	Prev, BaseRev string
	Meta          page.Meta
	Body          string
	// Mark is the client's mark of the text, "" for none: the version of the
	// stored draft ends in it.
	Mark string
	// Chosen: the person was shown the file at BaseRev beside this text and chose
	// the text.
	Chosen bool
}

// PutText is Put with all that a store can say.
//
// A draft that may have been written to the file already, by a process that
// ended before it removed it, is not simply replaced. When the file has its text
// it is removed, and the answer is the *Conflict of a draft that was committed.
// Otherwise the new text is stored and is stale, whatever the file is at now:
// somebody took the older one out of it. Only Chosen, on the file as it is,
// makes a draft like any other of it.
func (s *Service) PutText(ctx context.Context, sp *space.Space, spaceID, userID, pageID string, t Text) (*Stored, error) {
	meta, body := t.Meta, t.Body
	// PostgreSQL cannot store a NUL in text; refuse it on every database so a
	// draft behaves the same wherever the server runs.
	if strings.IndexByte(body, 0) >= 0 {
		return nil, &space.InvalidError{Msg: "A draft cannot contain a NUL character."}
	}
	if !validMark(t.Mark) {
		return nil, &space.InvalidError{Msg: "The mark of a draft is at most 200 lower-case letters, digits, hyphens and underscores."}
	}
	mj, err := meta.MarshalJSON()
	if err != nil {
		return nil, err
	}
	if s.beforeLock != nil {
		s.beforeLock()
	}
	d, cur, err := s.put(ctx, sp, spaceID, userID, pageID, t, string(mj))
	if err != nil {
		return nil, err
	}
	// A base that is behind only by the service's link rewrites is not stale:
	// saving the draft makes the same rewrites (space.Rebase). Nor is one that
	// others have saved on since, when saving the draft would merge it. (Found
	// out without the lock: other pages have the same one.)
	stale := d.Applying
	if !stale && d.BaseRev != cur.Rev && !sp.Rebasable(pageID, d.BaseRev, cur.Rev) {
		stale = sp.MergeDraft(pageID, d.BaseRev, meta, body, false) == nil
	}
	return &Stored{Version: d.Version, BaseRev: d.BaseRev, Updated: d.Updated, Stale: stale}, nil
}

// put is the part of PutText under the page's lock: the draft as it is
// stored, and the page.
func (s *Service) put(ctx context.Context, sp *space.Space, spaceID, userID, pageID string, t Text, mj string) (*userstate.Draft, *space.Page, error) {
	l := s.lock(spaceID, pageID, userID)
	l.Lock()
	defer l.Unlock()
	s.enter(l, spaceID, pageID)
	// Checked under the lock: a page deleted, or a file saved, while this store
	// waited is seen as it is now (no draft for a deleted page; a true "stale").
	cur, err := sp.CheckDraft(pageID, t.Meta, t.Body)
	if err != nil {
		return nil, nil, err
	}
	in := userstate.Draft{
		SpaceID: spaceID, PageID: pageID, UserID: userID, BaseRev: t.BaseRev, Meta: mj, Body: t.Body, Mark: t.Mark,
		Chosen: t.Chosen && t.BaseRev == cur.Rev, Updated: s.now().UTC().Truncate(time.Millisecond),
	}
	d, err := userstate.PutDraft(ctx, s.db.Q(), in, t.Prev, s.cfg.Idle, s.cfg.Max)
	if errors.Is(err, userstate.ErrApplying) {
		if in.Applying, err = s.stillApplying(ctx, sp, spaceID, userID, pageID, l); err != nil {
			return nil, nil, err
		}
		if cur, err = sp.Get(pageID); err != nil {
			return nil, nil, err
		}
		d, err = userstate.PutDraft(ctx, s.db.Q(), in, t.Prev, s.cfg.Idle, s.cfg.Max)
	}
	var dc *userstate.DraftConflict
	if errors.As(err, &dc) {
		return nil, nil, s.conflict(spaceID, pageID, userID, dc.Current, cur)
	}
	if err != nil {
		return nil, nil, err
	}
	s.applied.drop(appliedKey(spaceID, pageID, userID))
	return &d, cur, nil
}

// stillApplying looks at the draft a store met that may be in the file already:
// true when it is still there and a person has to look, false when it is gone.
// Hold the page's lock l.
func (s *Service) stillApplying(ctx context.Context, sp *space.Space, spaceID, userID, pageID string, l *sync.Mutex) (bool, error) {
	d, err := userstate.GetDraft(ctx, s.db.Q(), spaceID, pageID, userID)
	if errors.Is(err, userstate.ErrNotFound) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	if !d.Applying {
		return false, nil
	}
	_, err = s.applyUnder(ctx, sp, d, l)
	var ce *space.ConflictError
	if errors.As(err, &ce) {
		return true, nil
	}
	return false, err
}

func (s *Service) conflict(spaceID, pageID, userID string, d *userstate.Draft, cur *space.Page) error {
	c := &Conflict{Current: cur}
	if d != nil {
		var err error
		if c.Draft, err = toDraft(d, cur.Rev); err != nil {
			return err
		}
	} else {
		c.Committed = s.Committed(spaceID, pageID, userID)
	}
	return c
}

// Get returns the user's draft of a page, or nil. currentRev is the file's rev
// now, to tell whether the draft is stale. A draft whose base is behind only by
// the service's link rewrites (a page it links to moved) comes with the same
// rewrites made to its body and the file's rev as its base: not stale, and
// with nothing for the person to choose. So does one that merges with what
// others have saved since (space.MergeDraft), marked Merged. What is stored
// stays as it is: saving that draft makes the same of it.
//
// A draft that an earlier process may have written to the file already
// (applyUnder) is stale whatever its base is: made again, it could bring back
// what somebody has taken out of the page since.
func (s *Service) Get(ctx context.Context, sp *space.Space, spaceID, pageID, userID, currentRev string) (*Draft, error) {
	d, err := userstate.GetDraft(ctx, s.db.Q(), spaceID, pageID, userID)
	if errors.Is(err, userstate.ErrNotFound) {
		return nil, nil
	}
	if err == nil && d.Applying {
		if d.Applying = !s.isApplying(d); d.Applying {
			// Unless that has just ended.
			if d, err = userstate.GetDraft(ctx, s.db.Q(), spaceID, pageID, userID); errors.Is(err, userstate.ErrNotFound) {
				return nil, nil
			}
		}
	}
	if err != nil {
		return nil, err
	}
	return current(sp, d, currentRev, true)
}

// current is a stored draft as Get answers it, for the file at rev; merge says
// whether one that others have saved since is merged.
func current(sp *space.Space, d *userstate.Draft, rev string, merge bool) (*Draft, error) {
	out, err := toDraft(d, rev)
	if err != nil || !out.Stale || d.Applying || sp == nil {
		return out, err
	}
	if now, meta, body, ok := sp.Rebase(d.PageID, d.BaseRev, out.Meta, d.Body); ok && now == rev {
		out.rebased(now, meta, body)
	} else if !merge {
		return out, nil
	} else if m := sp.MergeDraft(d.PageID, d.BaseRev, out.Meta, d.Body, true); m != nil && m.Rev == rev {
		out.rebased(m.Rev, m.Meta, m.Body)
		out.Merged, out.TextRev = true, m.TextRev
	}
	return out, nil
}

// GetMany is Get for several pages at once: the user's drafts of the pages in
// revs (page id to the rev of its file now), read in one query. A page without
// a draft is not in the answer. None is merged with what others have saved
// since, which costs as much as a save for each: such a draft is Stale here, and
// Get, when its page is opened, says whether anything has to be chosen.
func (s *Service) GetMany(ctx context.Context, sp *space.Space, spaceID, userID string, revs map[string]string) (map[string]*Draft, error) {
	ids := make([]string, 0, len(revs))
	for id := range revs {
		ids = append(ids, id)
	}
	ds, err := userstate.UserDrafts(ctx, s.db.Q(), spaceID, userID, ids)
	if err != nil {
		return nil, err
	}
	out := make(map[string]*Draft, len(ds))
	for id, d := range ds {
		o, err := current(sp, d, revs[id], false)
		if err != nil {
			return nil, err
		}
		out[id] = o
	}
	return out, nil
}

// Label is what a listing shows for a page from its reader's own draft, by
// the rule a file is labeled by (page.Label): the draft's title, else the
// first line of its body; Untitled says which.
type Label struct {
	Title, Label string
	Untitled     bool
}

// labelRunes is how much of a draft's body Labels reads (and one more
// character, to tell a body that ends there from one that goes on). A label
// is the first line that has text, cut to page.LabelRunes characters, so it is
// nearly always within the first few lines; the rest of the body is never read.
const labelRunes = 2000

// Labels are the labels of the user's drafts of the given pages of a space, by
// page id: one query that reads each draft's header and the start of its
// body, and finds nothing when the user has no draft of them. A listing puts
// them in place of the files' labels for that user alone. A draft that has no
// label here (its header cannot be read, or its first line of text is longer
// than what is read) is left out, and its page keeps the file's.
func (s *Service) Labels(ctx context.Context, spaceID, userID string, pageIDs []string) (map[string]Label, error) {
	heads, err := userstate.UserDraftHeads(ctx, s.db.Q(), spaceID, userID, pageIDs, labelRunes+1)
	if err != nil || len(heads) == 0 {
		return nil, err
	}
	out := make(map[string]Label, len(heads))
	for _, h := range heads {
		var meta page.Meta
		if err := meta.UnmarshalJSON([]byte(h.Meta)); err != nil {
			s.log.Warn("a draft's header could not be read for a listing; the page shows its file's label", "space", spaceID, "page", h.PageID, "error", err)
			continue
		}
		if l, ok := labelOf(meta.Title(), h.BodyStart, utf8.RuneCountInString(h.BodyStart) > labelRunes); ok {
			out[h.PageID] = l
		}
	}
	return out, nil
}

// labelOf is page.Label of a draft whose body may be only its start (cut). The
// text of a line depends only on the lines before it, so the whole lines of the
// start give the label the whole body would. When they hold no text, the first
// line of text is longer than the start and is not known whole: ok is false
// and the caller keeps the file's label. A title needs no body.
func labelOf(title, body string, cut bool) (l Label, ok bool) {
	if cut {
		i := strings.LastIndexByte(body, '\n')
		if i < 0 {
			body = ""
		} else {
			body = body[:i]
		}
	}
	label, untitled := page.Label(title, body)
	if label == "" && cut && strings.TrimSpace(title) == "" {
		return Label{}, false
	}
	return Label{Title: title, Label: label, Untitled: untitled}, true
}

// Delete discards the user's draft of a page, if any. With a version it
// discards only that one, and answers a *Conflict (Draft nil when there is
// none any more) when the draft is another; a page that is gone is ErrNotFound.
// With a rev as well, the file must be at that rev, or the answer is the same
// *Conflict and nothing is deleted: a client that gives up its draft because
// its text "equals the file" learns that the file is no longer the one it means.
func (s *Service) Delete(ctx context.Context, sp *space.Space, spaceID, pageID, userID, version, rev string) error {
	l := s.lock(spaceID, pageID, userID)
	l.Lock()
	defer l.Unlock()
	s.enter(l, spaceID, pageID)
	if version == "" {
		s.applied.drop(appliedKey(spaceID, pageID, userID))
		return userstate.DeleteDraft(ctx, s.db.Q(), spaceID, pageID, userID)
	}
	if rev != "" {
		cur, err := sp.Get(pageID)
		if err != nil {
			return err
		}
		if cur.Rev != rev {
			d, err := userstate.GetDraft(ctx, s.db.Q(), spaceID, pageID, userID)
			if errors.Is(err, userstate.ErrNotFound) {
				d, err = nil, nil
			}
			if err != nil {
				return err
			}
			return s.conflict(spaceID, pageID, userID, d, cur)
		}
	}
	ok, err := userstate.DeleteDraftVersion(ctx, s.db.Q(), spaceID, pageID, userID, version)
	if ok {
		s.applied.drop(appliedKey(spaceID, pageID, userID))
	}
	if err != nil || ok {
		return err
	}
	// The draft is not that version, or there is none: the server may have
	// committed it on its own, so the caller is told, with the page as it is.
	d, err := userstate.GetDraft(ctx, s.db.Q(), spaceID, pageID, userID)
	if errors.Is(err, userstate.ErrNotFound) {
		d, err = nil, nil
	}
	if err != nil {
		return err
	}
	cur, err := sp.Get(pageID)
	if err != nil {
		return err
	}
	return s.conflict(spaceID, pageID, userID, d, cur)
}

// DeletePage discards every user's draft of a page that no longer exists.
func (s *Service) DeletePage(ctx context.Context, spaceID, pageID string) error {
	l := s.lock(spaceID, pageID, "")
	l.Lock()
	defer l.Unlock()
	s.enter(l, spaceID, pageID)
	return userstate.DeletePageDrafts(ctx, s.db.Q(), spaceID, pageID)
}

// DeletePages is DeletePage for the pages of one change that deleted many: a
// statement or so for each of the locks, however many there are. The pages are gone
// whether or not who asked is still there, so an end of ctx does not end it, and what
// fails for some of them does not keep the drafts of the others.
func (s *Service) DeletePages(ctx context.Context, spaceID string, pageIDs []string) error {
	byLock := map[*sync.Mutex][]string{}
	for _, id := range pageIDs {
		l := s.lock(spaceID, id, "")
		byLock[l] = append(byLock[l], id)
	}
	var failed error
	for l, ids := range byLock {
		failed = errors.Join(failed, func() error {
			l.Lock()
			defer l.Unlock()
			s.enter(l, spaceID, ids...)
			bk, cancel := bookkeeping(ctx)
			defer cancel()
			return userstate.DeletePagesDrafts(bk, s.db.Q(), spaceID, ids)
		}())
	}
	return failed
}

// DeletePageFile deletes a page, as userID, and, in the same exclusion, every
// user's draft of it. A draft store racing the delete either lands before it and is removed
// with the rest, or finds the page gone and is refused: it can never leave a
// draft behind for a page that no longer exists.
func (s *Service) DeletePageFile(ctx context.Context, sp *space.Space, spaceID, userID, pageID string) error {
	l := s.lock(spaceID, pageID, "")
	l.Lock()
	defer l.Unlock()
	s.enter(l, spaceID, pageID)
	by, err := s.authorOf(ctx, userID)
	if err != nil {
		return err
	}
	var derr error
	s.fileCall(l, spaceID, pageID, func() { derr = sp.Delete(by, pageID) })
	if derr != nil {
		return derr
	}
	bk, cancel := bookkeeping(ctx)
	defer cancel()
	if err := userstate.DeletePageDrafts(bk, s.db.Q(), spaceID, pageID); err != nil {
		// The page is deleted; failing the request would tell the person it was not.
		s.log.Warn("could not discard the drafts of a deleted page", "space", spaceID, "page", pageID, "error", err)
	}
	return nil
}

// SaveFile saves a page directly, as PUT page does. The user's draft is left
// alone: a draft holds text that may exist nowhere else, so nothing but a
// commit, a store that names it, an explicit delete or the deletion of the page
// ever removes one. After the save it is usually stale, and whoever opens the
// page is shown both. The one exception is a draft that says exactly what was
// just saved: it has nothing left to add and goes (only the version seen before
// the save, under the draft's lock).
func (s *Service) SaveFile(ctx context.Context, sp *space.Space, spaceID, userID, pageID, baseRev string, meta page.Meta, body string) (*space.Page, error) {
	l := s.lock(spaceID, pageID, userID)
	l.Lock()
	defer l.Unlock()
	s.enter(l, spaceID, pageID)
	seen, err := userstate.GetDraft(ctx, s.db.Q(), spaceID, pageID, userID)
	if errors.Is(err, userstate.ErrNotFound) {
		seen, err = nil, nil
	}
	if err != nil {
		return nil, err
	}
	by, err := s.authorOf(ctx, userID)
	if err != nil {
		return nil, err
	}
	var p *space.Page
	s.fileCall(l, spaceID, pageID, func() { p, err = sp.Save(by, pageID, baseRev, meta, body) })
	if err != nil {
		return nil, err
	}
	if s.afterSave != nil {
		s.afterSave()
	}
	s.dropIfSaved(ctx, sp, spaceID, userID, pageID, seen)
	return p, nil
}

// dropIfSaved removes the draft the user had before a write, if the file now
// says what the draft says. A draft that says something else is kept: the
// write moved the page's rev on, so the draft is stale and the person is asked
// what to do with it, which loses nothing.
func (s *Service) dropIfSaved(ctx context.Context, sp *space.Space, spaceID, userID, pageID string, seen *userstate.Draft) {
	if seen == nil {
		return
	}
	var dm page.Meta
	if err := dm.UnmarshalJSON([]byte(seen.Meta)); err != nil {
		return
	}
	if _, same, err := sp.Equivalent(pageID, seen.BaseRev, dm, seen.Body); err == nil && same {
		bk, cancel := bookkeeping(ctx)
		defer cancel()
		if _, err := userstate.DeleteDraftVersion(bk, s.db.Q(), spaceID, pageID, userID, seen.Version); err != nil {
			s.log.Warn("could not remove a draft that equals the saved page", "error", err)
		}
	}
}

// PatchProps changes properties of a page's file (space.PatchProps) as the
// user, the way SaveFile saves a page: the page is excluded from other writes
// while it is written, and the user's draft of it is kept unless the file now
// says what the draft says.
func (s *Service) PatchProps(ctx context.Context, sp *space.Space, spaceID, userID, pageID, baseRev string, set page.Meta, unset []string) (*space.Page, error) {
	return s.writeHeader(ctx, sp, spaceID, userID, pageID, func(by space.Author) (*space.Page, error) {
		return sp.PatchProps(by, pageID, baseRev, set, unset)
	})
}

// FixNotInType takes out of a page's header the fields its type does not have
// (space.FixNotInType), under the same rules as PatchProps.
func (s *Service) FixNotInType(ctx context.Context, sp *space.Space, spaceID, userID, pageID, baseRev string) (*space.Page, error) {
	return s.writeHeader(ctx, sp, spaceID, userID, pageID, func(by space.Author) (*space.Page, error) {
		return sp.FixNotInType(by, pageID, baseRev)
	})
}

// Write runs write, a change of one page's file made as the user, the way
// SaveFile saves a page: the page is excluded from other writes while it is
// written, and the user's draft of it is kept unless the file now says what the
// draft says. It is for changes that work on the file as it is (space.Update).
func (s *Service) Write(ctx context.Context, sp *space.Space, spaceID, userID, pageID string, write func(by space.Author) (*space.Page, error)) (*space.Page, error) {
	return s.writeHeader(ctx, sp, spaceID, userID, pageID, write)
}

// writeHeader runs a change of a page's header as the user: the page is
// excluded from other writes while it is written, and the user's draft of it
// is kept unless the file now says what the draft says.
func (s *Service) writeHeader(ctx context.Context, sp *space.Space, spaceID, userID, pageID string, write func(by space.Author) (*space.Page, error)) (*space.Page, error) {
	l := s.lock(spaceID, pageID, userID)
	l.Lock()
	defer l.Unlock()
	s.enter(l, spaceID, pageID)
	seen, err := userstate.GetDraft(ctx, s.db.Q(), spaceID, pageID, userID)
	if errors.Is(err, userstate.ErrNotFound) {
		seen, err = nil, nil
	}
	if err != nil {
		return nil, err
	}
	by, err := s.authorOf(ctx, userID)
	if err != nil {
		return nil, err
	}
	var p *space.Page
	s.fileCall(l, spaceID, pageID, func() { p, err = write(by) })
	if err != nil {
		return nil, err
	}
	s.dropIfSaved(ctx, sp, spaceID, userID, pageID, seen)
	return p, nil
}

// Commit writes the user's draft, which must be that version, to the file
// exactly as a save with the draft's base would (merged with what others saved
// since, where that needs no person), and removes the draft. It
// answers a *Conflict, writing nothing, when the draft is another version, is
// gone, or is stale (a stale draft is kept and held back from the sweeper); a
// draft that is stale but says what the file says is simply removed. A page
// that is not there is space.ErrNotFound and the draft is kept: its text
// exists nowhere else.
func (s *Service) Commit(ctx context.Context, sp *space.Space, spaceID, userID, pageID, version string) (*space.Page, error) {
	l := s.lock(spaceID, pageID, userID)
	l.Lock()
	defer l.Unlock()
	s.enter(l, spaceID, pageID)
	cur, err := sp.Get(pageID)
	if err != nil {
		return nil, err
	}
	d, err := userstate.GetDraft(ctx, s.db.Q(), spaceID, pageID, userID)
	if errors.Is(err, userstate.ErrNotFound) {
		return nil, s.conflict(spaceID, pageID, userID, nil, cur)
	}
	if err != nil {
		return nil, err
	}
	if d.Version != version {
		return nil, s.conflict(spaceID, pageID, userID, d, cur)
	}
	if err := s.guarded(ctx, sp, d); err != nil {
		return nil, err
	}
	p, err := s.applyUnder(ctx, sp, d, l)
	var ce *space.ConflictError
	if errors.As(err, &ce) {
		bk, cancel := bookkeeping(ctx)
		defer cancel()
		if herr := userstate.HoldDraft(bk, s.db.Q(), spaceID, pageID, userID, d.Version); herr != nil {
			s.log.Warn("could not hold a stale draft", "error", herr)
		}
		return nil, s.conflict(spaceID, pageID, userID, d, ce.Current)
	}
	return p, err
}

// CommitAll commits every draft of a person in a space, held ones too. One that
// cannot be is left as Commit leaves it, and does not keep the others: the error
// has all of them.
func (s *Service) CommitAll(ctx context.Context, sp *space.Space, spaceID, userID string) error {
	versions, err := userstate.DraftVersions(ctx, s.db.Q(), spaceID, userID)
	if err != nil {
		return err
	}
	var errs []error
	for id, version := range versions {
		if err := ctx.Err(); err != nil {
			return errors.Join(append(errs, err)...)
		}
		if _, err := s.Commit(ctx, sp, spaceID, userID, id, version); err != nil {
			errs = append(errs, fmt.Errorf("the draft of %s: %w", id, err))
		}
	}
	return errors.Join(errs...)
}

// apply saves a draft's content and removes the draft if it has not been
// stored again meanwhile. A draft that makes no difference to the file writes
// nothing (Save sees identical bytes) and still counts as applied; so does one
// that is stale but equals what the file holds now.
func (s *Service) apply(ctx context.Context, sp *space.Space, d *userstate.Draft) (*space.Page, error) {
	l := s.lock(d.SpaceID, d.PageID, d.UserID)
	l.Lock()
	defer l.Unlock()
	return s.applyUnder(ctx, sp, d, l)
}

// applyUnder is apply for a caller that holds the page's lock l (see fileCall).
//
// The draft is marked before the file is written, and removed after. A process
// that ends in between leaves the mark, and then the draft is not saved again:
// somebody may have taken its text out of the page since, and a merge from its
// old base would put it back. It is a *space.ConflictError, unless the file has
// all it says.
func (s *Service) applyUnder(ctx context.Context, sp *space.Space, d *userstate.Draft, l *sync.Mutex) (*space.Page, error) {
	var meta page.Meta
	if err := meta.UnmarshalJSON([]byte(d.Meta)); err != nil {
		return nil, err
	}
	// The file is written as the person whose draft it is, not as whoever
	// happens to be using the space when the sweeper gets to it.
	by, err := s.authorOf(ctx, d.UserID)
	if err != nil {
		return nil, err
	}
	defer s.applying(d)()
	var p *space.Page
	if d.Applying {
		var has bool
		if p, has, err = sp.HasText(d.PageID, d.BaseRev, meta, d.Body); err == nil && !has {
			err = &space.ConflictError{Current: p}
		}
	} else {
		p, err = s.saveMarked(ctx, sp, by, d, meta, l)
		var ce *space.ConflictError
		if errors.As(err, &ce) {
			if cur, same, eerr := sp.Equivalent(d.PageID, d.BaseRev, meta, d.Body); eerr == nil && same {
				p, err = cur, nil
			}
		}
	}
	if err != nil {
		return nil, err
	}
	if s.afterSave != nil {
		s.afterSave()
	}
	bk, cancel := bookkeeping(ctx)
	defer cancel()
	ok, err := userstate.DeleteDraftVersion(bk, s.db.Q(), d.SpaceID, d.PageID, d.UserID, d.Version)
	if err != nil {
		s.unlooked.Store(true)
		return nil, &notRemovedError{err}
	}
	if ok {
		// Only when this draft was the one removed: if it was stored again
		// meanwhile, that newer draft is what the writer has.
		textRev := p.TextRev
		if textRev == "" {
			textRev = p.Rev
		}
		s.applied.set(appliedKey(d.SpaceID, d.PageID, d.UserID), Committed{Version: d.Version, Rev: p.Rev, TextRev: textRev, Merged: p.Merged, MergedFrom: p.MergedFrom}, s.now())
	}
	s.forget(d)
	return p, nil
}

// notRemovedError is a draft whose text is in the file and that could not be
// removed: it is tried again.
type notRemovedError struct{ err error }

func (e *notRemovedError) Error() string { return "the draft could not be removed: " + e.err.Error() }
func (e *notRemovedError) Unwrap() error { return e.err }

// saveMarked saves draft d, marked while the file is written. (One that was
// stored again meanwhile is not there to be marked, nor to be found again.)
func (s *Service) saveMarked(ctx context.Context, sp *space.Space, by space.Author, d *userstate.Draft, meta page.Meta, l *sync.Mutex) (*space.Page, error) {
	if err := userstate.ApplyDraft(ctx, s.db.Q(), d); err != nil {
		return nil, err
	}
	var p *space.Page
	var err error
	s.fileCall(l, d.SpaceID, d.PageID, func() { p, err = sp.Save(by, d.PageID, d.BaseRev, meta, d.Body) })
	if err != nil {
		bk, cancel := bookkeeping(ctx)
		defer cancel()
		if uerr := userstate.UnapplyDraft(bk, s.db.Q(), d); uerr != nil {
			// It stays marked: the person is asked where nothing need be.
			s.log.Warn("could not take back the mark of a draft that was not applied", "space", d.SpaceID, "page", d.PageID, "error", uerr)
			s.unlooked.Store(true)
		}
	}
	return p, err
}

// applying notes that this process is applying d, until the function it returns
// is called: a draft marked in the database that is not noted here was left by
// a process that ended.
func (s *Service) applying(d *userstate.Draft) (done func()) {
	key := backoffKey(d)
	s.pmu.Lock()
	s.nowApplying[key] = d.Version
	s.pmu.Unlock()
	return func() {
		s.pmu.Lock()
		delete(s.nowApplying, key)
		s.pmu.Unlock()
	}
}

func (s *Service) isApplying(d *userstate.Draft) bool {
	s.pmu.Lock()
	defer s.pmu.Unlock()
	return s.nowApplying[backoffKey(d)] == d.Version
}

// settle looks at the drafts an earlier process may have applied (applyUnder):
// one whose text the file has goes, the others wait for their person.
func (s *Service) settle(ctx context.Context) {
	if !s.unlooked.Swap(false) {
		return
	}
	ds, err := userstate.ApplyingDrafts(ctx, s.db.Q(), batch)
	if err != nil {
		s.unlooked.Store(true)
		if ctx.Err() == nil {
			s.log.Error("could not look for drafts that were being applied", "error", err)
		}
		return
	}
	for i := range ds {
		if ctx.Err() != nil || !s.settleOne(ctx, ds[i]) {
			s.unlooked.Store(true)
		}
	}
	if len(ds) == batch {
		s.unlooked.Store(true)
	}
}

func (s *Service) settleOne(ctx context.Context, d userstate.Draft) (done bool) {
	sp, release, err := s.spaces.Acquire(ctx, d.SpaceID)
	if err != nil {
		s.log.Warn("could not open the space of a draft", "space", d.SpaceID, "error", err)
		return false
	}
	defer release()
	l := s.lock(d.SpaceID, d.PageID, d.UserID)
	l.Lock()
	defer l.Unlock()
	s.enter(l, d.SpaceID, d.PageID)
	cur, err := userstate.GetDraft(ctx, s.db.Q(), d.SpaceID, d.PageID, d.UserID)
	if errors.Is(err, userstate.ErrNotFound) {
		return true
	}
	if err != nil {
		return false
	}
	if !cur.Applying || cur.Version != d.Version {
		return true
	}
	_, err = s.applyUnder(ctx, sp, cur, l)
	var nr *notRemovedError
	if err == nil || errors.As(err, &nr) {
		return err == nil
	}
	bk, cancel := bookkeeping(ctx)
	defer cancel()
	return userstate.LookedAt(bk, s.db.Q(), cur) == nil
}

func backoffKey(d *userstate.Draft) string { return d.SpaceID + "\x00" + d.PageID + "\x00" + d.UserID }

func (s *Service) forget(d *userstate.Draft) {
	s.bmu.Lock()
	delete(s.backoff, backoffKey(d))
	s.bmu.Unlock()
}

// unavailableDelay is how long a draft waits after its space's remote could not
// be reached: 30 seconds, then twice as long each time, at most ten minutes.
func (s *Service) unavailableDelay(d *userstate.Draft) time.Duration {
	s.bmu.Lock()
	defer s.bmu.Unlock()
	if len(s.backoff) >= maxBackoffs {
		for k := range s.backoff { // bounded: drop an arbitrary entry
			delete(s.backoff, k)
			break
		}
	}
	k := backoffKey(d)
	n := s.backoff[k]
	s.backoff[k] = n + 1
	delay := unavailableBase
	for i := 0; i < n && delay < unavailableMax; i++ {
		delay *= 2
	}
	return min(delay, unavailableMax)
}

// Run sweeps every Tick until ctx ends. It returns after any draft it was
// applying is finished. Drafts not yet due stay in the database for the next
// run: stopping never forces them into the files.
func (s *Service) Run(ctx context.Context) {
	t := time.NewTicker(s.cfg.Tick)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			s.Sweep(ctx)
		}
	}
}

// SweepResult counts what one sweep did.
type SweepResult struct {
	Applied, Held, Failed int
	// Denied are drafts left alone because their author may no longer write in
	// the space: kept, not held, looked at again after deniedRetry.
	Denied int
}

// Sweep applies the drafts that are due: one indexed query. A draft that turns
// out stale, whose page is gone, or that the page refuses, is held until it is
// stored again (never deleted: its text may be all there is); one that failed
// for another reason is tried again later.
func (s *Service) Sweep(ctx context.Context) SweepResult {
	var r SweepResult
	s.settle(ctx)
	now := s.now()
	// A space whose remote did not answer is not tried again for its other
	// drafts in this sweep: each attempt would wait for the same failure.
	down := map[string]bool{}
	for round := 0; round < maxRounds && ctx.Err() == nil; round++ {
		due, err := userstate.DueDrafts(ctx, s.db.Q(), now, batch)
		if err != nil {
			if ctx.Err() == nil {
				s.log.Error("could not look for due drafts", "error", err)
			}
			return r
		}
		denied := 0
		for i := range due {
			if ctx.Err() != nil {
				break
			}
			d := due[i]
			if s.hook != nil {
				s.hook(d.SpaceID, d.PageID, d.UserID)
			}
			// Before anything opens the space: a refused draft must not open it,
			// keep it open or make it rebuild its index.
			if s.denied(ctx, d, now, &r) {
				denied++
				continue
			}
			if down[d.SpaceID] {
				s.delayUnavailable(ctx, &d, now, &r)
				continue
			}
			if s.sweepOne(ctx, d, now, &r) {
				down[d.SpaceID] = true
			}
		}
		// Another round only if this one was full of refusals, which have left
		// the due set: what is due next is what they were hiding.
		if len(due) < batch || denied == 0 {
			break
		}
	}
	return r
}

// denied reports whether the draft's author may not write in its space any
// more (removed, made a viewer, disabled, or gone) and, if so, leaves the draft
// as it is and puts it off by deniedRetry. A failure of the check is no
// refusal: the draft is tried again after the usual delay.
func (s *Service) denied(ctx context.Context, d userstate.Draft, now time.Time, r *SweepResult) bool {
	may, err := s.spaces.MayWrite(ctx, d.UserID, d.SpaceID, d.PageID)
	if err != nil {
		s.log.Warn("could not check whether the author of a draft may still write", "space", d.SpaceID, "error", err)
		s.delay(ctx, &d, now, r)
		return true
	}
	if may {
		return false
	}
	s.log.Debug("a draft is kept, not applied: its author may no longer write in the space; \"petalbook draft export\" prints it",
		"space", d.SpaceID, "page", d.PageID)
	r.Denied++
	userstate.DelayDraft(ctx, s.db.Q(), d.SpaceID, d.PageID, d.UserID, d.Version, now.Add(deniedRetry))
	return true
}

// Lock order, everywhere: a space is acquired (a request's middleware, or the
// sweeper here) before a page's draft lock is taken, and nothing that can be
// slow (opening a space, which may rebuild an index) is done while holding a
// draft lock for something else. So the sweeper opens the space first and only
// then locks, and re-reads the draft under the lock.
func (s *Service) sweepOne(ctx context.Context, d userstate.Draft, now time.Time, r *SweepResult) (unavailable bool) {
	sp, release, err := s.spaces.Acquire(ctx, d.SpaceID)
	if err != nil {
		s.log.Warn("could not open the space of a draft", "space", d.SpaceID, "error", err)
		s.delay(ctx, &d, now, r)
		return false
	}
	defer release()
	l := s.lock(d.SpaceID, d.PageID, d.UserID)
	l.Lock()
	defer l.Unlock()
	s.enter(l, d.SpaceID, d.PageID)
	// The user may have committed or replaced it since the query.
	cur, err := userstate.GetDraft(ctx, s.db.Q(), d.SpaceID, d.PageID, d.UserID)
	if err != nil || cur.Held || cur.Applying || cur.Due.After(now) {
		return false
	}
	if err := s.guarded(ctx, sp, cur); err != nil {
		bk, cancel := bookkeeping(ctx)
		defer cancel()
		var wait *WaitError
		if errors.As(err, &wait) {
			r.Denied++
			userstate.DelayDraft(bk, s.db.Q(), cur.SpaceID, cur.PageID, cur.UserID, cur.Version, now.Add(max(wait.For, s.cfg.Tick)))
			return false
		}
		s.log.Debug("a draft is held: its author may not write all of it", "space", cur.SpaceID, "page", cur.PageID, "reason", err)
		userstate.HoldDraft(bk, s.db.Q(), cur.SpaceID, cur.PageID, cur.UserID, cur.Version)
		r.Held++
		return false
	}
	_, err = s.applyUnder(ctx, sp, cur, l)
	var (
		ce  *space.ConflictError
		inv *space.InvalidError
		ue  *space.UnavailableError
		ftl *space.FileTooLargeError
	)
	bk, cancel := bookkeeping(ctx)
	defer cancel()
	switch {
	case err == nil:
		r.Applied++
	case errors.Is(err, space.ErrNotFound), errors.Is(err, space.ErrNewerFormat), errors.As(err, &ce), errors.As(err, &inv), errors.As(err, &ftl):
		// Kept, held: its person sees it, and a commit of theirs says why (a
		// file over files.maxBytes answers 413 file_too_large).
		userstate.HoldDraft(bk, s.db.Q(), cur.SpaceID, cur.PageID, cur.UserID, cur.Version)
		r.Held++
		if errors.Is(err, space.ErrNotFound) {
			// The page file is gone, so the app can no longer show this draft.
			// It is kept; this line (once, as a held draft is not swept again)
			// says where it is. "petalbook draft export" prints it.
			s.log.Warn("a draft is kept although its page file is gone: its text can be recovered with \"petalbook draft export\"",
				"space", cur.SpaceID, "page", cur.PageID)
		}
	case errors.As(err, &ue):
		// The remote cannot be reached (or is paused). The draft is kept as it
		// is, not held: it is the person's text, and nothing is wrong with it.
		s.log.Warn("a draft waits for its space's remote", "space", cur.SpaceID, "page", cur.PageID, "reason", ue.Msg)
		s.delayUnavailable(ctx, cur, now, r)
		return true
	default:
		s.log.Warn("could not apply a draft; will try again", "space", cur.SpaceID, "page", cur.PageID, "error", err)
		s.delay(ctx, cur, now, r)
	}
	return false
}

func (s *Service) delayUnavailable(ctx context.Context, d *userstate.Draft, now time.Time, r *SweepResult) {
	r.Failed++
	userstate.DelayDraft(ctx, s.db.Q(), d.SpaceID, d.PageID, d.UserID, d.Version, now.Add(s.unavailableDelay(d)))
}

func (s *Service) delay(ctx context.Context, d *userstate.Draft, now time.Time, r *SweepResult) {
	r.Failed++
	userstate.DelayDraft(ctx, s.db.Q(), d.SpaceID, d.PageID, d.UserID, d.Version, now.Add(retryAfter))
}

// authorOf is who a write by userID is credited to: the person, and the means
// the request came by (an API token) when ctx says so.
func (s *Service) authorOf(ctx context.Context, userID string) (space.Author, error) {
	by, err := s.spaces.AuthorByID(ctx, userID)
	if err != nil {
		return by, err
	}
	by.Via = space.ViaFrom(ctx)
	by.MaxFile = space.MaxFileFrom(ctx)
	if by.MaxFile <= 0 {
		// No request carries the limit (the sweeper): the person's own.
		s.fmu.Lock()
		f := s.fileLimit
		s.fmu.Unlock()
		if f != nil {
			by.MaxFile = f(ctx, userID)
		}
	}
	return by, nil
}

// draftTextBatch is how many drafts AssetRefs reads at a time.
const draftTextBatch = 200

// AssetRefs are the files under assets/ (paths from the root of the space)
// that the drafts of a space, everyone's, name in their text or header: files
// an editor uploaded before the page was saved. The removal of attachments
// that no page refers to keeps them (space.CleanupInput.Referenced).
func (s *Service) AssetRefs(ctx context.Context, spaceID string) ([]string, error) {
	var out []string
	seen := map[string]bool{}
	afterPage, afterUser := "", ""
	for {
		batch, err := userstate.SpaceDraftTexts(ctx, s.db.Q(), spaceID, afterPage, afterUser, draftTextBatch)
		if err != nil {
			return nil, err
		}
		for _, d := range batch {
			for _, rel := range index.AssetRefs(d.Meta+"\n"+d.Body, "", "") {
				if !seen[rel] {
					seen[rel] = true
					out = append(out, rel)
				}
			}
		}
		if len(batch) < draftTextBatch {
			return out, nil
		}
		last := batch[len(batch)-1]
		afterPage, afterUser = last.PageID, last.UserID
	}
}
