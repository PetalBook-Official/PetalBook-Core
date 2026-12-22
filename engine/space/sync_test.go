package space

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"math/rand"
	"os"
	"os/exec"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"sync"
	"testing"

	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
)

// syncFx is a bare repository and the clones of one person's repository, each
// a space that syncs with it.
type syncFx struct {
	t      *testing.T
	remote string
	net    *netRunner
}

func newSyncFx(t *testing.T) *syncFx {
	t.Helper()
	needGit(t)
	return &syncFx{t: t, remote: bareRepo(t), net: &netRunner{}}
}

func (f *syncFx) enable(s *Space) {
	f.t.Helper()
	if err := s.EnableSync(context.Background(), SyncOptions{URL: f.remote, Branch: "main", AllowUnsafe: true, Runner: f.net}); err != nil {
		f.t.Fatalf("enable sync: %v", err)
	}
}

// first is the first clone: a new space that pushes its history to the empty
// repository.
func (f *syncFx) first() *Space {
	f.t.Helper()
	s := openAt(f.t, filepath.Join(realTempDir(f.t), "a"), func(o *Options) {
		o.Committer = "Service <svc@example.test>"
		o.Author = "Ann <ann@example.test>"
		o.Name = "Notes"
	})
	f.enable(s)
	return s
}

// clone is another device: a clone of the repository, opened as a space.
func (f *syncFx) clone(name string) *Space {
	f.t.Helper()
	dir := filepath.Join(realTempDir(f.t), name)
	cmd := exec.Command("git", "clone", "-q", f.remote, dir)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull)
	if out, err := cmd.CombinedOutput(); err != nil {
		f.t.Fatalf("clone: %v\n%s", err, out)
	}
	gitO(f.t, dir, "checkout", "-q", "-B", "main")
	s := openAt(f.t, dir, func(o *Options) {
		o.Committer = "Service <svc@example.test>"
		o.Author = "Bo <bo@example.test>"
	})
	f.enable(s)
	return s
}

func (f *syncFx) tip() string { return git(f.t, f.remote, "rev-parse", "main") }

func mustSync(t *testing.T, s *Space) SyncResult {
	t.Helper()
	res, err := s.Sync(context.Background())
	if err != nil {
		t.Fatalf("sync: %v", err)
	}
	return res
}

// files is every file of the space but the Git directory, by path.
func files(t *testing.T, s *Space) map[string]string {
	t.Helper()
	m := map[string]string{}
	filepath.WalkDir(s.Root(), func(p string, d fs.DirEntry, err error) error {
		rel, _ := filepath.Rel(s.Root(), p)
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			if rel == ".git" {
				return filepath.SkipDir
			}
			return nil
		}
		b, _ := os.ReadFile(p)
		m[rel] = string(b)
		return nil
	})
	return m
}

func sameFiles(t *testing.T, a, b *Space) {
	t.Helper()
	fa, fb := files(t, a), files(t, b)
	if !reflect.DeepEqual(fa, fb) {
		t.Errorf("the two copies differ:\n a %v\n b %v", keys(fa), keys(fb))
		for p, x := range fa {
			if y, ok := fb[p]; !ok || x != y {
				t.Errorf("  %s:\n   a %q\n   b %q", p, x, y)
			}
		}
	}
}

func keys(m map[string]string) []string {
	var l []string
	for k := range m {
		l = append(l, k)
	}
	sort.Strings(l)
	return l
}

func setBody(t *testing.T, s *Space, id string, edit func(body string) string) {
	t.Helper()
	if _, err := s.Update(Author{}, id, "", func(m page.Meta, body string) (page.Meta, string, error) {
		return m, edit(body), nil
	}); err != nil {
		t.Fatalf("update: %v", err)
	}
}

func bodyOf(t *testing.T, s *Space, id string) string {
	t.Helper()
	p, err := s.Get(id)
	if err != nil {
		t.Fatalf("get %s: %v", id, err)
	}
	return p.Body
}

func pagesWith(t *testing.T, s *Space, sub string) []string {
	t.Helper()
	var out []string
	for p, c := range files(t, s) {
		if strings.HasSuffix(p, ".md") && strings.Contains(c, sub) {
			out = append(out, p)
		}
	}
	sort.Strings(out)
	return out
}

const lines = "one\ntwo\nthree\nfour\nfive\nsix\nseven\neight\n"

