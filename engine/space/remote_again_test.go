package space

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"petalbook.app/core/engine/gitstore"
)

// oldVersions is a space that follows a repository as a partial clone: the
// repository has two versions of a page, the server the contents of the last.
func oldVersions(t *testing.T) (s *Space, old string, net *netRunner) {
	t.Helper()
	old = preloaded(t, map[string]string{"Tang.md": pageText("THEMS00001", "Tang", "first words\n"), "d/Kept.md": pageText("THEMS00002", "Kept", "kept\n")}, "main")
	git(t, old, "config", "uploadpack.allowFilter", "true")
	git(t, old, "config", "uploadpack.allowAnySHA1InWant", "true")
	w := filepath.Join(t.TempDir(), "w")
	git(t, filepath.Dir(w), "clone", "-q", old, w)
	if err := os.WriteFile(filepath.Join(w, "Tang.md"), []byte(pageText("THEMS00001", "Tang", "second words\n")), 0o644); err != nil {
		t.Fatal(err)
	}
	gitO(t, w, "commit", "-qam", "second")
	gitO(t, w, "push", "-q", "origin", "HEAD:main")
	s, net = localSpace(t), &netRunner{}
	noAutoMaintenance(t, s.Root())
	o := connectOpts("file://"+old, net)
	o.Partial = true
	if err := s.Connect(context.Background(), o); err != nil {
		t.Fatal(err)
	}
	if !s.Partial() {
		t.Fatal("the clone is not partial")
	}
	return s, old, net
}

// begun is the first commit of the space's current version on a new repository.
func begun(t *testing.T, s *Space, remote string) string {
	t.Helper()
	repo := gitstore.New(gitstore.Options{Dir: s.Root(), AllowUnsafe: true})
	who := gitstore.Identity{Name: "Ann", Email: "ann@example.test"}
	c, err := repo.BeginAgain(context.Background(), filepath.Join(t.TempDir(), "again"), remote, "main", "Start again", who, who, nil)
	if err != nil {
		t.Fatal(err)
	}
	return c
}

func wantsCurrent(t *testing.T, s *Space, remote string) {
	t.Helper()
	if git(t, s.Root(), "rev-parse", "HEAD") != git(t, remote, "rev-parse", "main") {
		t.Fatal("the clone is not at the new repository's tip")
	}
	for id, body := range map[string]string{"THEMS00001": "second words\n", "THEMS00002": "kept\n"} {
		if p, err := s.Get(id); err != nil || p.Body != body {
			t.Fatalf("%s: %v %v", id, p, err)
		}
	}
	git(t, remote, "fsck", "--full", "--strict")
	if s.Partial() {
		t.Fatal("the clone has everything of its new history and still reads as partial")
	}
	consistent(t, s)
}

// The way out when the repository a partial clone came from is deleted: its
// history cannot be pushed anywhere, its current version can.
func TestAPartialCloneWhoseRepositoryIsGoneStartsAgain(t *testing.T) {
	t.Parallel()
	s, old, net := oldVersions(t)
	if err := os.RemoveAll(old); err != nil {
		t.Fatal(err)
	}
	remote, head := bareRepo(t), git(t, s.Root(), "rev-parse", "HEAD")
	if err := s.Connect(context.Background(), connectOpts(remote, net)); err == nil {
		t.Fatal("a history with contents missing was pushed")
	}
	if git(t, s.Root(), "rev-parse", "HEAD") != head {
		t.Fatal("a connection that failed moved the space")
	}
	remote = bareRepo(t)
	o := connectOpts(remote, net)
	o.Again = begun(t, s, remote)
	if git(t, s.Root(), "rev-parse", "HEAD") != head {
		t.Fatal("the space moved before it was connected")
	}
	if err := s.Connect(context.Background(), o); err != nil {
		t.Fatal(err)
	}
	wantsCurrent(t, s, remote)
	if n := git(t, remote, "rev-list", "--count", "main"); n != "1" {
		t.Fatalf("%s commits", n)
	}
	mustCreate(t, s, "", meta("title", "Later"), "later\n")
	if !strings.Contains(fileList(t, remote, "main"), "Later.md") {
		t.Fatal("a change after it was not pushed")
	}
}

