package space

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A change of a space that follows a remote, cut short by a crash before its
// push went through (at step), so the next start takes it back. While the
// server is down, something is done to the change's file outside PetalBook.
type unpushedCrash struct {
	f      *rfx
	p      *Page
	tip    string // the remote, and the commit the change started from
	before string // the page as the parent commit has it
	abs    string
}

func crashBeforePush(t *testing.T, step string) *unpushedCrash {
	t.Helper()
	f := newRemoteSpace(t)
	p := mustCreate(t, f.s, "", meta("title", "Kept"), "v1\n")
	c := &unpushedCrash{f: f, p: p, tip: f.tip(), before: readDisk(t, f.s, p.Path), abs: filepath.Join(f.root, filepath.FromSlash(p.Path))}
	stopAt(f.s, step, 1)
	survive(t, func() { f.s.Save(Author{}, p.ID, p.Rev, meta("title", "Kept"), "v2\n") })
	crash(f.s)
	return c
}

// What was done outside is on disk and in a commit on top of the parent, and
// the first sync pushes it; the change itself is not on the remote.
func (c *unpushedCrash) checkKept(t *testing.T, path, want string, gone bool) {
	t.Helper()
	f := c.f
	if gone {
		if _, err := os.Lstat(filepath.Join(f.root, filepath.FromSlash(path))); err == nil {
			t.Errorf("%s, deleted outside, is back", path)
		}
		if out := git(t, f.root, "ls-tree", "HEAD", "--", path); out != "" {
			t.Errorf("the deletion is not committed: %q", out)
		}
	} else {
		if got := readDisk(t, f.s, path); got != want {
			t.Errorf("the outside edit was lost:\n%s", got)
		}
		if got := blobAt(t, f.root, "HEAD", path); got != want {
			t.Errorf("the outside edit is not committed:\n%s", got)
		}
	}
	if parent := git(t, f.root, "rev-parse", "HEAD~1"); parent != c.tip {
		t.Errorf("the commit of the outside edit is not on the parent: HEAD~1 %s, parent %s", parent, c.tip)
	}
	if st := f.last(); st.State == RemoteError {
		t.Fatalf("the space is refused: %+v", st)
	}
	if st := git(t, f.root, "status", "--porcelain"); st != "" {
		t.Errorf("the clone is not clean: %q", st)
	}
	if ops := journalOpsAt(t, f.s); len(ops) != 0 {
		t.Errorf("journal left: %v", ops)
	}
	if err := f.syncNow(); err != nil {
		t.Fatal(err)
	}
	if head := git(t, f.root, "rev-parse", "HEAD"); head != f.tip() {
		t.Errorf("HEAD %s, the remote %s", head, f.tip())
	}
	if strings.Contains(git(t, f.root, "log", "-p", f.tip()), "+v2") {
		t.Error("the change that was taken back reached the remote")
	}
	consistent(t, f.s)
}

var rollbackSteps = []string{"save journaled", "remote committed"}

// An edit made outside PetalBook to the file of a change that is taken back is
// kept and committed, not put back to the parent.
func TestAnOutsideEditToAFileOfAChangeTakenBackIsKept(t *testing.T) {
	for _, step := range rollbackSteps {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			c := crashBeforePush(t, step)
			outside := strings.Replace(c.before, "v1", "v3 from outside", 1)
			if err := os.WriteFile(c.abs, []byte(outside), 0o644); err != nil {
				t.Fatal(err)
			}
			c.f.reopen()
			c.checkKept(t, c.p.Path, outside, false)
		})
	}
}

// A file of a change taken back that was deleted outside stays deleted, and
// the deletion is committed.
func TestAFileOfAChangeTakenBackDeletedOutsideStaysDeleted(t *testing.T) {
	for _, step := range rollbackSteps {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			c := crashBeforePush(t, step)
			if err := os.Remove(c.abs); err != nil {
				t.Fatal(err)
			}
			c.f.reopen()
			c.checkKept(t, c.p.Path, "", true)
		})
	}
}

// A page a change created, taken back, whose file was written anew outside:
// what was written outside is kept.
func TestAFileOfACreateTakenBackWrittenAnewOutsideIsKept(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	mustCreate(t, f.s, "", meta("title", "First"), "one\n")
	c := &unpushedCrash{f: f, tip: f.tip()}
	stopAt(f.s, "remote committed", 1)
	var made *Page
	survive(t, func() { made, _ = f.s.Create(Author{}, CreateInput{Meta: meta("title", "New"), Body: "ours\n"}) })
	crash(f.s)
	// The path the create took: the one file HEAD has that the parent has not.
	path := strings.TrimSpace(git(t, f.root, "diff", "--name-only", c.tip, "HEAD"))
	if made != nil || path == "" || strings.Contains(path, "\n") {
		t.Fatalf("the create did not stop where expected: %v %q", made, path)
	}
	outside := "---\ntitle: New\n---\nwritten outside\n"
	if err := os.WriteFile(filepath.Join(f.root, filepath.FromSlash(path)), []byte(outside), 0o644); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	c.checkKept(t, path, outside, false)
}

