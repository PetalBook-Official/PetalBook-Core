package filestore

import (
	"os"
	"path"
	"path/filepath"
	"slices"
	"strings"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"

	"petalbook.app/core/engine/page"
)

// names are the files of the folder by what the disk takes for one name.
type names struct {
	fold func(p string) string
	at   map[string]*named
}

// named is what has a name: a file, or a folder, by the ways it is written in
// the paths of files.
type named struct {
	file string
	dirs map[string]int
}

func newNames(fold func(string) string) *names { return &names{fold: fold, at: map[string]*named{}} }

func above(p string, f func(dir string)) {
	for d := path.Dir(p); d != "."; d = path.Dir(d) {
		f(d)
	}
}

func (n *names) add(p string) {
	get := func(p string) *named {
		k := n.fold(p)
		if n.at[k] == nil {
			n.at[k] = &named{}
		}
		return n.at[k]
	}
	get(p).file = p
	above(p, func(d string) {
		x := get(d)
		if x.dirs == nil {
			x.dirs = map[string]int{}
		}
		x.dirs[d]++
	})
}

func (n *names) remove(p string) {
	if x := n.at[n.fold(p)]; x != nil && x.file == p {
		x.file = ""
	}
	above(p, func(d string) {
		if x := n.at[n.fold(d)]; x != nil {
			if x.dirs[d]--; x.dirs[d] <= 0 {
				delete(x.dirs, d)
			}
		}
	})
}

// clash says whether a file cannot be at p beside what is there: its name is
// taken, by a file or a folder, or a folder on the way to it is a file, or is
// written otherwise.
func (n *names) clash(p string) bool {
	if x := n.at[n.fold(p)]; x != nil && (x.file != "" || len(x.dirs) > 0) {
		return true
	}
	bad := false
	above(p, func(d string) {
		x := n.at[n.fold(d)]
		if x == nil {
			return
		}
		if x.file != "" {
			bad = true
		}
		for as := range x.dirs {
			bad = bad || as != d
		}
	})
	return bad
}

// foldOf finds out how the disk of dir compares names: exactly, or without
// regard to case and to how a letter is composed.
// When it cannot be tried it is said to do so: then a file waits that need not.
func foldOf(dir string) func(string) string {
	exact := func(p string) string { return p }
	const letter = "\u00c5" // composed; "A\u030a" is the same letter
	base := path.Base(filepath.ToSlash(tempName(dir)))
	name := filepath.Join(dir, base+"a"+letter)
	f, err := os.OpenFile(name, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return page.NameKey
	}
	f.Close()
	defer os.Remove(name)
	for _, other := range []string{base + "A" + letter, norm.NFD.String(base + "a" + letter)} {
		if _, err := os.Lstat(filepath.Join(dir, other)); err == nil {
			return page.NameKey
		}
	}
	return exact
}

// longestPath leaves room for where the space is: iOS has 1024 bytes for all.
const longestPath = 700

// canBeHere says whether a path of the server's can be a file of the folder. A
// hidden name is one only in the space's settings, or keeps a folder.
func canBeHere(p string) bool {
	if p == "" || len(p) > longestPath || path.Clean(p) != p || !filepath.IsLocal(filepath.FromSlash(p)) || strings.Contains(p, `\`) || strings.Contains(p, tempMark) || !utf8.ValidString(p) {
		return false
	}
	if filepath.Separator == '\\' && strings.ContainsAny(p, `<>:"|?*`) {
		return false
	}
	segs := strings.Split(p, "/")
	for i, s := range segs {
		hidden := strings.HasPrefix(s, ".")
		if len(s) > 255 || hidden && !(i == 0 && s == ".petalbook" && len(segs) > 1) && !(i == len(segs)-1 && s == ".gitkeep") {
			return false
		}
	}
	return true
}

// folds says whether the disk takes names for one that are written otherwise.
func (s *Store) folds() bool {
	if s.fold == nil {
		if s.fold = s.opt.fold; s.fold == nil {
			s.fold = foldOf(s.opt.Root)
		}
	}
	return s.fold("a") == s.fold("A")
}

// takesName says whether the disk takes the names of a path at all: Apple's
// refuses some, and is asked before anything is promised.
func (s *Store) takesName(p string) bool {
	for seg := range strings.SplitSeq(p, "/") {
		if _, err := os.Lstat(filepath.Join(s.opt.Root, seg)); err != nil && !gone(err) {
			return false
		}
	}
	return true
}

// spell takes away the folders above p that the disk takes for those of p and that
// are written otherwise, when no file is in them: they are made anew, as p has
// them. (Renamed they would not be: Linux takes the two names for one, and does
// nothing.) was are paths in these, as they were written.
func (s *Store) spell(p string) (was []string, err error) {
	var dirs []string
	above(p, func(d string) { dirs = append(dirs, d) })
	slices.Reverse(dirs)
	for _, d := range dirs {
		es, err := os.ReadDir(s.abs(path.Dir(d)))
		if gone(err) {
			return was, nil
		} else if err != nil {
			return was, err
		}
		other := ""
		for _, e := range es {
			if e.Name() == path.Base(d) {
				other = ""
				break
			}
			if e.IsDir() && s.fold(e.Name()) == s.fold(path.Base(d)) {
				other = path.Join(path.Dir(d), e.Name())
			}
		}
		if other == "" || !s.noFiles(other) {
			continue
		}
		// Every folder is empty: from the innermost on.
		var in []string
		filepath.WalkDir(s.abs(other), func(dir string, _ os.DirEntry, err error) error {
			in = append(in, dir)
			return err
		})
		for _, dir := range slices.Backward(in) {
			if err := os.Remove(dir); err != nil && !gone(err) {
				return was, err
			}
		}
		return append(was, other+strings.TrimPrefix(p, d)), nil
	}
	return was, nil
}

// noFiles says whether a folder has no file in it, at any depth.
func (s *Store) noFiles(d string) bool {
	return filepath.WalkDir(s.abs(d), func(_ string, e os.DirEntry, err error) error {
		if err == nil && !e.IsDir() {
			err = os.ErrExist
		}
		return err
	}) == nil
}

// dropEmpty removes the folders above p that have nothing in them.
func (s *Store) dropEmpty(p string) {
	for d := path.Dir(p); d != "."; d = path.Dir(d) {
		if os.Remove(s.abs(d)) != nil {
			return
		}
	}
}
