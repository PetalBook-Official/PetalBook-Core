package space

// What a device is told about its change: where each of its files is in the
// commit that holds the change, and with which content. It is read from that
// commit, also for the apply that just made it, so that a device that asks again
// because the answer was lost gets the same one.

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"path"
	"slices"
	"strings"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
)

// AppliedFile is a file of a change as it is in the commit that holds it.
type AppliedFile struct {
	Page string // the id, as it was sent
	// Path and Blob are where the file is and its blob id. The path is not the
	// one that was asked for when that was taken, or when others moved the page.
	// Of a file that is not a page and that both sides changed, they are the
	// device's copy.
	Path, Blob string
	// Deleted says that the commit does not have the file: the device deleted
	// it, or others did and the device had not changed it.
	Deleted bool
	// Text is the content of a page that is not what the device sent, nil for
	// one that is.
	Text []byte
}

// answerApply fills in what the result says about the commit. pl is the plan
// the commit was made from, nil for one that was made earlier.
func (s *Space) answerApply(ctx context.Context, repo gitstore.Repository, c *applyChange, pl *applyPlan, res *ApplyResult) error {
	if len(c.files) == 0 {
		return nil
	}
	fail := func(err error) error {
		return fmt.Errorf("the change was made, and what it came to could not be read: %w", err)
	}
	var raw []gitstore.RawChange
	if parent := repo.CommitOf(ctx, res.Commit+"^"); parent != "" {
		var err error
		if raw, err = repo.DiffRaw(ctx, parent, res.Commit); err != nil {
			return fail(err)
		}
	}
	res.Written = len(raw)
	a := &answer{s: s, repo: repo, commit: res.Commit, texts: map[string][]byte{}}
	if err := a.pages(ctx, c.files, pl, raw, res); err != nil {
		return fail(err)
	}
	return nil
}

type answer struct {
	s      *Space
	repo   gitstore.Repository
	commit string
	texts  map[string][]byte // by blob id
}

// read reads the texts of blobs that are not read yet.
func (a *answer) read(ctx context.Context, ids []string) error {
	var need []string
	for _, id := range ids {
		if _, ok := a.texts[id]; !ok && id != "" {
			need = append(need, id)
		}
	}
	return a.s.readBases(ctx, a.repo, need, a.texts)
}

func (a *answer) idOf(blob string) string { return page.Parse(a.texts[blob]).Meta().ID() }

