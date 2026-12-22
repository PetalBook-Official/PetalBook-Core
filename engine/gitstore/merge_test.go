package gitstore

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestMergeBaseCommitMergeAndTheReadsItNeeds(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	dir := filepath.Join(t.TempDir(), "repo")
	r := New(Options{Dir: dir})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	write(t, dir, "a.md", "a\n")
	write(t, dir, "d/b.md", "b\n")
	sh(t, dir, "add", "-A")
	sh(t, dir, "commit", "-qm", "base")
	base := r.Head(ctx)
	sh(t, dir, "checkout", "-q", "-b", "other")
	write(t, dir, "d/b.md", "b2\n")
	write(t, dir, "e.md", "e\n")
	sh(t, dir, "add", "-A")
	sh(t, dir, "commit", "-qm", "theirs")
	theirs := r.Head(ctx)
	sh(t, dir, "checkout", "-q", "main")
	write(t, dir, "a.md", "a2\n")
	sh(t, dir, "add", "-A")
	sh(t, dir, "commit", "-qm", "ours")
	ours := r.Head(ctx)

	if got, err := r.MergeBase(ctx, ours, theirs); err != nil || got != base {
		t.Fatalf("merge base %q, %v", got, err)
	}
	// An unrelated history has none.
	sh(t, dir, "checkout", "-q", "--orphan", "lone")
	sh(t, dir, "rm", "-rqf", ".")
	write(t, dir, "z.md", "z\n")
	sh(t, dir, "add", "-A")
	sh(t, dir, "commit", "-qm", "lone")
	lone := r.Head(ctx)
	sh(t, dir, "checkout", "-q", "main")
	if got, err := r.MergeBase(ctx, ours, lone); err != nil || got != "" {
		t.Fatalf("unrelated: %q, %v", got, err)
	}

	cs, err := r.DiffRaw(ctx, base, theirs)
	if err != nil || len(cs) != 2 {
		t.Fatalf("diff %v, %v", cs, err)
	}
	for _, c := range cs {
		if c.NewMode != "100644" || (c.Status == 'A' && c.OldMode != "000000") {
			t.Errorf("modes of %+v", c)
		}
	}
	ids := []string{cs[0].NewID, cs[1].NewID}
	blobs, err := r.ReadBlobsByID(ctx, ids)
	if err != nil || len(blobs) != 2 {
		t.Fatalf("blobs %v, %v", blobs, err)
	}
	if _, err := r.ReadBlobsByID(ctx, []string{strings.Repeat("a", 40)}); err == nil {
		t.Fatal("a blob the repository lacks was read")
	}
	ex, err := r.ExistingPaths(ctx, theirs, []string{"e.md", "d/b.md", "nope.md"})
	if err != nil || !ex["e.md"] || !ex["d/b.md"] || ex["nope.md"] {
		t.Fatalf("paths %v, %v", ex, err)
	}

	// theirs' files in, one of ours out, a new one made from text: the work
	// tree, the index and HEAD follow, and the commit has both parents.
	put := map[string]MergePut{
		"d/b.md": {ID: cs[0].NewID},
		"e.md":   {ID: cs[1].NewID},
		"n.md":   {Data: []byte("new\n")},
	}
	if cs[0].New == "e.md" {
		put["d/b.md"], put["e.md"] = MergePut{ID: cs[1].NewID}, MergePut{ID: cs[0].NewID}
	}
	c, err := r.CommitMerge(ctx, theirs, put, []string{"a.md"}, "merge", person, svc, nil)
	if err != nil {
		t.Fatal(err)
	}
	if r.Head(ctx) != c {
		t.Fatal("HEAD did not move")
	}
	if ps := strings.Fields(sh(t, dir, "log", "-1", "--format=%P")); len(ps) != 2 || ps[0] != ours || ps[1] != theirs {
		t.Fatalf("parents %v", ps)
	}
	if sh(t, dir, "status", "--porcelain") != "" {
		t.Fatal("the work tree or the index is not at the merge")
	}
	for rel, want := range map[string]string{"d/b.md": "b2\n", "e.md": "e\n", "n.md": "new\n"} {
		if b, _ := os.ReadFile(filepath.Join(dir, filepath.FromSlash(rel))); string(b) != want {
			t.Errorf("%s is %q", rel, b)
		}
	}
	if _, err := os.Stat(filepath.Join(dir, "a.md")); err == nil {
		t.Error("a.md is still there")
	}
	// A file may take the name of a folder that goes.
	c2, err := r.CommitMerge(ctx, theirs, map[string]MergePut{"d": {Data: []byte("now a file\n")}}, []string{"d/b.md"}, "again", person, svc, nil)
	if err != nil || r.Head(ctx) != c2 {
		t.Fatalf("%v", err)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "d")); string(b) != "now a file\n" {
		t.Fatalf("d is %q", b)
	}
}

// A tree holds a file or a folder of one name: asked for both, no commit is
// made, rather than one without the file.
func TestCommitMergeRefusesAFileThatIsAFolder(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	dir := filepath.Join(t.TempDir(), "repo")
	r := New(Options{Dir: dir})
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	write(t, dir, "a.md", "a\n")
	write(t, dir, "d/e/c.txt", "c\n")
	sh(t, dir, "add", "-A")
	sh(t, dir, "commit", "-qm", "base")
	head := r.Head(ctx)
	id := Identity{Name: "A", Email: "a@example.test"}
	file, in := MergePut{Data: []byte("file\n")}, MergePut{Data: []byte("in\n")}
	for _, put := range []map[string]MergePut{
		{"x/n": file, "x/n/e/in.txt": in},
		{"a.md/e/in.txt": in}, // where HEAD has the file
		{"d": file},           // and the folder
		{"d/e": file},
	} {
		if c, err := r.CommitMerge(ctx, head, put, nil, "m", id, id, nil); err == nil || r.Head(ctx) != head {
			t.Fatalf("%v: made %s, %v", put, c, err)
		}
	}
	// What is taken out is not in the way.
	put := map[string]MergePut{"a.md/in.txt": in, "d": file}
	if _, err := r.CommitMerge(ctx, head, put, []string{"a.md", "d/e/c.txt"}, "m", id, id, nil); err != nil {
		t.Fatal(err)
	}
}
