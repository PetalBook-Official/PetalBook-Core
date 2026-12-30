package gitstore

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"syscall"
)

func gitWorkingIn(dirs []string) (bool, error) {
	ents, err := os.ReadDir("/proc")
	if err != nil {
		return true, err
	}
	for _, e := range ents {
		pid := e.Name()
		if pid == "" || pid[0] < '0' || pid[0] > '9' {
			continue
		}
		comm, err := os.ReadFile("/proc/" + pid + "/comm")
		if err != nil || strings.TrimSpace(string(comm)) != "git" {
			continue // gone, or not git
		}
		cwd, err := os.Readlink("/proc/" + pid + "/cwd")
		if errors.Is(err, fs.ErrNotExist) {
			continue // ended meanwhile
		}
		if err != nil {
			// Mostly somebody else's: on a computer that several people use there is nearly
			// always one. A git that may not write in the directories holds no lock there.
			status, serr := os.ReadFile("/proc/" + pid + "/status")
			if errors.Is(serr, fs.ErrNotExist) || errors.Is(serr, syscall.ESRCH) {
				continue
			}
			if serr == nil && !mayWrite(string(status), dirs) {
				continue
			}
			return true, fmt.Errorf("git (process %s) runs where this process cannot see: %w", pid, err)
		}
		for _, d := range dirs {
			if within(cwd, d) {
				return true, nil
			}
		}
	}
	return false, nil
}

// mayWrite says whether the process that status (/proc/<pid>/status) is of could make a
// file in one of dirs, by its users, its groups and its capabilities. It is true whenever
// that cannot be told, as on a file system of another computer, where the bits are not all
// there is to it. (The bits of the group are also the most that an access list gives anybody
// but the owner. A mount that gives the owners other numbers is not seen.)
func mayWrite(status string, dirs []string) bool {
	field := func(name string) ([]string, bool) {
		for line := range strings.Lines(status) {
			if rest, ok := strings.CutPrefix(line, name+":"); ok {
				return strings.Fields(rest), true
			}
		}
		return nil, false
	}
	users, ok1 := field("Uid")
	groups, ok2 := field("Gid")
	more, ok3 := field("Groups")
	caps, ok4 := field("CapPrm")
	if !ok1 || !ok2 || !ok3 || !ok4 || len(users) == 0 || len(caps) != 1 || strings.Trim(caps[0], "0") != "" || slices.Contains(users, "0") {
		return true
	}
	groups = append(groups, more...)
	all, err := lockDirs(dirs)
	if err != nil {
		return true
	}
	for _, d := range all {
		fi, err := os.Stat(d)
		if errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err != nil || !onThisComputer(d) {
			return true
		}
		st, ok := fi.Sys().(*syscall.Stat_t)
		if !ok || fi.Mode()&0o002 != 0 || slices.Contains(users, strconv.FormatUint(uint64(st.Uid), 10)) {
			return true
		}
		if fi.Mode()&0o020 != 0 && (hasAccessList(d) || slices.Contains(groups, strconv.FormatUint(uint64(st.Gid), 10))) {
			return true
		}
	}
	return false
}

// lockDirs are the directories in which staleLocks looks: one further in may be open to
// more than those above it.
func lockDirs(dirs []string) (all []string, err error) {
	for _, d := range dirs {
		all = append(all, d, filepath.Join(d, "objects", "info", "commit-graphs"))
		for _, sub := range []string{"refs", "logs"} {
			if err := filepath.WalkDir(filepath.Join(d, sub), func(p string, e fs.DirEntry, err error) error {
				if errors.Is(err, fs.ErrNotExist) {
					return nil
				}
				if err == nil && (e.IsDir() || e.Type()&fs.ModeSymlink != 0) {
					all = append(all, p)
				}
				return err
			}); err != nil {
				return nil, err
			}
		}
	}
	return all, nil
}

// onThisComputer says whether d is on a file system that is known to go by its owners, bits
// and access lists alone.
func onThisComputer(d string) bool {
	var st syscall.Statfs_t
	if syscall.Statfs(d, &st) != nil {
		return false
	}
	switch uint32(st.Type) {
	case 0xef53, // ext2 to ext4
		0x58465342, // xfs
		0x9123683e, // btrfs
		0x2fc12fc1, // zfs
		0xf2f52010, // f2fs
		0x01021994, // tmpfs
		0x794c7630: // overlay
		return true
	}
	return false
}

// hasAccessList says whether d has a list of others who may write in it, or that it
// cannot be told.
func hasAccessList(d string) bool {
	_, err := syscall.Getxattr(d, "system.posix_acl_access", nil)
	return !errors.Is(err, syscall.ENODATA) && !errors.Is(err, syscall.ENOTSUP)
}