func (a *answer) pages(ctx context.Context, files []*applyFile, pl *applyPlan, raw []gitstore.RawChange, res *ApplyResult) error {
	// Where a file may be: where the plan put it; or, for a commit made
	// earlier, where it was, where it was wanted, where it is today, and what
	// the commit wrote.
	may := make([][]string, len(files))
	var paths []string
	var places map[string]string // what the commit says itself
	if pl == nil {
		said, err := a.repo.Trailers(ctx, pagesTrailer, []string{a.commit})
		if err != nil {
			return err
		}
		if t := said[a.commit]; t != "" {
			if err := json.Unmarshal([]byte(t), &places); err != nil {
				return err
			}
		}
	}
	for i, f := range files {
		p, said := places[f.Page]
		switch {
		case f.page && said:
			if p != "" {
				may[i] = []string{p}
			}
		case pl != nil && f.page:
			if p := pl.pageAt[f.Page]; p != "" {
				may[i] = []string{p}
			}
		case pl != nil:
			if p := pl.fileAt[f]; p != "" {
				may[i] = []string{p}
			} else if f.Delete {
				may[i] = []string{f.from}
			}
		case f.page:
			at, _ := a.s.idx.PathByID(f.Page)
			for _, p := range []string{f.Path, f.from, at} {
				if p != "" {
					may[i] = append(may[i], p)
				}
			}
		case f.Delete:
			may[i] = []string{f.from}
		default:
			may[i] = []string{f.Path}
			paths = append(paths, f.from, conflictFilePath(f.Path, f.blob))
		}
		paths = append(paths, may[i]...)
	}
	paths = slices.DeleteFunc(paths, func(p string) bool { return p == "" })
	in, err := blobsAt(ctx, a.repo, a.commit, paths)
	if err != nil {
		return err
	}
	// A page is found by its id: the texts that are not those the device sent
	// have to be read for it.
	sent := map[string]string{} // the page of a content that was sent
	for _, f := range files {
		if f.page && f.blob != "" && f.Page != "" {
			sent[f.blob] = f.Page
		}
	}
	idOf := func(blob string) string {
		if id := sent[blob]; id != "" {
			return id
		}
		return a.idOf(blob)
	}
	var want []string
	for i, f := range files {
		for _, p := range may[i] {
			if f.page && sent[in[p]] == "" {
				want = append(want, in[p])
			}
		}
	}
	if pl == nil {
		for _, c := range raw {
			if !zeroID(c.NewID) {
				if isPagePath(c.New) {
					want = append(want, c.NewID)
				}
			}
			if zeroID(c.NewID) && isPagePath(c.Old) {
				want = append(want, c.OldID)
			}
		}
	}
	if err := a.read(ctx, want); err != nil {
		return err
	}
	wrote := map[string]string{} // the pages the commit wrote, by id
	gone := map[string]bool{}    // and those it took from a path
	for _, c := range raw {
		if pl != nil {
			break
		}
		if !zeroID(c.NewID) && isPagePath(c.New) {
			wrote[a.idOf(c.NewID)] = c.New
			in[c.New] = c.NewID
		} else if zeroID(c.NewID) && isPagePath(c.Old) {
			gone[a.idOf(c.OldID)] = true
		}
	}
	res.Files = make([]AppliedFile, len(files))
	lost := map[string]int{}   // pages that are nowhere yet
	given := map[string]bool{} // paths that other files of the change have
	for i, f := range files {
		r := &res.Files[i]
		*r = AppliedFile{Page: f.Page, Path: f.Path, Deleted: true}
		at := ""
		if _, said := places[f.Page]; pl == nil && f.page && f.Delete && !said && gone[f.Page] && wrote[f.Page] == "" {
			continue // the commit took it out; what else has its id is another file
		}
		for _, p := range may[i] {
			if in[p] != "" && at == "" && (!f.page || idOf(in[p]) == f.Page) {
				at = p
			}
		}
		if !f.page && pl == nil && !f.Delete {
			at = besides(f, at, raw, in, given)
			given[at] = true
		}
		if _, said := places[f.Page]; at == "" && f.page && f.Page != "" && !said {
			at = wrote[f.Page]
			if at == "" && (pl == nil && !gone[f.Page] || pl != nil && pl.pageAt[f.Page] != "") {
				lost[f.Page] = i
			}
		}
		if at != "" {
			r.Path, r.Blob, r.Deleted = at, in[at], false
		}
	}
	if err := a.search(ctx, lost, res.Files); err != nil {
		return err
	}
	want = want[:0]
	for i, f := range files {
		if r := res.Files[i]; f.page && !r.Deleted && r.Blob != f.blob {
			want = append(want, r.Blob)
		}
	}
	if err := a.read(ctx, want); err != nil {
		return err
	}
	for i, f := range files {
		if r := &res.Files[i]; f.page && !r.Deleted && r.Blob != f.blob {
			r.Text = a.texts[r.Blob]
		}
	}
	if pl == nil {
		a.copies(files, wrote, in, res)
	}
	return nil
}

// besides is where a repeated change that made the commit left f, which is no
// page: at, or a name next to that when there is something else at it. raw is what
// the commit changed, and given are the names earlier files of the change have.
func besides(f *applyFile, at string, raw []gitstore.RawChange, in map[string]string, given map[string]bool) string {
	text := f.blob
	if f.was == f.blob {
		// The device changed nothing in it: what the others had there was kept,
		// or moved to where the device wants it.
		if f.from == f.Path {
			return at
		}
		for _, c := range raw {
			if c.Old == f.from && !zeroID(c.OldID) {
				text = c.OldID
			}
		}
	} else if p := conflictFilePath(f.Path, f.blob); in[at] != text && in[p] == text {
		return p // made now, or by an earlier change that sent the same
	}
	if in[at] == text {
		return at
	}
	stem := strings.TrimSuffix(path.Base(f.Path), path.Ext(f.Path))
	found := ""
	for _, c := range raw {
		if c.NewID != text || given[c.New] || path.Ext(c.New) != path.Ext(f.Path) || at != "" && path.Dir(c.New) != path.Dir(f.Path) {
			continue
		}
		if like := strings.HasPrefix(path.Base(c.New), stem); like || found == "" {
			found, in[c.New] = c.New, c.NewID
			if like {
				break // the name it asked for, with a number
			}
		}
	}
	if found != "" {
		return found
	}
	return at
}

// search looks for pages in all of the commit: those a repeated change found
// where others had put them, and that were moved again since. It is rare, and
// may read every page.
func (a *answer) search(ctx context.Context, lost map[string]int, out []AppliedFile) error {
	if len(lost) == 0 {
		return nil
	}
	found, err := a.s.pagesIn(ctx, a.repo, a.commit, slices.Collect(maps.Keys(lost)))
	if err != nil {
		return err
	}
	for id, e := range found {
		r := &out[lost[id]]
		r.Path, r.Blob, r.Deleted = e.Path, e.ID, false
	}
	return nil
}