// What was committed between the first commit and the switch goes along.
func TestWhatWasWrittenWhileStartingAgainIsKept(t *testing.T) {
	t.Parallel()
	s, _, net := oldVersions(t)
	remote := bareRepo(t)
	o := connectOpts(remote, net)
	o.Again = begun(t, s, remote)
	mustCreate(t, s, "", meta("title", "Meanwhile"), "typed meanwhile\n")
	if err := s.Connect(context.Background(), o); err != nil {
		t.Fatal(err)
	}
	wantsCurrent(t, s, remote)
	if !strings.Contains(fileList(t, remote, "main"), "Meanwhile.md") {
		t.Fatal("what was written meanwhile is not in the new repository")
	}
	if git(t, remote, "rev-parse", "main~1") != o.Again {
		t.Fatal("it is not on top of the first commit")
	}
}

// A repository that somebody else wrote to is left alone, and so is the space.
func TestStartingAgainOnARepositoryWithOtherContentIsRefused(t *testing.T) {
	t.Parallel()
	s, _, net := oldVersions(t)
	remote := bareRepo(t)
	o := connectOpts(remote, net)
	o.Again = begun(t, s, remote)
	w := filepath.Join(t.TempDir(), "w")
	git(t, filepath.Dir(w), "clone", "-q", remote, w)
	gitO(t, w, "commit", "-q", "--allow-empty", "-m", "theirs")
	gitO(t, w, "push", "-q", "origin", "HEAD:main")
	tip, head := git(t, remote, "rev-parse", "main"), git(t, s.Root(), "rev-parse", "HEAD")
	if err := s.Connect(context.Background(), o); !errors.Is(err, ErrDiverged) {
		t.Fatalf("got %v", err)
	}
	if git(t, remote, "rev-parse", "main") != tip || git(t, s.Root(), "rev-parse", "HEAD") != head {
		t.Fatal("something moved")
	}
	if !s.Partial() {
		t.Fatal("the space no longer follows its repository as it did")
	}
	consistent(t, s)
}

// The current version must be whole: a file whose contents are not on the server stops it.
func TestBeginningAgainNeedsEveryCurrentFile(t *testing.T) {
	t.Parallel()
	_, old, _ := oldVersions(t)
	dir := t.TempDir()
	git(t, dir, "init", "-q", "-b", "main")
	git(t, dir, "remote", "add", "origin", "file://"+old)
	repo := gitstore.New(gitstore.Options{Dir: dir, AllowUnsafe: true})
	if err := repo.FetchFiltered(context.Background(), "main", true); err != nil {
		t.Fatal(err)
	}
	if err := repo.SetHead(context.Background(), repo.RemoteTip(context.Background(), "main")); err != nil {
		t.Fatal(err)
	}
	remote := bareRepo(t)
	who := gitstore.Identity{Name: "Ann", Email: "ann@example.test"}
	_, err := repo.BeginAgain(context.Background(), filepath.Join(t.TempDir(), "again"), remote, "main", "Start again", who, who, nil)
	var nw *gitstore.NotWholeError
	if !errors.As(err, &nw) || len(nw.Paths) != 3 {
		t.Fatalf("got %v", err)
	}
	if out := git(t, remote, "for-each-ref"); out != "" {
		t.Fatalf("something was pushed: %s", out)
	}
}

