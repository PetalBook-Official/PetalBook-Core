// Package space is one tree of pages on disk, backed by a Git repository and
// mirrored by an index. It owns every write to the files: atomic replacement,
// optimistic concurrency, naming, and handing changes to the committer.
package space

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/sentence"
	"petalbook.app/core/internal/osfile"
	"petalbook.app/core/internal/yamlfile"
)

// Defaults for the committer: a commit after a few quiet seconds, or ten
// minutes after the first uncommitted write. The quiet period is short because
// the long wait now happens in drafts (see the drafts package): by the time a
// write reaches a file the person has stopped typing or asked for it.
const (
	DefaultCommitIdle = 5 * time.Second
	DefaultCommitMax  = 10 * time.Minute
	DefaultName       = "My notes"
	DefaultCommitter  = "PetalBook <petalbook@localhost>"
)

// Options configures Open.
type Options struct {
	Root string // the space directory; created if missing
	// Name is the display name. When empty it is read from .petalbook/space.yml,
	// else DefaultName. It is written to space.yml only when that file is created.
	Name string
	// Identity, when set, is written to space.yml with the name when that file
	// is created (keys "id" and "tenant"): a repository that carries it can be
	// recognized again whatever happens to the server's data.
	Identity *Identity
	// StateDir holds the index, the journal and the notices. Default:
	// DefaultStateDir(Root), in the Git directory.
	StateDir string
	// Store keeps the space instead of a Git repository at Root: a copy on a
	// device without Git. StateDir must then be given, outside Root, and what
	// takes a repository (Remote, EnableSync, Join, Apply) is refused with
	// gitstore.ErrNoRepository. It is closed with the space, or when the space
	// does not open, when it can be (io.Closer). nil is the repository.
	Store gitstore.Store
	// Index bounds the memory a rebuild of the index takes, for a phone; the zero
	// value is that of a computer.
	Index index.Limits
	// Committer is the Git committer of automatic commits, "Name <email>"; it
	// is their author too unless Author is given.
	Committer string
	// Author, "Name <email>", is who the commits are for (the space's owner).
	Author     string
	CommitIdle time.Duration
	CommitMax  time.Duration
	// ResyncInterval is the shortest time between two index re-syncs
	// triggered by a lookup that missed (default 2 s).
	ResyncInterval time.Duration
	Logger         *slog.Logger
	// Remote, when set, makes the space follow a remote repository (see
	// remote.go): changes are pushed before they are answered, the background
	// committer is not used for them, and what a crash left behind is dealt with.
	Remote *RemoteOptions
	// WriteGate, when set, is asked before every change to the files: an error
	// it returns refuses the change (the storage policy's deadline, see
	// internal/spaces). Drafts are not files of the space and never ask it.
	// Open asks it too: while it refuses, Open writes and commits nothing of
	// its own (space.yml, the repair of links); it only finishes what an
	// earlier run was making.
	WriteGate func() error
	// RemovalGate, when set, is asked in WriteGate's place by a change that only
	// takes attachments out or brings removed ones back.
	RemovalGate func() error
	// PrefsGate, when set, is asked in WriteGate's place by a change of the
	// preferences.
	PrefsGate func() error
	// NoServiceWrites: Open and Join write and commit nothing of the
	// service's own (space.yml, the repair of links), only what a person
	// changed. For a copy of a space whose own commits go nowhere
	// (docs/design/milestones/server-spaces-offline.md, 3.5).
	NoServiceWrites bool
	// ServerKeeps says that the folder is what a device without Git has of a
	// server's space: it can send pages and folders, no file under .petalbook, and
	// some files are listed that only the server has. A change that would need more
	// is refused with ErrServerKeeps, before anything is touched.
	ServerKeeps bool
	// Assets is what SetAssets gives the space, known from the start: Open
	// judges which attachments are missing, and finishes changes.
	Assets AssetBackend
	// OnRebuild, when set, is told the phases of a big sync of the index that
	// Open makes (index.PhaseWaiting while it waits for one of the server's
	// slots, then index.PhaseRebuilding), while Open runs.
	OnRebuild func(phase string)
	// SlotContext, when set, ends the wait of Open's index sync for one of the
	// server's rebuild slots: Open then fails with its error.
	SlotContext context.Context
	// ClearStaleGitLocks says no other process uses the repository (the
	// server holds the data directory's serve.lock): lock files git left there
	// longer ago than gitstore.StaleLockAge are a crash's, and Open removes
	// them before it looks at the clone.
	ClearStaleGitLocks bool
	// ClearStaleGitLocksIfNoGit is ClearStaleGitLocks for a space that is the
	// person's own folder (single-space mode): the host holds the space's
	// lock, so no other PetalBook uses the repository, but the person's own
	// git may, and may hold a lock for minutes (a commit whose message is
	// being written). The stale lock files are removed only when no git is
	// seen working there (gitstore.GitWorkingIn); otherwise they are left,
	// and that is logged.
	ClearStaleGitLocksIfNoGit bool
}