// copies names the conflict copies that the commit of a repeated change made.
func (a *answer) copies(files []*applyFile, wrote, in map[string]string, res *ApplyResult) {
	named := map[string]bool{}
	for _, c := range res.Conflicts {
		named[c.CopyID] = true
	}
	of := map[string]AppliedFile{}
	for i, f := range files {
		if f.page {
			of[f.Page] = res.Files[i]
		}
	}
	for _, id := range slices.Sorted(maps.Keys(wrote)) {
		if _, mine := of[id]; mine || named[id] {
			continue
		}
		p := wrote[id]
		if first, ok := of[page.Parse(a.texts[in[p]]).Meta().String(page.ConflictOfKey)]; ok && first.Page != "" {
			res.Conflicts = append(res.Conflicts, merge.Conflict{Kind: merge.KindBody, ID: first.Page, Path: first.Path, CopyID: id, CopyPath: p})
		}
	}
	if len(res.FileConflicts) > 0 {
		return
	}
	has := map[string]bool{}
	for _, r := range res.Files {
		has[r.Path] = has[r.Path] || !r.Deleted
	}
	for i, f := range files {
		r := res.Files[i]
		if f.page || f.Delete || r.Deleted {
			continue
		}
		p := f.Path
		if f.from != "" && in[f.from] != "" && !has[f.from] {
			p = f.from // the device moved it, and the one others changed stayed
		}
		if r.Path != p {
			res.FileConflicts = append(res.FileConflicts, FileConflict{Path: p, CopyPath: r.Path})
		}
	}
}

// pagesIn finds pages in a commit by their ids: where the index has them, else
// by reading every page there.
func (s *Space) pagesIn(ctx context.Context, repo gitstore.Repository, commit string, ids []string) (map[string]gitstore.TreeEntry, error) {
	found := map[string]gitstore.TreeEntry{}
	want := map[string]bool{}
	at := map[string]string{}
	for _, id := range ids {
		want[id] = true
		if p, ok := s.idx.PathByID(id); ok {
			at[p] = id
		}
	}
	es, err := repo.ListTree(ctx, commit)
	if err != nil {
		return nil, err
	}
	es = slices.DeleteFunc(es, func(e gitstore.TreeEntry) bool { return e.Type != "blob" || !ordinary(e.Mode) || !isPagePath(e.Path) })
	look := func(es []gitstore.TreeEntry) error {
		for part := range slices.Chunk(es, 500) {
			if len(want) == 0 {
				return nil
			}
			blobs := make([]string, len(part))
			for i, e := range part {
				blobs[i] = e.ID
			}
			texts := map[string][]byte{}
			if err := s.readBases(ctx, repo, blobs, texts); err != nil {
				return err
			}
			for _, e := range part {
				if id := page.Parse(texts[e.ID]).Meta().ID(); want[id] {
					found[id] = e
					delete(want, id)
				}
			}
		}
		return nil
	}
	var first []gitstore.TreeEntry
	for _, e := range es {
		if at[e.Path] != "" {
			first = append(first, e)
		}
	}
	if err := look(first); err != nil {
		return nil, err
	}
	return found, look(es)
}

// ordinary reports whether Git's mode is that of a file, not of a link or of
// another repository.
func ordinary(mode string) bool { return mode == "100644" || mode == "100755" || mode == "100664" }

// secondFiles are the other files in a commit with the ids of the pages that were
// found there (pagesIn), as far as the index knows them.
func (s *Space) secondFiles(ctx context.Context, repo gitstore.Repository, commit string, found map[string]gitstore.TreeEntry) ([]gitstore.TreeEntry, error) {
	of := map[string]string{} // the ids, by path
	for id, e := range found {
		ps, err := s.idx.PathsByID(id)
		if err != nil {
			return nil, err
		}
		for _, p := range ps {
			if p != e.Path {
				of[p] = id
			}
		}
	}
	if len(of) == 0 {
		return nil, nil
	}
	es, err := repo.ListTree(ctx, commit)
	if err != nil {
		return nil, err
	}
	var blobs []string
	es = slices.DeleteFunc(es, func(e gitstore.TreeEntry) bool { return of[e.Path] == "" || e.Type != "blob" || !ordinary(e.Mode) })
	for _, e := range es {
		blobs = append(blobs, e.ID)
	}
	texts := map[string][]byte{}
	if err := s.readBases(ctx, repo, blobs, texts); err != nil {
		return nil, err
	}
	return slices.DeleteFunc(es, func(e gitstore.TreeEntry) bool { return page.Parse(texts[e.ID]).Meta().ID() != of[e.Path] }), nil
}
