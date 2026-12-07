package space

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// A change of a space that follows a remote, pushed and then cut short by a
// crash before its journal was cleared. The clone then stays down while
// something is done to the files, and starts again.
type pushedCrash struct {
	f      *rfx
	p      *Page
	before string // the page as the parent commit has it
	after  string // the page as the change's commit has it
	abs    string
}

// blobAt is the content of the file at path in the commit, exactly.
func blobAt(t *testing.T, dir, commit, path string) string {
	t.Helper()
	out, err := exec.Command("git", "-C", dir, "cat-file", "blob", commit+":"+path).Output()
	if err != nil {
		t.Fatalf("git cat-file %s:%s: %v", commit, path, err)
	}
	return string(out)
}

func crashAfterPush(t *testing.T) *pushedCrash {
	t.Helper()
	f := newRemoteSpace(t)
	p := mustCreate(t, f.s, "", meta("title", "Kept"), "v1\n")
	c := &pushedCrash{f: f, p: p, before: readDisk(t, f.s, p.Path), abs: filepath.Join(f.root, filepath.FromSlash(p.Path))}
	stopAt(f.s, "remote pushed", 1)
	survive(t, func() { f.s.Save(Author{}, p.ID, p.Rev, meta("title", "Kept"), "v2\n") })
	crash(f.s)
	c.after = blobAt(t, f.root, "HEAD", p.Path)
	return c
}

// The clone is clean and not refused, the change's commit is on the remote,
// and a later change works and is pushed.
func (c *pushedCrash) checkOpenAndWorking(t *testing.T) {
	t.Helper()
	f := c.f
	if st := f.last(); st.State == RemoteError {
		t.Fatalf("the space is refused: %+v", st)
	}
	if st := git(t, f.root, "status", "--porcelain"); st != "" {
		t.Errorf("the clone is not clean: %q", st)
	}
	if ops := journalOpsAt(t, f.s); len(ops) != 0 {
		t.Errorf("journal left: %v", ops)
	}
	q, err := f.s.Create(Author{}, CreateInput{Meta: meta("title", "Later"), Body: "later\n"})
	if err != nil {
		t.Fatalf("a change after the start: %v", err)
	}
	if err := f.syncNow(); err != nil {
		t.Fatal(err)
	}
	if head, tip := git(t, f.root, "rev-parse", "HEAD"), f.tip(); head != tip {
		t.Errorf("HEAD %s, the remote %s", head, tip)
	}
	if !exists(f.s, q.Path) {
		t.Error("the later page is gone")
	}
	consistent(t, f.s)
}

// The change stays, and an edit made outside PetalBook to its file while the
// server was down is kept and committed after it, not overwritten.
func TestAnOutsideEditToAFileOfAPushedChangeIsKept(t *testing.T) {
	t.Parallel()
	c := crashAfterPush(t)
	pushed := c.f.tip()
	outside := strings.Replace(c.after, "v2", "v3 from outside", 1)
	if err := os.WriteFile(c.abs, []byte(outside), 0o644); err != nil {
		t.Fatal(err)
	}
	c.f.reopen()
	if got := readDisk(t, c.f.s, c.p.Path); got != outside {
		t.Errorf("the outside edit was lost:\n%s", got)
	}
	if got := blobAt(t, c.f.root, pushed, c.p.Path); got != c.after {
		t.Errorf("the change's commit is not what it was:\n%s", got)
	}
	if got := blobAt(t, c.f.root, "HEAD", c.p.Path); got != outside {
		t.Errorf("the outside edit is not committed:\n%s", got)
	}
	git(t, c.f.root, "merge-base", "--is-ancestor", pushed, "HEAD")
	c.checkOpenAndWorking(t)
	if got := blobAt(t, c.f.root, c.f.tip(), c.p.Path); got != outside {
		t.Errorf("the remote has:\n%s", got)
	}
}

// The change stays, and its file is what the parent commit had: the write
// never reached the disk, so the file is put to HEAD, as before.
func TestAFileAtTheParentContentIsPutToHeadWhenTheChangeStays(t *testing.T) {
	t.Parallel()
	c := crashAfterPush(t)
	if err := os.WriteFile(c.abs, []byte(c.before), 0o644); err != nil {
		t.Fatal(err)
	}
	c.f.reopen()
	if got := readDisk(t, c.f.s, c.p.Path); got != c.after {
		t.Errorf("the file is not put to HEAD:\n%s", got)
	}
	if head := git(t, c.f.root, "rev-parse", "HEAD"); head != c.f.tip() {
		t.Errorf("an extra commit was made")
	}
	c.checkOpenAndWorking(t)
}