// Space is safe for concurrent use.
type Space struct {
	// editors is the background read of the last editors (editor.go).
	editors editorsRun
	// step, a test hook (nil otherwise), is told each step of a change that
	// a crash could come after; a test panics in it to stop the change
	// there, or returns an error to fail the step.
	step func(name string) error
	// tagLimit, a test's, is the most pages a tag change may rewrite (0: MaxTagPages).
	tagLimit int

	root     string // absolute, symlinks resolved
	stateDir string
	name     string // guarded by nameMu: SetName changes it
	nameMu   sync.RWMutex
	idx      *index.Index
	cm       *committer
	log      *slog.Logger

	// gate is Options.WriteGate.
	gate func() error
	// removalGate and prefsGate are Options.RemovalGate and PrefsGate, or gate.
	removalGate, prefsGate func() error
	// noServiceWrites is Options.NoServiceWrites.
	noServiceWrites bool
	// serverKeeps is Options.ServerKeeps.
	serverKeeps bool
	// serving counts the fetches being answered (serve.go).
	serving servings
	// held is what fetches are shown while Connect moves the branch, else nil.
	held atomic.Pointer[heldTip]
	// evicted is set for a space opened by OpenIndexOnly: it has an index and
	// no files, so only what the index answers is available.
	evicted bool

	mu     sync.Mutex // serializes every change to files and the index
	closed bool       // set by Close, under mu: later changes are refused before they write
	// moving is the move of the files that was cut short and is not put right
	// yet, else nil (move.go). Under mu.
	moving *notedMove
	// stuck: that is not for a lock of git, but for something that may last. It
	// is tried again by the next sync only, and changes go on. Under mu.
	stuck bool
	// overran: git did not end the last move in its time, so it is taken back
	// and not begun once more. Under mu.
	overran bool
	// unflushed: files of the last move could not be put on the disk
	// (gitstore.Store.FlushFiles, again). So it is taken to be of a move that
	// this process did not make: whether a flush failed before nobody knows.
	unflushed bool
	// late are the changes that were accepted and whose files are not in their
	// places yet (apply_late.go), in their order, and lateNext is when they are
	// tried again. Both under mu.
	late     []lateApply
	lateNext time.Time
	// rem is set while the space follows a remote repository. It is switched
	// under mu.
	rem atomic.Pointer[remote]
	// syn is set while the space syncs with a repository of its own (sync.go),
	// the other mode: never together with rem. It is switched under mu.
	syn atomic.Pointer[syncer]
	// committed is told the paths of every commit (OnCommitted).
	committed atomic.Pointer[func(paths []string)]
	// assets is the attachment repository (see attachments.go).
	assets atomic.Pointer[AssetBackend]
	// refSource says which files drafts name (SetAssetRefSource); unref is the
	// last listing of the files no page refers to (cleanup.go).
	refSource atomic.Pointer[func(context.Context) ([]string, error)]
	unref     unrefMemo
	// assetsOurs caches assetsDirIsOurs: a generation times 4, plus 0 not
	// known, 1 yes, 2 no. A change of the space, a pull, a walk and a switch of
	// the attachments forget it (the next generation), so that an answer looked
	// up before one of them is never kept after it.
	assetsOurs atomic.Int64
	// ctx ends when the space is closed; network commands run under it so that
	// a hung remote cannot keep Close waiting.
	ctx    context.Context
	cancel context.CancelFunc
	now    func() time.Time
	ops    fileOps

	// cfg is what was last read of the bindings in space.yml (see config.go).
	cfgMu sync.Mutex
	cfg   configCache
	// heal restores a settings file that cannot be used (see restore.go).
	heal *healer
	// rb remembers the service's rewrites of links, so that a save or a draft
	// based on the rev before one is not a conflict (rebase.go).
	rb *rebaseLog
	// mb are the texts a save can be merged from (mergesave.go).
	mb *mergeBases
	// tagCfg is what was last read of the views in tags.yml (see views.go).
	tagCfg tagCache
	// daily is what was picked for the daily text (see daily.go).
	dailyMu sync.Mutex
	daily   dailyMemo
	// typeCache are the type files parsed, by name (see listing.go).
	typeCache map[string]typeCacheEntry
	// typesDirty is set when a change touched a type or a binding: the type
	// problems of the pages are looked at again before the change returns
	// (see checks.go).
	typesDirty atomic.Bool

	// src is the file tree the index mirrors. syncEvery throttles the
	// re-sync a missed lookup triggers, so ids that do not exist (a stale
	// bookmark) cost one directory walk per interval, not one per request.
	src       index.Source
	syncEvery time.Duration
	syncMu    sync.Mutex
	lastSync  time.Time
	walks     atomic.Int64 // re-syncs run, for tests
}

// Errors the API maps to status codes.
var (
	ErrNotFound = errors.New("not found")
	ErrExists   = errors.New("already exists")
	// ErrNoFolder: the path is not a folder of the space.
	ErrNoFolder = errors.New("no such folder")
	// ErrNotEmpty: the folder holds pages and was not to be removed with them.
	ErrNotEmpty = errors.New("the folder holds pages")
	// ErrClosed: the space has been closed (the server is shutting down) and
	// takes no more changes; nothing was written.
	ErrClosed = errors.New("the space is closed")
	// ErrNewerFormat: the page, or the text that was sent, is of a format above
	// page.Format. Nothing was written.
	ErrNewerFormat = errors.New("the page was made by a newer version of PetalBook and cannot be changed by this one")
)

// InvalidError is a request the space refuses because of its content.
type InvalidError struct {
	Msg string
	// Code is a stable error code (docs/api.md) when the refusal has one, else "".
	Code string
}

