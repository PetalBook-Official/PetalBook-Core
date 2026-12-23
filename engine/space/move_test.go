package space

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// halfMoved is a space whose sync was cut short: git had taken a file away and
// not written it again.
type halfMoved struct {
	f    *syncFx
	root string // the folder as a power cut leaves it, with git's locks
	page string // the id of the page that both sides have
	tip  string // what the sync was bringing
}

const newName = "Name of the others"

// cutMove has a device sync with the repository and takes its folder as it is
// while git is about to write held. With both, the device has a change of its
// own, and what it moves to is a merge.
func cutMove(t *testing.T, held string, both bool) *halfMoved {
	t.Helper()
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Page"), lines)
	mustCreate(t, a, "", meta("title", "Other"), "o\n")
	mustSync(t, a)
	dev := f.clone("dev")
	setBody(t, a, p.ID, func(b string) string { return strings.Replace(b, "one\n", "others\n", 1) })
	if err := a.SetName(Author{}, newName); err != nil {
		t.Fatal(err)
	}
	mustSync(t, a)
	if both {
		setBody(t, dev, p.ID, func(b string) string { return strings.Replace(b, "eight\n", "device\n", 1) })
	}
	h := &halfMoved{f: f, page: p.ID, tip: f.tip()}
	goOn := holdGit(t, dev.Root(), held)
	ended := make(chan error, 1)
	go func() { _, err := dev.Sync(context.Background()); ended <- err }()
	waitHeld(t, dev.Root())
	h.root = filepath.Join(realTempDir(t), "half")
	if err := os.CopyFS(h.root, os.DirFS(dev.Root())); err != nil {
		t.Fatal(err)
	}
	goOn()
	if err := <-ended; err != nil {
		t.Fatal(err)
	}
	if err := os.Remove(filepath.Join(h.root, ".git", "info", "attributes")); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(filepath.Join(h.root, filepath.FromSlash(held))); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("%s is there: %v", held, err)
	}
	// Only the merge that was cut short is looked at, not the one that ended.
	git(t, f.remote, "update-ref", "refs/heads/main", h.tip)
	return h
}

