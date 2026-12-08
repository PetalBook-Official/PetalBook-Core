//go:build unix

package gitstore

import (
	"os/exec"
	"sync"
	"syscall"
	"time"
)

// killAfter is how long a cancelled git has, after SIGTERM, before its
// process group is killed outright.
const killAfter = time.Second

// runChild runs git in its own process group. A cancelled context sends the
// whole group SIGTERM, so that a hung ssh or remote helper under git ends
// with it and git removes the lock files it holds (git does that on
// SIGTERM), and SIGKILL after killAfter if it is still there. With tie, on
// Linux, git also gets SIGTERM when the server itself dies (tieToParent).
func runChild(cmd *exec.Cmd, tie bool) error {
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	if tie {
		tieToParent(cmd.SysProcAttr)
	}
	var mu sync.Mutex
	ended := false
	cmd.Cancel = func() error {
		pgid := cmd.Process.Pid
		err := syscall.Kill(-pgid, syscall.SIGTERM)
		time.AfterFunc(killAfter, func() {
			mu.Lock()
			defer mu.Unlock()
			// Until Run returns, git is at worst a zombie not yet waited
			// for, so its process group id cannot have been reused.
			if !ended {
				syscall.Kill(-pgid, syscall.SIGKILL)
			}
		})
		return err
	}
	err := runPinned(cmd)
	mu.Lock()
	ended = true
	mu.Unlock()
	return err
}
