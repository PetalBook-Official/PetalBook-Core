package space

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// A space opened without service writes makes no commit and no settings file,
// though its links are stale and it may be written to; what a person writes is
// committed as always.
func TestOpenWithoutServiceWrites(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	srv := f.first()
	target := mustCreate(t, srv, "", meta("title", "Target"), "t\n")
	writeRaw(t, srv, "From.md", rawPage("AAAAAAAAA1", "From", "[Target](Old.md \""+target.ID+"\")\n"))
	mustSync(t, srv)
	if err := os.Remove(filepath.Join(srv.Root(), ".petalbook", "space.yml")); err != nil {
		t.Fatal(err)
	}
	commitRaw(t, srv, "a stale link, no settings")
	mustSync(t, srv)
	dir := filepath.Join(realTempDir(t), "copy")
	git(t, filepath.Dir(dir), "clone", "-q", f.remote, dir)
	s := openAt(t, dir, func(o *Options) { o.NoServiceWrites = true })
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if loose, err := s.Loose(context.Background()); err != nil || len(loose) != 0 || headOf(t, s) != f.tip() {
		t.Fatalf("opening wrote: %v %v, at %s", loose, err, headOf(t, s))
	}
	setBody(t, s, target.ID, func(string) string { return "typed\n" })
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if left := unsent(t, s, f.tip()); !reflect.DeepEqual(left, []string{"Target.md"}) {
		t.Errorf("differs in %v", left)
	}
}

// A cut holds its base and the changes named, and nothing of the space moves.
func TestCutCommit(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	s := open(t)
	a := mustCreate(t, s, "Deep/er", meta("title", "Alpha"), "a\n")
	b := mustCreate(t, s, "", meta("title", "Beta"), "b\n")
	c := mustCreate(t, s, "Gone", meta("title", "Gamma"), "c\n")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	base := headOf(t, s)
	setBody(t, s, a.ID, func(string) string { return "a2\n" })
	setBody(t, s, b.ID, func(string) string { return "b2\n" })
	if err := s.Delete(Author{}, c.ID); err != nil {
		t.Fatal(err)
	}
	mustCreate(t, s, "New/er", meta("title", "Delta"), "d\n")
	head, all, err := s.ChangesSince(ctx, base)
	if err != nil || head != headOf(t, s) || len(all) != 4 {
		t.Fatalf("%v %v at %s", all, err, head)
	}
	var some []TreeChange
	for _, ch := range all {
		if ch.Path != b.Path {
			some = append(some, ch)
		}
	}
	cut, err := s.CutCommit(ctx, base, some)
	if err != nil {
		t.Fatal(err)
	}
	if headOf(t, s) != head || git(t, s.Root(), "status", "--porcelain") != "" {
		t.Error("the space moved")
	}
	if got := git(t, s.Root(), "rev-parse", cut+"^"); got != base {
		t.Errorf("the parent is %s", got)
	}
	if got := git(t, s.Root(), "diff", "--name-only", cut, head); got != b.Path {
		t.Errorf("the cut lacks %q, not only %s", got, b.Path)
	}
	if got := git(t, s.Root(), "ls-tree", "-r", "--name-only", cut); strings.Contains(got, "Gone/") {
		t.Errorf("the cut has %s", got)
	}
	whole, err := s.CutCommit(ctx, base, all)
	if err != nil || git(t, s.Root(), "rev-parse", whole+"^{tree}") != git(t, s.Root(), "rev-parse", head+"^{tree}") {
		t.Errorf("a cut of everything is not the space: %v", err)
	}
	if same, err := s.CutCommit(ctx, base, nil); err != nil || git(t, s.Root(), "rev-parse", same+"^{tree}") != git(t, s.Root(), "rev-parse", base+"^{tree}") {
		t.Errorf("a cut of nothing is not the base: %v", err)
	}
	if _, _, err := s.ChangesSince(ctx, strings.Repeat("a", 40)); !errors.Is(err, ErrBaseUnknown) {
		t.Errorf("unknown commit: %v", err)
	}
}

