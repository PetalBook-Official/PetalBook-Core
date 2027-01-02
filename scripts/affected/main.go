// Command affected names the packages whose tests a change can touch, for the
// checks of a pull request: every package that is quick to test, and a slow one
// only when the change reaches it. A push to main tests everything, so what this
// leaves out is tested there.
//
//	affected -base REF -slow ./engine/space,./client/copies [-module PATH]
//
// A package is reached by a change to itself, to any package that it or its tests
// are built from, or to a file that its tests name. A change to what everything is
// built with (go.mod, the Makefile, the workflows) reaches every package. With
// -module, a go.mod that only takes another version of that module counts as the
// files that differ between the two versions.
package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

func main() {
	base := flag.String("base", "", "the commit the change starts from")
	slow := flag.String("slow", "", "the packages to leave out when the change does not reach them, with commas between")
	module := flag.String("module", "", "a module whose new version counts as the files that changed in it")
	flag.Parse()
	out, err := affected(*base, strings.Split(*slow, ","), *module)
	if err != nil {
		fmt.Fprintln(os.Stderr, "affected:", err)
		os.Exit(1)
	}
	fmt.Println(strings.Join(out, "\n"))
}

// pkg is one package of this module: where it is, and the packages its tests are built from.
type pkg struct {
	path, dir string
	deps      map[string]bool
}

func affected(base string, slow []string, module string) ([]string, error) {
	out, err := run("git", "-c", "core.quotePath=false", "diff", "--name-only", "-z", "--no-renames", base+"...HEAD")
	if err != nil {
		return nil, err
	}
	files := strings.FieldsFunc(string(out), func(r rune) bool { return r == 0 })
	var theirs []string
	if module != "" && slices.Contains(files, "go.mod") {
		var only bool
		if theirs, only, err = bumped(base, module); err != nil {
			return nil, err
		}
		if only {
			files = slices.DeleteFunc(files, func(f string) bool { return f == "go.mod" || f == "go.sum" })
		}
	}
	pkgs, err := packages()
	if err != nil {
		return nil, err
	}
	mod, err := run("go", "list", "-m")
	if err != nil {
		return nil, err
	}
	all := len(files)+len(theirs) == 0 || slices.ContainsFunc(files, everything)
	changed := map[string]bool{}
	for _, f := range files {
		changed[owner(strings.TrimSpace(string(mod)), f)] = true
	}
	for _, f := range theirs {
		changed[owner(module, f)] = true
	}
	var res []string
	for _, p := range pkgs {
		if !slices.Contains(slow, "./"+p.dir) || all || p.reached(changed) {
			res = append(res, p.path)
			continue
		}
		named, err := names(p.dir, append(slices.Clone(files), theirs...))
		if err != nil {
			return nil, err
		}
		if named {
			res = append(res, p.path)
		}
	}
	return res, nil
}

// everything reports whether a file is one that all packages are built or tested with.
func everything(f string) bool {
	return f == "go.mod" || f == "go.sum" || f == "Makefile" || strings.HasPrefix(f, ".github/") || strings.HasPrefix(f, "scripts/") && path.Ext(f) == ".sh"
}

// owner is the import path of the folder a file is in. A file of a folder without Go
// code, such as testdata, also counts for the folders above it (reached).
func owner(module, f string) string { return path.Join(module, path.Dir(f)) }

func (p pkg) reached(changed map[string]bool) bool {
	for c := range changed {
		for d := c; d != "." && d != "/"; d = path.Dir(d) {
			if p.deps[d] {
				return true
			}
		}
	}
	return false
}

// names reports whether the tests in dir name one of the files: a test that reads a
// file of another folder writes its name and its folder's in one line.
func names(dir string, files []string) (bool, error) {
	tests, err := filepath.Glob(filepath.Join(dir, "*_test.go"))
	if err != nil {
		return false, err
	}
	for _, t := range tests {
		b, err := os.ReadFile(t)
		if err != nil {
			return false, err
		}
		for line := range bytes.Lines(b) {
			if bytes.HasPrefix(bytes.TrimSpace(line), []byte("//")) {
				continue
			}
			for _, f := range files {
				if bytes.Contains(line, []byte(path.Base(f)+`"`)) && bytes.Contains(line, []byte(path.Base(path.Dir(f)))) {
					return true, nil
				}
			}
		}
	}
	return false, nil
}