func TestSyncEqualPushedAndPulled(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Alpha"), lines)

	// The repository is empty: what the space has is pushed to it.
	if r := mustSync(t, a); r.State != SyncPushed {
		t.Fatalf("first sync: %+v", r)
	}
	if got := git(t, f.remote, "rev-parse", "main"); got != git(t, a.Root(), "rev-parse", "HEAD") {
		t.Fatalf("the repository is at %s", got)
	}
	// Nothing changed: equal, and no push goes out.
	pushes := f.net.count("push")
	if r := mustSync(t, a); r.State != SyncEqual || r.Pushed != 0 || r.Pulled != 0 {
		t.Fatalf("second sync: %+v", r)
	}
	if f.net.count("push") != pushes {
		t.Fatal("an equal sync pushed")
	}

	// Ahead: a change made here is pushed.
	setBody(t, a, p.ID, func(b string) string { return b + "nine\n" })
	r := mustSync(t, a)
	if r.State != SyncPushed || r.Pushed != 1 {
		t.Fatalf("ahead: %+v", r)
	}
	if f.tip() != git(t, a.Root(), "rev-parse", "HEAD") {
		t.Fatal("the push did not arrive")
	}

	// Behind: another clone takes it, files and index.
	b := f.clone("b")
	if got := bodyOf(t, b, p.ID); !strings.HasSuffix(got, "nine\n") {
		t.Fatalf("the clone has %q", got)
	}
	setBody(t, a, p.ID, func(b string) string { return b + "ten\n" })
	q := mustCreate(t, a, "", meta("title", "Beta"), "beta\n")
	mustSync(t, a)
	r = mustSync(t, b)
	if r.State != SyncPulled || r.Pulled < 1 || r.Changed != 2 {
		t.Fatalf("behind: %+v", r)
	}
	if got := bodyOf(t, b, p.ID); !strings.HasSuffix(got, "ten\n") {
		t.Fatalf("the page is %q", got)
	}
	if got := bodyOf(t, b, q.ID); got != "beta\n" { // the index knows the new page
		t.Fatalf("the new page is %q", got)
	}
	consistent(t, b)
	sameFiles(t, a, b)
	if r := mustSync(t, b); r.State != SyncEqual {
		t.Fatalf("after pulling: %+v", r)
	}
}

func TestSyncDivergedCleanMerge(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Alpha"), lines)
	mustSync(t, a)
	b := f.clone("b")

	setBody(t, a, p.ID, func(s string) string { return strings.Replace(s, "two\n", "TWO\n", 1) })
	setBody(t, b, p.ID, func(s string) string { return strings.Replace(s, "seven\n", "SEVEN\n", 1) })
	onlyB := mustCreate(t, b, "", meta("title", "Only B"), "b\n")
	onlyA := mustCreate(t, a, "", meta("title", "Only A"), "a\n")

	mustSync(t, a)
	tipA := f.tip()
	r := mustSync(t, b)
	if r.State != SyncMerged || len(r.Conflicts) != 0 || r.ConflictPages != 0 || r.Pulled < 1 || r.Pushed < 1 {
		t.Fatalf("merge: %+v", r)
	}
	// The repository's old tip is an ancestor of the new one: a plain push.
	git(t, f.remote, "merge-base", "--is-ancestor", tipA, f.tip())
	if n := strings.Fields(git(t, f.remote, "log", "-1", "--format=%P", "main")); len(n) != 2 {
		t.Fatalf("the merge commit has parents %v", n)
	}
	want := "one\nTWO\nthree\nfour\nfive\nsix\nSEVEN\neight\n"
	if got := bodyOf(t, b, p.ID); got != want {
		t.Fatalf("merged page %q", got)
	}
	bodyOf(t, b, onlyA.ID)
	consistent(t, b)

	if r := mustSync(t, a); r.State != SyncPulled {
		t.Fatalf("a pulls the merge: %+v", r)
	}
	bodyOf(t, a, onlyB.ID)
	if got := bodyOf(t, a, p.ID); got != want {
		t.Fatalf("a has %q", got)
	}
	consistent(t, a)
	sameFiles(t, a, b)
}

func TestSyncConflictKeepsBothVersions(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Alpha"), lines)
	mustSync(t, a)
	b := f.clone("b")

	setBody(t, a, p.ID, func(s string) string { return strings.Replace(s, "three\n", "from A\n", 1) })
	setBody(t, b, p.ID, func(s string) string { return strings.Replace(s, "three\n", "from B\n", 1) })
	mustSync(t, a)
	r := mustSync(t, b)
	if r.State != SyncMerged || r.ConflictPages != 1 || len(r.Conflicts) != 1 || r.Conflicts[0].Kind != merge.KindBody {
		t.Fatalf("merge: %+v", r)
	}
	c := r.Conflicts[0]
	if c.ID != p.ID || c.CopyID == "" || c.CopyPath == "" || c.CopyID == p.ID {
		t.Fatalf("conflict %+v", c)
	}
	mustSync(t, a)
	for name, s := range map[string]*Space{"a": a, "b": b} {
		if got := bodyOf(t, s, p.ID); !strings.Contains(got, "from B") && !strings.Contains(got, "from A") {
			t.Errorf("%s lost both: %q", name, got)
		}
		cp, err := s.Get(c.CopyID)
		if err != nil {
			t.Fatalf("%s has no conflict copy: %v", name, err)
		}
		if cp.Path != c.CopyPath || !strings.Contains(cp.Body, "from A") {
			t.Errorf("%s: copy %q %q", name, cp.Path, cp.Body)
		}
		if len(pagesWith(t, s, "from A")) != 1 || len(pagesWith(t, s, "from B")) != 1 {
			t.Errorf("%s: from A is in %v, from B in %v", name, pagesWith(t, s, "from A"), pagesWith(t, s, "from B"))
		}
		consistent(t, s)
	}
	sameFiles(t, a, b)
	if r := mustSync(t, b); r.State != SyncEqual {
		t.Fatalf("settled: %+v", r)
	}
}