// moved is a device whose join was stopped as it was about to move the files:
// from is where it is, to where it was going.
type moved struct {
	f        *syncFx
	dev      *Space
	from, to string
	last     string
}

// stopMove makes a server and a device apart, and stops the device's join. With
// both, the device has changes of its own and to is a merge.
func stopMove(t *testing.T, both bool) *moved {
	t.Helper()
	ctx := context.Background()
	f := newSyncFx(t)
	srv := f.first()
	p := mustCreate(t, srv, "", meta("title", "Page"), lines)
	mustCreate(t, srv, "", meta("title", "Other"), "o\n")
	gone := mustCreate(t, srv, "", meta("title", "Gone"), "g\n")
	mustSync(t, srv)
	m := &moved{f: f, dev: f.clone("dev"), last: f.tip()}
	setBody(t, srv, p.ID, func(b string) string { return strings.Replace(b, "one\n", "server\n", 1) })
	mustCreate(t, srv, "Sub", meta("title", "New"), "n\n")
	if err := srv.Delete(Author{}, gone.ID); err != nil {
		t.Fatal(err)
	}
	mustSync(t, srv)
	if both {
		setBody(t, m.dev, p.ID, func(b string) string { return strings.Replace(b, "eight\n", "device\n", 1) })
	}
	if _, err := m.dev.FetchRemote(ctx); err != nil {
		t.Fatal(err)
	}
	stop := errors.New("stop")
	o := on(serverFirst, m.last)
	o.BeforeMove = func(from, to string) error { m.from, m.to = from, to; return stop }
	if _, err := m.dev.Join(ctx, o); !errors.Is(err, stop) {
		t.Fatalf("the join was not stopped: %v", err)
	}
	if m.from != headOf(t, m.dev) || git(t, m.dev.Root(), "status", "--porcelain") != "" || m.to == "" || m.to == m.from {
		t.Fatalf("the stopped join changed something, or was going nowhere (%s)", m.to)
	}
	if !both && m.to != f.tip() {
		t.Fatalf("going to %s", m.to)
	}
	return m
}

// part gives the first n files that differ the contents they have at to, as a
// reset stopped there leaves them.
func (m *moved) part(t *testing.T, n int) {
	t.Helper()
	root := m.dev.Root()
	for i, p := range strings.Split(git(t, root, "diff", "--name-only", m.from, m.to), "\n") {
		if i >= n {
			return
		}
		abs := filepath.Join(root, filepath.FromSlash(p))
		if git(t, root, "ls-tree", "--name-only", m.to, "--", p) == "" {
			if err := os.Remove(abs); err != nil {
				t.Fatal(err)
			}
			continue
		}
		writeRaw(t, m.dev, p, git(t, root, "show", m.to+":"+p)+"\n")
	}
}

func TestFinishMove(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	for _, both := range []bool{false, true} {
		for n := 0; n <= 3; n++ {
			t.Run(fmt.Sprintf("both %v, %d files moved", both, n), func(t *testing.T) {
				t.Parallel()
				m := stopMove(t, both)
				m.part(t, n)
				done, err := m.dev.FinishMove(ctx, m.from, m.to)
				if err != nil || done != (n > 0) {
					t.Fatalf("done %v, %v", done, err)
				}
				want := m.from
				if done {
					want = m.to
				}
				if headOf(t, m.dev) != want || git(t, m.dev.Root(), "status", "--porcelain") != "" {
					t.Errorf("at %s, not %s", headOf(t, m.dev), want)
				}
				consistent(t, m.dev)
				// Again, as after a crash in the recovery.
				if again, err := m.dev.FinishMove(ctx, m.from, m.to); err != nil || again != done {
					t.Errorf("again: %v %v", again, err)
				}
				// Edited since: the move is still known to have been made.
				mustCreate(t, m.dev, "", meta("title", "Later"), "l\n")
				if again, err := m.dev.FinishMove(ctx, m.from, m.to); err != nil || again != done {
					t.Errorf("after an edit: %v %v", again, err)
				}
			})
		}
	}
}

