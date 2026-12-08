package gitstore

import (
	"os/exec"
	"runtime"
	"syscall"
)

// killedWithParent: git gets SIGTERM when the server dies, whatever kills
// it, and removes its lock files as it ends. What git started (ssh, a remote
// helper) is not signalled; it ends when git's end of its pipes closes.
const killedWithParent, killsChildrenWithParent = true, false

func tieToParent(a *syscall.SysProcAttr) { a.Pdeathsig = syscall.SIGTERM }

// runPinned runs cmd on a thread of its own. Linux sends Pdeathsig when the
// thread that started the child ends, not the process; the Go runtime ends a
// thread only when a goroutine locked to it ends without unlocking, so
// holding the thread while git runs keeps the signal for the server's death.
func runPinned(cmd *exec.Cmd) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	return cmd.Run()
}
