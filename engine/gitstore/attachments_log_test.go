package gitstore

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"
)

// commitAt commits everything in dir at a given time, as the author name.
func commitAt(t *testing.T, dir, name, message string, at time.Time) string {
	t.Helper()
	sh(t, dir, "add", "-A")
	d := at.UTC().Format(time.RFC3339)
	cmd := exec.Command("git", "-C", dir, "commit", "-q", "-m", message)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull,
		"GIT_AUTHOR_NAME="+name, "GIT_AUTHOR_EMAIL=a@example.test", "GIT_COMMITTER_NAME="+name, "GIT_COMMITTER_EMAIL=a@example.test",
		"GIT_AUTHOR_DATE="+d, "GIT_COMMITTER_DATE="+d)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("commit: %v\n%s", err, out)
	}
	return sh(t, dir, "rev-parse", "HEAD")
}

func TestAddedTimesRemovalsAndSizes(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	dir := t.TempDir()
	sh(t, dir, "init", "-q", "-b", "main")
	r := New(Options{Dir: dir})
	now := time.Now().UTC().Truncate(time.Second)
	old, mid := now.Add(-40*24*time.Hour), now.Add(-10*24*time.Hour)

	write(t, dir, "assets/p/a.png", "aaaa")
	write(t, dir, "assets/p/b c.png", "bb")
	write(t, dir, "page.md", "x")
	commitAt(t, dir, "Ann", "one", old)
	write(t, dir, "assets/p/new.png", "n")
	commitAt(t, dir, "Ann", "two", mid)
	sh(t, dir, "rm", "-q", "assets/p/a.png", "assets/p/b c.png")
	rm := commitAt(t, dir, "Bo", "Remove 2 attachments\n\nPetalBook-Removed-Attachments: 2", mid.Add(time.Hour))
	write(t, dir, "assets/p/a.png", "again")
	again := commitAt(t, dir, "Ann", "three", now.Add(-time.Hour))
	sh(t, dir, "rm", "-q", "assets/p/new.png")
	commitAt(t, dir, "Bo", "Delete it", now.Add(-30*time.Minute)) // not a removal by the route

	all, err := r.AddedTimes(ctx, "assets")
	if err != nil {
		t.Fatal(err)
	}
	if !all["assets/p/a.png"].Equal(now.Add(-time.Hour)) || !all["assets/p/b c.png"].Equal(old) || !all["assets/p/new.png"].Equal(mid) {
		t.Fatalf("times: %v (again %s)", all, again)
	}
	got, err := r.Removals(ctx, "assets", "PetalBook-Removed-Attachments:")
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0].Commit != rm || got[0].Author != "Bo" || !got[0].Time.Equal(mid.Add(time.Hour)) {
		t.Fatalf("removals: %+v", got)
	}
	paths := []string{got[0].Path, got[1].Path}
	if strings.Join(paths, ",") != "assets/p/a.png,assets/p/b c.png" {
		t.Fatalf("paths: %v", paths)
	}
	sizes, err := r.BlobSizes(ctx, []string{got[0].OldID, got[1].OldID, strings.Repeat("0", 40)})
	if err != nil || sizes[got[0].OldID] != 4 || sizes[got[1].OldID] != 2 || len(sizes) != 2 {
		t.Fatalf("sizes: %v %v", sizes, err)
	}
	id, err := r.BlobIDAt(ctx, r.CommitOf(ctx, rm+"^"), "assets/p/b c.png")
	if err != nil || id != got[1].OldID {
		t.Fatalf("blob at: %q %v", id, err)
	}
	if _, err := r.BlobIDAt(ctx, rm, "assets/p/b c.png"); err == nil {
		t.Fatal("a file that is gone was found")
	}
	_ = fmt.Sprint
}
