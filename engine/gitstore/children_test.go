package gitstore

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

// The test binary stands for git in these tests (TestMain hands over to
// fakeGitMain): as "git" it starts a child of its own that shares its
// standard output, the way git starts ssh or a remote helper, writes both
// process ids into the folder PB_FAKE_GIT names, and then hangs like a
// remote that never answers.
const fakeGitEnv = "PB_FAKE_GIT"

func fakeGitMain() bool {
	dir := os.Getenv(fakeGitEnv)
	if dir == "" {
		return false
	}
	if os.Getenv(fakeGitEnv+"_CHILD") == "" {
		// Not at once: git starts nothing before it has read its
		// configuration, and on Windows a child started before git joins its
		// job would not be in it.
		time.Sleep(100 * time.Millisecond)
		child := exec.Command(os.Args[0])
		child.Env = append(os.Environ(), fakeGitEnv+"_CHILD=1")
		child.Stdout = os.Stdout
		if err := child.Start(); err != nil {
			os.Exit(3)
		}
		writePid(filepath.Join(dir, "child"), child.Process.Pid)
		writePid(filepath.Join(dir, "git.pid"), os.Getpid())
	}
	time.Sleep(5 * time.Minute)
	return true
}

func writePid(file string, pid int) {
	tmp := file + ".tmp"
	if os.WriteFile(tmp, []byte(strconv.Itoa(pid)+"\n"), 0o644) == nil {
		os.Rename(tmp, file)
	}
}

// readPid waits for a process id written into file; the process is killed
// when the test ends, whatever the test found.
func readPid(t *testing.T, file string) int {
	t.Helper()
	deadline := time.Now().Add(20 * time.Second)
	for time.Now().Before(deadline) {
		if b, err := os.ReadFile(file); err == nil {
			pid, err := strconv.Atoi(strings.TrimSpace(string(b)))
			if err != nil {
				t.Fatal(err)
			}
			t.Cleanup(func() { killPid(pid) })
			return pid
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("%s was never written", file)
	return 0
}

func waitGone(t *testing.T, pid int, what string) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for alive(pid) {
		if time.Now().After(deadline) {
			t.Fatalf("%s (pid %d) still runs", what, pid)
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func useTestBinaryAsGit(t *testing.T) {
	t.Helper()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { SetProgram("") })
	if err := SetProgram(exe); err != nil {
		t.Fatal(err)
	}
}

// A cancelled command ends at once with everything git started under it (an
// ssh, a remote helper), not after the remote's timeout, and leaves no
// process behind.
func TestCancelKillsGitAndItsChildren(t *testing.T) {
	useTestBinaryAsGit(t)
	dir := t.TempDir()
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan error, 1)
	go func() {
		_, _, err := RunReal(ctx, Cmd{Dir: dir, Args: []string{"version"}, Env: []string{fakeGitEnv + "=" + dir}})
		done <- err
	}()
	gitPid, child := readPid(t, filepath.Join(dir, "git.pid")), readPid(t, filepath.Join(dir, "child"))
	start := time.Now()
	cancel()
	select {
	case err := <-done:
		if !errors.Is(err, context.Canceled) {
			t.Errorf("the cancelled command: %v", err)
		}
	case <-time.After(20 * time.Second):
		t.Fatal("the cancelled command did not return")
	}
	// Not the 3 s that Run gives a child holding git's output.
	if d := time.Since(start); d > 2*time.Second {
		t.Errorf("the cancelled command took %v to return", d)
	}
	waitGone(t, gitPid, "git")
	waitGone(t, child, "the child of git")
}

// The helper process of TestGitDiesWithTheServer: a server that runs one git
// command that never ends.
func TestHelperServerRunningGit(t *testing.T) {
	dir := os.Getenv("PB_TEST_SERVER")
	if dir == "" {
		t.Skip("the helper of TestGitDiesWithTheServer")
	}
	exe, _ := os.Executable()
	if err := SetProgram(exe); err != nil {
		t.Fatal(err)
	}
	RunReal(context.Background(), Cmd{Dir: dir, Args: []string{"version"}, Env: []string{fakeGitEnv + "=" + dir}})
}

// A server that is killed (a crash, an out-of-memory kill, kill -9) takes its
// git with it: an orphaned git would go on holding the repository's locks
// while the next server starts.
func TestGitDiesWithTheServer(t *testing.T) {
	if !killedWithParent {
		t.Skip("on this platform a child does not end with its parent")
	}
	t.Parallel()
	dir := t.TempDir()
	exe, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	server := exec.Command(exe, "-test.run=^TestHelperServerRunningGit$", "-test.count=1")
	server.Env = append(os.Environ(), "PB_TEST_SERVER="+dir)
	if err := server.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { server.Process.Kill(); server.Wait() })
	gitPid, child := readPid(t, filepath.Join(dir, "git.pid")), readPid(t, filepath.Join(dir, "child"))
	if err := server.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	server.Wait()
	waitGone(t, gitPid, "the git of the killed server")
	if killsChildrenWithParent {
		waitGone(t, child, "the child of the git of the killed server")
	}
}
