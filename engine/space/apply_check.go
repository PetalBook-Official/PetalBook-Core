package space

// What an apply checks before it takes the lock: the request by itself, and
// what it says its files come from.

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"path"
	"slices"
	"strings"
	"unicode/utf8"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

// checkApply checks everything about the request that does not depend on what
// the space has.
func (s *Space) checkApply(ctx context.Context, by Author, repo gitstore.Repository, files []ApplyFile) ([]*applyFile, error) {
	if len(files) > MaxApplyFiles {
		return nil, refuseApply(ErrApplyTooLarge, "")
	}
	out := make([]*applyFile, 0, len(files))
	ids := map[string]bool{}  // of pages
	at := map[string]bool{}   // the paths of other files, which are known by them
	from := map[string]bool{} // and those they come from
	puts := map[string]bool{}
	text := 0
	for _, in := range files {
		f := &applyFile{ApplyFile: in}
		named := f.Path
		if f.Delete && f.Base != nil {
			f.Path = f.Base.Path
			named = f.Path
		}
		usable := func(p string) error {
			if dir, ok := keptFolder(p); ok && checkRel(dir) == nil {
				return nil
			}
			asset := strings.HasPrefix(p, AssetsDir+"/")
			if p == "" || (asset && !validAssetPath(p)) || (!asset && checkRel(p) != nil) {
				return refuseApply(ErrApplyPath, p)
			}
			if asset && s.Assets() != nil {
				return refuseApply(ErrApplyAssets, p)
			}
			return nil
		}
		if err := usable(f.Path); err != nil {
			return nil, err
		}
		if f.Mode != "" && f.Mode != "100644" {
			return nil, refuseApply(ErrApplyMode, named)
		}
		if b := f.Base; b != nil {
			if err := usable(b.Path); err != nil {
				return nil, err
			}
			f.from, f.was = b.Path, b.Blob
			if b.Change != "" {
				if f.Page == "" || !changeRe.MatchString(b.Change) || !utf8.Valid(b.Content) {
					return nil, refuseApply(ErrApplyBase, named)
				}
				f.wasText, f.was = b.Content, gitstore.BlobID(b.Content)
				if page.Parse(b.Content).Meta().ID() != f.Page {
					return nil, refuseApply(ErrApplyPage, named)
				}
				text += len(b.Content)
			}
			if !isCommitID(b.Commit) || !isCommitID(f.was) {
				return nil, refuseApply(ErrApplyBase, named)
			}
		} else if f.Delete || f.keeps() {
			return nil, refuseApply(ErrApplyBase, named)
		}
		switch f.page = f.Page != ""; {
		case f.page:
			if !page.ValidID(f.Page) || ids[f.Page] || !isPagePath(f.Path) || f.from != "" && !isPagePath(f.from) || f.File != "" {
				return nil, refuseApply(ErrApplyPage, named)
			}
			ids[f.Page] = true
		case !f.Delete && (isPagePath(f.Path) || isPagePath(f.from)):
			return nil, refuseApply(ErrApplyPage, named)
		case !f.Delete && at[f.Path], f.from != "" && from[f.from]:
			return nil, refuseApply(ErrApplyPath, named)
		}
		if !f.page {
			at[f.Path] = at[f.Path] || !f.Delete
			from[f.from] = true
		}
		_, keeps := keptFolder(f.Path)
		if _, kept := keptFolder(f.from); f.from != "" && kept != keeps {
			return nil, refuseApply(ErrApplyPath, named) // it becomes nothing else
		}
		if f.Delete {
			out = append(out, f)
			continue
		}
		puts[f.Path] = true
		if f.keeps() {
			f.blob = f.was
			f.read = func() ([]byte, error) { // of a file that is not a page and is gone here
				got := map[string][]byte{}
				err := s.readBases(s.ctx, repo, []string{f.was}, got)
				return got[f.was], err
			}
			out = append(out, f)
			continue
		}
		size := int64(len(f.Data))
		if f.page {
			if !utf8.Valid(f.Data) || page.Parse(f.Data).Meta().ID() != f.Page {
				return nil, refuseApply(ErrApplyPage, named)
			}
			text += len(f.Data)
		}
		if text > MaxApplyText {
			return nil, refuseApply(ErrApplyTooLarge, "")
		}
		if f.File != "" {
			id, n, err := blobOfFile(f.File)
			if err != nil {
				return nil, err
			}
			f.blob, size = id, n
		} else {
			f.blob = gitstore.BlobID(f.Data)
		}
		if err := by.checkFileSize(named, size, 0); err != nil {
			// A file already over the limit may get smaller.
			had := int64(len(f.wasText))
			if f.from != "" && f.wasText == nil {
				was, serr := repo.BlobSizes(ctx, []string{f.was})
				if serr != nil {
					return nil, err
				}
				had = was[f.was]
			}
			if by.checkFileSize(named, size, had) != nil {
				return nil, err
			}
		}
		out = append(out, f)
	}
	if text > MaxApplyText {
		return nil, refuseApply(ErrApplyTooLarge, "")
	}
	for p := range puts {
		for q := path.Dir(p); q != "."; q = path.Dir(q) {
			if puts[q] {
				return nil, refuseApply(ErrApplyPath, p) // a file and a folder of one name
			}
		}
	}
	return out, nil
}

