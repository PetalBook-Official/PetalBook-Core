package datalock

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// SpaceDir is the directory to lock for the space in root. It makes nothing.
// It is the space's .git folder, which is not in the work tree (the person's
// files, which are committed); a .git file that names the folder (a linked
// checkout) is followed. A space that is not a repository yet has nothing to
// corrupt: SpaceDir answers "" and the caller locks its .git folder once
// opening has made it.
func SpaceDir(root string) (string, error) {
	root, err := filepath.Abs(root)
	if err != nil {
		return "", err
	}
	dotGit := filepath.Join(root, ".git")
	fi, err := os.Lstat(dotGit)
	switch {
	case err == nil && fi.IsDir():
		return dotGit, nil
	case err == nil:
		// A .git file: "gitdir: <path>".
		b, rerr := os.ReadFile(dotGit)
		if rerr == nil {
			if rest, ok := strings.CutPrefix(strings.TrimSpace(string(b)), "gitdir:"); ok {
				d := strings.TrimSpace(rest)
				if !filepath.IsAbs(d) {
					d = filepath.Join(root, d)
				}
				if di, serr := os.Stat(d); serr == nil && di.IsDir() {
					return d, nil
				}
			}
		}
		return "", fmt.Errorf("%s is not a Git folder or a link to one", dotGit)
	case errors.Is(err, os.ErrNotExist):
		return "", nil
	default:
		return "", err
	}
}