// A push of what was written meanwhile that fails leaves the space on its old history.
func TestStartingAgainThatFailsLeavesTheOldHistory(t *testing.T) {
	t.Parallel()
	s, old, net := oldVersions(t)
	remote := bareRepo(t)
	o := connectOpts(remote, net)
	o.Again = begun(t, s, remote)
	mustCreate(t, s, "", meta("title", "Meanwhile"), "typed meanwhile\n")
	head := git(t, s.Root(), "rev-parse", "HEAD")
	hook := filepath.Join(remote, "hooks", "pre-receive")
	os.MkdirAll(filepath.Dir(hook), 0o755)
	if err := os.WriteFile(hook, []byte("#!/bin/sh\nexit 1\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := s.Connect(context.Background(), o); err == nil {
		t.Fatal("a refused push was taken for a connection")
	}
	if git(t, s.Root(), "rev-parse", "HEAD") != head || !s.Partial() {
		t.Fatal("the space did not stay on its old history")
	}
	mustCreate(t, s, "", meta("title", "After"), "after\n")
	if !strings.Contains(fileList(t, old, "main"), "After.md") {
		t.Fatal("the space no longer writes to the repository it follows")
	}
	consistent(t, s)
}

// The repository has another name: the space goes on at the new address with all
// it knows, a partial clone too, and fetches old contents from there.
func TestASpaceFollowsItsRepositoryToAnotherAddress(t *testing.T) {
	needGit(t)
	ctx := context.Background()
	s, old, _ := oldVersions(t)
	moved := old + "-renamed"
	if err := os.Rename(old, moved); err != nil {
		t.Fatal(err)
	}
	if err := s.Pull(ctx, true); err == nil {
		t.Fatal("it pulled from nowhere")
	}
	if err := s.Readdress(ctx, "file://"+moved); err != nil {
		t.Fatal(err)
	}
	if url, branch, ok := s.RemoteInfo(); !ok || url != "file://"+moved || branch != "main" {
		t.Fatalf("%s %s %v", url, branch, ok)
	}
	if err := s.Pull(ctx, true); err != nil {
		t.Fatal(err)
	}
	if st, _ := s.Remote(); st.State != RemoteOK {
		t.Fatalf("%+v", st)
	}
	if !s.Partial() {
		t.Fatal("the clone lost its filter")
	}
	vs, _, err := s.History(ctx, "THEMS00001", 10, "")
	if err != nil || len(vs) != 2 {
		t.Fatalf("%v %v", vs, err)
	}
	if err := localSpace(t).Readdress(ctx, "file://"+moved); !errors.Is(err, ErrNoRemote) {
		t.Fatalf("%v", err)
	}
}

// The answer to the push of what was written meanwhile is lost: the space stays
// where it was, and goes on from the commit it was told of.
func TestStartingAgainGoesOnFromAPushWhoseAnswerWasLost(t *testing.T) {
	t.Parallel()
	s, _, net := oldVersions(t)
	remote := bareRepo(t)
	o := connectOpts(remote, net)
	o.Again = begun(t, s, remote)
	mustCreate(t, s, "", meta("title", "Meanwhile"), "typed meanwhile\n")
	told := ""
	o.OnAgain = func(c string) error { told = c; return nil }
	// The push arrives; what follows it does not.
	hook := filepath.Join(remote, "hooks", "post-receive")
	os.MkdirAll(filepath.Dir(hook), 0o755)
	if err := os.WriteFile(hook, []byte("#!/bin/sh\nmv objects lost\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	head := git(t, s.Root(), "rev-parse", "HEAD")
	if err := s.Connect(context.Background(), o); err == nil {
		t.Fatal("it connected")
	}
	if err := os.Rename(filepath.Join(remote, "lost"), filepath.Join(remote, "objects")); err != nil {
		t.Fatal(err)
	}
	os.Remove(hook)
	if git(t, s.Root(), "rev-parse", "HEAD") != head || told == "" || git(t, remote, "rev-parse", "main") != told {
		t.Fatalf("told %q", told)
	}
	mustCreate(t, s, "", meta("title", "Later"), "later\n")
	o.Again = told
	if err := s.Connect(context.Background(), o); err != nil {
		t.Fatal(err)
	}
	wantsCurrent(t, s, remote)
	if l := fileList(t, remote, "main"); !strings.Contains(l, "Meanwhile.md") || !strings.Contains(l, "Later.md") {
		t.Fatal(l)
	}
}

// A file somebody changed on the disk is not written over by starting again.
func TestStartingAgainLeavesAFileChangedOnTheDisk(t *testing.T) {
	t.Parallel()
	s, _, net := oldVersions(t)
	remote := bareRepo(t)
	o := connectOpts(remote, net)
	o.Again = begun(t, s, remote)
	p := filepath.Join(s.Root(), "d", "Kept.md")
	mine := pageText("THEMS00002", "Kept", "changed on the disk, by hand\n")
	if err := os.WriteFile(p, []byte(mine), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := s.Connect(context.Background(), o); err == nil {
		t.Fatal("it connected")
	}
	if b, err := os.ReadFile(p); err != nil || string(b) != mine {
		t.Fatalf("%v: %s", err, b)
	}
}
