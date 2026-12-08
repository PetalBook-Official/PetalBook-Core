//go:build !unix && !windows

package gitstore

import "os/exec"

const killedWithParent, killsChildrenWithParent = false, false

func runChild(cmd *exec.Cmd, _ bool) error { return cmd.Run() }
