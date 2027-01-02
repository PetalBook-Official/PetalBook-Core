package space

// Attachments no page refers to (docs/api.md, "Attachments no page refers to"):
// listing them, removing them by hand, and putting them back.
//
// This deletes users' files, so the rules are kept in one place and each is
// checked again when it matters:
//
//   - a file is "referred to" when the index has a reference to it from a page
//     (index/assetrefs.go), when a draft the host knows of names it
//     (Space.SetAssetRefSource and CleanupInput.Referenced), or when a file of
//     .petalbook/ (templates, types, settings) or a file the index could not
//     take for a page (no id, a header that does not read) mentions it;
//   - only a regular file that is committed, unchanged since, and was added at
//     least AttachmentMinAge ago is ever listed or removed;
//   - nothing is ever followed through a symbolic link, and nothing outside
//     assets/ is ever looked at;
//   - every path is judged again at removal, under the space's lock, whatever
//     the listing said.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

const (
	// AttachmentMinAge is how old a file must be (since the commit that added
	// it) to be listed or removed: an upload that no page refers to yet may be
	// one being written.
	AttachmentMinAge = 7 * 24 * time.Hour
	// AttachmentRemovedFor is how long a removal is offered for undoing.
	AttachmentRemovedFor = 30 * 24 * time.Hour
	// MaxCleanupPaths is the most files one cleanup or restore takes, and one
	// listing shows. A cleanup of "all" takes the first of them.
	MaxCleanupPaths = 1000
	// maxRemovedListed is the most removed files the list of removals shows.
	maxRemovedListed = 5000

	// RemovedMarker is the key of the trailer of the commit a cleanup makes
	// (value: how many files). The list of removals is the commits that have
	// it.
	RemovedMarker = "PetalBook-Removed-Attachments"
	// RestoredMarker is the same for the commit of a restore.
	RestoredMarker = "PetalBook-Restored-Attachments"

	// UnreferencedKind is the kind the checks list the files with.
	UnreferencedKind = "unreferenced_attachment"
)

// Why a file was kept (KeptAttachment.Reason).
const (
	KeptReferenced = "referenced"
	KeptMissing    = "missing"
	KeptRecent     = "recent"
	KeptInvalid    = "invalid"
)

// AttachmentFile is a file of assets/: Path from the root of the space.
type AttachmentFile struct {
	Path  string
	Bytes int64
}

// UnreferencedAttachment is a file no page refers to, and since when it has
// been in the space (the commit that added it).
type UnreferencedAttachment struct {
	Path  string
	Bytes int64
	Since time.Time
}

// KeptAttachment is a file a cleanup did not remove, and why.
type KeptAttachment struct {
	Path, Reason string
}

// CleanupInput is a request to remove files.
type CleanupInput struct {
	// Paths are the files, from the root of the space; at most MaxCleanupPaths.
	// Ignored when All is set.
	Paths []string
	// All takes the files the listing shows now, at most MaxCleanupPaths of
	// them (CleanupResult.More says there are others).
	All bool
	// DryRun says what would be removed and removes nothing.
	DryRun bool
	// Referenced are files, as paths from the root of the space, that drafts
	// the space does not know of name: they are kept. A host that keeps drafts
	// itself passes them here, or gives the space a source for them
	// (SetAssetRefSource) so that the checks leave them out too.
	Referenced []string
	// MinAge, when longer than AttachmentMinAge, is how old a file must be to
	// go: the automatic cleanup passes its days here. Shorter is the same as
	// AttachmentMinAge, the floor of every removal.
	MinAge time.Duration
	// Auto says the cleanup is the automatic one, not a person's: the commit's
	// message says so (AutoRemovalMessage). The marker line is the same, so the
	// undo lists and restores these removals like any other.
	Auto bool
}

// minAge is how old a file must be for this cleanup to take it.
func (in CleanupInput) minAge() time.Duration { return max(in.MinAge, AttachmentMinAge) }

// CleanupResult is the outcome of a cleanup.
type CleanupResult struct {
	Removed []AttachmentFile
	Kept    []KeptAttachment
	// Commit is the commit that removed them; "" for a dry run, when nothing
	// was removed, and where the attachments are kept without commits.
	Commit string
	// More is set when All was asked for and there are more than one cleanup
	// takes.
	More bool
}

// RemovedAttachment is a file a cleanup removed, offered for undoing.
type RemovedAttachment struct {
	Path      string
	Bytes     int64
	RemovedAt time.Time
	RemovedBy string
	Commit    string // "" when it was removed without one
	Removal   string // AssetRemoval.Removal
}

// AssetListing is a file kept by an AssetCleaner: Rel below assets/.
type AssetListing struct {
	Rel   string
	Bytes int64
}

// AssetRemoval is a file a cleanup removed from where the attachments are kept.
type AssetRemoval struct {
	Rel    string // below assets/
	Bytes  int64
	Commit string // the commit that removed it, "" when none did
	// Removal is the backend's own name for the removal, when it makes no
	// commit: the space gives it back in AssetRestore and shows it to nobody.
	Removal string
	Time    time.Time
	By      string
}

// AssetRestore names a file to put back, by the Commit or the Removal of its
// AssetRemoval. In a repository its contents are the ones the parent of Commit
// has at Rel.
type AssetRestore struct {
	Rel     string // below assets/
	Commit  string
	Removal string
}

