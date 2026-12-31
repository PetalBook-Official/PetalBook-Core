package space

import (
	"context"
	"errors"
	"io/fs"
	"path"
	"slices"

	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
)

// maxProblemPages bounds the files that are not pages ReferencedAttachments reads.
const maxProblemPages = 100_000

// ReferencedAttachments are the files under assets/ (paths from the root of the
// space) the pages of the space name, and its drafts, as they write them (see
// index.WrittenAssetRefs), one for each file, sorted. It is for a caller that
// no longer has a listing of the files. It waits for a build of the index under
// way; an index that cannot be had is an *UnavailableError.
func (s *Space) ReferencedAttachments(ctx context.Context) ([]string, error) {
	const no = "The space's index could not be brought up to date. Try again"
	s.idx.WaitSync()
	if !s.resyncNow() {
		return nil, unavailable(nil, no)
	}
	release, ok := s.idx.HoldSyncs()
	if !ok {
		return nil, unavailable(nil, no)
	}
	defer release()
	paths, err := s.idx.ReferringPages()
	if err != nil {
		return nil, unavailable(err, no)
	}
	problems, _, err := s.idx.ProblemPaths(maxProblemPages)
	if err != nil {
		return nil, unavailable(err, no)
	}
	var out []string
	seen := map[string]bool{}
	add := func(rel string) {
		if key := index.RefKey(rel); !seen[key] {
			seen[key] = true
			out = append(out, rel)
		}
	}
	for _, p := range append(paths, problems...) {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		data, _, err := s.readFile(p)
		if errors.Is(err, fs.ErrNotExist) || errors.Is(err, ErrNotFound) {
			continue
		} else if err != nil {
			return nil, err
		}
		doc := page.Parse(data)
		folder := path.Dir(p)
		if folder == "." {
			folder = ""
		}
		for _, rel := range index.WrittenAssetRefs(doc.Body, doc.Meta().Cover(), folder) {
			add(rel)
		}
	}
	drafts, err := s.draftRefs(ctx)
	if err != nil {
		return nil, err
	}
	for _, rel := range drafts {
		// A draft's references are guesses too: only what reads as a file name.
		for _, named := range index.WrittenAssetRefs(rel, "", "") {
			if named == rel {
				add(rel)
			}
		}
	}
	slices.Sort(out)
	return out, nil
}
