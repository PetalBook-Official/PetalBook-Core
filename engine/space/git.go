package space

import (
	"context"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"unicode/utf8"

	"petalbook.app/core/engine/gitstore"
)

// ParseCommitter splits "Name <email>". An empty string means DefaultCommitter.
func ParseCommitter(s string) (name, email string, err error) {
	if strings.TrimSpace(s) == "" {
		s = DefaultCommitter
	}
	i, j := strings.LastIndex(s, "<"), strings.LastIndex(s, ">")
	if i < 0 || j < i || strings.TrimSpace(s[j+1:]) != "" {
		return "", "", fmt.Errorf("committer %q must look like: Name <email>", s)
	}
	name, email = strings.TrimSpace(s[:i]), strings.TrimSpace(s[i+1:j])
	if name == "" || email == "" || strings.ContainsAny(name+email, "\n\x00") {
		return "", "", fmt.Errorf("committer %q must look like: Name <email>", s)
	}
	return name, email, nil
}

// Author is who made a change, as Git records them. The core knows nothing of
// accounts: whoever calls a change (the API, the drafts sweeper) passes the
// identity of the person acting. The zero value is the space's default author
// (the owner set at open), which is what a single-user server passes.
//
// Via says by what means the change was made when it was not the person typing
// in the app (for example "API token"): the commit ends with a
// "Changed-via: <Via>" trailer, and a change made by one means is never
// committed together with a change made by another.
type Author struct {
	Name, Email, Via string
	// MaxFile is the largest file this change may write (files.maxBytes of the
	// author's tenant); 0 sets no limit. A page or an attachment over it is
	// refused with a *FileTooLargeError before anything is written. What
	// already exists is never checked: a lower limit makes no file unreadable.
	MaxFile int64
}

// ViaToken is the Via of a change made on the API with an API token.
const ViaToken = "API token"

// ViaMCP is the Via of a change made through MCP.
const ViaMCP = "MCP"

// ViaOffline is the Via of a change made on a device that was offline, and
// applied to the space later (Space.Apply).
const ViaOffline = "offline"

// ViaLink is the Via of a change by somebody who has the link of a page and no
// account.
const ViaLink = "link"

type viaKey struct{}

// ContextWithVia carries a Via down to the code that learns the author of a
// change only by the id of the person (the drafts service).
func ContextWithVia(ctx context.Context, via string) context.Context {
	return context.WithValue(ctx, viaKey{}, via)
}

// ViaFrom is the Via ContextWithVia put in ctx, or "".
func ViaFrom(ctx context.Context) string {
	v, _ := ctx.Value(viaKey{}).(string)
	return v
}

type maxFileKey struct{}

// ContextWithMaxFile carries the largest file a change may write down to the
// code that learns the author of a change only by the id of the person (the
// drafts service).
func ContextWithMaxFile(ctx context.Context, n int64) context.Context {
	return context.WithValue(ctx, maxFileKey{}, n)
}

// MaxFileFrom is the limit ContextWithMaxFile put in ctx, or 0.
func MaxFileFrom(ctx context.Context) int64 {
	n, _ := ctx.Value(maxFileKey{}).(int64)
	return n
}

// FileTooLargeError is a file over the size limit (files.maxBytes): the API
// answers it 413 file_too_large. Size is 0 when the size is not known.
type FileTooLargeError struct {
	Limit, Size int64
	Name        string
}

func (e *FileTooLargeError) Error() string {
	return fmt.Sprintf("%s is larger than the %d bytes a file may be", e.Name, e.Limit)
}

// checkFileSize refuses a file of size bytes the author may not write.
// existing is the size of the file it replaces (0 for a new one): a rewrite
// that does not make it larger is allowed, so a page that is over a limit
// lowered after it was written can still be changed, and cut down.
func (a Author) checkFileSize(name string, size int64, existing int64) error {
	if a.MaxFile <= 0 || size <= a.MaxFile || size <= existing {
		return nil
	}
	return &FileTooLargeError{Limit: a.MaxFile, Size: size, Name: path.Base(name)}
}

