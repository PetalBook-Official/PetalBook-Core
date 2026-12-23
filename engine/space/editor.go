package space

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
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
	if f := s.committed.Load(); f != nil && len(paths) > 0 {
		(*f)(paths)
	}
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

// editorsRun is the background read of the last editors: one at a time, and a
// request that comes while one runs makes it run once more when it is done.
type editorsRun struct {
	mu      sync.Mutex
	running bool
	again   bool
	wg      sync.WaitGroup
}

// wait returns when no read is running. The space's context has been canceled
// before Close calls it, which stops git, and a read is not started after.
func (r *editorsRun) wait() { r.wg.Wait() }

// editorsHook, a test's, is called with the root of a space at the start of
// each read (in the background), before it asks git.
var editorsHook atomic.Pointer[func(root string, ctx context.Context)]

// waitEditors, for tests: returns when the read that is running, and the one
// it was asked to repeat, are done.
func (s *Space) waitEditors() { s.editors.wait() }

// fillEditors asks for the last editors to be read from the history, in the
// background (see readEditors). It never waits for the read, so it never delays
// opening a space or a rebuild. Requests are coalesced: while a read runs, any
// number of requests make it repeat once.
func (s *Space) fillEditors() {
	r := &s.editors
	r.mu.Lock()
	defer r.mu.Unlock()
	if s.ctx.Err() != nil {
		return // the space is closing
	}
	if r.running {
		r.again = true
		return
	}
	r.running = true
	r.wg.Add(1)
	go func() {
		defer r.wg.Done()
		for {
			s.readEditors()
			r.mu.Lock()
			if r.again && s.ctx.Err() == nil {
				r.again = false
				r.mu.Unlock()
				continue
			}
			r.running, r.again = false, false
			r.mu.Unlock()
			return
		}
	}()
}

// readEditors reads the last editors of the pages from the history, when the
// history has moved since they were last read (what a rebuild of the index, a
// pull and a commit made outside PetalBook leave to do). A new index reads the
// whole history with one `git log`, which stops as soon as every page has been
// seen; after that only the commits since the last read are looked at. An
// unchanged space costs two file reads and no git process.
func (s *Space) readEditors() {
	if f := editorsHook.Load(); f != nil {
		(*f)(s.root, s.ctx)
	}
	if s.ctx.Err() != nil {
		return
	}
	repo, err := s.cm.git.versions()
	if err != nil {
		return // no history to read them from
	}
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

// OnCommitted sets what is told the paths of every commit the space makes (the
// background committer's, and the ones pushed in a space that follows a remote):
// the server keeps the rendering of public pages current with it. f runs on the
// committing goroutine, with no lock of the space's held, and must return
// quickly. nil removes it.
func (s *Space) OnCommitted(f func(paths []string)) {
	if f == nil {
		s.committed.Store(nil)
		return
	}
	s.committed.Store(&f)
}