var emptyBlob = gitstore.BlobID(nil)

// keptFolder is the folder that the file at p keeps while it has no page
// (CreateFolder). It is the one hidden file a device may send. The application makes
// it empty; a text that somebody has written into it moves with the folder.
func keptFolder(p string) (dir string, ok bool) {
	dir, ok = strings.CutSuffix(p, "/.gitkeep")
	return dir, ok && dir != ""
}

// onlyKeeps says whether a file of this content at p says no more than that its
// folder is there.
func onlyKeeps(p, blob string) bool {
	_, ok := keptFolder(p)
	return ok && blob == emptyBlob
}

// blobOfFile is the blob id and the size of a file, read once in a fixed
// amount of memory.
func blobOfFile(name string) (string, int64, error) {
	f, err := osfile.Open(name)
	if err != nil {
		return "", 0, err
	}
	defer f.Close()
	fi, err := f.Stat()
	if err != nil {
		return "", 0, err
	}
	if !fi.Mode().IsRegular() {
		return "", 0, fmt.Errorf("%s is not a file", name)
	}
	id, err := gitstore.BlobIDFrom(f, fi.Size())
	return id, fi.Size(), err
}

// digestOf is what a change says, whatever the order and the words it says it
// in: of each file the page, where it is and its content, or that it is gone, and
// what it comes from. Attachments are left out: where the space keeps them can change
// between a change and its repeat, and the caller takes them out of the one and not of
// the other (ErrApplyAssets).
func digestOf(files []*applyFile) string {
	of := make([]string, 0, len(files))
	for _, f := range files {
		if strings.HasPrefix(f.Path, AssetsDir+"/") {
			continue
		}
		p := []string{f.Page, f.Path, f.blob}
		if f.Delete {
			p = []string{f.Page, "", ""} // the path is the base's
		}
		if b := f.Base; b != nil {
			p = append(p, b.Commit, b.Path, f.was, b.Change)
		}
		var line strings.Builder
		for _, v := range p {
			fmt.Fprintf(&line, "%d:%s,", len(v), v)
		}
		of = append(of, line.String())
	}
	slices.Sort(of)
	return fmt.Sprintf("%x", sha256.Sum256([]byte(strings.Join(of, "\n"))))
}

func inHistory(ctx context.Context, repo gitstore.Repository, tip string, commits []string) (map[string]bool, error) {
	if tip == "" || len(commits) == 0 {
		return map[string]bool{}, nil
	}
	return repo.InHistory(ctx, tip, commits)
}

// baseCommits are the commits the files come from, each once.
func baseCommits(files []*applyFile) []string {
	var out []string
	for _, f := range files {
		if f.Base != nil {
			out = append(out, f.Base.Commit)
		}
	}
	return uniq(out)
}