// A file that is neither as it was nor as it was to be is somebody's edit: it
// is kept and committed, and the move is taken back to be made again.
func TestFinishMoveKeepsAnOutsideEdit(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	m := stopMove(t, false)
	m.part(t, 3)
	writeRaw(t, m.dev, "Page.md", readDisk(t, m.dev, "Page.md")+"by hand\n")
	done, err := m.dev.FinishMove(ctx, m.from, m.to)
	if err != nil || done {
		t.Fatalf("done %v, %v", done, err)
	}
	if left := unsent(t, m.dev, m.from); !reflect.DeepEqual(left, []string{"Page.md"}) {
		t.Fatalf("differs from before in %v", left)
	}
	if st := git(t, m.dev.Root(), "status", "--porcelain"); st != "" {
		t.Errorf("left over: %s", st)
	}
	mustJoin(t, m.dev, on(serverFirst, m.last))
	got := files(t, m.dev)
	if !strings.Contains(got["Page.md"], "server\n") || !strings.Contains(got["Page.md"], "by hand\n") || got["Sub/New.md"] == "" || got["Gone.md"] != "" {
		t.Errorf("joined to %v", got)
	}
	consistent(t, m.dev)
}

// A disk that is full, or a git that is killed, leaves a file written in part:
// empty, its beginning only, or (after a power cut, on some file systems) with
// zeros where the rest was to be. That is nobody's edit: taken for one, the end
// of the page would be deleted for everyone.
func TestFinishMoveOfAFileWrittenInPart(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	for name, cut := range map[string]func(string) string{
		"empty":      func(string) string { return "" },
		"beginning":  func(s string) string { return s[:len(s)*2/3] },
		"then zeros": func(s string) string { return s[:len(s)/2] + strings.Repeat("\x00", len(s)-len(s)/2) },
	} {
		for _, both := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s, both %v", name, both), func(t *testing.T) {
				t.Parallel()
				m := stopMove(t, both)
				m.part(t, 3)
				for _, p := range []string{"Page.md", "Sub/New.md"} {
					writeRaw(t, m.dev, p, cut(readDisk(t, m.dev, p)))
				}
				if done, err := m.dev.FinishMove(ctx, m.from, m.to); err != nil || !done {
					t.Fatalf("done %v, %v", done, err)
				}
				if headOf(t, m.dev) != m.to || git(t, m.dev.Root(), "status", "--porcelain") != "" {
					t.Errorf("at %s, not %s", headOf(t, m.dev), m.to)
				}
				consistent(t, m.dev)
			})
		}
	}
	// Beside somebody's real edit the move is taken back, and the file with it:
	// also one that was cut while it was taken back the last time.
	t.Run("taken back", func(t *testing.T) {
		t.Parallel()
		m := stopMove(t, false)
		page := readDisk(t, m.dev, "Page.md")
		m.part(t, 3)
		writeRaw(t, m.dev, "Page.md", page[:len(page)-9])
		writeRaw(t, m.dev, "Sub/New.md", "")
		writeRaw(t, m.dev, "Other.md", readDisk(t, m.dev, "Other.md")+"by hand\n")
		if done, err := m.dev.FinishMove(ctx, m.from, m.to); err != nil || done {
			t.Fatalf("done %v, %v", done, err)
		}
		if left := unsent(t, m.dev, m.from); !reflect.DeepEqual(left, []string{"Other.md"}) {
			t.Errorf("differs from before in %v", left)
		}
		if got := readDisk(t, m.dev, "Page.md"); got != page {
			t.Errorf("the page is %q", got)
		}
		consistent(t, m.dev)
	})
}

