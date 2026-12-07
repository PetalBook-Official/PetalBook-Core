package datalock

import (
	"bufio"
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

// The helper process: the test binary run again with HELPER_DIR set. It takes
// the lock, says so, and holds it until its stdin closes.
func TestMain(m *testing.M) {
	if dir := os.Getenv("DATALOCK_HELPER_DIR"); dir != "" {
		rel, err := Acquire(context.Background(), dir, 0, nil)
		if err != nil {
			os.Stdout.WriteString("error: " + err.Error() + "\n")
			os.Exit(1)
		}
		os.Stdout.WriteString("locked\n")
		buf := make([]byte, 1)
		os.Stdin.Read(buf)
		rel()
		os.Exit(0)
	}
	os.Exit(m.Run())
}

type holder struct {
	cmd *exec.Cmd
	in  interface{ Close() error }
}

func startHolder(t *testing.T, dir string) *holder {
	t.Helper()
	cmd := exec.Command(os.Args[0])
	cmd.Env = append(os.Environ(), "DATALOCK_HELPER_DIR="+dir)
	in, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	h := &holder{cmd: cmd, in: in}
	t.Cleanup(func() { cmd.Process.Kill(); cmd.Wait() })
	line, err := bufio.NewReader(out).ReadString('\n')
	if err != nil || strings.TrimSpace(line) != "locked" {
		t.Fatalf("helper: %q %v", line, err)
	}
	return h
}

// stop makes the holder release the lock and exit.
func (h *holder) stop(t *testing.T) {
	t.Helper()
	h.in.Close()
	if err := h.cmd.Wait(); err != nil {
		t.Fatal(err)
	}
}

func TestWaitsThenFailsWhileAnotherProcessHolds(t *testing.T) {
	dir := t.TempDir()
	h := startHolder(t, dir)
	start := time.Now()
	_, err := Acquire(context.Background(), dir, 600*time.Millisecond, nil)
	if !errors.Is(err, ErrLocked) {
		t.Fatalf("got %v", err)
	}
	if d := time.Since(start); d < 500*time.Millisecond {
		t.Fatalf("gave up after %v, before the wait was over", d)
	}
	pid := strconv.Itoa(h.cmd.Process.Pid)
	if !strings.Contains(err.Error(), pid) || !strings.Contains(err.Error(), dir) {
		t.Fatalf("the error names neither the directory nor process %s: %v", pid, err)
	}
}

func TestSucceedsOnceTheHolderReleases(t *testing.T) {
	dir := t.TempDir()
	h := startHolder(t, dir)
	go func() {
		time.Sleep(400 * time.Millisecond)
		h.in.Close()
	}()
	rel, err := Acquire(context.Background(), dir, 10*time.Second, nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := rel(); err != nil {
		t.Fatal(err)
	}
	if err := rel(); err != nil {
		t.Fatalf("a second release: %v", err)
	}
	if _, err := os.Stat(filepath.Join(dir, FileName)); err != nil {
		t.Fatalf("the lock file must stay: %v", err)
	}
}

func TestAKilledHolderFreesTheLock(t *testing.T) {
	dir := t.TempDir()
	h := startHolder(t, dir)
	if err := h.cmd.Process.Kill(); err != nil {
		t.Fatal(err)
	}
	h.cmd.Wait()
	rel, err := Acquire(context.Background(), dir, 5*time.Second, nil)
	if err != nil {
		t.Fatal(err)
	}
	rel()
}

func TestTwoAcquiresInOneProcessConflict(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "数据 目录")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	rel, err := Acquire(context.Background(), dir, 0, nil)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := Acquire(context.Background(), dir, 0, nil); !errors.Is(err, ErrLocked) {
		t.Fatalf("got %v", err)
	}
	rel()
	rel, err = Acquire(context.Background(), dir, 0, nil)
	if err != nil {
		t.Fatalf("after release: %v", err)
	}
	rel()
}

func TestCancelledContextStopsTheWait(t *testing.T) {
	dir := t.TempDir()
	startHolder(t, dir)
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	start := time.Now()
	_, err := Acquire(ctx, dir, time.Minute, nil)
	if !errors.Is(err, context.DeadlineExceeded) || time.Since(start) > 10*time.Second {
		t.Fatalf("got %v after %v", err, time.Since(start))
	}
}

func TestMissingDirectoryIsAnErrorNotALock(t *testing.T) {
	_, err := Acquire(context.Background(), filepath.Join(t.TempDir(), "missing"), 0, nil)
	if err == nil || errors.Is(err, ErrLocked) {
		t.Fatalf("%v", err)
	}
}