func (e *InvalidError) Error() string { return e.Msg }

func invalidf(format string, a ...any) error {
	return &InvalidError{Msg: sentence.End(fmt.Sprintf(format, a...))}
}

// CodeBadLanguage is the error code of a language tag that is not one.
const CodeBadLanguage = "bad_language"

// BadLanguage is the refusal of a language tag that is not well formed or
// whose language is not in the IANA registry.
func BadLanguage(tag string) error {
	return &InvalidError{Msg: fmt.Sprintf("%q is not a language tag like zh-CN, en-US or pt-BR.", tag), Code: CodeBadLanguage}
}

// ConflictError means the page changed since the client read it.
type ConflictError struct{ Current *Page }

func (e *ConflictError) Error() string { return "the page was changed by someone else" }

// indexFile is the name of a space's index in its state directory.
const indexFile = "index.db"

// Open prepares the directory (git init, .petalbook/, space.yml), opens the
// index, brings it up to date with the files and starts the committer. On a
// large space with no usable index this takes as long as a full rebuild.
func Open(opt Options) (_ *Space, rerr error) {
	defer func() {
		if c, ok := opt.Store.(io.Closer); ok && rerr != nil {
			c.Close()
		}
	}()
	log := opt.Logger
	if log == nil {
		log = slog.New(slog.NewTextHandler(discard{}, nil))
	}
	if opt.Root == "" {
		return nil, errors.New("space directory not given")
	}
	root, err := filepath.Abs(opt.Root)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(root, 0o755); err != nil {
		return nil, err
	}
	if root, err = filepath.EvalSymlinks(root); err != nil {
		return nil, err
	}
	if opt.Store != nil && (opt.Remote != nil || opt.StateDir == "") {
		return nil, errors.New("a space kept without a repository follows no remote, and is told where its state is")
	}
	author, email, err := ParseCommitter(opt.Committer)
	if err != nil {
		return nil, err
	}
	g := &gitRepo{dir: root, given: opt.Store, alone: opt.ClearStaleGitLocks, name: author, email: email}
	if opt.Author != "" {
		an, ae, err := ParseCommitter(opt.Author)
		if err != nil {
			return nil, err
		}
		g.setAuthor(an, ae)
	}
	keep, _ := opt.Store.(gitstore.Keeper)
	if keep != nil {
		// Opened below, once the journal is read.
	} else if opt.Store != nil {
		if err := g.init(); err != nil {
			return nil, err
		}
	} else if _, err := os.Lstat(filepath.Join(root, ".git")); errors.Is(err, fs.ErrNotExist) {
		if opt.Remote != nil {
			// Making an empty repository here would hide pages that were never
			// pushed. In the server a space that follows a remote never gets
			// here without its .git: it is fetched again first (spaces,
			// refetch.go). This is the rule for a single-user space, and for a
			// caller that opens a directory itself.
			return nil, fmt.Errorf("the repository of this space is missing (%s has no .git): restore it, or disconnect the remote", root)
		}
		if err := g.init(); err != nil {
			return nil, err
		}
		log.Info("initialized a Git repository", "dir", root)
	} else if err != nil {
		return nil, err
	}
	// .git is a folder, or a file or a link that names one (a checkout made
	// with `git worktree add`, a submodule, --separate-git-dir): git says
	// where it is.
	dirs, err := resolveGitDirs(g.r(), root)
	if err != nil {
		return nil, err
	}
	g.dirs = dirs
	// Before anything takes a lock: what a crash left would refuse the
	// recovery below, and every change after it.
	if opt.ClearStaleGitLocks {
		clearStaleLocks(dirs, log)
	} else if opt.ClearStaleGitLocksIfNoGit {
		clearStaleLocksIfNoGit(root, dirs, log)
	}

	// A move of the files that a sync began and that was cut short is put right
	// before anything looks at the files: settings that git had taken away would
	// be made anew below, and committed. While that cannot be done nothing is
	// written here.
	var moving *notedMove
	var stuck bool
	var away []string
	if moving = readNotedMove(dirs.git, log); moving != nil {
		var err error
		if _, away, err = g.finishNoted(context.Background(), dirs.git, *moving, finishing{limit: repairLimit, again: true, pending: journaledPaths(cmp.Or(opt.StateDir, stateDirIn(dirs.git)))}, log); err != nil {
			stuck = !errors.Is(err, errGitAtWork)
			log.Error("a move of the space's files was cut short, and could not be put right yet", "error", err)
		} else {
			moving = nil
		}
	}

	heal := &healer{root: root, repo: g.r, log: log, gitDir: dirs.git}
	// A local space writes space.yml at the start when there is none: a link
	// or a file where .petalbook belongs is put right before (see
	// settingspath.go): what is in its place is moved aside and that is
	// committed, and the folder is made again with what it had. What is put
	// back is committed with the first commit. A space that follows a remote
	// writes nothing there by itself; the first change that does puts it
	// right, and pushes that first.
	mayWrite := moving == nil && !opt.NoServiceWrites && (opt.WriteGate == nil || opt.WriteGate() == nil)
	var refilled []string
	if opt.Remote == nil && keep == nil && mayWrite && firstBlockedOwn(root) != "" {
		b := firstBlockedOwn(root)
		w := wayWriter{
			record: func(rel string, deleted bool, _ []byte) (func(), error) {
				if !deleted {
					refilled = append(refilled, rel)
				}
				return func() {}, nil
			},
			commitNow: func(paths []string) error {
				id, _ := g.identities(Author{})
				_, err := g.commitPaths(id, "", paths, nil, nil, nil)
				var skipped *gitstore.SkippedError
				if errors.As(err, &skipped) {
					err = nil
				}
				for _, p := range paths {
					for j, r := range refilled {
						if r == p {
							refilled = append(refilled[:j], refilled[j+1:]...)
							break
						}
					}
				}
				return err
			},
		}
		if _, err := heal.clearWay(b+"/x", "", w); err != nil {
			return nil, fmt.Errorf("%s is not a folder and could not be put right: %w", b, err)
		}
	}
	ours := refilled // files under .petalbook the server made, for the first commit
	var name string
	makeConfig := func() error {
		d, err := mkdirIn(root, ".petalbook")
		if err != nil {
			return err
		}
		d.Close()
		var made bool
		if name, made, err = ensureSpaceConfig(root, opt.Name, opt.Identity); made {
			ours = append(ours, ".petalbook/space.yml")
		}
		return err
	}
	if opt.Remote != nil || !mayWrite {
		// A space that follows a remote never makes tracked files of its own
		// here: they would be commits nobody pushes. Its name is read, not
		// written. The same for one that must not be written to now.
		name = readSpaceName(root, opt.Name)
	} else if keep == nil { // else once its files are put right, below
		if err := makeConfig(); err != nil {
			return nil, err
		}
	}

	stateDir := opt.StateDir
	if stateDir == "" {
		stateDir = stateDirIn(dirs.git)
	}
	if stateDir, err = filepath.Abs(stateDir); err != nil {
		return nil, err
	}
	// Resolve links (macOS temp directories are one) so "inside the space" is
	// decided on real paths.
	if err := os.MkdirAll(stateDir, 0o755); err != nil {
		return nil, err
	}
	if stateDir, err = filepath.EvalSymlinks(stateDir); err != nil {
		return nil, err
	}
	// An upload that an earlier run did not finish is not wanted.
	if err := os.RemoveAll(filepath.Join(stateDir, uploadsDir)); err != nil {
		return nil, err
	}
	inTree := func(dir string) (string, bool) {
		rel, err := filepath.Rel(root, dir)
		return filepath.ToSlash(rel), err == nil && filepath.IsLocal(rel) && !within(dirs.git, dir)
	}
	if rel, ok := inTree(stateDir); ok && opt.Store != nil {
		return nil, fmt.Errorf("the state of a space kept without a repository cannot be inside it (%s)", rel)
	} else if ok {
		// A state directory given inside the work tree must not be committed.
		if err := g.exclude(rel + "/"); err != nil {
			return nil, err
		}
	}
	// A file of the space is written next to where it goes, under a hidden
	// name of the server's (newTempIn, writeIn), which git is told to leave
	// out. Nothing goes through a folder of temporary files that a pull can
	// replace, or that can be on another file system than the file.
	if opt.Store == nil {
		if err := g.excludeLine(tempPattern); err != nil {
			return nil, err
		}
	}
	// What an earlier run changed but did not get to commit, and any move it
	// left half done, before the index looks at the files.
	jrn, recs, err := openJournal(filepath.Join(stateDir, "pending.journal"), log)
	if err != nil {
		return nil, err
	}
	if rel, ok := inTree(stateDir); ok {
		// A state directory inside the space is never written through
		// something that is not a folder there.
		jrn.guard = func() error {
			if b, err := wayBlocked(root, rel+"/x"); err != nil || b != "" {
				return errors.Join(err, fmt.Errorf("%s is not a folder", b))
			}
			return nil
		}
	}
	heal.setStateDir(stateDir)
	var recovered map[string]Author
	var recoveredRevs map[string]gitstore.Blob
	var unfinished, giveUp []uint64
	var late []lateApply
	rolledBack := "" // what stops the clone from being put back, if anything
	if opt.Remote != nil {
		// A space that follows a remote answers a change only after its
		// push: one an earlier run did not get to push is taken back, unless
		// its commit is on the remote after all (owner decision 2).
		var kept []string
		if moving == nil {
			rolledBack, kept = g.rollback(context.Background(), g.own(), jrn, opt.Remote.Branch, recs, log)
		} else if len(recs) > 0 {
			rolledBack = "the change an earlier run did not push is taken back once a move of the files that was cut short has been put right"
		}
		// What a person changed outside PetalBook while the server was down,
		// in a file of the change (pushed or taken back), is committed like the files
		// an earlier run wrote and did not commit (initRemote).
		for _, p := range kept {
			if recovered == nil {
				recovered = map[string]Author{}
			}
			recovered[p] = Author{}
		}
	} else if keep != nil {
		if err := recoverKept(context.Background(), keep, heal, root, recs, jrn, log); err != nil {
			jrn.close()
			return nil, fmt.Errorf("what an earlier run left of the space cannot be finished: %w", err)
		}
		recs = nil
		if mayWrite {
			if err := makeConfig(); err != nil {
				return nil, err
			}
		}
	} else {
		var committed map[uint64]lateApply
		if repo, err := g.git(); err == nil {
			late, committed, recs = lateApplies(context.Background(), repo, root, recs, log)
		}
		recovered, recoveredRevs, unfinished = recoverJournal(heal, root, recs)
		// One that is in the history already is not given up: it is finished
		// below, like those whose files were changed.
		for _, tx := range unfinished {
			if l, ok := committed[tx]; ok {
				late = append(late, l)
			} else {
				giveUp = append(giveUp, tx)
			}
		}
		slices.SortFunc(late, func(a, b lateApply) int { return cmp.Compare(a.tx, b.tx) })
		for _, l := range late {
			jrn.hold(l.tx, l.frames)
		}
	}
	if len(giveUp) > 0 {
		ks := make([]jrec, len(giveUp))
		for i, tx := range giveUp {
			ks[i] = jrec{Op: "k", Tx: tx}
		}
		if err := jrn.append(ks); err != nil {
			return nil, err
		}
	}
	if len(recovered) > 0 {
		log.Info("recovered uncommitted changes from the journal", "paths", len(recovered))
	}

	idx, err := index.OpenWith(filepath.Join(stateDir, indexFile), root, opt.Index)
	if err != nil {
		return nil, err
	}
	idx.SetLog(log)
	s := &Space{root: root, stateDir: stateDir, name: name, idx: idx, log: log, now: time.Now, ops: osOps(), src: dirSource{root: root}, syncEvery: opt.ResyncInterval, heal: heal, rb: openRebaseLog(rebaseLogPath(stateDir)), mb: openMergeBases(stateDir), gate: opt.WriteGate, noServiceWrites: opt.NoServiceWrites, serverKeeps: opt.ServerKeeps, moving: moving, stuck: stuck, unflushed: true}
	if s.removalGate = opt.RemovalGate; s.removalGate == nil {
		s.removalGate = s.gate
	}
	if s.prefsGate = opt.PrefsGate; s.prefsGate == nil {
		s.prefsGate = s.gate
	}
	s.SetAssets(opt.Assets)
	s.ctx, s.cancel = context.WithCancel(context.Background())
	// A panic from here on leaves nothing open: the caller may recover it and
	// open the space again, which must not find this index and committer running.
	defer func() {
		if r := recover(); r != nil {
			s.cancel()
			if s.cm != nil {
				s.cm.Close()
			}
			idx.Close()
			panic(r)
		}
	}()
	if s.syncEvery <= 0 {
		s.syncEvery = 2 * time.Second
	}
	// The first sync walks every folder of pages, and the attachments, anyway:
	// it notes what a crash left of a write there (isTempName) on the way.
	temps := append(tempsIn(root, ".petalbook"), tempsIn(root, typesDir)...)
	s.watchChecks()
	idx.SetSyncNotify(opt.OnRebuild)
	slotCtx := opt.SlotContext
	if slotCtx == nil {
		slotCtx = context.Background()
	}
	st, err := idx.SyncOpening(slotCtx, dirSource{root: root, temps: &temps})
	idx.SetSyncNotify(nil)
	if err != nil {
		idx.Close()
		return nil, err
	}
	removeLeftTemps(root, g, temps, log)
	s.syncTypes()
	log.Info("index ready", "pages", st.Pages, "added", st.Added, "updated", st.Updated, "removed", st.Removed,
		"problems", st.Problems, "ms", st.Elapsed.Milliseconds())
	if st.Problems > 0 {
		if ps, err := idx.Problems(); err == nil {
			for i, p := range ps {
				if i == 10 {
					log.Warn("more files are not usable as pages", "more", len(ps)-10)
					break
				}
				log.Warn("file is not a usable page", "path", p.Path, "code", p.Code, "problem", p.Message)
			}
		}
	}

	idle, max := opt.CommitIdle, opt.CommitMax
	if idle <= 0 {
		idle = DefaultCommitIdle
	}
	if max <= 0 {
		max = DefaultCommitMax
	}
	s.lastSync = time.Now()
	if opt.Remote != nil {
		// What the journal says was written but not committed is handled by
		// initRemote, not by the background committer.
		for _, p := range refilled {
			if recovered == nil {
				recovered = map[string]Author{}
			}
			if _, ok := recovered[p]; !ok {
				recovered[p] = Author{}
			}
		}
		s.cm = newCommitter(g, idle, max, log, jrn, nil, nil, nil)
		s.cm.setOnCommit(func(paths []string) {
			heal.committed(paths)
			if f := s.committed.Load(); f != nil && len(paths) > 0 {
				(*f)(paths)
			}
		})
		s.cm.setOnEdited(s.noteEditor)
		kept := s.cm.openCount(stateDir)
		if err := s.initRemote(opt.Remote, recovered, rolledBack); err != nil {
			s.cm.Close()
			idx.Close()
			return nil, err
		}
		// The pushed changes since the last packing, from before the close.
		if r := s.rem.Load(); r != nil {
			s.mu.Lock()
			r.sincePack = int(kept)
			s.packIfDueLocked(r)
			s.mu.Unlock()
		}
		s.fillEditors()
		return s, nil
	}
	s.cm = newCommitter(g, idle, max, log, jrn, recovered, recoveredRevs, recoverMessages(recs, unfinished...))
	s.cm.setAway(away)
	s.cm.setOnCommit(func(paths []string) {
		heal.committed(paths)
		if f := s.committed.Load(); f != nil && len(paths) > 0 {
			(*f)(paths)
		}
	})
	s.cm.setOnEdited(s.noteEditor)
	// The commits since the last packing, from before the close: at the
	// threshold, the packing starts now, in the background.
	s.cm.sinceMaintain.Store(s.cm.openCount(stateDir))
	s.cm.maintain()
	func() {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.late = late
		s.finishLate()
	}()
	// Pages renamed or moved outside PetalBook since it last ran: the links
	// that carry their ids follow them.
	if opt.NoServiceWrites || moving != nil {
		// Not here: the space this is a copy of repairs its own, or the files
		// are not where they belong yet (finishNoted repairs them then).
	} else if n, err := s.RepairLinks(); err != nil {
		log.Warn("could not repair links after changes made outside", "error", err)
	} else if n > 0 {
		log.Info("repaired the paths of links to pages that were moved outside", "files", n)
	}
	if len(ours) > 0 {
		// The files we just made, and nothing else, are committed: one
		// transaction with what they hold.
		files := make([]txFile, 0, len(ours))
		for _, p := range ours {
			data, err := osfile.ReadFile(filepath.Join(root, filepath.FromSlash(p)))
			if err != nil {
				continue
			}
			files = append(files, txFile{path: p, rev: page.Rev(data), data: data})
		}
		end := s.cm.begin()
		id, err := s.cm.Prepare(Author{}, files)
		if err == nil {
			s.cm.Applied(id)
		}
		end()
		if err != nil {
			return nil, err
		}
	}
	// The last editors of the pages come from the history, for what was
	// committed while this server was not running: in the background, so the
	// space is open at once and the pages name no editor until it is done.
	s.fillEditors()
	return s, nil
}