// holdGit has git stop in root when it is about to write the file, until the
// function returned is called.
func holdGit(t *testing.T, root, file string) (goOn func()) {
	t.Helper()
	git(t, root, "config", "filter.hold.smudge", "touch .git/held; while [ ! -e .git/go-on ]; do sleep 0.05; done; cat")
	if err := os.MkdirAll(filepath.Join(root, ".git", "info"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, ".git", "info", "attributes"), []byte(file+" filter=hold\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	goOn = func() { os.WriteFile(filepath.Join(root, ".git", "go-on"), nil, 0o644) }
	t.Cleanup(goOn) // whatever fails, that git ends
	return goOn
}

func waitHeld(t *testing.T, root string) {
	t.Helper()
	for end := time.Now().Add(time.Minute); ; time.Sleep(10 * time.Millisecond) {
		if _, err := os.Stat(filepath.Join(root, ".git", "held")); err == nil {
			return
		}
		if time.Now().After(end) {
			t.Fatal("git did not come to the file")
		}
	}
}

func (h *halfMoved) open(t *testing.T) *Space {
	t.Helper()
	s := openAt(t, h.root, func(o *Options) { o.Committer = "Service <svc@example.test>"; o.ClearStaleGitLocks = true })
	h.f.enable(s)
	return s
}

func (h *halfMoved) age(t *testing.T) {
	t.Helper()
	old := time.Now().Add(-2 * gitstore.StaleLockAge)
	if err := os.Chtimes(filepath.Join(h.root, ".git", "index.lock"), old, old); err != nil {
		t.Fatal(err)
	}
}

// whole: the space and the repository are the same, and have everything that
// anybody wrote and nothing that nobody did.
func (h *halfMoved) whole(t *testing.T, s *Space, both bool) {
	t.Helper()
	mustSync(t, s)
	if headOf(t, s) != h.f.tip() || git(t, s.Root(), "status", "--porcelain") != "" {
		t.Errorf("not in step:\n%s", git(t, s.Root(), "status", "--porcelain"))
	}
	if got := git(t, h.f.remote, "ls-tree", "-r", "--name-only", "main"); strings.Contains(got, "conflict") || !strings.Contains(got, "Other.md") {
		t.Errorf("the repository has\n%s", got)
	}
	if got := git(t, h.f.remote, "show", "main:.petalbook/space.yml"); !strings.Contains(got, newName) {
		t.Errorf("the settings are %q", got)
	}
	if s.Name() != newName {
		t.Errorf("the space is called %q", s.Name())
	}
	page := bodyOf(t, s, h.page)
	if !strings.Contains(page, "others\n") || strings.Contains(page, "device\n") != both {
		t.Errorf("the page is %q", page)
	}
	if _, err := os.Lstat(filepath.Join(h.root, ".git", moveNoteFile)); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the note is left: %v", err)
	}
	consistent(t, s)
}

// The process, and git with it, ends while git moves the files of a sync. What
// git had taken away is nobody's deletion: not of a page, and not of the
// settings, which were made anew and sent to everyone.
func TestASyncCutShortInTheMove(t *testing.T) {
	t.Parallel()
	for name, held := range map[string]string{"page": "Page.md", "settings": ".petalbook/space.yml"} {
		for _, both := range []bool{false, true} {
			if both {
				name += ", both changed"
			}
			t.Run(name, func(t *testing.T) {
				t.Parallel()
				h := cutMove(t, held, both)
				h.age(t)
				h.whole(t, h.open(t), both)
			})
		}
	}
}

// A lock that may be a living git's is not touched. Until it is known for a dead
// one's the space can be read, and nothing is written or committed.
func TestASyncCutShortBesideAYoungLock(t *testing.T) {
	t.Parallel()
	for name, held := range map[string]string{"page": "Page.md", "settings": ".petalbook/space.yml"} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			h := cutMove(t, held, true)
			s := h.open(t)
			head := headOf(t, s)
			refused := func() {
				t.Helper()
				var ue *UnavailableError
				if _, err := s.Create(Author{}, CreateInput{Meta: meta("title", "Early"), Body: "e\n"}); !errors.As(err, &ue) {
					t.Errorf("a page: %v", err)
				}
				if _, err := s.CreateFolder(Author{}, "Early"); !errors.As(err, &ue) {
					t.Errorf("a folder: %v", err)
				}
				var se *SyncError
				if _, err := s.Sync(context.Background()); !errors.As(err, &se) || se.Code != SyncBusy {
					t.Errorf("a sync: %v", err)
				}
			}
			refused()
			if _, err := s.Tree(); err != nil {
				t.Errorf("not readable: %v", err)
			}
			if err := s.Close(); err != nil {
				t.Fatal(err)
			}
			s = h.open(t) // once more, as young
			refused()
			if _, err := os.Lstat(filepath.Join(h.root, ".git", "index.lock")); err != nil {
				t.Fatalf("the lock: %v", err)
			}
			if headOf(t, s) != head || h.f.tip() != h.tip {
				t.Error("something was committed")
			}
			h.age(t)
			mustCreate(t, s, "", meta("title", "Later"), "l\n") // by itself, with the next change
			h.whole(t, s, true)
		})
	}
}

// Where nobody else uses the repository (ClearStaleGitLocks) an old lock is a
// dead git's, whatever git runs. On Windows any git at all would keep it.
func TestAnOldLockGoesWhereTheSpaceIsAlone(t *testing.T) {
	t.Parallel()
	h := cutMove(t, "Page.md", true)
	other := exec.Command("git", "-C", h.root, "cat-file", "--batch")
	in, err := other.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := other.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { in.Close(); other.Wait() })
	for end := time.Now().Add(time.Minute); ; time.Sleep(10 * time.Millisecond) {
		if busy, _ := gitstore.GitWorkingIn([]string{h.root}); busy {
			break
		}
		if time.Now().After(end) {
			t.Fatal("the other git is not seen")
		}
	}
	s := h.open(t)
	h.age(t)
	mustCreate(t, s, "", meta("title", "Later"), "l\n")
	h.whole(t, s, true)
}