// AssetCleaner is what an AssetBackend gives for the removal of
// files, beside that. A backend that does not implement it takes no
// part in the cleanup: the space lists nothing and removes nothing. Every
// method is called with the space's lock held. Paths are below assets/
// (<page id>/<name>) as in AssetBackend.
//
// RemovalMessage and RestoreMessage make the commit messages the cleanup
// needs (the list of removals finds a commit by the line RemovedMarker adds
// to its message), and gitstore's AddedTimes, Removals, BlobSizes and
// BlobIDAt do the reading of the history.
type AssetCleaner interface {
	AssetBackend
	// Files lists the files there are now, from the table in memory.
	Files() []AssetListing
	// Added says when each file was added (in a repository the time of the
	// newest commit that added it). A file not in the answer counts as new.
	Added(ctx context.Context) (map[string]time.Time, error)
	// Remove removes the files, all or none. A repository does it in one commit
	// with message, pushed before it returns, and returns the commit; "" where
	// nothing is committed. A file that is not there is not an error.
	Remove(ctx context.Context, rels []string, message string, author, committer gitstore.Identity) (string, error)
	// Removals lists the files Remove took away, newest first (in a repository
	// those of the commits whose message has a line that starts with
	// RemovedMarker), all of them: the space keeps those of the last
	// AttachmentRemovedFor.
	Removals(ctx context.Context) ([]AssetRemoval, error)
	// Restore puts the files back, all or none, and returns the commit as
	// Remove does; ErrExists when one of them has a file again.
	Restore(ctx context.Context, files []AssetRestore, message string, author, committer gitstore.Identity) (string, error)
}

// cleaner is the attachment repository when it takes part in the cleanup.
func (s *Space) cleaner() (AssetCleaner, bool) {
	b := s.Assets()
	if b == nil {
		return nil, false
	}
	c, ok := b.(AssetCleaner)
	return c, ok
}

// SetAssetRefSource gives the space a function that says which files drafts
// name that no page does yet (nil takes it away). It is called for every
// listing and for every cleanup, which asks twice, the second time as late as
// it can (a draft saved while the files were looked at is seen); it may be
// called with the space's lock held, so it must not call the space. An error
// from it stops a cleanup and leaves the files out of a listing.
func (s *Space) SetAssetRefSource(f func(ctx context.Context) ([]string, error)) {
	if f == nil {
		s.refSource.Store(nil)
		return
	}
	s.refSource.Store(&f)
}

func (s *Space) draftRefs(ctx context.Context) ([]string, error) {
	if p := s.refSource.Load(); p != nil {
		return (*p)(ctx)
	}
	return nil, nil
}

// unrefMemo is the last listing of the unreferenced files, kept for a short
// time: the checks ask for it with every request.
type unrefMemo struct {
	mu    sync.Mutex
	at    time.Time
	gen   uint64
	items []UnreferencedAttachment
	more  bool
	ok    bool
}

// unrefMemoFor is how long a listing is reused when nothing in the space changed.
const unrefMemoFor = 30 * time.Second

// forgetUnreferenced drops the kept listing: a change was made.
func (s *Space) forgetUnreferenced() {
	s.unref.mu.Lock()
	s.unref.gen++
	s.unref.ok = false
	s.unref.mu.Unlock()
}

// RemovalMessage is the message of the commit that removes files.
func RemovalMessage(files []AttachmentFile, via string) string {
	return changeMessage("Remove", "no page refers to", RemovedMarker, files, via)
}

// AutoRemovalMessage is the message of the commit the automatic cleanup makes:
// the same lines and marker as RemovalMessage, its first line says it was
// automatic.
func AutoRemovalMessage(files []AttachmentFile, via string) string {
	m := RemovalMessage(files, via)
	return "Automatically " + strings.ToLower(m[:1]) + m[1:]
}

// RestoreMessage is the message of the commit that puts files back.
func RestoreMessage(files []AttachmentFile, via string) string {
	return changeMessage("Restore", "", RestoredMarker, files, via)
}

func changeMessage(verb, what, marker string, files []AttachmentFile, via string) string {
	noun := "attachments"
	if len(files) == 1 {
		noun = "attachment"
	}
	var b strings.Builder
	fmt.Fprintf(&b, "%s %d %s", verb, len(files), noun)
	if what != "" {
		b.WriteString(" " + what)
	}
	b.WriteString("\n\n")
	for i, f := range files {
		if i == 20 {
			fmt.Fprintf(&b, "… and %d more\n", len(files)-i)
			break
		}
		b.WriteString(oneLine(f.Path) + "\n")
	}
	fmt.Fprintf(&b, "\n%s: %d", marker, len(files))
	if v := cleanVia(via); v != "" {
		b.WriteString("\nChanged-via: " + v)
	}
	return b.String()
}

func oneLine(s string) string {
	return strings.NewReplacer("\n", " ", "\r", " ", "\x00", "").Replace(s)
}

func messageOf(m string) func([]gitstore.Change) string {
	return func([]gitstore.Change) string { return m }
}

// --- what is a file we may look at -------------------------------------------

// validAssetPath reports whether rel is a path a cleanup may name: from the
// root of the space, in its cleanest form, below assets/, with no segment that
// is empty, "." or "..", starts with a dot (the temporary files, the dot
// folders), has a backslash or a control character, and no longer than a path
// the space takes.
func validAssetPath(rel string) bool { return ValidAssetPath(rel) }

// ValidAssetPath is validAssetPath for a server that stores the attachments of an
// apply itself, because the space keeps them outside its repository: every path of
// the request is checked with it before the first one is stored.
func ValidAssetPath(rel string) bool {
	if rel == "" || len(rel) > 4096 || !utf8.ValidString(rel) || path.Clean(rel) != rel || !strings.HasPrefix(rel, AssetsDir+"/") || rel == AssetsDir+"/" {
		return false
	}
	for _, seg := range strings.Split(rel, "/") {
		if seg == "" || seg == "." || seg == ".." || strings.HasPrefix(seg, ".") || strings.ContainsAny(seg, "\\") {
			return false
		}
		for _, r := range seg {
			if r < 0x20 || r == 0x7f {
				return false
			}
		}
	}
	return true
}

type assetState int

const (
	assetOK assetState = iota
	assetGone
	assetOdd // a link, a folder, something that is not a regular file, or a link on the way
)