type discard struct{}

func (discard) Write(p []byte) (int, error) { return len(p), nil }

// Name is the display name of the space.
func (s *Space) Name() string {
	s.nameMu.RLock()
	defer s.nameMu.RUnlock()
	return s.name
}

// Root is the absolute directory of the space.
func (s *Space) Root() string { return s.root }

// StateDir is where the index and the commit journal are kept.
func (s *Space) StateDir() string { return s.stateDir }

// SetAuthor changes the default author: whom later commits are for when the
// change names nobody (the zero Author). The committer stays the service.
func (s *Space) SetAuthor(name, email string) { s.cm.git.setAuthor(name, email) }

// Close commits what is still uncommitted, stops the committer and closes the
// index. It returns the commit error, if any.
func (s *Space) Close() error {
	s.cancel() // a change waiting on the network ends, so the lock below is not held for long
	// Under the lock: a change in progress finishes first, and none starts after.
	s.mu.Lock()
	s.closed = true
	remoteCount := int64(-1) // a space that follows a remote keeps its own count
	if r := s.rem.Load(); r != nil {
		remoteCount = int64(r.sincePack)
	}
	// The changes waiting for their push are settled (their push is
	// canceled above) and the pusher ends before the space does.
	for r := s.rem.Load(); r != nil; r = s.rem.Load() {
		if s.drainLocked(r) {
			s.stopPusherLocked(r)
			s.resumeLocked(r)
			break
		}
	}
	s.mu.Unlock()
	s.serving.close() // git of a fetch being answered ends (s.cancel stopped it)
	s.editors.wait()  // the read of the last editors ends (s.cancel stopped its git) before the index closes
	var err error
	if s.cm != nil {
		if remoteCount >= 0 {
			s.cm.closeCount.Store(&remoteCount)
		}
		err = s.cm.Close()
	}
	if cerr := s.idx.Close(); err == nil {
		err = cerr
	}
	if s.cm != nil {
		if c, ok := s.cm.git.given.(io.Closer); ok {
			if cerr := c.Close(); err == nil {
				err = cerr
			}
		}
	}
	return err
}