func TestSyncRenameOnOneSideEditOnTheOther(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Alpha"), lines)
	mustSync(t, a)
	b := f.clone("b")

	if _, err := a.Update(Author{}, p.ID, "", func(m page.Meta, body string) (page.Meta, string, error) {
		m = m.Clone()
		m[m.Index("title")].Value = "Renamed"
		return m, body, nil
	}); err != nil {
		t.Fatal(err)
	}
	setBody(t, b, p.ID, func(s string) string { return strings.Replace(s, "six\n", "SIX\n", 1) })
	mustSync(t, a)
	r := mustSync(t, b)
	if r.State != SyncMerged || len(r.Conflicts) != 0 {
		t.Fatalf("merge: %+v", r)
	}
	got, err := b.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Path != "Renamed.md" || !strings.Contains(got.Body, "SIX") {
		t.Fatalf("page %q %q", got.Path, got.Body)
	}
	if exists(b, "Alpha.md") {
		t.Fatal("the old file is still there")
	}
	mustSync(t, a)
	sameFiles(t, a, b)
	consistent(t, a)
	consistent(t, b)
}

func TestSyncAChangeBeatsADeletion(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Alpha"), lines)
	gone := mustCreate(t, a, "", meta("title", "Gone"), "bye\n")
	mustSync(t, a)
	b := f.clone("b")

	if err := a.Delete(Author{}, p.ID); err != nil {
		t.Fatal(err)
	}
	if err := a.Delete(Author{}, gone.ID); err != nil {
		t.Fatal(err)
	}
	setBody(t, b, p.ID, func(s string) string { return s + "kept\n" })
	mustSync(t, a)
	r := mustSync(t, b)
	if r.State != SyncMerged {
		t.Fatalf("merge: %+v", r)
	}
	if got := bodyOf(t, b, p.ID); !strings.Contains(got, "kept") {
		t.Fatalf("the edited page is %q", got)
	}
	if _, err := b.Get(gone.ID); err == nil {
		t.Fatal("a page deleted on one side and untouched on the other came back")
	}
	mustSync(t, a)
	sameFiles(t, a, b)
	if _, err := a.Get(p.ID); err != nil {
		t.Fatal(err)
	}
	consistent(t, a)
	consistent(t, b)
}

