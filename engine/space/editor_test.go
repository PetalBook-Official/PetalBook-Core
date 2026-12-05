package space

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/engine/index"
)

// whoLast is the last editor the page names, "" when it names none.
func whoLast(t *testing.T, s *Space, id string) string {
	t.Helper()
	p, err := s.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if p.LastEditor == nil {
		return ""
	}
	return p.LastEditor.Name
}

func gitAs(t *testing.T, dir, name string, args ...string) {
	t.Helper()
	git(t, dir, append([]string{"-c", "user.name=" + name, "-c", "user.email=" + strings.ToLower(name) + "@example.test"}, args...)...)
}

func TestAPageNamesItsLastEditorOnceCommitted(t *testing.T) {
	t.Parallel()
	needGit(t)
	root := t.TempDir()
	s := openTwoAuthors(t, root)
	s.Flush()
	p := mustCreateAs(t, s, ann, "Alpha")
	if got := whoLast(t, s, p.ID); got != "" {
		t.Fatalf("before the commit the page names %q", got)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get(p.ID)
	if err != nil || got.LastEditor == nil || got.LastEditor.Name != "Ann Lee" {
		t.Fatalf("after the commit: %+v %v", got.LastEditor, err)
	}
	if d := time.Since(got.LastEditor.At); d < -time.Minute || d > time.Minute {
		t.Fatalf("the time is %v ago", d)
	}
	// Another person saves it.
	if _, err := s.Save(bo, p.ID, got.Rev, got.Meta, "changed\n"); err != nil {
		t.Fatal(err)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if got := whoLast(t, s, p.ID); got != "Bo Chen" {
		t.Fatalf("after Bo's save the page names %q", got)
	}
	// A move is a commit too.
	if _, err := s.Move(ann, p.ID, "Sub"); err != nil {
		t.Fatal(err)
	}
	if got := whoLast(t, s, p.ID); got != "Bo Chen" { // not committed yet: still the last commit's
		t.Fatalf("a move not committed yet: %q", got)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if got := whoLast(t, s, p.ID); got != "Ann Lee" {
		t.Fatalf("after Ann's move the page names %q", got)
	}
}

func TestTheEditorIsReadFromGitOnARebuildAndOnAStart(t *testing.T) {
	t.Parallel()
	needGit(t)
	root := t.TempDir()
	s := openTwoAuthors(t, root)
	s.Flush()
	a := mustCreateAs(t, s, ann, "Alpha")
	b := mustCreateAs(t, s, bo, "Beta")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Move(bo, a.ID, "Sub"); err != nil {
		t.Fatal(err)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	check := func(when string, s *Space) {
		t.Helper()
		if got := whoLast(t, s, a.ID); got != "Bo Chen" {
			t.Errorf("%s: Alpha (moved by Bo) names %q", when, got)
		}
		if got := whoLast(t, s, b.ID); got != "Bo Chen" {
			t.Errorf("%s: Beta names %q", when, got)
		}
	}
	check("live", s)
	if _, err := s.Reindex(); err != nil {
		t.Fatal(err)
	}
	s.waitEditors()
	check("after a reindex", s)

	// A restart keeps them, with no git log.
	s.Close()
	cmds := watchGit(mustEval(t, root))
	s = openTwoAuthors(t, root)
	s.waitEditors()
	check("after a restart", s)
	if n := countOf(cmds, "log"); n != 0 {
		t.Fatalf("a restart of an unchanged space ran git log %d times", n)
	}
	s.Close()

	// With the index gone, one log reads every page.
	if err := os.Remove(filepath.Join(s.stateDir, indexFile)); err != nil {
		t.Fatal(err)
	}
	cmds = watchGit(mustEval(t, root))
	s = openTwoAuthors(t, root)
	s.waitEditors()
	check("with a new index", s)
	if n := countOf(cmds, "log"); n != 1 {
		t.Fatalf("a new index read the history with %d git logs, not one", n)
	}
	s.Close()

	// Commits made outside, while the server was not running, are read from
	// where the last read stopped.
	if err := os.WriteFile(filepath.Join(root, filepath.FromSlash(b.Path)), []byte(readFile(t, filepath.Join(root, filepath.FromSlash(b.Path)))+"\nedited outside\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	gitAs(t, root, "Cy Dunn", "commit", "-q", "-am", "outside")
	cmds = watchGit(mustEval(t, root))
	s = openTwoAuthors(t, root)
	s.waitEditors()
	if got := whoLast(t, s, b.ID); got != "Cy Dunn" {
		t.Errorf("a commit made outside: Beta names %q", got)
	}
	if got := whoLast(t, s, a.ID); got != "Bo Chen" {
		t.Errorf("a commit made outside: Alpha names %q", got)
	}
	if n := countOf(cmds, "log"); n != 1 {
		t.Fatalf("read %d git logs", n)
	}
}

func readFile(t *testing.T, p string) string {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

func mustEval(t *testing.T, p string) string {
	t.Helper()
	r, err := filepath.EvalSymlinks(p)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func TestOpeningAPageAsksGitNothing(t *testing.T) {
	t.Parallel()
	needGit(t)
	root := mustEval(t, t.TempDir())
	s := openTwoAuthors(t, root)
	s.Flush()
	p := mustCreateAs(t, s, ann, "Alpha")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	cmds := watchGit(root)
	for i := 0; i < 5; i++ {
		if got := whoLast(t, s, p.ID); got != "Ann Lee" {
			t.Fatalf("names %q", got)
		}
	}
	watchMu.Lock()
	ran := len(*cmds)
	watchMu.Unlock()
	if ran != 0 {
		t.Fatalf("opening a page ran git %d times: %v", ran, *cmds)
	}
}

func TestTheEditorsAddressIsNeverInThePage(t *testing.T) {
	t.Parallel()
	needGit(t)
	s := openTwoAuthors(t, t.TempDir())
	s.Flush()
	p := mustCreateAs(t, s, ann, "Alpha")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	b, _ := json.Marshal(got.LastEditor)
	if strings.Contains(string(b), "@") || strings.Contains(string(b), "example.test") {
		t.Fatalf("the editor is %s", b)
	}
}

// gate holds the background read of one space's editors until released, and
// counts how many reads are in it at once and how many started.
type gate struct {
	root       string
	release    chan struct{}
	entered    chan struct{}
	now, peak  atomic.Int32
	started    atomic.Int32
	releaseOne sync.Once
}

func holdEditors(t *testing.T, root string) *gate {
	t.Helper()
	g := &gate{root: root, release: make(chan struct{}), entered: make(chan struct{}, 16)}
	f := func(r string, ctx context.Context) {
		if r != g.root {
			return
		}
		n := g.now.Add(1)
		for {
			p := g.peak.Load()
			if n <= p || g.peak.CompareAndSwap(p, n) {
				break
			}
		}
		g.started.Add(1)
		g.entered <- struct{}{}
		select {
		case <-g.release:
		case <-ctx.Done():
		}
		g.now.Add(-1)
	}
	// One hook for the process: tests that use it do not run in parallel.
	editorsHook.Store(&f)
	t.Cleanup(func() { editorsHook.Store(nil); g.let() })
	return g
}

func (g *gate) let() { g.releaseOne.Do(func() { close(g.release) }) }

func TestOpeningASpaceDoesNotWaitForTheHistoryRead(t *testing.T) {
	needGit(t)
	root := mustEval(t, t.TempDir())
	s := openTwoAuthors(t, root)
	s.Flush()
	mustCreateAs(t, s, ann, "Alpha")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	s.Close()
	if err := os.Remove(filepath.Join(s.stateDir, indexFile)); err != nil {
		t.Fatal(err)
	}
	g := holdEditors(t, root)
	s = openTwoAuthors(t, root) // returns although the read is held
	<-g.entered
	if _, err := s.Reindex(); err != nil { // so does a rebuild
		t.Fatal(err)
	}
	g.let()
	s.waitEditors()
	if got := whoLast(t, s, s.mustFirstID(t)); got != "Ann Lee" {
		t.Fatalf("after the read: %q", got)
	}
}

func (s *Space) mustFirstID(t *testing.T) string {
	t.Helper()
	r, err := s.List(index.Query{Limit: 1})
	if err != nil || len(r.Items) != 1 {
		t.Fatalf("%v %v", r, err)
	}
	return r.Items[0].ID
}

func TestTwoRequestsInARowNeverRunTwoReadsAtOnce(t *testing.T) {
	needGit(t)
	root := mustEval(t, t.TempDir())
	s := openTwoAuthors(t, root)
	s.waitEditors()
	g := holdEditors(t, root)
	s.fillEditors()
	<-g.entered
	for i := 0; i < 5; i++ {
		s.fillEditors() // while one runs
	}
	g.let()
	s.waitEditors()
	if g.peak.Load() != 1 {
		t.Fatalf("%d reads at once", g.peak.Load())
	}
	if n := g.started.Load(); n != 2 {
		t.Fatalf("%d reads, want the running one and one repeat", n)
	}
}

func TestClosingWhileTheHistoryIsBeingReadReturnsCleanly(t *testing.T) {
	needGit(t)
	root := mustEval(t, t.TempDir())
	s := openTwoAuthors(t, root)
	s.waitEditors()
	g := holdEditors(t, root)
	s.fillEditors()
	<-g.entered
	done := make(chan error, 1)
	go func() { done <- s.Close() }()
	select {
	case err := <-done:
		if err != nil {
			t.Fatal(err)
		}
	case <-time.After(30 * time.Second):
		t.Fatal("Close waits for a read that was cancelled")
	}
	s.fillEditors() // a request after Close starts nothing
	s.waitEditors()
	if n := g.started.Load(); n != 1 {
		t.Fatalf("%d reads", n)
	}
}