// statAsset looks at rel (already validAssetPath) without following any link:
// every segment from the root of the space is looked at with Lstat.
func (s *Space) statAsset(rel string) (int64, assetState, error) {
	if !s.assetsDirIsOurs() {
		return 0, assetOdd, nil
	}
	p := s.root
	segs := strings.Split(rel, "/")
	var fi fs.FileInfo
	for i, seg := range segs {
		p = filepath.Join(p, seg)
		var err error
		if fi, err = os.Lstat(p); err != nil {
			if errors.Is(err, fs.ErrNotExist) || isNotDir(err) {
				return 0, assetGone, nil
			}
			return 0, assetOK, err
		}
		if fi.Mode()&os.ModeSymlink != 0 {
			return 0, assetOdd, nil
		}
		if i < len(segs)-1 && !fi.IsDir() {
			return 0, assetOdd, nil
		}
	}
	if !fi.Mode().IsRegular() {
		return 0, assetOdd, nil
	}
	return fi.Size(), assetOK, nil
}

// attachmentFiles lists the files of assets/ that may be looked at: the
// regular files of the attachment repository's table, or of the folder
// assets/ of the space, never through a link and never a file whose name
// starts with a dot.
func (s *Space) attachmentFiles() ([]AttachmentFile, error) {
	if b := s.Assets(); b != nil {
		c, ok := b.(AssetCleaner)
		if !ok {
			return nil, nil
		}
		fs := c.Files()
		out := make([]AttachmentFile, 0, len(fs))
		for _, f := range fs {
			if p := path.Join(AssetsDir, f.Rel); validAssetPath(p) {
				out = append(out, AttachmentFile{p, f.Bytes})
			}
		}
		return out, nil
	}
	if !s.assetsDirIsOurs() {
		return nil, nil
	}
	var out []AttachmentFile
	root := filepath.Join(s.root, AssetsDir)
	if fi, err := os.Lstat(root); err != nil || !fi.IsDir() {
		return nil, nil // none, or assets is a link: nothing is read through it
	}
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				return nil
			}
			return err
		}
		if d.IsDir() {
			if p != root && strings.HasPrefix(d.Name(), ".") {
				return filepath.SkipDir
			}
			return nil
		}
		if !d.Type().IsRegular() { // a link, a socket: never followed, never listed
			return nil
		}
		rel, err := filepath.Rel(s.root, p)
		if err != nil {
			return nil
		}
		rel = filepath.ToSlash(rel)
		if !validAssetPath(rel) {
			return nil
		}
		fi, err := d.Info()
		if err != nil || !fi.Mode().IsRegular() {
			return nil
		}
		out = append(out, AttachmentFile{rel, fi.Size()})
		return nil
	})
	return out, err
}

// --- what refers to a file -----------------------------------------------------

// referenceSet is the extra references (drafts) as the keys the index uses.
func referenceSet(extra ...[]string) map[string]bool {
	set := map[string]bool{}
	for _, list := range extra {
		for _, e := range list {
			set[index.RefKey(strings.TrimPrefix(path.Clean("/"+e), "/"))] = true
			for _, m := range index.AssetRefs(e, "", "") {
				set[index.RefKey(m)] = true
			}
		}
	}
	return set
}

// Limits of the files of .petalbook/ read for mentions of an attachment.
const (
	maxSettingFiles = 2000
	maxSettingBytes = 32 << 20
	maxSettingFile  = 16 << 20
)

// errTooMuchToRead: the settings files are more than are read for mentions.
var errTooMuchToRead = errors.New("too many settings files to read")

// settingMentions is the set of keys (index.RefKey) of the files under assets/
// that the text files of .petalbook/ (templates, types, settings) and the
// files the index could not take for pages (no id, a header that does not
// read, a duplicate id) mention: those are not in the table of references, and
// a page made of one later must not find its files gone. More than the limits
// is an error: nothing is then judged unreferenced.
func (s *Space) settingMentions() (map[string]bool, error) {
	set := map[string]bool{}
	files, total := 0, int64(0)
	read := func(p string, size int64) error {
		if files++; files > maxSettingFiles {
			return errTooMuchToRead
		}
		if total += size; size > maxSettingFile || total > maxSettingBytes {
			return errTooMuchToRead
		}
		data, err := osfile.ReadFile(p)
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				return nil
			}
			return err
		}
		for _, m := range index.AssetRefs(string(data), "", "") {
			set[index.RefKey(m)] = true
		}
		return nil
	}
	problems, more, err := s.idx.ProblemPaths(maxSettingFiles)
	if err != nil {
		return nil, err
	}
	if more {
		return nil, errTooMuchToRead
	}
	for _, rel := range problems {
		p := filepath.Join(s.root, filepath.FromSlash(rel))
		fi, err := os.Lstat(p)
		if err != nil || !fi.Mode().IsRegular() {
			continue
		}
		if err := read(p, fi.Size()); err != nil {
			return nil, err
		}
	}
	root := filepath.Join(s.root, ".petalbook")
	if fi, err := os.Lstat(root); err != nil || !fi.IsDir() {
		return set, nil
	}
	err = filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			if errors.Is(err, fs.ErrNotExist) {
				return nil
			}
			return err
		}
		if d.IsDir() || !d.Type().IsRegular() {
			return nil
		}
		switch strings.ToLower(filepath.Ext(p)) {
		case ".png", ".webp", ".jpg", ".jpeg", ".gif":
			return nil // the space's icon: pixels, not text
		}
		fi, err := d.Info()
		if err != nil {
			return nil
		}
		return read(p, fi.Size())
	})
	return set, err
}