// cleanVia makes a Via fit a trailer: one line, no surrounding space.
func cleanVia(via string) string {
	return strings.TrimSpace(strings.NewReplacer("\n", " ", "\r", " ", "\x00", "").Replace(via))
}

// authorGroup is the paths one identity gets credit for in one commit, made by
// one means (via).
type authorGroup struct {
	id    gitstore.Identity
	via   string
	paths []string // sorted
}

type groupKey struct {
	id  gitstore.Identity
	via string
}

// groupByAuthor splits pending paths into one group per resulting author, in
// a fixed order (by name, then email), so the commits of one idle window come
// out the same way every time. Authors are resolved first: the zero Author
// and the owner spelled out are one person and one commit. With a single
// author, the common case, this is one group and no extra work.
func (g *gitRepo) groupByAuthor(pending map[string]Author) []authorGroup {
	byID := map[groupKey]*authorGroup{}
	resolved := map[Author]groupKey{}
	for p, by := range pending {
		k, ok := resolved[by]
		if !ok {
			id, _ := g.identities(by)
			k = groupKey{id, cleanVia(by.Via)}
			resolved[by] = k
		}
		grp := byID[k]
		if grp == nil {
			grp = &authorGroup{id: k.id, via: k.via}
			byID[k] = grp
		}
		grp.paths = append(grp.paths, p)
	}
	out := make([]authorGroup, 0, len(byID))
	for _, grp := range byID {
		sort.Strings(grp.paths)
		out = append(out, *grp)
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].id.Name != out[j].id.Name {
			return out[i].id.Name < out[j].id.Name
		}
		if out[i].id.Email != out[j].id.Email {
			return out[i].id.Email < out[j].id.Email
		}
		return out[i].via < out[j].via
	})
	return out
}

// gitRepo is the committer's view of the repository: the service identity,
// the author commits are made for, and the restricted runner of the gitstore
// package. It only ever adds, commits and (once) initializes: nothing here
// pushes, resets or rewrites history.
type gitRepo struct {
	dir         string
	dirs        gitDirs // where the Git directory is, once the space is opened
	alone       bool    // no other process uses the repository (Options.ClearStaleGitLocks)
	name, email string  // the committer: the service
	// author is who commits are made for when a change names nobody (the
	// space's owner); empty means the
	// committer. It can change while the server runs, when the owner edits
	// their profile.
	amu                     sync.RWMutex
	authorName, authorEmail string
	// before, if set, is called with the subcommand and arguments of every git
	// command before it runs. Tests use it to hold a commit in progress; it is
	// set while background work (the read of the last editors) runs git, so it
	// is held atomically.
	before atomic.Pointer[func(args []string)]
	// beforeCtx is before with the context of the command, for a test that
	// holds a command until the context ends.
	beforeCtx atomic.Pointer[func(ctx context.Context, args []string)]

	// given is Options.Store: what keeps the space instead of the Git repository
	// at dir, else nil.
	given gitstore.Store

	once sync.Once
	repo gitstore.Repository
}

// lockPaths are the lock files a killed maintenance can leave: the commit
// graph's, in the directory the checkouts of the repository share.
func (g *gitRepo) lockPaths() []string {
	common := g.dirs.common
	if common == "" {
		common = filepath.Join(g.dir, ".git")
	}
	info := filepath.Join(common, "objects", "info")
	return []string{
		filepath.Join(info, "commit-graphs", "commit-graph-chain.lock"),
		filepath.Join(info, "commit-graph.lock"),
	}
}

// r is what keeps the space.
func (g *gitRepo) r() gitstore.Store {
	if g.given != nil {
		return g.given
	}
	return g.own()
}

// git is r for what takes a Git repository: gitstore.ErrNoRepository when the
// space is kept without one.
func (g *gitRepo) git() (gitstore.Repository, error) {
	if g.given == nil {
		return g.own(), nil
	}
	if repo, ok := gitstore.AsRepository(g.given); ok {
		return repo, nil
	}
	return nil, gitstore.ErrNoRepository
}