// needRepository is gitstore.ErrNoRepository for a space that is kept without
// one (Options.Store).
func (s *Space) needRepository() error {
	if s.cm == nil {
		return nil // evicted: what follows says so
	}
	_, err := s.cm.git.git()
	return err
}

// Flush commits pending changes now.
func (s *Space) Flush() error {
	if s.cm == nil {
		return nil
	}
	return s.cm.Flush()
}

// spaceBytes is what an open space holds in memory beside its index: the
// committer, the watchers, the caches of settings and types (measured: a
// 200-page space costs about 2 MB in all).
const spaceBytes = 1 << 20

// MemoryCost estimates the memory the open space holds now, in bytes (see
// index.MemoryCost): cheap, it runs no query. The spaces manager keeps the
// sum over the open spaces under its budget.
func (s *Space) MemoryCost() int64 { return spaceBytes + s.idx.MemoryCost() }

// Evicted reports a space opened by OpenIndexOnly.
func (s *Space) Evicted() bool { return s.evicted }

// ErrIndexUnusable: the index of an evicted space is missing, of another
// schema version or otherwise cannot answer as it is (OpenIndexOnly). The space
// is to be restored, which builds it again from the files.
var ErrIndexUnusable = errors.New("the index of the evicted space cannot be read as it is")