// The file the change wrote, untouched outside, is still put back (as before).
func TestAFileAtTheChangesContentIsStillTakenBack(t *testing.T) {
	t.Parallel()
	c := crashBeforePush(t, "remote committed")
	c.f.reopen()
	if got := readDisk(t, c.f.s, c.p.Path); got != c.before {
		t.Errorf("not taken back:\n%s", got)
	}
	if head := git(t, c.f.root, "rev-parse", "HEAD"); head != c.tip {
		t.Errorf("HEAD %s, the parent %s", head, c.tip)
	}
}

// A file replaced by a symbolic link outside is kept, committed as a link, and
// never followed.
func TestAFileOfAChangeTakenBackReplacedByASymlinkIsKept(t *testing.T) {
	t.Parallel()
	c := crashBeforePush(t, "remote committed")
	secret := filepath.Join(realTempDir(t), "secret.txt")
	if err := os.WriteFile(secret, []byte("do not commit this\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(c.abs); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(secret, c.abs); err != nil {
		t.Skip("no symbolic links here:", err)
	}
	c.f.reopen()
	fi, err := os.Lstat(c.abs)
	if err != nil || fi.Mode()&os.ModeSymlink == 0 {
		t.Fatalf("the link was replaced: %v %v", fi, err)
	}
	if got := git(t, c.f.root, "ls-tree", "HEAD", c.p.Path); !strings.HasPrefix(got, "120000 ") {
		t.Errorf("not committed as a link: %q", got)
	}
	if got := blobAt(t, c.f.root, "HEAD", c.p.Path); got != filepath.ToSlash(secret) {
		t.Errorf("committed %q, not the link's own target", got)
	}
	if b, _ := os.ReadFile(secret); string(b) != "do not commit this\n" {
		t.Errorf("what the link points to was written: %q", b)
	}
}

// The start could not take the change back (the clone is locked): the outside
// edit is still there when the notice is cleared, and is committed then.
func TestAnOutsideEditIsKeptWhenTheRollbackOfAnUnpushedChangeWaits(t *testing.T) {
	t.Parallel()
	c := crashBeforePush(t, "remote committed")
	outside := strings.Replace(c.before, "v1", "v3 from outside", 1)
	if err := os.WriteFile(c.abs, []byte(outside), 0o644); err != nil {
		t.Fatal(err)
	}
	lock := filepath.Join(c.f.root, ".git", "index.lock")
	if err := os.WriteFile(lock, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	c.f.reopen()
	if st := c.f.last(); st.State != RemoteError {
		t.Fatalf("the clone was not refused: %+v", st)
	}
	os.Remove(lock)
	c.f.s.ClearNotice()
	c.checkKept(t, c.p.Path, outside, false)
}

// A move or a rename of a page, its file written and its commit not made
// yet (the crash came just before it: the commit is undone here), is taken
// back whole. The old name, empty on disk, is the change's own doing and
// not a deletion made outside: no commit deletes the page. On a file system
// that folds case, the change of case puts back the old spelling too.
func TestAPageMoveCutBeforeItsCommitIsTakenBackWhole(t *testing.T) {
	for _, c := range []struct {
		name string
		do   func(s *Space, p *Page)
	}{
		{"move", func(s *Space, p *Page) { s.Move(Author{}, p.ID, "New") }},
		{"rename", func(s *Space, p *Page) { s.Save(Author{}, p.ID, p.Rev, meta("title", "Banana"), "fruit\n") }},
		{"case", func(s *Space, p *Page) { s.Save(Author{}, p.ID, p.Rev, meta("title", "apple"), "fruit\n") }},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			f := newRemoteSpace(t)
			p := mustCreate(t, f.s, "", meta("title", "Apple"), "fruit\n")
			tip, before := f.tip(), readDisk(t, f.s, p.Path)
			stopAt(f.s, "remote committed", 1)
			survive(t, func() { c.do(f.s, p) })
			crash(f.s)
			git(t, f.root, "reset", "--soft", tip)
			f.reopen()
			if !listed(f.root, p.Path) {
				t.Fatalf("%s is not back", p.Path)
			}
			if got := readDisk(t, f.s, p.Path); got != before {
				t.Errorf("not taken back:\n%s", got)
			}
			if head := git(t, f.root, "rev-parse", "HEAD"); head != tip {
				t.Errorf("a commit was made on the parent: %s", git(t, f.root, "log", "--oneline", tip+"..HEAD"))
			}
			if st := git(t, f.root, "status", "--porcelain"); st != "" {
				t.Errorf("the clone is not clean: %q", st)
			}
			if st := f.last(); st.State == RemoteError {
				t.Fatalf("the space is refused: %+v", st)
			}
			if err := f.syncNow(); err != nil {
				t.Fatal(err)
			}
			if f.tip() != tip {
				t.Errorf("something was pushed: %v", f.remoteLog())
			}
			if _, err := f.s.Get(p.ID); err != nil {
				t.Errorf("the page is lost: %v", err)
			}
		})
	}
}

