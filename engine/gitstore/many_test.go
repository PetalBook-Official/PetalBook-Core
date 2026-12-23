package gitstore

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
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
	write("a.md", "0")
	write("dir/ü \"q\".md", "0")
	commit("first\n\nKey: k-0\n\nnot last")
	for i := range 5 {
		write("a.md", fmt.Sprint(i))
		if i == 2 {
			os.Remove(filepath.Join(dir, "dir/ü \"q\".md"))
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
	paths := []string{"a.md", "dir/ü \"q\".md", "late.md", "side.md", "never.md"}
	want := map[string][]string{}
	for _, c := range all {
		want[c] = paths
	}
	got, err := r.BlobsIn(ctx, tip, want)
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
