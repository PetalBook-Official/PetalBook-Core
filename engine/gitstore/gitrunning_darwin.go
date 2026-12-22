package gitstore

import (
	"bytes"
	"encoding/binary"
	"errors"
	"path/filepath"

	"golang.org/x/sys/unix"
)

func gitWorkingIn([]string) (bool, error) {
	procs, err := unix.SysctlKinfoProcSlice("kern.proc.all")
	if err != nil {
		return true, err
	}
	for i := range procs {
		p := &procs[i].Proc
		if unix.ByteSliceToString(p.P_comm[:]) == "git" && !isFsmonitor(int(p.P_pid)) {
			return true, nil
		}
	}
	return false, nil
}

// isFsmonitor says whether a git process is the file system monitor, which
// runs for hours and holds no lock while it runs. It is false when the process
// does not show its arguments.
func isFsmonitor(pid int) bool {
	args, err := processArgs(pid)
	return err == nil && len(args) > 0 && filepath.Base(args[0]) == "git" && gitCommand(args) == "fsmonitor--daemon"
}

// processArgs reads the arguments a process was started with. The kernel
// gives their number, the path of the program, zeros up to the next word,
// and then the arguments and the environment, each ended by a zero. An empty
// first argument is lost among the zeros.
func processArgs(pid int) ([]string, error) {
	raw, err := unix.SysctlRaw("kern.procargs2", pid)
	if err != nil {
		return nil, err
	}
	short := errors.New("the arguments of the process are incomplete")
	if len(raw) < 4 {
		return nil, short
	}
	n := int(binary.NativeEndian.Uint32(raw))
	_, rest, ok := bytes.Cut(raw[4:], []byte{0})
	if !ok {
		return nil, short
	}
	rest = bytes.TrimLeft(rest, "\x00")
	var args []string
	for len(args) < n {
		arg, after, ok := bytes.Cut(rest, []byte{0})
		if !ok {
			return nil, short
		}
		args, rest = append(args, string(arg)), after
	}
	return args, nil
}

// gitCommand is the command in the arguments of git, after its own options.
func gitCommand(args []string) string {
	for i := 1; i < len(args); i++ {
		switch a := args[i]; a {
		case "-c", "-C", "--git-dir", "--work-tree", "--namespace", "--config-env", "--attr-source":
			i++ // its value
		default:
			if len(a) == 0 || a[0] != '-' {
				return a
			}
		}
	}
	return ""
}
