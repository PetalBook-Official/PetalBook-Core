package space

// What an apply checks before it takes the lock: the request by itself, and
// what it says its files come from.

import (
	"context"
	"errors"
	"fmt"
	"path"
	"strings"
	"unicode/utf8"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

// checkApply checks everything about the request that does not depend on what
// the space has.
func (s *Space) checkApply(ctx context.Context, by Author, repo gitstore.Store, files []ApplyFile) ([]*applyFile, error) {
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

// checkBases checks that every file was at its base what the change says, and
// names all of those that were not. What is in the history is looked at here
// for the head before the lock; applyLocked does it again when that moved.
func (s *Space) checkBases(ctx context.Context, repo gitstore.Store, c *applyChange) error {
	of := map[string][]*applyFile{}
	for _, f := range c.files {
		if f.Base != nil {
			of[f.Base.Commit] = append(of[f.Base.Commit], f)
		}
	}
	bad := map[*applyFile]bool{}
	aside := map[string]bool{}
	for commit, files := range of {
		if err := needCommit(ctx, repo, commit); errors.Is(err, ErrBaseUnknown) {
			for _, f := range files {
				bad[f] = true
			}
			continue
		} else if err != nil {
			return err
		}
		if in, err := repo.IsAncestor(ctx, commit, c.upTo); err != nil {
			return err
		} else if !in {
			aside[commit] = true
		}
		var paths []string
		made := map[string]bool{} // the changes said to have made the commit
		for _, f := range files {
			if f.Base.Change == "" {
				paths = append(paths, f.from)
			} else {
				made[f.Base.Change] = true
			}
		}
		for change := range made {
			at, err := findApplied(ctx, repo, change, repo.CommitOf(ctx, commit+"^"), commit)
			if err != nil {
				return err
			}
			made[change] = at == commit
		}
		had, err := blobsAt(ctx, repo, commit, paths)
		if err != nil {
			return err
		}
		for _, f := range files {
			if ch := f.Base.Change; ch != "" && !made[ch] || ch == "" && had[f.from] != f.was {
				bad[f] = true
			}
		}
	}
	c.aside = len(aside) > 0
	if len(bad) == 0 {
		return nil
	}
	return basesError(c.files, func(f *applyFile) bool { return bad[f] || aside[f.Base.Commit] })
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

// basesInHistory names the files whose base is not in the history of head.
func basesInHistory(ctx context.Context, repo gitstore.Store, files []*applyFile, head string) error {
	in := map[string]bool{}
	all := true
	for _, f := range files {
		if f.Base == nil {
			continue
		}
		if _, asked := in[f.Base.Commit]; asked {
			continue
		}
		is, err := repo.IsAncestor(ctx, f.Base.Commit, head)
		if err != nil {
			return err
		}
		in[f.Base.Commit] = is
		all = all && is
	}
	if all {
		return nil
	}
	return basesError(files, func(f *applyFile) bool { return !in[f.Base.Commit] })
}

// blobsAt is the blob id of each of these files in a commit, those it does not
// have left out: a few by name, many with one listing of the tree.
func blobsAt(ctx context.Context, repo gitstore.Store, commit string, paths []string) (map[string]string, error) {
	const few = 16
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
// base had of files that changed.
type needBases struct{ ids []string }

func (e *needBases) Error() string { return "the text of the base has to be read first" }

// loadBases reads the text the base had of the pages that are not that now, and
// checks that each was the page it is said to have been: with another's text
// for its base, a page would be taken for that one's next version, and the
// other would be gone.
func (s *Space) loadBases(ctx context.Context, repo gitstore.Store, files []*applyFile, into map[string][]byte) error {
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

func (s *Space) readBases(ctx context.Context, repo gitstore.Store, ids []string, into map[string][]byte) error {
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
func (s *Space) haveBlobs(ctx context.Context, repo gitstore.Store, ids []string) error {
	if r := s.rem.Load(); r != nil && r.partial.Load() {
		if ps, ok := gitstore.Partial(repo); ok {
			return ps.EnsureBlobs(ctx, ids, s.blobFetcher(&r.pstate))
		}
	}
	return nil
}
