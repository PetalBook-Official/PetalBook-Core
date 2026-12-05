package space

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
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
	check("after a reindex", s)

	// A restart keeps them, with no git log.
	s.Close()
	cmds := watchGit(mustEval(t, root))
	s = openTwoAuthors(t, root)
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
