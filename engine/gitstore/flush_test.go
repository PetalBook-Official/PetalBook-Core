package gitstore

import (
	"bytes"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"petalbook.app/core/internal/osfile"
)

// realTemp is a folder with the name git gives it: on Windows the temporary
// folder may have a short one (RUNNER~1), elsewhere be a link.
func realTemp(t *testing.T) string {
	t.Helper()
	dir, err := filepath.EvalSymlinks(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	return dir
}

// flushRepo is a repository with a few files, one of them staged and not
// committed.
func flushRepo(t *testing.T) (*Repo, string) {
	t.Helper()
	needGit(t)
	dir := filepath.Join(realTemp(t), "repo")
	r := New(Options{Dir: dir, Flush: true})
	if err := r.Init(t.Context(), "main"); err != nil {
		t.Fatal(err)
	}
	write(t, dir, "a.md", "a\n")
	write(t, dir, "d/e/b.md", "b\n")
	sh(t, dir, "add", "-A")
	sh(t, dir, "commit", "-qm", "base")
	write(t, dir, "staged.md", "s\n")
	sh(t, dir, "add", "-A")
	return r, dir
}

// Every file is flushed, then each folder on the way to one, and the Git
// directory last. What is not there any more is no error; what fails is.
func TestFlushFiles(t *testing.T) {
	t.Parallel()
	for _, again := range []bool{false, true} {
		r, dir := flushRepo(t)
		var mu sync.Mutex
		var got []string
		broken := ""
		defer WatchFlush(dir, func(name string) error {
			mu.Lock()
			defer mu.Unlock()
			rel, _ := filepath.Rel(dir, name)
			got = append(got, filepath.ToSlash(rel))
			if rel == broken {
				return errors.New("broken")
			}
			return nil
		})()
		if err := r.FlushFiles(t.Context(), []string{"a.md", "d/e/b.md", "gone/x/y.md", "a.md/was/a/folder.md"}, again); err != nil {
			t.Fatal(err)
		}
		files, folders := slices.Sorted(slices.Values(got[:4])), slices.Sorted(slices.Values(got[4:len(got)-1]))
		if !slices.Equal(files, []string{"a.md", "a.md/was/a/folder.md", "d/e/b.md", "gone/x/y.md"}) ||
			!slices.Equal(folders, []string{".", ".git/objects/pack", ".git/refs/heads", "a.md", "a.md/was", "a.md/was/a", "d", "d/e", "gone", "gone/x"}) || got[len(got)-1] != ".git" {
			t.Errorf("flushed %q", got)
		}
		if b, err := os.ReadFile(filepath.Join(dir, "a.md")); err != nil || string(b) != "a\n" {
			t.Errorf("the file has %q %v", b, err)
		}
		got, broken = nil, "a.md"
		var fe *FlushError
		if err := r.FlushFiles(t.Context(), []string{"a.md"}, again); !errors.As(err, &fe) {
			t.Errorf("error %v", err)
		}
		if slices.Contains(got, ".") {
			t.Error("it went on")
		}
	}
}

// The last is a full flush of the Git directory, and where that may be on a disk
// of its own, one of the space's folder too: all else is only handed over. Not
// parallel: there is one watcher.
func TestFlushFilesEndsInAFullFlush(t *testing.T) {
	for _, apart := range []bool{false, true} {
		r, dir := flushRepo(t)
		gd, want := filepath.Join(dir, ".git"), []string{}
		if apart {
			gd = filepath.Join(filepath.Dir(dir), "git")
			sh(t, dir, "init", "-q", "--separate-git-dir", gd)
			r = New(Options{Dir: dir, Flush: true})
			want = []string{dir}
		}
		var mu sync.Mutex
		var full []string
		last := ""
		osfile.Watch(func(name string, how osfile.Flush) {
			mu.Lock()
			defer mu.Unlock()
			if rel, err := filepath.Rel(filepath.Dir(dir), name); err != nil || !filepath.IsLocal(rel) {
				return
			}
			if last = name; how == osfile.Full {
				full = append(full, name)
			}
		})
		err := r.FlushFiles(t.Context(), []string{"a.md", "d/e/b.md"}, false)
		osfile.Watch(nil)
		if err != nil {
			t.Fatal(err)
		}
		if want = append(want, gd); !slices.Equal(full, want) || last != gd {
			t.Errorf("apart %v: fully flushed %q, last %q, not %q", apart, full, last, want)
		}
	}
}

// An index that git cannot read, or whose end was lost, is made from HEAD; one
// that is whole is left, with what is staged in it.
func TestMendIndex(t *testing.T) {
	t.Parallel()
	shared := func(dir string) string {
		m, _ := filepath.Glob(filepath.Join(dir, ".git", "sharedindex.*"))
		if len(m) != 1 {
			t.Fatalf("shared: %q", m)
		}
		return m[0]
	}
	cut := func(name string, f func(b []byte) []byte) {
		b, err := os.ReadFile(name)
		if err == nil {
			err = os.WriteFile(name, f(b), 0o644)
		}
		if err != nil {
			t.Fatal(err)
		}
	}
	index := func(dir string) string { return filepath.Join(dir, ".git", "index") }
	zeroEnd := func(b []byte) []byte { return append(bytes.Clone(b[:len(b)-30]), make([]byte, 30)...) }
	for name, c := range map[string]struct {
		do   func(dir string)
		made bool
	}{
		"whole":            {func(string) {}, false},
		"without a sum":    {func(dir string) { sh(t, dir, "-c", "index.skipHash=true", "update-index", "--force-write-index") }, false},
		"split":            {func(dir string) { sh(t, dir, "update-index", "--split-index") }, false},
		"gone":             {func(dir string) { os.Remove(index(dir)) }, true},
		"empty":            {func(dir string) { cut(index(dir), func([]byte) []byte { return nil }) }, true},
		"zeros":            {func(dir string) { cut(index(dir), func(b []byte) []byte { return make([]byte, len(b)) }) }, true},
		"few zeros":        {func(dir string) { cut(index(dir), func([]byte) []byte { return make([]byte, 24) }) }, true},
		"cut short":        {func(dir string) { cut(index(dir), func(b []byte) []byte { return b[:len(b)/2] }) }, true},
		"zeros at the end": {func(dir string) { cut(index(dir), zeroEnd) }, true},
		"split, the shared part gone": {func(dir string) {
			sh(t, dir, "update-index", "--split-index")
			os.Remove(shared(dir))
		}, true},
		"split, the shared part empty": {func(dir string) {
			sh(t, dir, "update-index", "--split-index")
			cut(shared(dir), func([]byte) []byte { return nil })
		}, true},
		"split, the shared part cut short": {func(dir string) {
			sh(t, dir, "update-index", "--split-index")
			cut(shared(dir), zeroEnd)
		}, true},
	} {
		r, dir := flushRepo(t)
		c.do(dir)
		made, err := r.MendIndex(t.Context())
		if err != nil || made != c.made {
			t.Errorf("%s: made %v, %v", name, made, err)
			continue
		}
		want := "A  staged.md"
		if made {
			want = "?? staged.md"
		}
		if got := sh(t, dir, "status", "--porcelain"); got != want {
			t.Errorf("%s: status %q", name, got)
		}
	}
	// A repository with no commit has nothing to make it from.
	r := New(Options{Dir: filepath.Join(t.TempDir(), "new")})
	if err := r.Init(t.Context(), "main"); err != nil {
		t.Fatal(err)
	}
	if made, err := r.MendIndex(t.Context()); made || err != nil {
		t.Errorf("no commit: %v %v", made, err)
	}
}

// Restore puts back the files named, in the folder and the index, and leaves
// whatever else is staged.
func TestRestore(t *testing.T) {
	t.Parallel()
	r, dir := flushRepo(t)
	write(t, dir, "a.md", "x\n")
	write(t, dir, "new.md", "n\n")
	write(t, dir, "d/e/b.md", "kept\n")
	sh(t, dir, "add", "new.md", "d/e/b.md")
	if err := r.Restore(t.Context(), r.Head(t.Context()), []string{"a.md", "new.md"}, []string{"d/e/b.md"}); err != nil {
		t.Fatal(err)
	}
	if got := sh(t, dir, "status", "--porcelain"); got != "M d/e/b.md\nA  staged.md" { // sh trims the first blank
		t.Errorf("status %q", got)
	}
}

// With Options.Flush every command that writes what git keeps is told to flush
// it, and without it none is.
func TestFlushOption(t *testing.T) {
	needGit(t)
	for _, on := range []bool{false, true} {
		_, dir := flushRepo(t)
		r := New(Options{Dir: dir, Flush: on})
		before := len(rec.all())
		if _, err := r.CommitPaths(t.Context(), []string{"staged.md"}, func([]Change) string { return "x" }, person, svc); err != nil {
			t.Fatal(err)
		}
		if err := r.ResetHard(t.Context(), r.Head(t.Context())); err != nil {
			t.Fatal(err)
		}
		n := 0
		for _, c := range rec.all()[before:] {
			sub, _ := subcommand(c.Args)
			if c.Dir != dir || !flushes[sub] {
				continue
			}
			n++
			if got := strings.HasPrefix(strings.Join(c.Args, " "), "-c core.fsync=all "); got != on {
				t.Errorf("Flush %v: git %q", on, c.Args)
			}
		}
		if n < 4 {
			t.Errorf("%d commands seen", n)
		}
	}
}

// HEAD, without which there is no repository, and the config are flushed by what
// writes them: git does not do it.
func TestANewRepositoryIsFlushed(t *testing.T) {
	t.Parallel()
	needGit(t)
	for _, flush := range []bool{true, false} {
		dir := filepath.Join(realTemp(t), "repo")
		var mu sync.Mutex
		got := map[string]string{} // what the file had when it was flushed
		broken := ""
		defer WatchFlush(dir, func(name string) error {
			mu.Lock()
			defer mu.Unlock()
			rel, _ := filepath.Rel(dir, name)
			if rel = filepath.ToSlash(rel); rel == broken {
				return errors.New("broken")
			}
			b, _ := os.ReadFile(name)
			got[rel] = string(b)
			return nil
		})()
		check := func(what string, want ...string) {
			t.Helper()
			if !flush {
				want = nil
			}
			if len(got) != len(want) {
				t.Errorf("%s: flushed %q", what, got)
			}
			for _, f := range want {
				b, _ := os.ReadFile(filepath.Join(dir, f))
				if had, ok := got[f]; !ok || had != string(b) {
					t.Errorf("%s: %s was flushed with %q (%v), and has %q", what, f, had, ok, b)
				}
			}
			clear(got)
		}
		r := New(Options{Dir: dir, Flush: flush, AllowUnsafe: true})
		if err := r.Init(t.Context(), "main"); err != nil {
			t.Fatal(err)
		}
		check("init", ".git/HEAD", ".git/config", ".git", ".")
		for _, u := range []string{"https://example.test/a.git", "https://example.test/b.git"} {
			if err := r.SetRemote(t.Context(), u); err != nil {
				t.Fatal(err)
			}
			check("remote", ".git/config", ".git")
		}
		for _, broken = range []string{".git/HEAD", ".git/config", ".git", "."} {
			var fe *FlushError
			if err := r.Init(t.Context(), "main"); errors.As(err, &fe) != flush {
				t.Errorf("%s cannot be flushed: %v", broken, err)
			}
		}
	}
}