// notReferenced returns, of the files (paths from the root of the space), the
// ones nothing refers to: no page by the index, no draft (extra), no setting.
func (s *Space) notReferenced(rels []string, extra map[string]bool) ([]string, error) {
	un, err := s.idx.Unreferenced(rels)
	if err != nil || len(un) == 0 {
		return nil, err
	}
	// What a page of a format this version does not know refers to is not known.
	if newer, err := s.hasNewerPage(); err != nil || newer {
		return nil, err
	}
	var mentions map[string]bool
	out := un[:0:0]
	for _, rel := range un {
		if extra[index.RefKey(rel)] {
			continue
		}
		if mentions == nil {
			if mentions, err = s.settingMentions(); err != nil {
				if errors.Is(err, errTooMuchToRead) {
					return nil, nil // not read all: nothing is judged unreferenced
				}
				return nil, err
			}
		}
		if mentions[index.RefKey(rel)] {
			continue
		}
		out = append(out, rel)
	}
	return out, nil
}

// hasNewerPage reports whether a page of the space is of a format this version does
// not know, by the index.
func (s *Space) hasNewerPage() (bool, error) {
	q := index.Query{Filters: []index.Filter{{Key: page.FormatKey, Op: "notEmpty"}}, Limit: 200, Props: true}
	for {
		r, err := s.idx.List(q)
		if err != nil {
			return false, err
		}
		for _, it := range r.Items {
			var m page.Meta
			if json.Unmarshal(it.Props, &m) != nil || m.Newer() {
				return true, nil
			}
		}
		if q.Cursor = r.Next; q.Cursor == "" {
			return false, nil
		}
	}
}

// WhileUnused calls f with those of the attachments rels that nothing refers to: no
// page, no draft (extra), no setting. As with WhileStill no change is being made
// meanwhile, and f asks nothing of the space.
func (s *Space) WhileUnused(ctx context.Context, rels, extra []string, f func(rels []string) error) error {
	return s.WhileStill(ctx, func() error {
		if s.evicted || s.idx.Syncing() || !s.resyncNow() {
			return errIndexing()
		}
		release, ok := s.idx.HoldSyncs()
		if !ok {
			return errIndexing()
		}
		defer release()
		un, err := s.notReferenced(rels, referenceSet(extra))
		if err != nil || len(un) == 0 {
			return err
		}
		return f(un)
	})
}

// --- age ----------------------------------------------------------------------

// committedAdds says, for the files (paths from the root of the space), when
// each was added: the newest commit that added it. A file that is not
// committed as it is on disk (new, or changed since the last commit) is in
// uncommitted, and is as young as its last change.
func (s *Space) committedAdds(ctx context.Context, rels []string) (adds map[string]time.Time, uncommitted map[string]bool, err error) {
	adds = map[string]time.Time{}
	uncommitted = map[string]bool{}
	if c, ok := s.cleaner(); ok {
		m, err := c.Added(ctx)
		if err != nil {
			return nil, nil, err
		}
		for rel, t := range m {
			adds[path.Join(AssetsDir, rel)] = t
		}
		return adds, uncommitted, nil
	}
	repo := s.cm.git.r()
	head := repo.Head(ctx)
	if head == "" {
		for _, r := range rels {
			uncommitted[r] = true
		}
		return adds, uncommitted, nil
	}
	files, err := repo.TrackedUnder(ctx, AssetsDir)
	if err != nil {
		return nil, nil, err
	}
	tracked := make(map[string]bool, len(files))
	for _, f := range files {
		tracked[f] = true
	}
	modified, err := repo.ModifiedTracked(ctx)
	if err != nil {
		return nil, nil, err
	}
	changed := make(map[string]bool, len(modified))
	for _, m := range modified {
		changed[m] = true
	}
	for _, r := range rels {
		if !tracked[r] || changed[r] {
			uncommitted[r] = true
		}
	}
	old, err := s.cm.git.versions()
	if err != nil {
		return nil, nil, &NotCachedError{Err: err}
	}
	adds, err = old.AddedTimes(ctx, AssetsDir)
	if err != nil {
		return nil, nil, err
	}
	return adds, uncommitted, nil
}

// --- listing ------------------------------------------------------------------

// UnreferencedAttachments lists the files no page refers to that have been in
// the space at least AttachmentMinAge, by path, at most limit (MaxCleanupPaths
// when limit is out of range) with more set when there are others. extra are
// files drafts name, as for CleanupInput.Referenced.
//
// Cost: one walk of assets/ (or the repository's table), one indexed lookup per
// file, and, only when some file is not referred to, one `git log` over the
// history of assets/, one `git ls-tree` and one `git status`: no page is read.
func (s *Space) UnreferencedAttachments(ctx context.Context, extra []string, limit int) ([]UnreferencedAttachment, bool, error) {
	if limit <= 0 || limit > MaxCleanupPaths {
		limit = MaxCleanupPaths
	}
	draft, err := s.draftRefs(ctx)
	if err != nil {
		return nil, false, err
	}
	// No lock of the space is taken: a listing reads the index, the files and
	// the history like any read, and does not wait for a change under way.
	s.resync()
	return s.listUnreferenced(ctx, referenceSet(extra, draft), limit, AttachmentMinAge)
}

// UnreferencedAttachmentsOlderThan is UnreferencedAttachments for files at
// least minAge old (never less than AttachmentMinAge): the limit counts only
// those, so younger files that sort first do not hide the older ones.
func (s *Space) UnreferencedAttachmentsOlderThan(ctx context.Context, extra []string, limit int, minAge time.Duration) ([]UnreferencedAttachment, bool, error) {
	if limit <= 0 || limit > MaxCleanupPaths {
		limit = MaxCleanupPaths
	}
	draft, err := s.draftRefs(ctx)
	if err != nil {
		return nil, false, err
	}
	s.resync()
	return s.listUnreferenced(ctx, referenceSet(extra, draft), limit, max(minAge, AttachmentMinAge))
}