// Git takes the old file away before it writes the new one. Killed between the
// two it leaves none, and that is nobody's deletion: taken for one, the page
// would be deleted for everyone.
func TestFinishMoveOfAFileTakenAway(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	for _, both := range []bool{false, true} {
		t.Run(fmt.Sprintf("both %v", both), func(t *testing.T) {
			t.Parallel()
			m := stopMove(t, both)
			if err := os.Remove(filepath.Join(m.dev.Root(), "Page.md")); err != nil {
				t.Fatal(err)
			}
			if done, err := m.dev.FinishMove(ctx, m.from, m.to); err != nil || !done {
				t.Fatalf("done %v, %v", done, err)
			}
			if headOf(t, m.dev) != m.to || git(t, m.dev.Root(), "status", "--porcelain") != "" {
				t.Errorf("at %s, not %s", headOf(t, m.dev), m.to)
			}
			consistent(t, m.dev)
		})
	}
	// A file that the move does not touch was taken away by somebody.
	t.Run("another file", func(t *testing.T) {
		t.Parallel()
		m := stopMove(t, false)
		page := readDisk(t, m.dev, "Page.md")
		for _, p := range []string{"Page.md", "Other.md"} {
			if err := os.Remove(filepath.Join(m.dev.Root(), p)); err != nil {
				t.Fatal(err)
			}
		}
		if done, err := m.dev.FinishMove(ctx, m.from, m.to); err != nil || done {
			t.Fatalf("done %v, %v", done, err)
		}
		if left := unsent(t, m.dev, m.from); !reflect.DeepEqual(left, []string{"Other.md"}) {
			t.Errorf("differs from before in %v", left)
		}
		if got := readDisk(t, m.dev, "Page.md"); got != page {
			t.Errorf("the page is %q", got)
		}
		consistent(t, m.dev)
	})
}

// A join that the disk has no room for changes nothing.
func TestJoinWithoutRoom(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	m := stopMove(t, true)
	o := on(serverFirst, m.last)
	o.Room = func() (int64, bool) { return joinSpare + 10, true }
	if _, err := m.dev.Join(ctx, o); !errors.Is(err, ErrNoRoom) {
		t.Fatalf("%v", err)
	}
	if headOf(t, m.dev) != m.from || git(t, m.dev.Root(), "status", "--porcelain") != "" {
		t.Error("the space moved")
	}
	o.Room = func() (int64, bool) { return joinSpare + 1<<20, true }
	mustJoin(t, m.dev, o)
}

// Saved with half of the files moved: the page saved has the server's text and
// the person's, the rest goes back, and the join is made again.
func TestFinishMoveAfterAnEditOnHalfMovedFiles(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	m := stopMove(t, false)
	m.part(t, 3)
	if _, err := m.dev.idx.Sync(m.dev.src, false); err != nil {
		t.Fatal(err)
	}
	id, ok := m.dev.idx.IDAt("Page.md")
	if !ok {
		t.Fatal("no page")
	}
	setBody(t, m.dev, id, func(b string) string { return b + "typed\n" })
	if err := m.dev.Flush(); err != nil {
		t.Fatal(err)
	}
	if done, err := m.dev.FinishMove(ctx, m.from, m.to); err != nil || done {
		t.Fatalf("done %v, %v", done, err)
	}
	mustJoin(t, m.dev, on(serverFirst, m.last))
	got := files(t, m.dev)
	if b := got["Page.md"]; strings.Count(b, "server\n") != 1 || strings.Count(b, "typed\n") != 1 || got["Sub/New.md"] == "" || got["Gone.md"] != "" {
		t.Errorf("joined to %v", got)
	}
	if left := unsent(t, m.dev, m.f.tip()); !reflect.DeepEqual(left, []string{"Page.md"}) {
		t.Errorf("to send: %v", left)
	}
}

// The commit the files were moved to is lost (a power cut before it was on the
// disk): what they have is kept as an edit, and nothing is lost.
func TestFinishMoveToACommitThatIsGone(t *testing.T) {
	t.Parallel()
	m := stopMove(t, true)
	m.part(t, 3)
	want := readDisk(t, m.dev, "Page.md")
	if done, err := m.dev.FinishMove(context.Background(), m.from, strings.Repeat("a", 40)); err != nil || done {
		t.Fatalf("done %v, %v", done, err)
	}
	if got := git(t, m.dev.Root(), "show", "HEAD:Page.md") + "\n"; got != want {
		t.Errorf("the page is %q", got)
	}
}