// OpenIndexOnly opens what an evicted space still has: its index. There are no
// files (opt.Root does not exist), so lists, the tree, tags, search, links and
// checks are answered from the index and nothing else is: reading a page,
// writing, history and every other file operation need the space restored (the
// spaces manager does that before it opens the space for them). Nothing is
// created on disk but what the index database needs.
func OpenIndexOnly(opt Options) (*Space, error) {
	log := opt.Logger
	if log == nil {
		log = slog.New(slog.NewTextHandler(discard{}, nil))
	}
	if opt.Root == "" || opt.StateDir == "" {
		return nil, errors.New("space directory and state directory not given")
	}
	root, err := filepath.Abs(opt.Root)
	if err != nil {
		return nil, err
	}
	// The index names the space's directory as Open resolved it; this one does
	// not exist, so its parent is resolved.
	parent, err := filepath.EvalSymlinks(filepath.Dir(root))
	if err != nil {
		return nil, err
	}
	root = filepath.Join(parent, filepath.Base(root))
	if _, err := os.Lstat(root); err == nil {
		return nil, errors.New("the space has files: it is not evicted")
	}
	stateDir, err := filepath.Abs(opt.StateDir)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(stateDir, 0o755); err != nil {
		return nil, err
	}
	if stateDir, err = filepath.EvalSymlinks(stateDir); err != nil {
		return nil, err
	}
	// The index must be one that answers as it is: Open would build one of
	// another version (or a missing one) again, empty, with no files to fill
	// it. Such an index is left as it is, for the restore.
	idx, err := index.OpenExisting(filepath.Join(stateDir, "index.db"), root)
	if err != nil {
		if errors.Is(err, index.ErrUnusable) {
			return nil, fmt.Errorf("%w: %v", ErrIndexUnusable, err)
		}
		return nil, err
	}
	s := &Space{root: root, stateDir: stateDir, name: opt.Name, idx: idx, log: log, now: time.Now, evicted: true}
	s.SetAssets(opt.Assets)
	s.ctx, s.cancel = context.WithCancel(context.Background())
	return s, nil
}