// packages lists the module's packages with what their tests are built from, on Linux and on Windows.
func packages() ([]pkg, error) {
	root, err := os.Getwd()
	if err != nil {
		return nil, err
	}
	byPath := map[string]*pkg{}
	var order []string
	for _, goos := range []string{"linux", "windows"} {
		cmd := exec.Command("go", "list", "-test", "-deps", "-json=ImportPath,Dir,Deps,ForTest,DepOnly", "./...")
		cmd.Env = append(os.Environ(), "GOOS="+goos, "CGO_ENABLED=0")
		cmd.Stderr = os.Stderr
		out, err := cmd.Output()
		if err != nil {
			return nil, err
		}
		for dec := json.NewDecoder(bytes.NewReader(out)); ; {
			var l struct {
				ImportPath, Dir, ForTest string
				Deps                     []string
				DepOnly                  bool
			}
			if err := dec.Decode(&l); errors.Is(err, io.EOF) {
				break
			} else if err != nil {
				return nil, err
			}
			if l.DepOnly {
				continue
			}
			name := strings.TrimSuffix(plain(l.ImportPath), ".test")
			if l.ForTest != "" {
				name = l.ForTest
			}
			p := byPath[name]
			if p == nil {
				dir, err := filepath.Rel(root, l.Dir)
				if err != nil {
					return nil, err
				}
				p = &pkg{path: name, dir: filepath.ToSlash(dir), deps: map[string]bool{name: true}}
				byPath[name] = p
				order = append(order, name)
			}
			for _, d := range l.Deps {
				p.deps[plain(d)] = true
			}
		}
	}
	res := make([]pkg, len(order))
	for i, n := range order {
		res[i] = *byPath[n]
	}
	return res, nil
}

// plain is an import path without the "[x.test]" that go list adds to what is built for a test.
func plain(p string) string {
	p, _, _ = strings.Cut(p, " ")
	return p
}

// bumped lists the files that differ between the version of a module that go.mod had at
// base and the one it has now. only says that nothing else in go.mod changed.
func bumped(base, module string) (files []string, only bool, err error) {
	was, err := run("git", "show", base+":go.mod")
	if err != nil {
		return nil, false, err
	}
	is, err := os.ReadFile("go.mod")
	if err != nil {
		return nil, false, err
	}
	line := regexp.MustCompile(`(?m)^(replace )?` + regexp.QuoteMeta(module) + ` => (\S+) (\S+)$`)
	a, b := line.FindSubmatch(was), line.FindSubmatch(is)
	if a == nil || b == nil {
		return nil, false, nil
	}
	// The line that requires it has the version too.
	lines := regexp.MustCompile(`(?m)^.*` + regexp.QuoteMeta(module) + ` .*$`)
	if !bytes.Equal(lines.ReplaceAll(was, nil), lines.ReplaceAll(is, nil)) {
		return nil, false, nil
	}
	var sums [2]map[string]string
	for i, m := range [][][]byte{a, b} {
		out, err := run("go", "mod", "download", "-json", string(m[2])+"@"+string(m[3]))
		if err != nil {
			return nil, false, err
		}
		var at struct{ Dir string }
		if err := json.Unmarshal(out, &at); err != nil {
			return nil, false, err
		}
		if sums[i], err = contents(at.Dir); err != nil {
			return nil, false, err
		}
	}
	for f, c := range sums[0] {
		if n, ok := sums[1][f]; !ok || n != c {
			files = append(files, f)
		}
	}
	for f := range sums[1] {
		if _, ok := sums[0][f]; !ok {
			files = append(files, f)
		}
	}
	slices.Sort(files)
	return files, true, nil
}

func contents(dir string) (map[string]string, error) {
	res := map[string]string{}
	return res, filepath.WalkDir(dir, func(p string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() {
			return err
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(dir, p)
		res[filepath.ToSlash(rel)] = string(b)
		return err
	})
}

func run(name string, args ...string) ([]byte, error) {
	cmd := exec.Command(name, args...)
	cmd.Stderr = os.Stderr
	out, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("%s %s: %w", name, strings.Join(args, " "), err)
	}
	return out, nil
}