// listUnreferenced is UnreferencedAttachments with the references known and the
// index up to date.
func (s *Space) listUnreferenced(ctx context.Context, extra map[string]bool, limit int, minAge time.Duration) ([]UnreferencedAttachment, bool, error) {
	if s.evicted {
		return nil, false, nil
	}
	files, err := s.attachmentFiles()
	if err != nil || len(files) == 0 {
		return nil, false, err
	}
	rels := make([]string, len(files))
	size := make(map[string]int64, len(files))
	for i, f := range files {
		rels[i] = f.Path
		size[f.Path] = f.Bytes
	}
	cands, err := s.notReferenced(rels, extra)
	if err != nil || len(cands) == 0 {
		return nil, false, err
	}
	adds, uncommitted, err := s.committedAdds(ctx, cands)
	if err != nil {
		return nil, false, err
	}
	now := s.now()
	var out []UnreferencedAttachment
	for _, c := range cands {
		t, ok := adds[c]
		if !ok || uncommitted[c] || now.Sub(t) < minAge {
			continue
		}
		out = append(out, UnreferencedAttachment{Path: c, Bytes: size[c], Since: t})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	more := len(out) > limit
	if more {
		out = out[:limit]
	}
	return out, more, nil
}

// unreferencedForChecks is the listing the checks show (and count), reused for
// a short time. A failure to list is logged and shows none: the checks of the
// pages do not depend on it.
func (s *Space) unreferencedForChecks() ([]UnreferencedAttachment, bool) {
	s.unref.mu.Lock()
	if s.unref.ok && s.now().Sub(s.unref.at) < unrefMemoFor {
		items, more := s.unref.items, s.unref.more
		s.unref.mu.Unlock()
		return items, more
	}
	gen := s.unref.gen
	s.unref.mu.Unlock()
	ctx := s.ctx
	items, more, err := s.UnreferencedAttachments(ctx, nil, MaxCleanupPaths)
	if err != nil {
		if !errors.Is(err, ErrClosed) {
			s.log.Warn("could not list the attachments no page refers to", "error", err)
		}
		return nil, false
	}
	s.unref.mu.Lock()
	if s.unref.gen == gen { // nothing changed meanwhile
		s.unref.at, s.unref.items, s.unref.more, s.unref.ok = s.now(), items, more, true
	}
	s.unref.mu.Unlock()
	return items, more
}

// --- removing -----------------------------------------------------------------

type cleanupPlan struct {
	remove []AttachmentFile
	kept   []KeptAttachment
	more   bool
}

// errIndexing: a rebuild of the index began just before the space's lock was
// taken. It is not waited for with the lock held, so that no save waits for it.
func errIndexing() error {
	return unavailable(nil, "The space's index is being rebuilt, so nothing was removed. Try again")
}

// plan judges the files, with the space's lock held, each one again: whatever a
// listing said, a file is removed only when it is, now, a regular file under
// assets/ that nothing refers to, committed and added at least AttachmentMinAge ago.
func (s *Space) plan(ctx context.Context, in CleanupInput) (cleanupPlan, error) {
	var pl cleanupPlan
	if s.evicted {
		return pl, invalidf("The space is not on this server; its attachments cannot be removed")
	}
	// A change made outside the server (a page edited on disk) is seen first. When
	// that cannot be done the index may not know a page that now refers to a file,
	// so nothing is removed.
	if s.idx.Syncing() {
		return pl, errIndexing()
	}
	if !s.resyncNow() {
		return pl, unavailable(nil, "The space's index could not be brought up to date, so nothing was removed. Try again")
	}
	// Until all is judged the index is not built anew: a file that is still to be
	// read would be missed, and what it shows taken for unused.
	release, ok := s.idx.HoldSyncs()
	if !ok {
		return pl, errIndexing()
	}
	defer release()
	draft, err := s.draftRefs(ctx)
	if err != nil {
		return pl, err
	}
	extra := referenceSet(in.Referenced, draft)
	paths := in.Paths
	if in.All {
		items, more, err := s.listUnreferenced(ctx, extra, MaxCleanupPaths, in.minAge())
		if err != nil {
			return pl, err
		}
		pl.more = more
		paths = paths[:0:0]
		for _, it := range items {
			paths = append(paths, it.Path)
		}
	}
	seen := map[string]bool{}
	var live []string
	size := map[string]int64{}
	for _, p := range paths {
		if seen[p] {
			continue
		}
		seen[p] = true
		if !validAssetPath(p) {
			pl.kept = append(pl.kept, KeptAttachment{p, KeptInvalid})
			continue
		}
		var n int64
		var st assetState
		if c, ok := s.cleaner(); ok {
			st = assetGone
			if info, ok := c.Lookup(strings.TrimPrefix(p, AssetsDir+"/")); ok {
				st, n = assetOK, max(info.Size, 0)
			}
		} else if b := s.Assets(); b != nil {
			st = assetOdd // a repository that cannot remove: nothing is removed
		} else {
			var err error
			if n, st, err = s.statAsset(p); err != nil {
				return pl, err
			}
		}
		switch st {
		case assetGone:
			pl.kept = append(pl.kept, KeptAttachment{p, KeptMissing})
		case assetOdd:
			pl.kept = append(pl.kept, KeptAttachment{p, KeptInvalid})
		default:
			live = append(live, p)
			size[p] = n
		}
	}
	unref, err := s.notReferenced(live, extra)
	if err != nil {
		return pl, err
	}
	free := make(map[string]bool, len(unref))
	for _, p := range unref {
		free[p] = true
	}
	var cands []string
	for _, p := range live {
		if free[p] {
			cands = append(cands, p)
		} else {
			pl.kept = append(pl.kept, KeptAttachment{p, KeptReferenced})
		}
	}
	if len(cands) == 0 {
		return pl, nil
	}
	// The files added within AttachmentMinAge, the files whose adding is not
	// known and the files not committed as they are: young.
	cutoff := s.now().Add(-in.minAge())
	adds, uncommitted, err := s.committedAdds(ctx, cands)
	if err != nil {
		return pl, err
	}
	for _, p := range cands {
		if t, known := adds[p]; !known || t.After(cutoff) || uncommitted[p] {
			pl.kept = append(pl.kept, KeptAttachment{p, KeptRecent})
			continue
		}
		pl.remove = append(pl.remove, AttachmentFile{p, size[p]})
	}
	if len(pl.remove) == 0 {
		return pl, nil
	}
	// The drafts once more, as late as can be: one saved while the rest was
	// looked at may name a file now.
	late, err := s.draftRefs(ctx)
	if err != nil {
		return pl, err
	}
	again := referenceSet(late)
	kept := pl.remove[:0:0]
	for _, f := range pl.remove {
		if again[index.RefKey(f.Path)] {
			pl.kept = append(pl.kept, KeptAttachment{f.Path, KeptReferenced})
		} else {
			kept = append(kept, f)
		}
	}
	pl.remove = kept
	return pl, nil
}

// RemoveUnreferencedAttachments removes the files of in, each after being
// looked at again (see CleanupInput and the rules at the top of this file), in
// one commit by by. A file that is referred to now, is not there, is younger
// than AttachmentMinAge or is not a regular file under assets/ is kept, with
// the reason. With DryRun nothing is changed.
//
// The commit is made through the space's journal like any change: a crash
// leaves all of the files removed and committed, or none (the removal is one
// journaled transaction). Attachments kept apart are removed there
// (AssetCleaner) and the space's own repository has no commit.
func (s *Space) RemoveUnreferencedAttachments(ctx context.Context, by Author, in CleanupInput) (CleanupResult, error) {
	if !in.All && len(in.Paths) > MaxCleanupPaths {
		return CleanupResult{}, invalidf("At most %d files can be removed at once", MaxCleanupPaths)
	}
	if !in.All && len(in.Paths) == 0 {
		return CleanupResult{}, invalidf("Name the files to remove, or ask for all of them")
	}
	s.idx.WaitSync() // before the space's lock: see errIndexing
	toResult := func(pl cleanupPlan) CleanupResult {
		return CleanupResult{Removed: nonNil(pl.remove), Kept: nonNilKept(pl.kept), More: pl.more}
	}
	if in.DryRun {
		s.mu.Lock()
		defer s.mu.Unlock()
		if s.closed {
			return CleanupResult{}, ErrClosed
		}
		pl, err := s.plan(ctx, in)
		if err != nil {
			return CleanupResult{}, err
		}
		return toResult(pl), nil
	}
	var last *txn
	res, err := mutateGated(ctx, s, s.removalGate, by, func(tx *txn) (CleanupResult, error) {
		last = tx
		pl, err := s.plan(ctx, in)
		if err != nil {
			return CleanupResult{}, err
		}
		res := toResult(pl)
		if len(pl.remove) == 0 {
			return res, nil
		}
		defer s.forgetUnreferenced()
		msg := RemovalMessage(pl.remove, by.Via)
		if in.Auto {
			msg = AutoRemovalMessage(pl.remove, by.Via)
		}
		if c, ok := s.cleaner(); ok {
			rels := make([]string, len(pl.remove))
			for i, f := range pl.remove {
				rels[i] = strings.TrimPrefix(f.Path, AssetsDir+"/")
			}
			author, committer := s.cm.git.identities(by)
			if res.Commit, err = c.Remove(ctx, rels, msg, author, committer); err != nil {
				return CleanupResult{}, err
			}
			return res, nil
		}
		if res.Commit, err = s.removeFiles(ctx, tx, pl.remove, msg); err != nil {
			return CleanupResult{}, err
		}
		return res, nil
	})
	if err != nil {
		return CleanupResult{}, err
	}
	if res.Commit == "" && last != nil && last.commit != "" {
		res.Commit = last.commit // a space that follows a remote
	}
	return res, nil
}

func nonNil(a []AttachmentFile) []AttachmentFile {
	if a == nil {
		return []AttachmentFile{}
	}
	return a
}

func nonNilKept(a []KeptAttachment) []KeptAttachment {
	if a == nil {
		return []KeptAttachment{}
	}
	return a
}

// removeFiles removes the files from the work tree as one journaled
// transaction of the change, and (in a space that does not follow a remote)
// commits them at once, alone, with message. It returns the commit ("" in a
// space that follows a remote, whose change is committed and pushed by the
// caller).
func (s *Space) removeFiles(ctx context.Context, tx *txn, files []AttachmentFile, message string) (string, error) {
	if !tx.remote {
		// What was pending is committed first, by its own authors: the commit
		// of the removal holds nothing else.
		if err := s.cm.FlushChange(); err != nil {
			return "", fmt.Errorf("could not commit what was waiting before the removal: %w", err)
		}
	}
	ws := make([]fileWrite, len(files))
	for i, f := range files {
		ws[i] = fileWrite{rel: f.Path, del: true}
	}
	w, err := tx.journalFiles(ws...)
	if err != nil {
		return "", err
	}
	if err := s.journalMessage(tx, w, message); err != nil {
		return "", err
	}
	if err := s.stepped("attachments journaled"); err != nil {
		return "", err
	}
	n := 0
	for _, f := range files {
		// Looked at once more, a moment before it goes: a link put in its place
		// is not followed and the file it was is not there to remove.
		if _, st, err := s.statAsset(f.Path); err != nil {
			return "", err
		} else if st != assetOK {
			continue
		}
		tx.touch(f.Path)
		if err := removeIn(s.root, f.Path); err != nil && !errors.Is(err, fs.ErrNotExist) {
			return "", err
		}
		n++
		if err := s.stepped("attachment removed"); err != nil {
			return "", err
		}
	}
	repo := s.cm.git.r()
	before := repo.Head(ctx) // a store that owns the space adds the change in applied
	w.applied()
	if err := s.stepped("attachments removed"); err != nil {
		return "", err
	}
	s.removeEmptyDirsOf(files)
	if n == 0 {
		return "", nil // nothing went: no commit, and none is claimed
	}
	if tx.remote {
		tx.message = messageOf(message)
		return "", nil
	}
	if err := s.cm.FlushChangeAs(messageOf(message)); err != nil {
		return "", fmt.Errorf("the files were removed but could not be committed yet: %w", err)
	}
	if err := s.stepped("attachments committed"); err != nil {
		return "", err
	}
	if head := repo.Head(ctx); head != before {
		return head, nil
	}
	return "", nil
}

// removeEmptyDirsOf removes the folders (assets/<page id>) the files were in
// when nothing is left in them: Git tracks no empty folder.
func (s *Space) removeEmptyDirsOf(files []AttachmentFile) {
	dirs := map[string]bool{}
	for _, f := range files {
		dirs[path.Dir(f.Path)] = true
	}
	for d := range dirs {
		if d == AssetsDir || !strings.HasPrefix(d, AssetsDir+"/") {
			continue
		}
		if fi, err := os.Lstat(filepath.Join(s.root, filepath.FromSlash(d))); err == nil && fi.IsDir() {
			os.Remove(filepath.Join(s.root, filepath.FromSlash(d))) // fails, rightly, when something is in it
		}
	}
}

// --- removed, and restoring ---------------------------------------------------

// removals lists the files cleanups removed in the last AttachmentRemovedFor,
// newest first, with no file twice (its newest removal) and with files that are
// there again left out when withExisting is false.
func (s *Space) removals(ctx context.Context, withExisting bool) ([]RemovedAttachment, error) {
	if s.evicted {
		return nil, nil
	}
	since := s.now().Add(-AttachmentRemovedFor)
	var out []RemovedAttachment
	if c, ok := s.cleaner(); ok {
		rs, err := c.Removals(ctx)
		if err != nil {
			return nil, err
		}
		for _, r := range rs {
			if r.Time.Before(since) {
				continue
			}
			out = append(out, RemovedAttachment{Path: path.Join(AssetsDir, r.Rel), Bytes: r.Bytes, RemovedAt: r.Time, RemovedBy: r.By, Commit: r.Commit, Removal: r.Removal})
		}
	} else if s.Assets() == nil {
		repo, err := s.cm.git.versions()
		if err != nil {
			return nil, &NotCachedError{Err: err} // there may be some, on the server
		}
		all, err := repo.Removals(ctx, AssetsDir, RemovedMarker+":")
		if err != nil {
			return nil, err
		}
		var rs []gitstore.Removal
		for _, r := range all {
			if !r.Time.Before(since) {
				rs = append(rs, r)
			}
		}
		ids := make([]string, 0, len(rs))
		for _, r := range rs {
			ids = append(ids, r.OldID)
		}
		sizes, err := repo.BlobSizes(ctx, ids)
		if err != nil {
			return nil, err
		}
		for _, r := range rs {
			out = append(out, RemovedAttachment{Path: r.Path, Bytes: sizes[r.OldID], RemovedAt: r.Time, RemovedBy: r.Author, Commit: r.Commit})
		}
	}
	seen := map[string]bool{}
	kept := out[:0]
	for _, r := range out {
		if seen[r.Path] || !validAssetPath(r.Path) {
			continue
		}
		seen[r.Path] = true
		if !withExisting && s.attachmentExists(r.Path) {
			continue // put back, or added again by someone
		}
		kept = append(kept, r)
		if len(kept) == maxRemovedListed {
			break
		}
	}
	return kept, nil
}

// attachmentExists reports whether something is at rel now: a file, a link, a
// folder (anything that a restore would have to replace).
func (s *Space) attachmentExists(rel string) bool {
	if c, ok := s.cleaner(); ok {
		_, ok := c.Lookup(strings.TrimPrefix(rel, AssetsDir+"/"))
		return ok
	}
	_, err := os.Lstat(filepath.Join(s.root, filepath.FromSlash(rel)))
	return err == nil || !(errors.Is(err, fs.ErrNotExist) || isNotDir(err))
}

// RemovedAttachments lists the files a cleanup removed in the last 30 days,
// newest first, from the history: path, size, when, by whom (the commit's
// author) and the commit. A file that is there again is not listed.
func (s *Space) RemovedAttachments(ctx context.Context) ([]RemovedAttachment, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return nil, ErrClosed
	}
	out, err := s.removals(ctx, false)
	if out == nil {
		out = []RemovedAttachment{}
	}
	return out, err
}