// versions is r for what looks at older versions: gitstore.ErrNoVersions when
// the space is kept without them.
func (g *gitRepo) versions() (gitstore.Versions, error) {
	if g.given == nil {
		return g.own(), nil
	}
	if v, ok := gitstore.AsVersions(g.given); ok {
		return v, nil
	}
	return nil, gitstore.ErrNoVersions
}

func (g *gitRepo) own() gitstore.Repository {
	g.once.Do(func() { g.repo = gitstore.Open(gitstore.Options{Dir: g.dir, Runner: hookRunner{g}, Flush: true}) })
	return g.repo
}

// gitObserver, if set, is called with the directory and arguments of every git
// command of every space before it runs. Tests use it to count commands.
var gitObserver atomic.Pointer[func(dir string, args []string)]

// setBefore sets the test hook (nil takes it away).
func (g *gitRepo) setBefore(f func(args []string)) {
	if f == nil {
		g.before.Store(nil)
		return
	}
	g.before.Store(&f)
}

// hookRunner calls the test hook and then the real runner.
type hookRunner struct{ g *gitRepo }

func (h hookRunner) Run(ctx context.Context, c gitstore.Cmd) (string, string, error) {
	if f := gitObserver.Load(); f != nil {
		(*f)(c.Dir, c.Args)
	}
	if f := h.g.before.Load(); f != nil {
		sub, rest := gitstore.Subcommand(c.Args)
		(*f)(append([]string{sub}, rest...))
	}
	if f := h.g.beforeCtx.Load(); f != nil {
		sub, rest := gitstore.Subcommand(c.Args)
		(*f)(ctx, append([]string{sub}, rest...))
	}
	return gitstore.RunReal(ctx, c)
}

// identities are the author and the committer of a commit made for by. A
// zero Author, or one missing its name or email, is the default author: the
// owner set at open, else the committer. Git would refuse an empty name or
// email, so a half-filled identity is never used as given.
func (g *gitRepo) identities(by Author) (author, committer gitstore.Identity) {
	an, ae := by.Name, by.Email
	if an == "" || ae == "" {
		g.amu.RLock()
		an, ae = g.authorName, g.authorEmail
		g.amu.RUnlock()
	}
	if an == "" || ae == "" {
		an, ae = g.name, g.email
	}
	return gitstore.Identity{Name: an, Email: ae}, gitstore.Identity{Name: g.name, Email: g.email}
}

func (g *gitRepo) setAuthor(name, email string) {
	g.amu.Lock()
	g.authorName, g.authorEmail = name, email
	g.amu.Unlock()
}

func (g *gitRepo) init() error { return g.r().Init(context.Background(), "main") }

// exclude keeps a path (from the top of the work tree) out of the
// repository without touching a tracked file: in info/exclude of the
// repository, which every checkout of it reads.
func (g *gitRepo) exclude(pattern string) error { return g.excludeLine("/" + pattern) }

// tempPattern, in info/exclude, matches every name tempName and writeIn give,
// in any folder: git status lists none, and `git add` of a folder takes none.
const tempPattern = ".*petalbook-w-*"

// excludeLine adds the pattern line to info/exclude as it is.
func (g *gitRepo) excludeLine(line string) error {
	file := filepath.Join(g.dirs.common, "info", "exclude")
	if g.dirs.common == "" {
		file = filepath.Join(g.dir, ".git", "info", "exclude")
	}
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		return nil // a read-only repository: not fatal
	}
	_, err := ensureLines(file, line)
	return err
}

// Names the rest of the package (and its tests) use for what gitstore owns.
type (
	change    = gitstore.Change
	busyError = gitstore.BusyError
)

var parseNameStatus = gitstore.ParseNameStatus

// commitPaths commits the changes to exactly these paths (slash-separated,
// relative to the space) and nothing else: other modified or untracked files,
// and anything the user staged, stay as they are. The commit is authored by
// author (already resolved, see identities). It reports whether a commit was
// made. moves are the paths of the change that a page was moved or renamed
// to, with the path it had before (for the message).
func (g *gitRepo) commitPaths(author gitstore.Identity, via string, paths []string, known map[string]gitstore.Blob, moves map[string]string, message func([]gitstore.Change) string) (bool, error) {
	_, committer := g.identities(Author{})
	if message == nil {
		message = messageVia(via, moves)
	}
	return g.r().CommitPathsAs(context.Background(), paths, known, message, author, committer)
}