// Nor is a file that git had taken away for that commit taken for deleted.
func TestFinishMoveOfAFileTakenAwayForACommitThatIsGone(t *testing.T) {
	t.Parallel()
	m := stopMove(t, true)
	want := readDisk(t, m.dev, "Page.md")
	if err := os.Remove(filepath.Join(m.dev.Root(), "Page.md")); err != nil {
		t.Fatal(err)
	}
	if done, err := m.dev.FinishMove(context.Background(), m.from, strings.Repeat("a", 40)); err != nil || done {
		t.Fatalf("done %v, %v", done, err)
	}
	if got := readDisk(t, m.dev, "Page.md"); got != want || headOf(t, m.dev) != m.from {
		t.Errorf("the page is %q", got)
	}
	consistent(t, m.dev)
}

// A server set back to an older commit: the device is to go to a commit that
// it has in its own past. Being past it is not having gone there.
func TestFinishMoveBackInTime(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	m := stopMove(t, false)
	old := m.from
	mustJoin(t, m.dev, on(serverFirst, m.last))
	from := headOf(t, m.dev)
	if done, err := m.dev.FinishMove(ctx, from, old); err != nil || done {
		t.Fatalf("done %v, %v", done, err)
	}
	mustCreate(t, m.dev, "", meta("title", "Later"), "l\n")
	if err := m.dev.Flush(); err != nil {
		t.Fatal(err)
	}
	if done, err := m.dev.FinishMove(ctx, from, old); err != nil || done {
		t.Fatalf("after an edit: done %v, %v", done, err)
	}
	git(t, m.dev.Root(), "reset", "-q", "--hard", old)
	if done, err := m.dev.FinishMove(ctx, from, old); err != nil || !done {
		t.Fatalf("there: done %v, %v", done, err)
	}
}

