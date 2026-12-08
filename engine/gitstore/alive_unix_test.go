//go:build unix

package gitstore

import (
	"os"
	"os/exec"
	"strconv"
	"strings"
	"syscall"
)

// alive says whether pid runs (a zombie does not).
func alive(pid int) bool {
	if err := syscall.Kill(pid, 0); err != nil {
		return false
	}
	if b, err := os.ReadFile("/proc/" + strconv.Itoa(pid) + "/stat"); err == nil {
		if i := strings.LastIndexByte(string(b), ')'); i > 0 && i+2 < len(b) && b[i+2] == 'Z' {
			return false
		}
	}
	return true
}

func killPid(pid int) { syscall.Kill(pid, syscall.SIGKILL) }

// setProcessGroup puts a test's helper (sshd) in its own process group, and
// makes a cancelled context kill the whole group.
func setProcessGroup(cmd *exec.Cmd) {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	cmd.Cancel = func() error { return syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL) }
}