// RestoreAttachments puts files a cleanup removed (in the last 30 days) back,
// each as it was before its removal, in one commit by by. ErrExists when one of
// them has a file again, ErrNotFound when one was not removed by a cleanup
// in that time; nothing is changed then. It returns the files put back.
func (s *Space) RestoreAttachments(ctx context.Context, by Author, paths []string) ([]AttachmentFile, error) {
	if len(paths) == 0 || len(paths) > MaxCleanupPaths {
		return nil, invalidf("Name between 1 and %d files to restore", MaxCleanupPaths)
	}
	var want []string
	seen := map[string]bool{}
	for _, p := range paths {
		if !validAssetPath(p) {
			return nil, invalidf("%q is not a file under %s/", p, AssetsDir)
		}
		if !seen[p] {
			seen[p] = true
			want = append(want, p)
		}
	}
	var out []AttachmentFile
	_, err := mutateGated(ctx, s, s.removalGate, by, func(tx *txn) (struct{}, error) {
		defer s.forgetUnreferenced()
		if s.evicted {
			return struct{}{}, invalidf("The space is not on this server; its attachments cannot be restored")
		}
		all, err := s.removals(ctx, true)
		if err != nil {
			return struct{}{}, err
		}
		byPath := map[string]RemovedAttachment{}
		for _, r := range all {
			byPath[r.Path] = r
		}
		for _, p := range want {
			if s.attachmentExists(p) {
				return struct{}{}, ErrExists
			}
		}
		var files []AttachmentFile
		var picked []RemovedAttachment
		for _, p := range want {
			r, ok := byPath[p]
			if !ok {
				return struct{}{}, ErrNotFound
			}
			files = append(files, AttachmentFile{p, r.Bytes})
			picked = append(picked, r)
		}
		out = files
		msg := RestoreMessage(files, by.Via)
		if c, ok := s.cleaner(); ok {
			rs := make([]AssetRestore, len(picked))
			for i, r := range picked {
				rs[i] = AssetRestore{Rel: strings.TrimPrefix(r.Path, AssetsDir+"/"), Commit: r.Commit, Removal: r.Removal}
			}
			author, committer := s.cm.git.identities(by)
			if _, err := c.Restore(ctx, rs, msg, author, committer); err != nil {
				return struct{}{}, err
			}
			rels := make([]string, len(rs))
			for i, r := range rs {
				rels[i] = r.Rel
			}
			s.AssetsAppeared(rels)
			return struct{}{}, nil
		}
		if s.Assets() != nil {
			return struct{}{}, invalidf("The attachment repository of this space cannot restore files")
		}
		return struct{}{}, s.restoreFiles(ctx, tx, picked, msg)
	})
	if err != nil {
		return nil, err
	}
	return out, nil
}