// git is killed and the process goes on: it is put right at once.
func TestGitKilledInTheMoveOfASync(t *testing.T) {
	t.Parallel()
	if runtime.GOOS == "windows" {
		t.Skip("finds git by its process group")
	}
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Page"), lines)
	mustSync(t, a)
	dev := f.clone("dev")
	setBody(t, a, p.ID, func(b string) string { return strings.Replace(b, "one\n", "others\n", 1) })
	mustSync(t, a)
	goOn := holdGit(t, dev.Root(), "Page.md")
	// The filter says which git it is of: that git leads its process group.
	git(t, dev.Root(), "config", "filter.hold.smudge", "ps -o pgid= -p $$ > .git/pgid; touch .git/held; while [ ! -e .git/go-on ]; do sleep 0.05; done; cat")
	ended := make(chan error, 1)
	go func() { _, err := dev.Sync(context.Background()); ended <- err }()
	waitHeld(t, dev.Root())
	if err := os.Remove(filepath.Join(dev.Root(), ".git", "info", "attributes")); err != nil {
		t.Fatal(err)
	}
	pid, err := os.ReadFile(filepath.Join(dev.Root(), ".git", "pgid"))
	if err != nil {
		t.Fatal(err)
	}
	if out, err := exec.Command("kill", "-TERM", strings.TrimSpace(string(pid))).CombinedOutput(); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	goOn()
	if err := <-ended; err == nil {
		t.Fatal("the sync did not fail")
	}
	if got := bodyOf(t, dev, p.ID); !strings.Contains(got, "others\n") {
		t.Errorf("the page is %q", got)
	}
	mustSync(t, dev)
	sameFiles(t, a, dev)
	consistent(t, dev)
}

// The time of a sync ends, or it is canceled, while git moves the files: that
// git goes on to its end.
func TestTheEndOfTheTimeDoesNotStopAMove(t *testing.T) {
	t.Parallel()
	for _, both := range []bool{false, true} {
		f := newSyncFx(t)
		a := f.first()
		p := mustCreate(t, a, "", meta("title", "Page"), lines)
		mustSync(t, a)
		dev := f.clone("dev")
		setBody(t, a, p.ID, func(b string) string { return strings.Replace(b, "one\n", "others\n", 1) })
		mustSync(t, a)
		if both {
			setBody(t, dev, p.ID, func(b string) string { return strings.Replace(b, "eight\n", "device\n", 1) })
		}
		goOn := holdGit(t, dev.Root(), "Page.md")
		ctx := &endable{Context: context.Background(), done: make(chan struct{})}
		ctx.at.Store(time.Now().Add(time.Hour))
		dev.syn.Load().hook = func(stage string) {
			if stage == "fetched" {
				ctx.at.Store(time.Now().Add(time.Second)) // the time that is left for the rest
			}
		}
		ended := make(chan struct{})
		go func() { defer close(ended); dev.Sync(ctx) }()
		waitHeld(t, dev.Root())
		time.Sleep(time.Until(ctx.at.Load().(time.Time)))
		close(ctx.done)
		select {
		case <-ended:
			t.Error("the sync left its git alone")
		case <-time.After(200 * time.Millisecond):
		}
		goOn()
		<-ended
		if out := git(t, dev.Root(), "status", "--porcelain"); out != "" {
			t.Errorf("the files are half moved:\n%s", out)
		}
		if got := bodyOf(t, dev, p.ID); !strings.Contains(got, "others\n") || strings.Contains(got, "device\n") != both {
			t.Errorf("the page is %q", got)
		}
		mustSync(t, dev)
		consistent(t, dev)
	}
}

// endable is a context whose deadline the test sets late, so that the way to
// the move may take as long as it does on a slow machine.
type endable struct {
	context.Context
	at   atomic.Value // time.Time
	done chan struct{}
}

func (c *endable) Deadline() (time.Time, bool) { return c.at.Load().(time.Time), true }
func (c *endable) Done() <-chan struct{}       { return c.done }
func (c *endable) Err() error {
	select {
	case <-c.done:
		return context.DeadlineExceeded
	default:
		return nil
	}
}
