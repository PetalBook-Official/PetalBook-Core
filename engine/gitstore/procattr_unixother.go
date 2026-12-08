//go:build unix && !linux

package gitstore

import (
	"os/exec"
	"syscall"
)

// Only Linux can have a child killed when its parent dies: elsewhere a git
// that outlives a crashed server runs on (docs/design/storage-and-sync.md, 4.11).
const killedWithParent, killsChildrenWithParent = false, false

func tieToParent(*syscall.SysProcAttr) {}

func runPinned(cmd *exec.Cmd) error { return cmd.Run() }
