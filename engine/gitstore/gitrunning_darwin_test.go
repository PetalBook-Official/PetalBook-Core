package gitstore

import (
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"golang.org/x/sys/unix"
)

// The file system monitor of git runs for hours and holds no lock while it
// runs, so it is no reason to keep the lock files of a git that was ended.
func TestFsmonitorIsNoGitAtWork(t *testing.T) {
	// A program named git that waits, whatever its arguments are.
	git := filepath.Join(t.TempDir(), "git")
	src := filepath.Join(t.TempDir(), "main.go")
	if err := os.WriteFile(src, []byte("package main\n\nimport (\n\t\"io\"\n\t\"os\"\n)\n\nfunc main() {\n\tprintln()\n\tio.Copy(io.Discard, os.Stdin)\n}\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if out, err := exec.Command("go", "build", "-o", git, src).CombinedOutput(); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	for _, c := range []struct {
		name string
		args []string // with the name it was started by
		want bool
	}{
		{"monitor", []string{"/usr/libexec/git-core/git", "fsmonitor--daemon", "run", "--detach", "--ipc-threads=8"}, true},
		{"monitor after options", []string{"git", "-c", "a.b=c", "-C", "/", "--no-pager", "--git-dir", "x", "fsmonitor--daemon", "run"}, true},
		{"commit", []string{"git", "commit", "-m", "fsmonitor--daemon"}, false},
		{"value of an option", []string{"git", "-c", "fsmonitor--daemon", "add", "-p"}, false},
		{"empty argument", []string{"git", "", "fsmonitor--daemon"}, false},
		{"another program of git", []string{"git-receive-pack", "fsmonitor--daemon"}, false},
		{"started without a name", []string{"", "add", "fsmonitor--daemon"}, false},
		{"no command", []string{"git"}, false},
	} {
		t.Run(c.name, func(t *testing.T) {
			cmd := exec.Command(git)
			cmd.Args = c.args
			in, err := cmd.StdinPipe()
			if err != nil {
				t.Fatal(err)
			}
			started, err := cmd.StderrPipe()
			if err != nil {
				t.Fatal(err)
			}
			if err := cmd.Start(); err != nil {
				t.Fatal(err)
			}
			defer func() { in.Close(); cmd.Wait() }()
			if _, err := io.ReadFull(started, make([]byte, 1)); err != nil {
				t.Fatal(err)
			}
			info, err := unix.SysctlKinfoProc("kern.proc.pid", cmd.Process.Pid)
			if err != nil {
				t.Fatal(err)
			}
			if name := unix.ByteSliceToString(info.Proc.P_comm[:]); name != "git" {
				t.Fatalf("the process is named %q", name)
			}
			if got := isFsmonitor(cmd.Process.Pid); got != c.want {
				t.Errorf("%q: monitor %v, want %v", c.args, got, c.want)
			}
		})
	}
	t.Run("arguments not shown", func(t *testing.T) {
		// Process 1 belongs to root.
		if _, err := processArgs(1); err == nil && os.Getuid() != 0 {
			t.Error("read the arguments of a process of another person")
		}
		if isFsmonitor(1) {
			t.Error("a process that does not show its arguments is left out")
		}
	})
}