// restoreFiles writes the files back from the history as one journaled
// transaction of the change, and (without a remote) commits them at once,
// alone.
func (s *Space) restoreFiles(ctx context.Context, tx *txn, picked []RemovedAttachment, message string) error {
	repo := s.cm.git.r()
	type staged struct {
		rel, dir, tmp, id string
		size              int64
	}
	var st []staged
	cleanup := func() {
		for _, f := range st {
			os.Remove(f.tmp)
		}
	}
	defer cleanup()
	for _, r := range picked {
		parent := repo.CommitOf(ctx, r.Commit+"^")
		if parent == "" {
			return ErrNotFound
		}
		id, err := repo.BlobIDAt(ctx, parent, r.Path)
		if err != nil {
			if errors.Is(err, gitstore.ErrNoSuchFile) {
				return ErrNotFound
			}
			return err
		}
		if !s.assetsDirIsOurs() {
			return invalidf("A folder whose name differs from %q only in case is in the way; attachments cannot be restored.", AssetsDir)
		}
		dir, err := s.assetDir(tx, path.Dir(r.Path))
		if err != nil {
			return err
		}
		tmp, err := s.stageBlob(ctx, repo, dir, id)
		if err != nil {
			return err
		}
		st = append(st, staged{rel: r.Path, dir: dir, tmp: tmp, id: id})
		fi, err := os.Lstat(tmp)
		if err != nil {
			return err
		}
		st[len(st)-1].size = fi.Size()
	}
	if !tx.remote {
		if err := s.cm.FlushChange(); err != nil {
			return fmt.Errorf("could not commit what was waiting before the restore: %w", err)
		}
	}
	ws := make([]fileWrite, len(st))
	for i, f := range st {
		ws[i] = fileWrite{rel: f.rel, rev: f.id, ref: true, create: true, size: f.size}
	}
	w, err := tx.journalFiles(ws...)
	if err != nil {
		return err
	}
	if err := s.journalMessage(tx, w, message); err != nil {
		return err
	}
	var made []string
	undo := func() {
		for _, p := range made {
			os.Remove(p)
		}
	}
	for _, f := range st {
		target := filepath.Join(f.dir, path.Base(f.rel))
		if err := s.linkUpload(f.dir, f.tmp, target); err != nil {
			undo()
			if errors.Is(err, fs.ErrExist) {
				return ErrExists
			}
			return err
		}
		made = append(made, target)
		tx.touch(f.rel)
		if err := s.stepped("attachment restored"); err != nil {
			return err
		}
	}
	w.applied()
	for _, f := range st {
		if err := s.idx.AssetAppeared(f.rel); err != nil {
			s.log.Warn("could not update the missing attachments", "error", err)
		}
	}
	if tx.remote {
		tx.message = messageOf(message)
		return nil
	}
	if err := s.cm.FlushChangeAs(messageOf(message)); err != nil {
		return fmt.Errorf("the files were restored but could not be committed yet: %w", err)
	}
	return nil
}

