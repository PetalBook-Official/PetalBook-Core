package space

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"unicode"

	"golang.org/x/text/unicode/norm"

	"petalbook.app/core/engine/page"
)

// dirNames answers how the folders of a space spell what is in them, for a
// change of many files: a folder is listed once at most, however many of the
// files are in it. The answers hold while nothing changes the folders, so one
// is made for each use and not kept.
type dirNames struct {
	root     string
	ops      fileOps
	lists    map[string]*folderList // by path on disk
	resolved map[string]resolvedFolder
	exact    map[string]bool // of spelledIn, by path on disk
	// made are the folders asked for that are not there, by the foldKey of
	// their path: two that some file system takes for one are one, as the
	// first is spelled.
	made map[string]string
}

type folderList struct {
	missing bool
	entries []fs.DirEntry // sorted by name
	keys    map[string]string
}

type resolvedFolder struct {
	canon   string
	existed bool
	err     error
}

func newDirNames(root string, ops fileOps) *dirNames {
	return &dirNames{root: root, ops: ops, lists: map[string]*folderList{}, resolved: map[string]resolvedFolder{}, exact: map[string]bool{}, made: map[string]string{}}
}

func (n *dirNames) list(dir string) (*folderList, error) {
	if l := n.lists[dir]; l != nil {
		return l, nil
	}
	entries, err := n.ops.ReadDir(dir)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return nil, err
	}
	byName := func(a, b fs.DirEntry) int { return strings.Compare(a.Name(), b.Name()) }
	if !slices.IsSortedFunc(entries, byName) { // os.ReadDir sorts them
		entries = slices.Clone(entries)
		slices.SortFunc(entries, byName)
	}
	l := &folderList{missing: err != nil, entries: entries}
	n.lists[dir] = l
	return l, nil
}

func (l *folderList) find(name string) fs.DirEntry {
	i, ok := slices.BinarySearchFunc(l.entries, name, func(e fs.DirEntry, name string) int { return strings.Compare(e.Name(), name) })
	if !ok {
		return nil
	}
	return l.entries[i]
}

// byKey gives the first name of each NameKey in the folder.
func (l *folderList) byKey() map[string]string {
	if l.keys == nil {
		l.keys = make(map[string]string, len(l.entries))
		for _, e := range l.entries {
			k := page.NameKey(e.Name())
			if _, ok := l.keys[k]; !ok {
				l.keys[k] = e.Name()
			}
		}
	}
	return l.keys
}

// resolve is Space.resolveFolder.
func (n *dirNames) resolve(rel string) (canon string, existed bool, err error) {
	if rel == "" {
		return "", true, nil
	}
	r, ok := n.resolved[rel]
	if !ok {
		r.canon, r.existed, r.err = n.resolveNew(rel)
		n.resolved[rel] = r
	}
	return r.canon, r.existed, r.err
}

func (n *dirNames) resolveNew(rel string) (canon string, existed bool, err error) {
	cur := n.root
	existed = true
	var out []string
	for _, seg := range strings.Split(rel, "/") {
		name := seg
		if existed {
			l, err := n.list(cur)
			if err != nil {
				return "", false, err
			}
			if e := n.entry(l, cur, seg); e == nil {
				existed = false
			} else {
				if e.Type()&fs.ModeSymlink != 0 {
					return "", false, invalidf("Path %q goes through a symbolic link.", rel)
				}
				if !e.IsDir() {
					return "", false, fmt.Errorf("%w: %q is a file", ErrExists, e.Name())
				}
				name = e.Name()
			}
		}
		if !existed {
			key := foldKey(strings.Join(append(slices.Clone(out), name), "/"))
			if had, ok := n.made[key]; ok {
				name = had
			} else {
				n.made[key] = name
			}
		}
		out = append(out, name)
		cur = filepath.Join(cur, name)
	}
	return strings.Join(out, "/"), existed, nil
}

// entry is what the folder cur has for the name seg, nil for nothing: an exact
// match wins, then one that differs only in case or Unicode form.
func (n *dirNames) entry(l *folderList, cur, seg string) fs.DirEntry {
	if l.missing {
		return nil
	}
	if e := l.find(seg); e != nil {
		return e
	}
	if name, ok := l.byKey()[page.NameKey(seg)]; ok {
		return l.find(name)
	}
	// Not in the listing under any spelling this code can fold, yet the file
	// system may still take the name for one of the entries (ß and ss, the
	// Greek sigmas, are one name to some). Ask it: the entry that is the same
	// file is the folder.
	if fi, err := n.ops.Lstat(filepath.Join(cur, seg)); err == nil {
		for _, e := range l.entries {
			if ei, err := e.Info(); err == nil && n.ops.SameFile(fi, ei) {
				return e
			}
		}
	}
	return nil
}

// spelled reports whether a path that is there is listed under this very
// spelling, in each of its parts. A file system that ignores case opens a file
// under any other too. Where another case of the name is not there, the file
// system does not, and nothing is listed.
func (n *dirNames) spelled(rel string) (bool, error) {
	cur := n.root
	for _, seg := range strings.Split(rel, "/") {
		at := filepath.Join(cur, seg)
		is, ok := n.exact[at]
		if !ok {
			var err error
			if is, err = n.spelledIn(cur, seg); err != nil {
				return false, err
			}
			n.exact[at] = is
		}
		if !is {
			return false, nil
		}
		cur = at
	}
	return true, nil
}

func (n *dirNames) spelledIn(dir, seg string) (bool, error) {
	if n.lists[dir] == nil {
		if other, certain := otherCase(seg); certain {
			if other == seg {
				return true, nil
			}
			if _, err := n.ops.Lstat(filepath.Join(dir, other)); errors.Is(err, os.ErrNotExist) {
				return true, nil
			}
		}
	}
	l, err := n.list(dir)
	if err != nil {
		return false, err
	}
	return l.find(seg) != nil, nil
}

// otherCase is name with the case of its ASCII letters changed. certain is
// false for a name that may have spellings beyond those of case: it has a
// letter outside ASCII with a case, or a character with another Unicode form or
// that a file system may pass over. Chinese has none of these.
func otherCase(name string) (other string, certain bool) {
	b := []byte(name)
	for i, r := range name {
		switch {
		case r < 0x80:
			if 'a' <= r && r <= 'z' || 'A' <= r && r <= 'Z' {
				b[i] ^= 0x20
			}
		case unicode.SimpleFold(r) != r || !unicode.In(r, unicode.Lo, unicode.Nd, unicode.P):
			return "", false
		}
	}
	if norm.NFD.String(name) != name {
		return "", false
	}
	return string(b), true
}