// A change of a folder name's case, cut short before its push at either
// step: the folder and its files are back under the old spelling. Run on a
// case-folding file system too (make test-casefold).
func TestAFolderRespellingCutBeforeThePushKeepsItsFiles(t *testing.T) {
	for _, step := range []string{"edits journaled", "remote committed"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			f := newRemoteSpace(t)
			p := mustCreate(t, f.s, "Src", meta("title", "A"), "a\n")
			tip, before := f.tip(), readDisk(t, f.s, p.Path)
			stopAt(f.s, step, 1)
			survive(t, func() { f.s.MoveFolder(Author{}, "Src", "src") })
			crash(f.s)
			f.reopen()
			if !listed(f.root, "Src") || !listed(filepath.Join(f.root, "Src"), "A.md") {
				t.Fatalf("Src/A.md is not back: Src %v", listed(f.root, "Src"))
			}
			if got := readDisk(t, f.s, p.Path); got != before {
				t.Errorf("content:\n%s", got)
			}
			if head := git(t, f.root, "rev-parse", "HEAD"); head != tip {
				t.Errorf("HEAD %s, the parent %s", head, tip)
			}
			if st := git(t, f.root, "status", "--porcelain"); st != "" {
				t.Errorf("the clone is not clean: %q", st)
			}
			if st := f.last(); st.State == RemoteError {
				t.Fatalf("the space is refused: %+v", st)
			}
		})
	}
}

// A change of a page title's case, pushed and cut short before the journal
// was cleared: the page stays under its new spelling. Run on a case-folding
// file system too (make test-casefold).
func TestAPushedCaseRenameOfAPageStays(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	p := mustCreate(t, f.s, "", meta("title", "Apple"), "fruit\n")
	stopAt(f.s, "remote pushed", 1)
	survive(t, func() { f.s.Save(Author{}, p.ID, p.Rev, meta("title", "apple"), "fruit\n") })
	crash(f.s)
	pushed := f.tip()
	f.reopen()
	if !listed(f.root, "apple.md") || listed(f.root, "Apple.md") {
		t.Fatalf("apple.md %v, Apple.md %v", listed(f.root, "apple.md"), listed(f.root, "Apple.md"))
	}
	if head := git(t, f.root, "rev-parse", "HEAD"); head != pushed {
		t.Errorf("HEAD %s, the remote %s", head, pushed)
	}
	if st := git(t, f.root, "status", "--porcelain"); st != "" {
		t.Errorf("the clone is not clean: %q", st)
	}
	if st := f.last(); st.State == RemoteError {
		t.Fatalf("the space is refused: %+v", st)
	}
}

// A change of a page title's case taken back, its new spelling edited
// outside: the edit is kept. On a file system that folds case the two
// spellings are one file, and putting the old one back would overwrite it.
// Run on a case-folding file system too (make test-casefold).
func TestAnOutsideEditToACaseRenameTakenBackIsKept(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	p := mustCreate(t, f.s, "", meta("title", "Apple"), "fruit\n")
	stopAt(f.s, "remote committed", 1)
	survive(t, func() { f.s.Save(Author{}, p.ID, p.Rev, meta("title", "apple"), "fruit\n") })
	crash(f.s)
	abs := filepath.Join(f.root, "apple.md")
	outside := "---\ntitle: apple\n---\nedited outside\n"
	if err := os.WriteFile(abs, []byte(outside), 0o644); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	if b, err := os.ReadFile(abs); err != nil || string(b) != outside {
		t.Errorf("the outside edit was lost: %q %v", b, err)
	}
	if got := blobAt(t, f.root, "HEAD", "apple.md"); got != outside {
		t.Errorf("the outside edit is not committed:\n%s", got)
	}
}
