package space

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/index"
)

// The last editor of a page (who made the newest commit that changed its file,
// and when) is kept in the page's row of the index, so that opening a page or
// showing its menu asks Git nothing. It gets there in two ways:
//
//   - a commit this server makes tells the index at once, from the author it
//     made the commit for (noteEditor): no git call at all;
//   - a commit made any other way (by someone else and pulled, outside
//     PetalBook, or before the index was made) is read from the history by
//     fillEditors, with one `git log` for all the pages, from where the last
//     read stopped.

// pageEditor is the last editor of the page at a path, nil when none is known.
func (s *Space) pageEditor(rel string) (*index.Editor, error) {
	e, ok, err := s.idx.EditorOf(rel)
	if err != nil || !ok {
		return nil, err
	}
	return &e, nil
}

// noteEditor records that by committed the paths at a time.
func (s *Space) noteEditor(by string, at time.Time, paths []string) {
	if by == "" || len(paths) == 0 {
		return
	}
	m := make(map[string]index.Editor, len(paths))
	for _, p := range paths {
		if isPagePath(p) {
			m[p] = index.Editor{Name: by, At: at}
		}
	}
	if err := s.idx.SetEditors(m); err != nil {
		s.log.Warn("could not record who last edited pages", "error", err)
	}
}

// fillEditors reads the last editors of the pages from the history, when the
// history has moved since they were last read (what a rebuild of the index, a
// pull and a commit made outside PetalBook leave to do). A new index reads the
// whole history with one `git log`, which stops as soon as every page has been
// seen; after that only the commits since the last read are looked at. It runs
// at start-up, after a rebuild and after a pull, never when a page is opened.
// An unchanged space costs two file reads and no git process.
func (s *Space) fillEditors() {
	dirs := s.cm.git.dirs
	mark := logMark(dirs.git)
	commit, seen, err := s.idx.EditorsMark()
	if err != nil {
		s.log.Warn("could not read where the last editors were read to", "error", err)
		return
	}
	if commit != "" && mark != "" && seen == mark {
		return // the history has not moved
	}
	if commit == "" && unborn(dirs) {
		return // nothing committed yet
	}
	ctx, cancel := context.WithTimeout(s.ctx, 2*time.Minute)
	defer cancel()
	repo := s.cm.git.r()
	pages, err := s.idx.PagePaths()
	if err != nil {
		s.log.Warn("could not list the pages to read their last editors", "error", err)
		return
	}
	read := func(rng string, all bool) (map[string]gitstore.Edit, string, error) {
		var enough func(int) bool
		if all {
			// Every page seen: the older history cannot change any of them.
			enough = func(found int) bool { return found >= len(pages) }
		}
		return repo.LastEdits(ctx, rng, func(p string) bool { return pages[p] }, enough)
	}
	var got map[string]gitstore.Edit
	var tip string
	err = errors.New("no mark")
	if commit != "" {
		got, tip, err = read(commit+"..HEAD", false)
	}
	if err != nil {
		// A new index, or a history that was rewritten under the last read.
		got, tip, err = read("HEAD", true)
	}
	if err != nil {
		s.log.Warn("could not read who last edited the pages", "error", err)
		return
	}
	if tip == "" {
		tip = commit // no commit since the last read
	}
	if tip == "" {
		return
	}
	m := make(map[string]index.Editor, len(got))
	for p, e := range got {
		m[p] = index.Editor{Name: e.Name, At: e.At}
	}
	if err := s.idx.SetEditors(m); err != nil {
		s.log.Warn("could not record who last edited pages", "error", err)
		return
	}
	if err := s.idx.SetEditorsMark(tip, mark); err != nil {
		s.log.Warn("could not record where the last editors were read to", "error", err)
	}
}

// logMark changes whenever the history of the work tree gets a commit: the
// size and the time of its reflog. "" when there is none.
func logMark(gitDir string) string {
	fi, err := os.Stat(filepath.Join(gitDir, "logs", "HEAD"))
	if err != nil {
		return ""
	}
	return fmt.Sprintf("%d:%d", fi.Size(), fi.ModTime().UnixNano())
}

// unborn reports whether the branch HEAD names has no commit yet, from the
// files alone. When in doubt (a detached HEAD, packed references) it says no
// and git is asked.
func unborn(d gitDirs) bool {
	b, err := os.ReadFile(filepath.Join(d.git, "HEAD"))
	if err != nil {
		return false
	}
	ref, ok := strings.CutPrefix(strings.TrimSpace(string(b)), "ref: ")
	if !ok {
		return false
	}
	for _, p := range []string{filepath.Join(d.common, filepath.FromSlash(ref)), filepath.Join(d.common, "packed-refs")} {
		if _, err := os.Stat(p); err == nil {
			return false
		}
	}
	return true
}
