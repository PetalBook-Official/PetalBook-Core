package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// A module of five packages: big's tests are built from low (through mid) and read a
// file of docs; other is slow as well, and built from nothing; small is always tested.
func TestASlowPackageIsTestedOnlyWhenTheChangeReachesIt(t *testing.T) {
	t.Chdir(t.TempDir())
	t.Setenv("GOWORK", "off")
	t.Setenv("GOFLAGS", "")
	write := func(name, text string) {
		t.Helper()
		if err := os.MkdirAll(filepath.Dir(name), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(name, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	git := func(args ...string) string {
		t.Helper()
		out, err := exec.Command("git", append([]string{"-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "commit.gpgsign=false"}, args...)...).CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
		return strings.TrimSpace(string(out))
	}
	write("go.mod", "module example.com/m\n\ngo 1.27\n")
	write("low/low.go", "package low\n")
	write("mid/mid.go", "package mid\n\nimport _ \"example.com/m/low\"\n")
	write("big/big.go", "package big\n")
	write("big/big_test.go", "package big_test\n\nimport _ \"example.com/m/mid\"\n\nconst doc = \"../docs/api.md\"\n")
	write("other/other.go", "package other\n")
	write("other/on_windows.go", "package other\n\nimport _ \"example.com/m/small\"\n")
	write("small/small.go", "package small\n")
	write("docs/api.md", "a\n")
	write("docs/more.md", "a\n")
	git("init", "-q")
	git("add", ".")
	git("commit", "-qm", "one")
	base := git("rev-parse", "HEAD")

	for _, c := range []struct{ name, file, want string }{
		{"the package itself", "big/big.go", "big low mid small"},
		{"its test data", "big/testdata/a.txt", "big low mid small"},
		{"what its tests are built from", "low/low.go", "big low mid small"},
		{"a file that its tests read", "docs/api.md", "big low mid small"},
		{"a file that nobody reads", "docs/more.md", "low mid small"},
		{"what it imports on Windows alone", "small/small.go", "low mid other small"},
		{"what everything is built with", ".github/workflows/ci.yml", "big low mid other small"},
		{"the version of Go", "go.mod", "big low mid other small"},
	} {
		t.Run(c.name, func(t *testing.T) {
			git("checkout", "-q", "-B", "change", base)
			b, _ := os.ReadFile(c.file)
			write(c.file, string(b)+"\n")
			git("add", ".")
			git("commit", "-qm", "two")
			got, err := affected(base, []string{"./big", "./other"}, "")
			if err != nil {
				t.Fatal(err)
			}
			for i, p := range got {
				got[i] = strings.TrimPrefix(p, "example.com/m/")
			}
			slices.Sort(got)
			if s := strings.Join(got, " "); s != c.want {
				t.Errorf("tests %s, want %s", s, c.want)
			}
		})
	}
	t.Run("no change", func(t *testing.T) {
		got, err := affected(git("rev-parse", "HEAD"), []string{"./big", "./other"}, "")
		if err != nil || len(got) != 5 {
			t.Errorf("tests %v, %v, want all five", got, err)
		}
	})
}