// Problems lists files that are not usable pages (no header, no id, duplicate id).
func (s *Space) Problems() ([]index.Problem, error) { return s.idx.Problems() }

// ensureLines appends the lines the file lacks and reports whether it changed.
func ensureLines(file string, lines ...string) (bool, error) {
	data, err := osfile.ReadFile(file)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return false, err
	}
	have := map[string]bool{}
	for _, l := range strings.Split(string(data), "\n") {
		have[strings.TrimSpace(l)] = true
	}
	out := string(data)
	changed := false
	for _, l := range lines {
		if !have[l] {
			if out != "" && !strings.HasSuffix(out, "\n") {
				out += "\n"
			}
			out += l + "\n"
			changed = true
		}
	}
	if !changed {
		return false, nil
	}
	return true, os.WriteFile(file, []byte(out), 0o644)
}

// readSpaceName is ensureSpaceConfig that never writes.
func readSpaceName(root, name string) string {
	if name != "" {
		return name
	}
	data, _, _, err := readIn(root, spaceFile, maxSpaceFile)
	if err != nil || data == nil {
		return DefaultName
	}
	var cfg struct {
		Name string `yaml:"name"`
	}
	_ = yamlfile.ParseInto(data, &cfg)
	if cfg.Name == "" {
		return DefaultName
	}
	return cfg.Name
}

// Identity is who a space is, as its space.yml records it.
type Identity struct{ SpaceID, TenantID string }

// ensureSpaceConfig creates space.yml with the name if it is missing, and
// returns the name in effect.
func ensureSpaceConfig(root, name string, id *Identity) (string, bool, error) {
	data, _, _, err := readIn(root, spaceFile, maxSpaceFile)
	if errors.Is(err, fs.ErrNotExist) {
		if name == "" {
			name = DefaultName
		}
		doc := map[string]string{"name": name}
		if id != nil {
			if id.SpaceID != "" {
				doc["id"] = id.SpaceID
			}
			if id.TenantID != "" {
				doc["tenant"] = id.TenantID
			}
		}
		out, err := yamlfile.EncodeValue(doc)
		if err != nil {
			return "", false, err
		}
		return name, true, writeIn(root, spaceFile, out)
	}
	if err != nil {
		return "", false, err
	}
	if name != "" {
		return name, false, nil
	}
	var cfg struct {
		Name string `yaml:"name"`
	}
	// A space.yml we cannot read is the user's to fix; do not refuse to start.
	_ = yamlfile.ParseInto(data, &cfg)
	if cfg.Name == "" {
		cfg.Name = DefaultName
	}
	return cfg.Name, false, nil
}

// --- paths ------------------------------------------------------------------

