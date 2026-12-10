package space

import (
	"errors"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"testing"
	"time"
)

// leaveLock puts the lock file rel of the Git directory where a git killed
// long ago would have left it.
func leaveLock(t *testing.T, root, rel string, age time.Duration) string {
	t.Helper()
	p := filepath.Join(root, ".git", filepath.FromSlash(rel))
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(p, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	old := time.Now().Add(-age)
	if err := os.Chtimes(p, old, old); err != nil {
		t.Fatal(err)
	}
	return p
}

// A crash (an out-of-memory kill, a power loss) or a kill while a fetch or
// a push writes a ref leaves git's lock files behind. A space opened by the
// server that holds the data directory removes the old ones, says so, and
// takes changes again; it no longer waits for an administrator.
func TestOpenRemovesStaleGitLocks(t *testing.T) {
	t.Parallel()
	for _, rel := range []string{"HEAD.lock", "index.lock", "refs/heads/main.lock", "refs/remotes/origin/main.lock", "packed-refs.lock", "config.lock"} {
		t.Run(strings.ReplaceAll(rel, "/", "_"), func(t *testing.T) {
			t.Parallel()
			f := newRemoteSpace(t)
			a := mustCreate(t, f.s, "", meta("title", "A"), "a1\n")
			f.s.Close()
			lock := leaveLock(t, f.root, rel, 2*time.Minute)
			var logs logBuffer
			o := f.options()
			o.Status = RemoteStatus{LastGood: f.tip()}
			f.s = openAt(t, f.root, func(opt *Options) {
				opt.Committer = "Service <svc@example.test>"
				opt.Author = "Ann <ann@example.test>"
				opt.Remote = &o
				opt.ClearStaleGitLocks = true
				opt.Logger = slog.New(slog.NewTextHandler(&logs, nil))
			})
			if _, err := os.Stat(lock); err == nil {
				t.Fatalf("%s is still there", rel)
			}
			if !strings.Contains(logs.String(), rel) {
				t.Errorf("the removal of %s was not logged:\n%s", rel, logs.String())
			}
			if _, err := f.s.Save(Author{}, a.ID, a.Rev, meta("title", "A"), "a2\n"); err != nil {
				t.Fatalf("the space refuses changes: %v", err)
			}
			if h := git(t, f.root, "rev-parse", "HEAD"); h != f.tip() {
				t.Errorf("HEAD %s, the remote %s", h, f.tip())
			}
		})
	}
}

// A lock younger than a git command can be is left alone, and so is every
// lock when the caller does not say that nothing else uses the repository.
func TestOpenLeavesYoungOrUnclaimedLocks(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name  string
		age   time.Duration
		clear bool
	}{{"young", 0, true}, {"not claimed", 2 * time.Minute, false}} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			root := filepath.Join(t.TempDir(), "space")
			openAt(t, root).Close()
			lock := leaveLock(t, root, "refs/heads/other.lock", c.age)
			openAt(t, root, func(o *Options) { o.ClearStaleGitLocks = c.clear })
			if _, err := os.Stat(lock); err != nil {
				t.Errorf("the lock was removed: %v", err)
			}
		})
	}
}

// A space that is the person's own folder (single-space mode) has the old
// locks a crash left removed too, when no git works there.
func TestOpenInAPersonsFolderRemovesStaleLocksWhenNoGitWorksThere(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("elsewhere any git on the machine (another test's) keeps the locks")
	}
	t.Parallel()
	root := filepath.Join(realTempDir(t), "space")
	openAt(t, root).Close()
	lock := leaveLock(t, root, "index.lock", 2*time.Minute)
	var logs logBuffer
	openAt(t, root, func(o *Options) {
		o.ClearStaleGitLocksIfNoGit = true
		o.Logger = slog.New(slog.NewTextHandler(&logs, nil))
	})
	if _, err := os.Stat(lock); err == nil {
		t.Fatalf("the stale lock is still there; log:\n%s", logs.String())
	}
	if !strings.Contains(logs.String(), "index.lock") {
		t.Errorf("the removal was not logged:\n%s", logs.String())
	}
}

// While the person's own git works in the folder (here: a process named git
// whose working directory is the space, like a commit whose message is being
// written), an old lock may be its own, and is left.
func TestOpenInAPersonsFolderLeavesLocksWhileTheirGitWorks(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("the test's stand-in for git is Linux's sh")
	}
	t.Parallel()
	root := filepath.Join(realTempDir(t), "space")
	openAt(t, root).Close()
	lock := leaveLock(t, root, "index.lock", 2*time.Minute)
	sh, err := exec.LookPath("sh")
	if err != nil {
		t.Skip("no sh")
	}
	b, err := os.ReadFile(sh)
	if err != nil {
		t.Fatal(err)
	}
	fake := filepath.Join(t.TempDir(), "git")
	if err := os.WriteFile(fake, b, 0o755); err != nil {
		t.Fatal(err)
	}
	theirs := exec.Command(fake, "-c", "read x") // waits for its input, which never comes
	theirs.Dir = root
	in, err := theirs.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { in.Close() })
	// A parallel test's fork may still hold the file just written open for a
	// moment ("text file busy") until its child execs: try again shortly.
	for try := 0; ; try++ {
		err := theirs.Start()
		if err == nil {
			break
		}
		if !errors.Is(err, syscall.ETXTBSY) || try == 50 {
			t.Fatal(err)
		}
		time.Sleep(10 * time.Millisecond)
		theirs = exec.Command(fake, "-c", "read x")
		theirs.Dir = root
		if in, err = theirs.StdinPipe(); err != nil {
			t.Fatal(err)
		}
	}
	t.Cleanup(func() { theirs.Process.Kill(); theirs.Wait() })
	var logs logBuffer
	openAt(t, root, func(o *Options) {
		o.ClearStaleGitLocksIfNoGit = true
		o.Logger = slog.New(slog.NewTextHandler(&logs, nil))
	})
	if _, err := os.Stat(lock); err != nil {
		t.Fatalf("the lock was removed while git worked in the folder: %v", err)
	}
	if !strings.Contains(logs.String(), "left old lock files") {
		t.Errorf("leaving the lock was not logged:\n%s", logs.String())
	}
}
