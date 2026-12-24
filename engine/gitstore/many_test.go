package gitstore

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

// Asked about many commits, a repository says of each what it says of one.
func TestManyCommitsAreAsLikeOne(t *testing.T) {
	r, dir := manyRepo(t)
	ctx := context.Background()
	var all []string
	commit := func(msg string) string {
		sh(t, dir, "add", "-A")
		sh(t, dir, "commit", "-q", "--allow-empty", "-m", msg)
		id := sh(t, dir, "rev-parse", "HEAD")
		all = append(all, id)
		return id
	}
	write := func(p, text string) {
		os.MkdirAll(filepath.Dir(filepath.Join(dir, p)), 0o755)
		if err := os.WriteFile(filepath.Join(dir, p), []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	quoted := "dir/ü \"q\".md" // a name Git writes in quotes
	if runtime.GOOS == "windows" {
		quoted = "dir/ü q.md" // which has no quotes in names
	}
	write("a.md", "0")
	write(quoted, "0")
	commit("first\n\nKey: k-0\n\nnot last")
	for i := range 5 {
		write("a.md", fmt.Sprint(i))
		if i == 2 {
			os.Remove(filepath.Join(dir, filepath.FromSlash(quoted)))
			write("late.md", "x")
		}
		commit(fmt.Sprintf("c%d\n\nText: x\nKey: k-%d", i, i))
	}
	commit("nothing changed")
	tip := all[len(all)-1]
	sh(t, dir, "checkout", "-q", "-b", "side", all[1])
	write("side.md", "s")
	side := commit("aside")
	sh(t, dir, "checkout", "-q", "-")
	lost := strings.Repeat("ab", 20)

	in, err := r.InHistory(ctx, tip, append([]string{lost}, all...))
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range append([]string{lost}, all...) {
		one, err := r.IsAncestor(ctx, c, tip)
		if err != nil || in[c] != one || one != (c != lost && c != side) {
			t.Errorf("%s: %v, one %v %v", c, in[c], one, err)
		}
	}
	paths := []string{"a.md", quoted, "late.md", "side.md", "never.md"}
	want := map[string][]string{}
	for _, c := range all {
		want[c] = paths
	}
	got, err := r.BlobsIn(ctx, want)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range all {
		one := map[string]string{}
		for _, p := range paths {
			id, err := r.BlobIDAt(ctx, c, p)
			if err != nil && !errors.Is(err, ErrNoSuchFile) {
				t.Fatal(err)
			}
			if id != "" {
				one[p] = id
			}
		}
		if !maps.Equal(one, got[c]) {
			t.Errorf("%s: %v, one by one %v", c, got[c], one)
		}
	}
	keys, err := r.Trailers(ctx, "Key", append([]string{lost}, all...))
	if err != nil || keys[all[0]] != "" || keys[all[3]] != "k-2" || keys[lost] != "" || keys[tip] != "" {
		t.Errorf("%v %v", keys, err)
	}
	if _, err := r.InHistory(ctx, tip, []string{"--all"}); err == nil {
		t.Error("an option passed for a commit")
	}
}

// Files in many commits, where folders come, go and turn into files, are found
// also in a partial clone, which has none of their contents.
func TestFilesOfManyCommitsInAPartialClone(t *testing.T) {
	r, dir := manyRepo(t)
	ctx := context.Background()
	deep := "one/two/three four/ü.md"
	line := "a\nb/x.md"
	if runtime.GOOS == "windows" {
		line = "ab/x.md" // which has no line ends in names
	}
	paths := []string{"top.md", deep, "one/other.md", "one", "one/two", line, "one/two/three four/no.md", "no/no.md"}
	var all []string
	for i := range 6 {
		os.RemoveAll(filepath.Join(dir, "one"))
		files := map[string]string{"top.md": fmt.Sprint(i / 2), line: fmt.Sprint(i)}
		if i == 3 {
			files["one"] = "a file"
		} else {
			files[deep], files["one/other.md"] = "the same", fmt.Sprint(i%2)
		}
		for p, text := range files {
			os.MkdirAll(filepath.Dir(filepath.Join(dir, p)), 0o755)
			if err := os.WriteFile(filepath.Join(dir, p), []byte(text), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		sh(t, dir, "add", "-A")
		sh(t, dir, "commit", "-q", "--allow-empty", "-m", fmt.Sprint(i))
		all = append(all, sh(t, dir, "rev-parse", "HEAD"))
	}
	want, is := map[string][]string{}, map[string]map[string]string{}
	for i, c := range all {
		want[c], is[c] = paths, map[string]string{"top.md": BlobID([]byte(fmt.Sprint(i / 2))), line: BlobID([]byte(fmt.Sprint(i)))}
		if i == 3 {
			is[c]["one"] = BlobID([]byte("a file"))
		} else {
			is[c][deep], is[c]["one/other.md"] = BlobID([]byte("the same")), BlobID([]byte(fmt.Sprint(i%2)))
		}
	}
	sh(t, dir, "config", "uploadpack.allowFilter", "true")
	part := filepath.Join(t.TempDir(), "part")
	sh(t, dir, "clone", "-q", "--bare", "--no-local", "--filter=blob:none", dir, part)
	pr := New(Options{Dir: part})
	if missing, err := pr.MissingBlobs(ctx, []string{BlobID([]byte("the same"))}); err != nil || len(missing) != 1 {
		t.Fatalf("the clone has the contents: %v %v", missing, err)
	}
	for name, repo := range map[string]*Repo{"full": r, "partial": pr} {
		got, err := repo.BlobsIn(ctx, want)
		if err != nil {
			t.Fatal(name, err)
		}
		for i, c := range all {
			if !maps.Equal(got[c], is[c]) {
				t.Errorf("%s, commit %d: %q, not %q", name, i, got[c], is[c])
			}
		}
	}
	if got, err := r.BlobsIn(ctx, map[string][]string{all[0]: {"no/no.md"}, strings.Repeat("ab", 20): {"no/no.md"}}); err == nil {
		t.Errorf("a commit that is not there: %v", got)
	}
	gone, stop := context.WithCancel(ctx)
	stop()
	if _, err := r.BlobsIn(gone, want); err == nil {
		t.Error("asked by nobody, and answered")
	}
}

// A repository that cannot be read is an error, not a commit that is not there.
func TestIsAncestorOfARepositoryThatCannotBeRead(t *testing.T) {
	r, dir := manyRepo(t)
	var ids []string
	for i := range 3 {
		sh(t, dir, "commit", "-q", "--allow-empty", "-m", fmt.Sprint(i))
		ids = append(ids, sh(t, dir, "rev-parse", "HEAD"))
	}
	ctx := context.Background()
	if is, err := r.IsAncestor(ctx, strings.Repeat("ab", 20), ids[2]); is || err != nil {
		t.Errorf("a commit that is not there: %v %v", is, err)
	}
	if err := os.Remove(filepath.Join(dir, ".git", "objects", ids[1][:2], ids[1][2:])); err != nil {
		t.Fatal(err)
	}
	if is, err := r.IsAncestor(ctx, ids[0], ids[2]); err == nil {
		t.Errorf("a commit between them is lost: %v", is)
	}
}

func manyRepo(t *testing.T) (*Repo, string) {
	t.Helper()
	dir := t.TempDir()
	sh(t, dir, "init", "-q", "-b", "main")
	return New(Options{Dir: dir}), dir
}