// The lock a killed git left stops the move only while it is young.
func TestFinishMoveWaitsForAnotherGit(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	m := stopMove(t, false)
	m.part(t, 1)
	lock := filepath.Join(m.dev.Root(), ".git", "index.lock")
	if err := os.WriteFile(lock, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	var se *SyncError
	if _, err := m.dev.FinishMove(ctx, m.from, m.to); !errors.As(err, &se) || se.Code != SyncBusy {
		t.Fatalf("a young lock: %v", err)
	}
	old := time.Now().Add(-2 * gitstore.StaleLockAge)
	if err := os.Chtimes(lock, old, old); err != nil {
		t.Fatal(err)
	}
	if done, err := m.dev.FinishMove(ctx, m.from, m.to); err != nil || !done {
		t.Fatalf("an old lock: done %v, %v", done, err)
	}
	// Made while the clock was a year ahead, it would be young for a year.
	m = stopMove(t, false)
	m.part(t, 1)
	lock = filepath.Join(m.dev.Root(), ".git", "index.lock")
	if err := os.WriteFile(lock, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	ahead := time.Now().AddDate(1, 0, 0)
	if err := os.Chtimes(lock, ahead, ahead); err != nil {
		t.Fatal(err)
	}
	if done, err := m.dev.FinishMove(ctx, m.from, m.to); err != nil || !done {
		t.Fatalf("a lock of next year: done %v, %v", done, err)
	}
}

// A file that the space's .gitignore hides is as lost with the folder as any
// other. What the system leaves in every folder is nobody's.
func TestLooseFilesThatAreIgnored(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	writeRaw(t, s, ".gitignore", "*.log\nprivate/\n")
	commitRaw(t, s, "ignore")
	base := headOf(t, s)
	for _, p := range []string{".DS_Store", "Sub/.DS_Store", "Thumbs.db", "desktop.ini", "._Alpha.md", "Sub/.x.petalbook-w-1"} {
		writeRaw(t, s, p, "x")
	}
	if loose, err := s.Loose(ctx); err != nil || len(loose) != 0 || Remains(ctx, gitstore.Open(gitstore.Options{Dir: s.Root()}), s.StateDir(), base) != "" {
		t.Errorf("the system's files count: %v %v", loose, err)
	}
	writeRaw(t, s, "notes.log", "x")
	writeRaw(t, s, "private/deep/plan.md", "x")
	loose, err := s.Loose(ctx)
	if want := []string{"notes.log", "private/deep/plan.md"}; err != nil || !reflect.DeepEqual(loose, want) {
		t.Errorf("%v %v", loose, err)
	}
	if Remains(ctx, gitstore.Open(gitstore.Options{Dir: s.Root()}), s.StateDir(), base) == "" {
		t.Error("ignored files are not seen in a closed space")
	}
}

// What a removal of the folder would lose is found, whatever it is.
func TestLooseAndRemains(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	mustCreate(t, s, "", meta("title", "Beta"), "b\n")
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	base := headOf(t, s)
	remains := func() string { return Remains(ctx, gitstore.Open(gitstore.Options{Dir: s.Root()}), s.StateDir(), base) }
	if loose, err := s.Loose(ctx); err != nil || len(loose) != 0 || remains() != "" {
		t.Fatalf("%v %v %q", loose, err, remains())
	}
	writeRaw(t, s, "Beta.md", "by hand")
	writeRaw(t, s, "dropped/deep/file.txt", "x")
	loose, err := s.Loose(ctx)
	if want := []string{"Beta.md", "dropped/deep/file.txt"}; err != nil || !reflect.DeepEqual(loose, want) {
		t.Errorf("%v %v", loose, err)
	}
	if remains() == "" {
		t.Error("loose files are not seen in a closed space")
	}
	if err := s.CommitOutside(ctx, loose); err != nil {
		t.Fatal(err)
	}
	if loose, err := s.Loose(ctx); err != nil || len(loose) != 0 {
		t.Errorf("after the commit: %v %v", loose, err)
	}
	if remains() == "" {
		t.Error("commits that were not sent are not seen")
	}
	base = headOf(t, s)
	setBody(t, s, a.ID, func(string) string { return "typed\n" })
	if remains() == "" {
		t.Error("a journaled change is not seen")
	}
	if Remains(ctx, gitstore.Open(gitstore.Options{Dir: s.Root()}), s.StateDir(), strings.Repeat("a", 40)) == "" {
		t.Error("an unknown commit says there is nothing")
	}
}

// An apply is found only in a history that holds the commit it was made on.
func TestAppliedIn(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	d := goAway(t, s)
	d.edit(t, a.Path, "a\n", "b\n")
	res := mustApply(t, s, d, "chg-1")
	setBody(t, s, a.ID, func(string) string { return "c\n" })
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	tip := headOf(t, s)
	if got, err := s.AppliedIn(ctx, "chg-1", d.base, tip); err != nil || got != res.Commit {
		t.Errorf("%s %v", got, err)
	}
	if got, err := s.AppliedIn(ctx, "chg-2", d.base, tip); err != nil || got != "" {
		t.Errorf("another change: %s %v", got, err)
	}
	if got, err := s.AppliedIn(ctx, "chg-1", tip, d.base); err != nil || got != "" {
		t.Errorf("a history without the base: %s %v", got, err)
	}
	if got, err := s.AppliedIn(ctx, "chg-1", strings.Repeat("a", 40), tip); err != nil || got != "" {
		t.Errorf("an unknown base: %s %v", got, err)
	}
}

// partTable is an attachment backend that knows only some of the files.
type partTable struct {
	fakeRepo
	asked int
}

func (p *partTable) Unknown(rel string) bool { return strings.HasPrefix(rel, "far/") }

func (p *partTable) Open(context.Context, string) (*os.File, AssetInfo, error) {
	p.asked++
	return nil, AssetInfo{}, &NotCachedError{}
}

// An attachment the device has not fetched is not a missing one: the checks do
// not list it, and asking for it asks the backend.
func TestAnUnknownAttachmentIsNotMissing(t *testing.T) {
	t.Parallel()
	s := open(t)
	b := &partTable{}
	s.SetAssets(b)
	p := mustCreate(t, s, "", meta("title", "Doc"), "![a](assets/far/a.png) ![b](assets/near/b.png)\n")
	_, checks, _, err := s.Checks("", "")
	if err != nil {
		t.Fatal(err)
	}
	var said string
	for _, c := range checks {
		said += fmt.Sprintf("%+v\n", c)
	}
	if strings.Contains(said, "far/a.png") || !strings.Contains(said, "near/b.png") {
		t.Errorf("the checks of %s say %s", p.Path, said)
	}
	if _, _, _, err := s.OpenFileTag(context.Background(), "assets/near/b.png"); !errors.Is(err, ErrNotFound) || b.asked != 0 {
		t.Errorf("a missing file: %v, asked %d", err, b.asked)
	}
	if _, _, _, err := s.OpenFileTag(context.Background(), "assets/far/a.png"); errors.Is(err, ErrNotFound) || b.asked != 1 {
		t.Errorf("an unknown file: %v, asked %d", err, b.asked)
	}
}

// A device that has exactly what the server has goes on from the server's
// commit, when it is asked to; with something of its own it stays.
func TestJoinToTip(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	srv := f.first()
	p := mustCreate(t, srv, "", meta("title", "Page"), lines)
	mustSync(t, srv)
	dev := f.clone("dev")
	setBody(t, dev, p.ID, func(b string) string { return b + "sent\n" })
	if err := dev.Flush(); err != nil {
		t.Fatal(err)
	}
	cut := headOf(t, dev)
	setBody(t, srv, p.ID, func(b string) string { return b + "sent\n" })
	mustSync(t, srv)
	mustJoin(t, dev, on(serverFirst, cut))
	if headOf(t, dev) != cut {
		t.Fatal("the space moved without being asked to")
	}
	o := on(serverFirst, cut)
	o.ToTip = true
	if res := mustJoin(t, dev, o); headOf(t, dev) != f.tip() || res.Changed != 0 || res.Head != f.tip() || res.Tip != f.tip() {
		t.Fatalf("at %s, %+v", headOf(t, dev), res)
	}
	setBody(t, dev, p.ID, func(b string) string { return b + "more\n" })
	o.Base = f.tip()
	if mustJoin(t, dev, o); len(unsent(t, dev, f.tip())) != 1 {
		t.Error("what was written since is gone")
	}
	consistent(t, dev)
}

// A git that was stopped has said nothing: no call takes it for "there is none".
func TestAStoppedGitIsNoAnswer(t *testing.T) {
	t.Parallel()
	m := stopMove(t, false)
	head := headOf(t, m.dev)
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	o := on(serverFirst, m.last)
	o.ToTip = true
	calls := map[string]func() error{
		"Join":         func() error { _, err := m.dev.Join(ctx, o); return err },
		"FinishMove":   func() error { _, err := m.dev.FinishMove(ctx, m.from, m.to); return err },
		"Readable":     func() error { _, err := m.dev.Readable(ctx, m.to, nil); return err },
		"ChangesSince": func() error { _, _, err := m.dev.ChangesSince(ctx, m.last); return err },
		"CommonBase":   func() error { _, err := m.dev.CommonBase(ctx, m.to); return err },
		"KeepHead":     func() error { return m.dev.KeepHead(ctx) },
		"FindApplied":  func() error { _, err := m.dev.FindApplied(ctx, "change", m.last); return err },
		"Apply":        func() error { _, err := m.dev.Apply(ctx, Author{}, "change", m.last, nil); return err },
	}
	for name, f := range calls {
		if err := f(); err == nil || errors.Is(err, ErrBaseUnknown) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if headOf(t, m.dev) != head {
		t.Error("the space moved")
	}
}