// stageBlob writes the contents of the blob id to a new file in dir and checks
// them against the id.
func (s *Space) stageBlob(ctx context.Context, repo gitstore.Store, dir, id string) (string, error) {
	f, err := os.OpenFile(filepath.Join(dir, tempName()), os.O_RDWR|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return "", err
	}
	name := f.Name()
	fail := func(err error) (string, error) {
		f.Close()
		os.Remove(name)
		return "", err
	}
	if err := repo.CatBlob(ctx, id, f); err != nil {
		return fail(err)
	}
	if err := f.Sync(); err != nil {
		return fail(err)
	}
	size, err := f.Seek(0, io.SeekCurrent)
	if err != nil {
		return fail(err)
	}
	if _, err := f.Seek(0, io.SeekStart); err != nil {
		return fail(err)
	}
	if got, err := gitstore.BlobIDFrom(f, size); err != nil || got != id {
		return fail(fmt.Errorf("the contents read from the history are not the file's"))
	}
	if err := f.Chmod(0o644); err != nil {
		return fail(err)
	}
	if err := f.Close(); err != nil {
		os.Remove(name)
		return "", err
	}
	return name, nil
}

// journalMessage journals the message of the change's one commit beside its
// transaction, so that a commit made after a crash has it (the list of removals
// finds a cleanup by it). A space with no journal has nothing to record.
func (s *Space) journalMessage(tx *txn, w *writeTx, message string) error {
	if w == nil || w.id == 0 {
		return nil
	}
	return tx.record(jrec{Op: "m", To: strconv.FormatUint(w.id, 10), Text: message})
}