// basesOutside notes which commits of the bases are not in the history before the
// lock, and one that is.
func basesOutside(ctx context.Context, repo gitstore.Repository, c *applyChange) error {
	commits := baseCommits(c.files)
	in, err := inHistory(ctx, repo, c.upTo, commits)
	if err != nil {
		return err
	}
	c.since, c.outside = "", map[string]bool{}
	for _, commit := range commits {
		if !in[commit] {
			c.outside[commit] = true
		} else if c.since == "" {
			c.since = commit
		}
	}
	return nil
}

// checkBases checks that every file was at its base what the change says, and
// names all of those that were not. Of a base outside the history before the lock
// applyLocked decides, once the head cannot move.
func (s *Space) checkBases(ctx context.Context, repo gitstore.Repository, c *applyChange) error {
	paths := map[string][]string{}
	var ofChanges []string
	for _, f := range c.files {
		switch {
		case f.Base == nil || c.outside[f.Base.Commit]:
		case f.Base.Change == "":
			paths[f.Base.Commit] = append(paths[f.Base.Commit], f.from)
		default:
			ofChanges = append(ofChanges, f.Base.Commit)
		}
	}
	had, err := repo.BlobsIn(ctx, paths)
	if err != nil {
		return err
	}
	made := map[string]string{} // the change that made a commit
	if len(ofChanges) > 0 {
		if made, err = repo.Trailers(ctx, OfflineTrailer, uniq(ofChanges)); err != nil {
			return err
		}
	}
	c.bad = map[*applyFile]bool{}
	for _, f := range c.files {
		if b := f.Base; b != nil && !c.outside[b.Commit] {
			if b.Change != "" && made[b.Commit] != b.Change || b.Change == "" && had[b.Commit][f.from] != f.was {
				c.bad[f] = true
			}
		}
	}
	if len(c.bad) == 0 || len(c.outside) > 0 {
		return nil
	}
	return basesError(c.files, func(f *applyFile) bool { return c.bad[f] })
}

func basesError(files []*applyFile, bad func(*applyFile) bool) error {
	e := &BasesError{}
	for _, f := range files {
		if f.Base != nil && bad(f) {
			e.Files = append(e.Files, f.ApplyFile)
		}
	}
	return e
}

// basesInHistory names the files whose base cannot be used, when the commits of
// some are not in the history of head.
func basesInHistory(ctx context.Context, repo gitstore.Repository, c *applyChange, head string) error {
	commits := baseCommits(c.files)
	in, err := inHistory(ctx, repo, head, commits)
	if err != nil {
		return err
	}
	if !slices.ContainsFunc(commits, func(commit string) bool { return !in[commit] }) {
		return nil
	}
	return basesError(c.files, func(f *applyFile) bool { return c.bad[f] || !in[f.Base.Commit] })
}

// blobsAt is the blob id of each of these files in a commit, those it does not
// have left out: a few by name, many with one listing of the tree.
func blobsAt(ctx context.Context, repo gitstore.Repository, commit string, paths []string) (map[string]string, error) {
	const few = 8
	at := make(map[string]string, len(paths))
	paths = uniq(paths)
	if len(paths) <= few {
		missing := false
		for _, p := range paths {
			id, err := repo.BlobIDAt(ctx, commit, p)
			if errors.Is(err, gitstore.ErrNoSuchFile) {
				missing = true // or git could not be asked: the listing says which
				continue
			} else if err != nil {
				return nil, err
			}
			at[p] = id
		}
		if !missing {
			return at, nil
		}
	}
	es, err := repo.ListTreeUnder(ctx, commit, ".")
	if err != nil {
		return nil, err
	}
	want := make(map[string]bool, len(paths))
	for _, p := range paths {
		want[p] = true
	}
	for _, e := range es {
		if want[e.Path] {
			at[e.Path] = e.ID
		}
	}
	return at, nil
}

// needBases is an apply that found, under the lock, that it needs the text the
// base had of files that changed (ids), or what earlier changes left at the paths
// where pages are now (at, by commit). Both are read without the lock, for as
// long as somebody waits for the answer.
type needBases struct {
	ids []string
	at  map[string][]string
}

func (e *needBases) Error() string { return "the base has to be read first" }