// A person's own git commits are history like any other: files that are not
// pages are taken from the side that changed them, and kept twice when both did.
func TestSyncFilesThatAreNotPages(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	mustCreate(t, a, "", meta("title", "Alpha"), "x\n")
	write := func(s *Space, rel, text string) {
		p := filepath.Join(s.Root(), filepath.FromSlash(rel))
		os.MkdirAll(filepath.Dir(p), 0o755)
		if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	commit := func(s *Space, msg string) {
		gitO(t, s.Root(), "add", "-A")
		gitO(t, s.Root(), "commit", "-qm", msg)
	}
	write(a, "assets/logo.txt", "v1\n")
	write(a, "data/both.txt", "base\n")
	write(a, "data/theirs-only.txt", "base\n")
	write(a, "data/ours-only.txt", "base\n")
	write(a, "data/theirs-deletes.txt", "base\n")
	write(a, "data/ours-deletes.txt", "base\n")
	write(a, "data/same.txt", "base\n")
	a.Flush()
	commit(a, "files")
	mustSync(t, a)
	b := f.clone("b")

	write(a, "data/both.txt", "from a\n")
	write(a, "data/ours-only.txt", "a changed\n")
	write(a, "data/theirs-deletes.txt", "a changed\n") // changed here, deleted there: stays
	os.Remove(filepath.Join(a.Root(), "data", "ours-deletes.txt"))
	write(a, "data/same.txt", "same\n")
	write(a, "data/new-a.txt", "a\n")
	commit(a, "a changes")
	mustSync(t, a)

	write(b, "data/both.txt", "from b\n")
	write(b, "data/theirs-only.txt", "b changed\n")
	os.Remove(filepath.Join(b.Root(), "data", "theirs-deletes.txt"))
	write(b, "data/ours-deletes.txt", "b changed\n") // deleted there, changed here: stays
	write(b, "data/same.txt", "same\n")
	write(b, "data/new-b.txt", "b\n")
	commit(b, "b changes")
	r := mustSync(t, b)
	if r.State != SyncMerged || len(r.Conflicts) != 0 || len(r.FileConflicts) != 1 || r.ConflictPages != 1 {
		t.Fatalf("merge: %+v", r)
	}
	fc := r.FileConflicts[0]
	if fc.Path != "data/both.txt" || !strings.HasPrefix(fc.CopyPath, "data/both (conflict copy ") || !strings.HasSuffix(fc.CopyPath, ").txt") {
		t.Fatalf("conflict %+v", fc)
	}
	mustSync(t, a)
	for name, s := range map[string]*Space{"a": a, "b": b} {
		fs := files(t, s)
		for p, want := range map[string]string{
			"data/both.txt":           "from b\n", // ours on b
			fc.CopyPath:               "from a\n",
			"data/theirs-only.txt":    "b changed\n",
			"data/ours-only.txt":      "a changed\n",
			"data/theirs-deletes.txt": "a changed\n",
			"data/ours-deletes.txt":   "b changed\n",
			"data/same.txt":           "same\n",
			"data/new-a.txt":          "a\n",
			"data/new-b.txt":          "b\n",
			"assets/logo.txt":         "v1\n",
		} {
			if name == "a" && p == "data/both.txt" {
				want = "from b\n" // the merge was made on b and pushed: a takes it
			}
			if fs[p] != want {
				t.Errorf("%s: %s is %q, want %q", name, p, fs[p], want)
			}
		}
	}
	sameFiles(t, a, b)
	if r := mustSync(t, a); r.State != SyncEqual {
		t.Fatalf("settled: %+v", r)
	}
}

func TestSyncPushRaceIsRetried(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Alpha"), lines)
	mustSync(t, a)
	b := f.clone("b")
	c := f.clone("c")

	setBody(t, b, p.ID, func(s string) string { return strings.Replace(s, "one\n", "ONE\n", 1) })
	// Between b's fetch and its push, c pushes a change of its own.
	raced := false
	b.syn.Load().hook = func(stage string) {
		if stage == "before push" && !raced {
			raced = true
			mustCreate(t, c, "", meta("title", "From C"), "c\n")
			mustSync(t, c)
		}
	}
	r := mustSync(t, b)
	if !raced || r.Attempts != 2 {
		t.Fatalf("raced %v, %+v", raced, r)
	}
	if r.State != SyncMerged {
		t.Fatalf("state %+v", r)
	}
	if got := git(t, f.remote, "rev-parse", "main"); got != git(t, b.Root(), "rev-parse", "HEAD") {
		t.Fatal("b's history did not arrive")
	}
	if !strings.Contains(bodyOf(t, b, p.ID), "ONE") || len(pagesWith(t, b, "title: From C")) != 1 {
		t.Fatal("something was lost")
	}
	// And it never went further than four tries.
	d := f.clone("d")
	setBody(t, d, p.ID, func(s string) string { return strings.Replace(s, "two\n", "TWO\n", 1) })
	n := 0
	d.syn.Load().hook = func(stage string) {
		if stage == "before push" {
			n++
			mustCreate(t, c, "", meta("title", fmt.Sprintf("Again %d", n)), "c\n")
			mustSync(t, c)
		}
	}
	_, err := d.Sync(context.Background())
	var se *SyncError
	if !errors.As(err, &se) || se.Code != SyncMoved || n != maxAttempts {
		t.Fatalf("err %v after %d tries", err, n)
	}
	// What d had is safe, and a sync that goes through finds it all.
	d.syn.Load().hook = nil
	mustSync(t, d)
	mustSync(t, c)
	mustSync(t, d)
	sameFiles(t, c, d)
}

func TestSyncUnrelatedHistoriesChangeNothing(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	mustCreate(t, a, "", meta("title", "Alpha"), "a\n")
	mustSync(t, a)

	// Another space with a history of its own.
	c := openAt(t, filepath.Join(realTempDir(t), "c"), func(o *Options) { o.Committer = "Service <svc@example.test>" })
	mustCreate(t, c, "", meta("title", "Other"), "c\n")
	c.Flush()
	f.enable(c)
	before, filesBefore, tip := git(t, c.Root(), "rev-parse", "HEAD"), files(t, c), f.tip()
	_, err := c.Sync(context.Background())
	var se *SyncError
	if !errors.As(err, &se) || se.Code != SyncUnrelated {
		t.Fatalf("err %v", err)
	}
	if got := git(t, c.Root(), "rev-parse", "HEAD"); got != before || !reflect.DeepEqual(files(t, c), filesBefore) {
		t.Fatal("the space changed")
	}
	if f.tip() != tip {
		t.Fatal("the repository changed")
	}
	consistent(t, c)
}

func TestSyncNeverForcesAPush(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Alpha"), lines)
	mustSync(t, a)
	b := f.clone("b")
	var tips []string
	for i := 0; i < 3; i++ {
		setBody(t, a, p.ID, func(s string) string { return s + fmt.Sprintf("a%d\n", i) })
		setBody(t, b, p.ID, func(s string) string { return fmt.Sprintf("b%d\n", i) + s })
		tips = append(tips, f.tip())
		mustSync(t, a)
		mustSync(t, b)
		mustSync(t, a)
	}
	for _, old := range tips {
		git(t, f.remote, "merge-base", "--is-ancestor", old, f.tip())
	}
	f.net.mu.Lock()
	defer f.net.mu.Unlock()
	if len(f.net.pushes) == 0 {
		t.Fatal("no push was made")
	}
	for _, args := range f.net.pushes {
		if got := strings.Join(args, " "); got != "push --quiet origin HEAD:refs/heads/main" {
			t.Errorf("unexpected push: git %s", got)
		}
	}
}

func TestSyncAndRemoteModeExcludeEachOther(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	needGit(t)
	a := f.first()
	// A space that syncs does not connect, and a space that follows a remote
	// as its truth does not sync.
	if err := a.Connect(context.Background(), RemoteOptions{URL: f.remote, Branch: "main", AllowUnsafe: true}); !errors.Is(err, ErrSyncMode) {
		t.Fatalf("connect: %v", err)
	}
	if err := a.DisableSync(); err != nil {
		t.Fatal(err)
	}
	if _, err := a.Sync(context.Background()); !errors.Is(err, ErrNoRemote) {
		t.Fatalf("sync of a local space: %v", err)
	}
	mustCreate(t, a, "", meta("title", "Alpha"), "a\n")
	if err := a.Connect(context.Background(), RemoteOptions{URL: f.remote, Branch: "main", AllowUnsafe: true}); err != nil {
		t.Fatal(err)
	}
	if _, err := a.Sync(context.Background()); !errors.Is(err, ErrRemoteMode) {
		t.Fatalf("sync of a remote space: %v", err)
	}
	err := a.EnableSync(context.Background(), SyncOptions{URL: f.remote, Branch: "main", AllowUnsafe: true})
	if !errors.Is(err, ErrRemoteMode) {
		t.Fatalf("enable: %v", err)
	}
}

func TestSyncOfAnUnreachableRepository(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	mustCreate(t, a, "", meta("title", "Alpha"), "a\n")
	mustSync(t, a)
	mustCreate(t, a, "", meta("title", "Beta"), "b\n")
	f.net.setDown(true)
	_, err := a.Sync(context.Background())
	var se *SyncError
	if !errors.As(err, &se) || se.Code != SyncOffline {
		t.Fatalf("err %v", err)
	}
	// The change is committed, and goes when the repository is back.
	f.net.setDown(false)
	if r := mustSync(t, a); r.State != SyncPushed {
		t.Fatalf("%+v", r)
	}
}

// Writes go on while a sync runs: nothing is lost and nothing races.
func TestSyncWithWritesGoingOn(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	mustCreate(t, a, "", meta("title", "Alpha"), "a\n")
	mustSync(t, a)
	b := f.clone("b")
	var wg sync.WaitGroup
	for i, s := range []*Space{a, b} {
		wg.Add(2)
		go func() {
			defer wg.Done()
			for n := 0; n < 8; n++ {
				if _, err := s.Create(Author{}, CreateInput{Meta: meta("title", fmt.Sprintf("W%d-%d", i, n)), Body: "w\n"}); err != nil {
					t.Error(err)
				}
			}
		}()
		go func() {
			defer wg.Done()
			for n := 0; n < 4; n++ {
				if _, err := s.Sync(context.Background()); err != nil {
					t.Error(err)
				}
			}
		}()
	}
	wg.Wait()
	mustSync(t, a)
	mustSync(t, b)
	mustSync(t, a)
	sameFiles(t, a, b)
	if n := len(pagesWith(t, a, "title: W")); n != 16 {
		t.Fatalf("%d of 16 pages", n)
	}
	consistent(t, a)
	consistent(t, b)
}

// Two clones, a hundred rounds of random edits on each, synced alternately:
// they end identical, and no text written on either side is gone (it is in a
// page, or in the conflict copy of one).
func TestSyncRandomEditsConverge(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	mustCreate(t, a, "", meta("title", "Seed"), lines)
	mustSync(t, a)
	b := f.clone("b")
	rng := rand.New(rand.NewSource(20261205))

	var seq int
	// live are the texts that must be somewhere at the end; a deletion
	// takes away the texts of the page as the deleting side saw them.
	live := map[string]bool{}
	token := func() string { seq++; return fmt.Sprintf("[[t%04d]]", seq) }
	tokens := func(text string) []string {
		var out []string
		for {
			i := strings.Index(text, "[[t")
			if i < 0 {
				return out
			}
			j := strings.Index(text[i:], "]]")
			out = append(out, text[i:i+j+2])
			text = text[i+j+2:]
		}
	}
	ids := func(s *Space) []string {
		res, err := s.List(index.Query{Recursive: true, Limit: 200})
		if err != nil {
			t.Fatal(err)
		}
		var l []string
		for _, it := range res.Items {
			l = append(l, it.ID)
		}
		sort.Strings(l)
		return l
	}
	op := func(s *Space) {
		have := ids(s)
		kind := rng.Intn(10)
		if len(have) == 0 {
			kind = 0
		}
		switch {
		case kind <= 2: // create
			tk := token()
			live[tk] = true
			mustCreate(t, s, "", meta("title", fmt.Sprintf("Page %d", seq)), "intro "+tk+"\n"+lines)
		case kind <= 6: // insert a line at a random place
			id := have[rng.Intn(len(have))]
			tk := token()
			live[tk] = true
			at := rng.Intn(9)
			setBody(t, s, id, func(body string) string {
				ls := strings.SplitAfter(body, "\n")
				if at > len(ls) {
					at = len(ls)
				}
				ls = append(ls[:at], append([]string{"line " + tk + "\n"}, ls[at:]...)...)
				return strings.Join(ls, "")
			})
		case kind == 7: // rename, often to a name that differs from another only in case
			id := have[rng.Intn(len(have))]
			title := fmt.Sprintf("Renamed %d", rng.Intn(1000000))
			if rng.Intn(2) == 0 {
				pool := []string{"Notes", "notes", "NOTES", "Ideas", "ideas", "Ideas 2", "ideas 2"}
				title = pool[rng.Intn(len(pool))]
			}
			if _, err := s.Update(Author{}, id, "", func(m page.Meta, body string) (page.Meta, string, error) {
				m = m.Clone()
				m[m.Index("title")].Value = title
				return m, body, nil
			}); err != nil {
				t.Fatalf("rename: %v", err)
			}
		case kind == 8: // move to a folder
			id := have[rng.Intn(len(have))]
			if _, err := s.Move(Author{}, id, fmt.Sprintf("dir%d", rng.Intn(3))); err != nil {
				t.Fatalf("move: %v", err)
			}
		default: // delete
			if len(have) < 3 {
				return
			}
			id := have[rng.Intn(len(have))]
			for _, tk := range tokens(bodyOf(t, s, id)) {
				delete(live, tk)
			}
			if err := s.Delete(Author{}, id); err != nil {
				t.Fatalf("delete: %v", err)
			}
		}
	}

	rounds := 100
	if testing.Short() {
		rounds = 25
	}
	conflicts := 0
	for i := 0; i < rounds; i++ {
		for _, s := range []*Space{a, b} {
			for n := 1 + rng.Intn(3); n > 0; n-- {
				op(s)
			}
		}
		first, second := a, b
		if i%2 == 1 {
			first, second = b, a
		}
		for _, s := range []*Space{first, second} {
			r := mustSync(t, s)
			conflicts += len(r.Conflicts) + len(r.FileConflicts)
		}
	}
	for _, s := range []*Space{a, b, a} {
		mustSync(t, s)
	}
	sameFiles(t, a, b)
	if r := mustSync(t, b); r.State != SyncEqual {
		t.Fatalf("not settled: %+v", r)
	}
	text := ""
	for p, c := range files(t, a) {
		if strings.HasSuffix(p, ".md") {
			text += c
		}
	}
	for tk := range live {
		if !strings.Contains(text, tk) {
			t.Errorf("%s was written and is gone", tk)
		}
	}
	t.Logf("%d texts, %d conflicts kept", len(live), conflicts)
	if conflicts == 0 {
		t.Error("the random edits never conflicted: the test does not test the merge")
	}
	consistent(t, a)
	consistent(t, b)
	// Never a forced push.
	f.net.mu.Lock()
	defer f.net.mu.Unlock()
	for _, args := range f.net.pushes {
		if got := strings.Join(args, " "); got != "push --quiet origin HEAD:refs/heads/main" {
			t.Errorf("unexpected push: git %s", got)
		}
	}
}

// writeRaw puts a file in a space's folder without telling the space or git.
func writeRaw(t *testing.T, s *Space, rel, text string) {
	t.Helper()
	p := filepath.Join(s.Root(), filepath.FromSlash(rel))
	os.MkdirAll(filepath.Dir(p), 0o755)
	if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

// commitRaw commits what is in a space's folder with plain git, as a person
// using their own repository would.
func commitRaw(t *testing.T, s *Space, msg string) {
	t.Helper()
	gitO(t, s.Root(), "add", "-A")
	gitO(t, s.Root(), "commit", "-qm", msg)
}

func expectSyncCode(t *testing.T, s *Space, code string) {
	t.Helper()
	_, err := s.Sync(context.Background())
	var se *SyncError
	if !errors.As(err, &se) || se.Code != code {
		t.Fatalf("sync: %v, want code %s", err, code)
	}
}

// A file the person dropped in the folder is never overwritten by a sync, in
// the fast-forward and the merge; one that is not in the way stays.
func TestSyncNeverOverwritesAnUntrackedFile(t *testing.T) {
	t.Parallel()
	for _, merging := range []bool{false, true} {
		name := "fast-forward"
		if merging {
			name = "merge"
		}
		t.Run(name, func(t *testing.T) {
			f := newSyncFx(t)
			a := f.first()
			p := mustCreate(t, a, "", meta("title", "Alpha"), lines)
			mustSync(t, a)
			b := f.clone("b")

			writeRaw(t, a, "data/new.txt", "from a\n")
			writeRaw(t, a, "data/same.txt", "same\n")
			commitRaw(t, a, "files")
			mustSync(t, a)
			if merging {
				setBody(t, b, p.ID, func(s string) string { return s + "b\n" })
			}
			writeRaw(t, b, "data/new.txt", "mine\n")
			writeRaw(t, b, "data/same.txt", "same\n")
			writeRaw(t, b, "mine.txt", "not in the way\n")
			head, tip := git(t, b.Root(), "rev-parse", "HEAD"), f.tip()
			expectSyncCode(t, b, SyncDirty)
			if got := files(t, b)["data/new.txt"]; got != "mine\n" {
				t.Fatalf("the file is %q", got)
			}
			if merging {
				b.Flush()
				head = git(t, b.Root(), "rev-parse", "HEAD") // the edit was committed, nothing else
			}
			if git(t, b.Root(), "rev-parse", "HEAD") != head || f.tip() != tip {
				t.Fatal("something changed")
			}
			// Moved away, it goes through, and the other stays.
			os.Remove(filepath.Join(b.Root(), "data", "new.txt"))
			mustSync(t, b)
			if got := files(t, b); got["data/new.txt"] != "from a\n" || got["mine.txt"] != "not in the way\n" || got["data/same.txt"] != "same\n" {
				t.Fatalf("files %v", keys(got))
			}
		})
	}
}

// A space with no commits that holds files takes the repository's, but not
// over a file of its own.
func TestSyncOfASpaceWithNoHistoryKeepsItsOwnFiles(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	mustCreate(t, a, "", meta("title", "Alpha"), "a\n")
	mustSync(t, a)

	c := openAt(t, filepath.Join(realTempDir(t), "c"), func(o *Options) { o.Name = "Mine" })
	f.enable(c)
	y := c.syn.Load()
	if c.syn.Load().repo.Head(context.Background()) != "" {
		t.Skip("the space has a commit already")
	}
	if err := c.syncFetch(context.Background(), y); err != nil {
		t.Fatal(err)
	}
	join := func() error {
		c.mu.Lock()
		defer c.mu.Unlock()
		c.cm.runMu.Lock()
		defer c.cm.runMu.Unlock()
		_, _, _, err := c.joinLocked(context.Background(), y, JoinOptions{}, &SyncResult{})
		return err
	}
	// .petalbook/space.yml is there, uncommitted, with another name in it.
	var se *SyncError
	if err := join(); !errors.As(err, &se) || se.Code != SyncDirty {
		t.Fatalf("err %v", err)
	}
	if !strings.Contains(readDisk(t, c, ".petalbook/space.yml"), "Mine") {
		t.Fatal("the file was overwritten")
	}
	if c.syn.Load().repo.Head(context.Background()) != "" {
		t.Fatal("the space moved")
	}
	os.Remove(filepath.Join(c.Root(), ".petalbook", "space.yml"))
	writeRaw(t, c, "mine.txt", "stays\n")
	if err := join(); err != nil {
		t.Fatal(err)
	}
	if got := files(t, c); got["mine.txt"] != "stays\n" || len(pagesWith(t, c, "title: Alpha")) != 1 {
		t.Fatalf("files %v", keys(got))
	}
}

func rawPage(id, title, body string) string { return pageText(id, title, body) }

// pushElsewhere adds a file to the repository from another clone, by plumbing
// only, as a machine whose file system keeps case would: on Windows and macOS
// a work tree cannot hold two paths that differ only in case, so the clash
// is made without one.
func (f *syncFx) pushElsewhere(rel, text, msg string) {
	t := f.t
	t.Helper()
	dir := filepath.Join(t.TempDir(), "elsewhere")
	git(t, filepath.Dir(dir), "clone", "-q", f.remote, dir)
	src := filepath.Join(t.TempDir(), "blob")
	if err := os.WriteFile(src, []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
	sha := git(t, dir, "hash-object", "-w", src)
	git(t, dir, "update-index", "--add", "--cacheinfo", "100644,"+sha+","+rel)
	gitO(t, dir, "commit", "-qm", msg)
	git(t, dir, "push", "-q", "origin", "HEAD")
}

// Two pages whose paths differ only in case may not both be written on a file
// system that ignores case: the merge renumbers the later one and keeps both.
func TestSyncMergeRenumbersAPathThatDiffersOnlyInCase(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	mustCreate(t, a, "", meta("title", "Notes"), lines)
	mustSync(t, a)
	b := f.clone("b")

	f.pushElsewhere("notes.md", rawPage("01JCASE0000000000000000001", "notes", "lower\n"), "a lower-case page")
	// On b, Notes.md exists (unchanged by a) and notes.md comes in.
	mustCreate(t, b, "", meta("title", "Other"), "b\n") // diverged
	r := mustSync(t, b)
	if r.State != SyncMerged {
		t.Fatalf("%+v", r)
	}
	var named bool
	for _, c := range r.Conflicts {
		named = named || c.Kind == merge.KindName
	}
	if !named {
		t.Fatalf("no name conflict: %+v", r.Conflicts)
	}
	got := files(t, b)
	if !strings.Contains(got["Notes.md"], "four") || len(pagesWith(t, b, "lower\n")) != 1 || strings.Contains(got["notes.md"], "lower") {
		t.Fatalf("files %v", keys(got))
	}
	seen := map[string]string{}
	for p := range got {
		k := page.NameKey(p)
		if q, ok := seen[k]; ok {
			t.Fatalf("%s and %s differ only in case", q, p)
		}
		seen[k] = p
	}
	mustSync(t, a)
	sameFiles(t, a, b)
}

// A page renamed elsewhere only in case (Notes.md to notes.md) comes in as a
// rename: on a file system that ignores case the old name is the same file,
// tracked, and not a file that no commit has.
func TestSyncTakesARenameThatChangesOnlyCase(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Notes"), "body\n")
	mustSync(t, a)
	b := f.clone("b")
	dir := filepath.Join(t.TempDir(), "elsewhere")
	git(t, filepath.Dir(dir), "clone", "-q", f.remote, dir)
	sha := git(t, dir, "rev-parse", "HEAD:"+p.Path)
	git(t, dir, "update-index", "--force-remove", p.Path)
	lower := strings.ToLower(p.Path[:1]) + p.Path[1:]
	git(t, dir, "update-index", "--add", "--cacheinfo", "100644,"+sha+","+lower)
	gitO(t, dir, "commit", "-qm", "lower case")
	git(t, dir, "push", "-q", "origin", "HEAD")
	if r := mustSync(t, b); r.State != SyncPulled {
		t.Fatalf("%+v", r)
	}
	if got := git(t, b.Root(), "ls-files"); !strings.Contains(got, lower) || strings.Contains(got, p.Path) {
		t.Fatalf("tracked: %s", got)
	}
}

// What comes in as a fast-forward with two paths that differ in case is
// refused on a file system that ignores case, and taken on one that does not.
func TestSyncRefusesACaseClashOnACaseInsensitiveFileSystem(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	mustCreate(t, a, "", meta("title", "Notes"), "a\n")
	mustSync(t, a)
	b := f.clone("b")
	f.pushElsewhere("notes.md", rawPage("01JCASE0000000000000000001", "notes", "lower\n"), "a lower-case page")

	realFolds := b.syn.Load().foldsCase(b)
	folds := true
	b.syn.Load().insensitive = func() bool { return folds }
	head := git(t, b.Root(), "rev-parse", "HEAD")
	expectSyncCode(t, b, SyncCase)
	if git(t, b.Root(), "rev-parse", "HEAD") != head || exists(b, "notes.md") && !exists(b, "Notes.md") {
		t.Fatal("something changed")
	}
	if realFolds {
		return // this file system ignores case: the clash can only be refused here
	}
	folds = false
	if r := mustSync(t, b); r.State != SyncPulled {
		t.Fatalf("%+v", r)
	}
}
