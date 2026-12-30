package gitstore

import (
	"path/filepath"
	"strings"
)

// GitWorkingIn says whether a git process may be working in one of dirs (a
// work tree, a Git directory), for a caller about to remove the lock files
// of a repository that is the person's own folder, where their own git may
// hold one for minutes (a commit whose message is being written, git add -p).
// It is true, with an error that says why, whenever it cannot tell.
//
// On Linux it looks at the working directory of every process named git (git
// goes to the top of the work tree before it takes a lock). One whose directory
// it may not see, of another person, counts unless that person cannot write in
// dirs. On macOS and Windows, which do not show another process's working
// directory cheaply, any process named git counts, on macOS except the file
// system monitor. Elsewhere it cannot tell.
func GitWorkingIn(dirs []string) (bool, error) {
	clean := make([]string, 0, len(dirs))
	for _, d := range dirs {
		if r, err := filepath.EvalSymlinks(d); err == nil {
			d = r
		}
		clean = append(clean, filepath.Clean(d))
	}
	return gitWorkingIn(clean)
}

// within says whether path is dir or under it.
func within(path, dir string) bool {
	return path == dir || strings.HasPrefix(path, dir+string(filepath.Separator))
}
