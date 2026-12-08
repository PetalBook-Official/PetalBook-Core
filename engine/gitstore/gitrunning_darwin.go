package gitstore

import "golang.org/x/sys/unix"

func gitWorkingIn([]string) (bool, error) {
	procs, err := unix.SysctlKinfoProcSlice("kern.proc.all")
	if err != nil {
		return true, err
	}
	for i := range procs {
		if unix.ByteSliceToString(procs[i].Proc.P_comm[:]) == "git" {
			return true, nil
		}
	}
	return false, nil
}