// readPlaces notes in c.places what these commits have at these paths, "" for
// nothing.
func (c *applyChange) readPlaces(ctx context.Context, repo gitstore.Repository, at map[string][]string) error {
	if len(at) == 0 {
		return nil
	}
	got, err := repo.BlobsIn(ctx, at)
	if err != nil {
		return err
	}
	for commit, paths := range at {
		if c.places[commit] == nil {
			c.places[commit] = map[string]string{}
		}
		for _, p := range paths {
			c.places[commit][p] = got[commit][p]
		}
	}
	return nil
}

// placesOfChanges reads, of the pages that come from an earlier change and are
// elsewhere now, what that change left there. Where they are is asked again under
// the lock (mergePages).
func (s *Space) placesOfChanges(ctx context.Context, repo gitstore.Repository, c *applyChange) error {
	at := map[string][]string{}
	for _, f := range c.files {
		if !f.page || f.Base == nil || f.Base.Change == "" {
			continue
		}
		if p, ok := s.idx.PathByID(f.Page); ok && p != f.from {
			at[f.Base.Commit] = append(at[f.Base.Commit], p)
		}
	}
	return c.readPlaces(ctx, repo, at)
}

// loadBases reads the text the base had of the pages that are not that now, and
// checks that each was the page it is said to have been: with another's text
// for its base, a page would be taken for that one's next version, and the
// other would be gone.
func (s *Space) loadBases(ctx context.Context, repo gitstore.Repository, files []*applyFile, into map[string][]byte) error {
	var ids []string
	unread := []*applyFile{}
	check := func(f *applyFile, text []byte) error {
		if id := page.Parse(text).Meta().ID(); id != f.Page && (id != "" || f.keeps()) { // "": it got its id with the change
			return refuseApply(ErrApplyPage, f.Path)
		}
		return nil
	}
	for _, f := range files {
		if !f.page || f.from == "" || f.wasText != nil {
			continue
		}
		if data, _, err := s.readFile(f.from); err == nil && gitstore.BlobID(data) == f.was {
			if err := check(f, data); err != nil {
				return err
			}
			continue
		}
		ids = append(ids, f.was)
		unread = append(unread, f)
	}
	if err := s.readBases(ctx, repo, ids, into); err != nil {
		return err
	}
	for _, f := range unread {
		if err := check(f, into[f.was]); err != nil {
			return err
		}
	}
	return nil
}

func (s *Space) readBases(ctx context.Context, repo gitstore.Repository, ids []string, into map[string][]byte) error {
	if len(ids) == 0 {
		return nil
	}
	ids = uniq(ids)
	if err := s.haveBlobs(ctx, repo, ids); err != nil {
		return err
	}
	got, err := repo.ReadBlobsByID(ctx, ids)
	if err != nil {
		return err
	}
	for id, data := range got {
		into[id] = data
	}
	return nil
}

// haveBlobs fetches those of the contents that a clone left out.
func (s *Space) haveBlobs(ctx context.Context, repo gitstore.Repository, ids []string) error {
	if r := s.rem.Load(); r != nil && r.partial.Load() {
		if ps, ok := gitstore.Partial(repo); ok {
			return ps.EnsureBlobs(ctx, ids, s.blobFetcher(&r.pstate))
		}
	}
	return nil
}

// checkMovedText holds the texts of a change to the limit with those of the pages
// that are sent without one, because they were only moved: those are read too.
func (s *Space) checkMovedText(ctx context.Context, repo gitstore.Repository, files []*applyFile, limit int) error {
	text := int64(0)
	var ids []string
	for _, f := range files {
		if f.page {
			text += int64(len(f.Data) + len(f.wasText))
			if f.keeps() && f.wasText == nil {
				ids = append(ids, f.was)
			}
		}
	}
	if len(ids) == 0 {
		return nil
	}
	sizes, err := repo.BlobSizes(ctx, uniq(slices.Clone(ids)))
	if err != nil {
		return err
	}
	for _, id := range ids {
		text += sizes[id]
	}
	if text > int64(limit) {
		return refuseApply(ErrApplyTooLarge, "")
	}
	return nil
}
