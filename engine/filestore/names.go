package filestore

import (
	"os"
	"path"
	"path/filepath"
	"strings"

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
			n.at[k] = &named{dirs: map[string]int{}}
		}
		return n.at[k]
	}
	get(p).file = p
	above(p, func(d string) { get(d).dirs[d]++ })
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
	if p == "" || len(p) > longestPath || path.Clean(p) != p || !filepath.IsLocal(filepath.FromSlash(p)) || strings.Contains(p, `\`) || strings.Contains(p, tempMark) {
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

// dropEmpty removes the folders above p that have nothing in them.
func (s *Store) dropEmpty(p string) {
	for d := path.Dir(p); d != "."; d = path.Dir(d) {
		if os.Remove(s.abs(d)) != nil {
			return
		}
	}
}