// messageVia is commitMessage of the changes with moves made renames (see
// asMoved), with the trailer of a change made by means other than the app
// (none when via is empty).
func messageVia(via string, moves map[string]string) func([]gitstore.Change) string {
	via = cleanVia(via)
	return func(cs []gitstore.Change) string {
		msg := commitMessage(asMoved(cs, moves))
		if via != "" {
			msg += "\n\nChanged-via: " + via
		}
		return msg
	}
}

// asMoved makes a page added and one deleted a rename (or a move) where the
// server moved the one to the other (moves, new path to old). Git pairs them
// only by their content, and a page renamed by a new title often has new text
// too: two such pages in one commit were described as two added and two
// deleted.
func asMoved(cs []gitstore.Change, moves map[string]string) []gitstore.Change {
	if len(moves) == 0 {
		return cs
	}
	gone := map[string]bool{}
	for _, c := range cs {
		if c.Status == 'D' {
			gone[c.Old] = true
		}
	}
	paired := map[string]bool{}
	out := make([]gitstore.Change, 0, len(cs))
	for _, c := range cs {
		if from, ok := moves[c.New]; ok && c.Status == 'A' && gone[from] && !paired[from] {
			paired[from] = true
			c = gitstore.Change{Status: 'R', Old: from, New: c.New}
		}
		out = append(out, c)
	}
	if len(paired) == 0 {
		return cs
	}
	kept := out[:0]
	for _, c := range out {
		if !(c.Status == 'D' && paired[c.Old]) {
			kept = append(kept, c)
		}
	}
	return kept
}

// commitMessage summarizes a change set in a short English line: "Edit 暮雪",
// "Add 3 pages", "Add 2 pages, edit 1 page".
func commitMessage(cs []gitstore.Change) string {
	var added, edited, deleted, renamed, moved, others []string
	for _, c := range cs {
		p := c.New
		if !isPagePath(p) {
			others = append(others, path.Base(p))
			continue
		}
		title := strings.TrimSuffix(path.Base(p), path.Ext(p))
		switch c.Status {
		case 'A', 'C':
			added = append(added, title)
		case 'D':
			deleted = append(deleted, strings.TrimSuffix(path.Base(c.Old), path.Ext(c.Old)))
		case 'R':
			if path.Dir(c.Old) != path.Dir(c.New) {
				moved = append(moved, title)
			} else {
				renamed = append(renamed, title)
			}
		default:
			edited = append(edited, title)
		}
	}
	var parts []string
	for _, g := range []struct {
		verb  string
		items []string
	}{{"Add", added}, {"Edit", edited}, {"Delete", deleted}, {"Rename", renamed}, {"Move", moved}} {
		if len(g.items) == 0 {
			continue
		}
		parts = append(parts, phrase(g.verb, g.items, "page"))
	}
	if len(others) > 0 {
		parts = append(parts, phrase("Update", others, "file"))
	}
	if len(parts) == 0 {
		return "Update notes"
	}
	for i := 1; i < len(parts); i++ {
		parts[i] = strings.ToLower(parts[i][:1]) + parts[i][1:]
	}
	return strings.Join(parts, ", ")
}

func phrase(verb string, items []string, noun string) string {
	if len(items) == 1 {
		return verb + " " + clip(items[0], 50)
	}
	return fmt.Sprintf("%s %d %ss", verb, len(items), noun)
}

func clip(s string, n int) string {
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	return string([]rune(s)[:n]) + "…"
}

func isPagePath(p string) bool {
	if !strings.EqualFold(path.Ext(p), ".md") {
		return false
	}
	for _, seg := range strings.Split(p, "/") {
		if strings.HasPrefix(seg, ".") {
			return false
		}
	}
	return !strings.HasPrefix(p, "assets/")
}

// IsPagePath says whether a file at p is a page.
func IsPagePath(p string) bool { return isPagePath(p) }
