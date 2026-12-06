package space

import (
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strings"
	"testing"
)

// folds reports whether dir treats names that differ only by case as one file
// (a Linux directory is normally case-sensitive; make test-casefold runs these
// in one that is not).
func folds(t *testing.T, dir string) bool {
	t.Helper()
	p := filepath.Join(dir, "PetalBook-Probe")
	if err := os.WriteFile(p, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	defer os.Remove(p)
	_, err := os.Stat(filepath.Join(dir, "petalbook-probe"))
	return err == nil
}

// nameOnDisk is the path, as the directories list it, of the file that
// folds to rel.
func nameOnDisk(t *testing.T, root, rel string) string {
	t.Helper()
	cur, out := root, ""
	for _, part := range strings.Split(rel, "/") {
		ents, err := os.ReadDir(cur)
		if err != nil {
			t.Fatal(err)
		}
		found := ""
		for _, e := range ents {
			if strings.EqualFold(e.Name(), part) {
				found = e.Name()
			}
		}
		if found == "" {
			t.Fatalf("%s has nothing called %s", cur, part)
		}
		cur = filepath.Join(cur, found)
		out = path.Join(out, found)
	}
	return out
}

// another device changes the repository with a plain Git clone.
func (f *syncFx) otherDevice(change func(dir string)) {
	f.t.Helper()
	dir := filepath.Join(realTempDir(f.t), "other")
	cmd := exec.Command("git", "clone", "-q", f.remote, dir)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull)
	if out, err := cmd.CombinedOutput(); err != nil {
		f.t.Fatalf("clone: %v\n%s", err, out)
	}
	gitO(f.t, dir, "checkout", "-q", "-B", "main")
	change(dir)
	gitO(f.t, dir, "add", "-A")
	if exec.Command("git", "-C", dir, "diff", "--cached", "--quiet").Run() != nil {
		gitO(f.t, dir, "commit", "-q", "-m", "change by case")
	}
	gitO(f.t, dir, "push", "-q", "origin", "HEAD:refs/heads/main")
}

// On a file system that ignores case, a pull that changes the case of a page's
// file name, or of its folder, leaves the index with the name the file has now,
// not the one it had.
func TestAPullThatChangesTheCaseOfAFileNameIsInTheIndexAsItIsOnDisk(t *testing.T) {
	t.Parallel()
	if !folds(t, t.TempDir()) {
		t.Skip("this directory is case-sensitive; make test-casefold runs it in one that is not")
	}
	// mv renames in two steps, so that Git, which knows the file system
	// ignores case, still records the change.
	mv := func(dir, from, to string) {
		gitO(t, dir, "mv", from, from+".tmp")
		gitO(t, dir, "mv", from+".tmp", to)
	}
	cases := []struct {
		name   string
		change func(dir string)
		want   string
	}{
		{"file renamed by case", func(d string) { mv(d, "dir1/Ideas.md", "dir1/ideas.md") }, "dir1/ideas.md"},
		{"deleted and added under another case", func(d string) {
			b, _ := os.ReadFile(filepath.Join(d, "dir1", "Ideas.md"))
			gitO(t, d, "rm", "-q", "dir1/Ideas.md")
			gitO(t, d, "commit", "-q", "-m", "delete")
			os.MkdirAll(filepath.Join(d, "dir1"), 0o755)
			os.WriteFile(filepath.Join(d, "dir1", "ideas.md"), b, 0o644)
		}, "dir1/ideas.md"},
		{"folder renamed by case", func(d string) { mv(d, "dir1", "DIR1") }, "DIR1/Ideas.md"},
		{"folder and file renamed by case", func(d string) {
			mv(d, "dir1", "DIR1")
			mv(d, "DIR1/Ideas.md", "DIR1/ideas.md")
		}, "DIR1/ideas.md"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			f := newSyncFx(t)
			a := f.first()
			p := mustCreate(t, a, "dir1", meta("title", "Ideas"), "one\n")
			if p.Path != "dir1/Ideas.md" {
				t.Fatalf("the page is at %s", p.Path)
			}
			mustSync(t, a)
			b := f.clone("b")
			f.otherDevice(c.change)
			mustSync(t, b)

			got, err := b.Get(p.ID)
			if err != nil {
				t.Fatal(err)
			}
			onDisk := nameOnDisk(t, b.Root(), c.want)
			if onDisk != c.want {
				t.Fatalf("the test expected %s but the file is %s", c.want, onDisk)
			}
			if got.Path != onDisk {
				t.Errorf("the index has %s, the file is %s", got.Path, onDisk)
			}
			consistent(t, b)
		})
	}
}