// checkRel validates a slash-separated path inside the space: no empty,
// "." or ".." segments, no leading or trailing slash, nothing hidden, nothing
// a file system on the three big platforms would refuse. "" is the root.
func checkRel(rel string) error {
	if rel == "" {
		return nil
	}
	if !utf8.ValidString(rel) || len(rel) > 1024 {
		return invalidf("Invalid path.")
	}
	if strings.HasPrefix(rel, "/") || strings.HasSuffix(rel, "/") {
		return invalidf("Path %q must not start or end with a slash.", rel)
	}
	for i, seg := range strings.Split(rel, "/") {
		switch {
		case seg == "" || seg == "." || seg == "..":
			return invalidf("Path %q has an empty, . or .. segment.", rel)
		case strings.HasPrefix(seg, "."):
			return invalidf("Path %q: names starting with a dot are reserved.", rel)
		case len(seg) > 255:
			return invalidf("Path %q: a name is too long.", rel)
		case strings.TrimRight(seg, ". ") != seg:
			return invalidf("Path %q: a name ends with a dot or space.", rel)
		case strings.IndexFunc(seg, func(r rune) bool { return r < 0x20 || r == 0x7f || strings.ContainsRune(`<>:"\|?*`, r) }) >= 0:
			return invalidf("Path %q: a name has a character that file systems do not allow.", rel)
		case i == 0 && strings.EqualFold(seg, "assets"):
			// In any spelling: on a file system that ignores case, Assets is assets.
			return invalidf("The folder name %q is reserved for attachments.", seg)
		}
	}
	return nil
}

// ValidFolder reports whether rel is an acceptable folder path ("" is the root).
func ValidFolder(rel string) error { return checkRel(rel) }

// ValidInbox reports whether rel can be the folder quick notes go to: a valid
// folder path that is not the root.
func ValidInbox(rel string) error {
	if rel == "" {
		return errors.New("the inbox must be a folder, not the root of the space")
	}
	if rel != strings.TrimSpace(rel) {
		return errors.New("the inbox must not start or end with a space")
	}
	return checkRel(rel)
}

// abs maps a checked relative path to a file system path, refusing any path
// that goes through a symbolic link (which could lead out of the space).
func (s *Space) abs(rel string) (string, error) {
	if err := checkRel(rel); err != nil {
		return "", err
	}
	p := s.root
	for _, seg := range strings.Split(rel, "/") {
		if rel == "" {
			break
		}
		p = filepath.Join(p, seg)
		fi, err := os.Lstat(p)
		if errors.Is(err, fs.ErrNotExist) {
			// Nothing below here exists yet, so nothing can be a link.
			return filepath.Join(s.root, filepath.FromSlash(rel)), nil
		}
		if err != nil {
			return "", err
		}
		if fi.Mode()&os.ModeSymlink != 0 {
			return "", invalidf("Path %q goes through a symbolic link.", rel)
		}
	}
	return p, nil
}

// --- file tree as the index's source ----------------------------------------

type dirSource struct {
	root string
	// temps, when set, collects the names of files a crash left of a write
	// (isTempName), in the folders of pages and in the attachments, which
	// are then walked too, for that only.
	temps *[]string
}

// ignoredDir reports folders that never hold pages: Git's and our own
// directories, the attachments folder at the root, and any dot-directory.
func ignoredDir(rel, name string) bool {
	return strings.HasPrefix(name, ".") || (rel == name && name == "assets")
}

func (d dirSource) Walk(file func(index.FileInfo) error, dir func(string) error) error {
	return filepath.WalkDir(d.root, func(p string, e fs.DirEntry, err error) error {
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				return nil // vanished while walking
			}
			return err
		}
		rel, _ := filepath.Rel(d.root, p)
		if rel == "." {
			return nil
		}
		rel = filepath.ToSlash(rel)
		name := e.Name()
		if e.Type()&fs.ModeSymlink != 0 {
			return nil // never follow links out of the space
		}
		inAssets := d.temps != nil && strings.HasPrefix(rel, "assets/")
		if e.IsDir() {
			switch {
			case d.temps != nil && rel == "assets":
				return nil // looked into for what a crash left only
			case inAssets && strings.HasPrefix(name, "."):
				return filepath.SkipDir
			case inAssets:
				return nil
			case ignoredDir(rel, name):
				return filepath.SkipDir
			}
			return dir(rel)
		}
		if d.temps != nil && isTempName(name) && e.Type().IsRegular() {
			*d.temps = append(*d.temps, rel)
			return nil
		}
		if inAssets || strings.HasPrefix(name, ".") || !strings.EqualFold(path.Ext(name), ".md") || !e.Type().IsRegular() {
			return nil
		}
		info, err := e.Info()
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				return nil
			}
			return err
		}
		return file(index.FileInfo{Rel: rel, Size: info.Size(), MtimeNs: info.ModTime().UnixNano()})
	})
}

func (d dirSource) Stat(rel string) (index.FileInfo, error) {
	fi, err := os.Lstat(filepath.Join(d.root, filepath.FromSlash(rel)))
	if isNotDir(err) {
		return index.FileInfo{}, fs.ErrNotExist // its folder is a file now
	}
	if err != nil {
		return index.FileInfo{}, err
	}
	if !fi.Mode().IsRegular() {
		return index.FileInfo{}, fs.ErrNotExist
	}
	return index.FileInfo{Rel: rel, Size: fi.Size(), MtimeNs: fi.ModTime().UnixNano()}, nil
}

func (d dirSource) DirExists(rel string) bool {
	fi, err := os.Lstat(filepath.Join(d.root, filepath.FromSlash(rel)))
	return err == nil && fi.IsDir()
}

func (d dirSource) Read(rel string) ([]byte, error) {
	return osfile.ReadFile(filepath.Join(d.root, filepath.FromSlash(rel)))
}

// PageCount is the number of pages in the space's index: one COUNT of its pages
// table, milliseconds whatever the size (the quotas count pages with it).
func (s *Space) PageCount() (int, error) { return s.idx.Count() }
