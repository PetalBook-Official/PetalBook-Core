package gitstore

import (
	"context"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

// asAuthor makes a commit of everything as a person.
func asAuthor(t *testing.T, dir, name, at string) {
	t.Helper()
	for _, args := range [][]string{{"add", "-A"}, {"commit", "-q", "-m", "by " + name}} {
		cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
		cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull,
			"GIT_AUTHOR_NAME="+name, "GIT_AUTHOR_EMAIL=secret-"+strings.ToLower(name)+"@example.test",
			"GIT_COMMITTER_NAME="+name, "GIT_COMMITTER_EMAIL=secret-"+strings.ToLower(name)+"@example.test",
			"GIT_AUTHOR_DATE="+at, "GIT_COMMITTER_DATE="+at)
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
}

func TestLastEditsGivesEachFileItsNewestCommitWithOneLog(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	r := newClone(t, bareRemote(t), nil)
	d := r.Dir()
	write(t, d, "a.md", "a\n")
	write(t, d, "b.md", "b\n")
	write(t, d, "gone.md", "g\n")
	write(t, d, "notes.txt", "n\n")
	asAuthor(t, d, "暮雪", "2026-01-01T10:00:00Z")
	write(t, d, "b.md", "b2\n")
	asAuthor(t, d, "Bo", "2026-01-02T10:00:00Z")
	if err := os.Rename(d+"/a.md", d+"/sub.md"); err != nil {
		t.Fatal(err)
	}
	os.Remove(d + "/gone.md")
	asAuthor(t, d, "Cy", "2026-01-03T10:00:00Z")

	isPage := func(p string) bool { return strings.HasSuffix(p, ".md") }
	got, tip, err := r.LastEdits(ctx, "HEAD", isPage, nil)
	if err != nil {
		t.Fatal(err)
	}
	at := func(s string) time.Time { v, _ := time.Parse(time.RFC3339, s); return v }
	want := map[string]Edit{
		"sub.md": {"Cy", at("2026-01-03T10:00:00Z")}, // the new name of a rename
		"b.md":   {"Bo", at("2026-01-02T10:00:00Z")},
	}
	// a.md was renamed away and gone.md deleted: neither is a page now, and a
	// path the log names only before that is not asked for either.
	for p, w := range want {
		if g, ok := got[p]; !ok || g != w {
			t.Errorf("%s: got %+v, want %+v", p, g, w)
		}
	}
	if tip != r.Head(ctx) {
		t.Errorf("tip %q, head %q", tip, r.Head(ctx))
	}
	if _, ok := got["gone.md"]; ok {
		t.Error("a deleted file has an editor")
	}
	if _, ok := got["notes.txt"]; ok {
		t.Error("a file that is not wanted was kept")
	}

	// Stopped early: once b.md and sub.md are found the oldest commit is not read.
	n := 0
	got, _, err = r.LastEdits(ctx, "HEAD", isPage, func(found int) bool { n++; return found >= 2 })
	if err != nil || len(got) != 2 {
		t.Fatalf("%v %v", got, err)
	}

	// A range reads only the commits in it.
	first := sh(t, d, "rev-list", "--max-parents=0", "HEAD")
	got, _, err = r.LastEdits(ctx, first+"..HEAD", isPage, nil)
	if err != nil || len(got) != 2 || got["b.md"].Name != "Bo" {
		t.Fatalf("%v %v", got, err)
	}
	if _, _, err := r.LastEdits(ctx, "--all", nil, nil); err == nil {
		t.Fatal("an option was taken for a revision")
	}
	if _, _, err := r.LastEdits(ctx, "nosuchcommit..HEAD", nil, nil); err == nil {
		t.Fatal("an unknown revision is no error")
	}
}
