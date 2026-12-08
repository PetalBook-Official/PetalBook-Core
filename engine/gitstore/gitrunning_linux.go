package gitstore

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"strings"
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