// A file already at HEAD is not touched.
func TestAFileAlreadyAtHeadIsNotTouchedWhenTheChangeStays(t *testing.T) {
	t.Parallel()
	c := crashAfterPush(t)
	before, err := os.Stat(c.abs)
	if err != nil {
		t.Fatal(err)
	}
	c.f.reopen()
	after, err := os.Stat(c.abs)
	if err != nil {
		t.Fatal(err)
	}
	if !os.SameFile(before, after) || !before.ModTime().Equal(after.ModTime()) {
		t.Error("the file was written again")
	}
	if got := readDisk(t, c.f.s, c.p.Path); got != c.after {
		t.Errorf("content:\n%s", got)
	}
	c.checkOpenAndWorking(t)
}

// A change that deleted a page, pushed; the file is made again outside while
// the server is down: it is kept, and committed.
func TestAFileTheChangeDeletedAndSomeoneMadeAgainIsKept(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	p := mustCreate(t, f.s, "", meta("title", "Gone"), "v1\n")
	abs := filepath.Join(f.root, filepath.FromSlash(p.Path))
	stopAt(f.s, "remote pushed", 1)
	survive(t, func() { f.s.Delete(Author{}, p.ID) })
	crash(f.s)
	c := &pushedCrash{f: f, p: p, abs: abs}
	if _, err := os.Lstat(abs); err == nil {
		t.Fatal("the deleted file is there")
	}
	back := "---\ntitle: Gone\n---\nwritten again outside\n"
	if err := os.WriteFile(abs, []byte(back), 0o644); err != nil {
		t.Fatal(err)
	}
	f.reopen()
	if got := readDisk(t, f.s, p.Path); got != back {
		t.Errorf("the file made outside was removed:\n%s", got)
	}
	if got := blobAt(t, f.root, "HEAD", p.Path); got != back {
		t.Errorf("not committed:\n%s", got)
	}
	c.checkOpenAndWorking(t)
}

// A file the change deleted and nobody made again stays deleted.
func TestAFileTheChangeDeletedStaysDeleted(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	p := mustCreate(t, f.s, "", meta("title", "Gone"), "v1\n")
	stopAt(f.s, "remote pushed", 1)
	survive(t, func() { f.s.Delete(Author{}, p.ID) })
	crash(f.s)
	f.reopen()
	if exists(f.s, p.Path) {
		t.Error("the deleted page is back")
	}
	(&pushedCrash{f: f}).checkOpenAndWorking(t)
}

// A file replaced by a symbolic link outside is kept, committed as a link, and
// never followed.
func TestAFileReplacedByASymlinkOutsideIsKeptAndNotFollowed(t *testing.T) {
	t.Parallel()
	c := crashAfterPush(t)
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
	// Git keeps a link's target with forward slashes (Windows too).
	if got := blobAt(t, c.f.root, "HEAD", c.p.Path); got != filepath.ToSlash(secret) {
		t.Errorf("committed %q, not the link's own target", got)
	}
	if b, _ := os.ReadFile(secret); string(b) != "do not commit this\n" {
		t.Errorf("what the link points to was written: %q", b)
	}
	if st := c.f.last(); st.State == RemoteError {
		t.Fatalf("the space is refused: %+v", st)
	}
}

// The start could not put the clone right (it is locked): the outside edit is
// still there when the notice is cleared, and is committed then.
func TestAnOutsideEditIsKeptWhenTheRollbackWaitsForTheNotice(t *testing.T) {
	t.Parallel()
	c := crashAfterPush(t)
	outside := strings.Replace(c.after, "v2", "v3 from outside", 1)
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
	if got := readDisk(t, c.f.s, c.p.Path); got != outside {
		t.Errorf("the outside edit was lost:\n%s", got)
	}
	if got := blobAt(t, c.f.root, "HEAD", c.p.Path); got != outside {
		t.Errorf("the outside edit is not committed:\n%s", got)
	}
	c.checkOpenAndWorking(t)
}
