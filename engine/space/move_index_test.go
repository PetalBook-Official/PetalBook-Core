package space

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// cutAtTheIndex leaves the space as a git that ended between the two last steps
// of its move: the files and the index are the target's, the branch is not. It
// is git's own reset --hard, which a hook stops as it is about to move the
// branch. The target is the repository's tip, or its merge with what the space
// has beyond it.
func cutAtTheIndex(t *testing.T, f *syncFx, s *Space) (root, from, to string) {
	t.Helper()
	root = cutAtTheNote(t, f, s, nil)
	from, to = git(t, root, "rev-parse", "HEAD"), f.tip()
	if git(t, root, "merge-base", from, to) != from {
		out := filepath.Join(t.TempDir(), "out")
		git(t, root, "worktree", "add", "-q", "--detach", out, from)
		gitO(t, out, "merge", "-q", "-m", "merged", to)
		to = git(t, out, "rev-parse", "HEAD")
		git(t, root, "worktree", "remove", "--force", out)
		if err := writeNotedMove(filepath.Join(root, ".git"), notedMove{From: from, To: to}); err != nil {
			t.Fatal(err)
		}
	}
	hooks := filepath.Join(root, ".git", "stop")
	if err := os.Mkdir(hooks, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(hooks, "reference-transaction"), []byte("#!/bin/sh\n[ \"$1\" != prepared ]\n"), 0o755); err != nil {
		t.Fatal(err)
	}
	if out, err := gitTry(root, "-c", "core.hooksPath="+filepath.ToSlash(hooks), "reset", "--quiet", "--hard", to); err == nil {
		t.Fatalf("the reset was not stopped: %s", out)
	}
	if err := os.RemoveAll(hooks); err != nil {
		t.Fatal(err)
	}
	if head := git(t, root, "rev-parse", "HEAD"); head != from {
		t.Fatalf("the branch is at %s", head)
	}
	if out := git(t, root, "diff", "--name-status", to) + git(t, root, "diff", "--cached", "--name-status", to); out != "" {
		t.Fatalf("the files and the index are not the target's:\n%s", out)
	}
	return root, from, to
}

// openAfterACut opens the space. With later the move is not put right then, for
// a lock that may be a living git's, but by what comes next.
func openAfterACut(t *testing.T, f *syncFx, root string, later bool) *Space {
	t.Helper()
	if !later {
		return reopenAt(f, root)
	}
	lock := filepath.Join(root, ".git", "HEAD.lock")
	if err := os.WriteFile(lock, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	s := reopenAt(f, root)
	expectSyncCode(t, s, SyncBusy)
	old := time.Now().Add(-2 * gitstore.StaleLockAge)
	if err := os.Chtimes(lock, old, old); err != nil {
		t.Fatal(err)
	}
	return s
}

// The power goes after git wrote the new index and before it moved the branch.
// The index is on the disk then, and a new file may not be: where the space was
// it was not there either, so that no file is to be put right, only the index.
func TestASyncCutShortAfterTheIndex(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		adds, removes bool
		lost          bool // the new file did not come to the disk
	}{
		"the new file missing":                         {adds: true, lost: true},
		"the new file there":                           {adds: true},
		"an old file gone":                             {removes: true},
		"an old file gone, and the new one is missing": {adds: true, removes: true, lost: true},
	} {
		for _, both := range []bool{false, true} {
			for _, later := range []bool{false, true} {
				name := name
				if both {
					name += ", both changed"
				}
				if later {
					name += ", before the next sync"
				}
				t.Run(name, func(t *testing.T) {
					t.Parallel()
					f := newSyncFx(t)
					a := f.first()
					other := mustCreate(t, a, "", meta("title", "Other"), "o\n")
					gone := mustCreate(t, a, "", meta("title", "Gone"), "g\n")
					mustSync(t, a)
					dev := f.clone("dev")
					if c.adds {
						mustCreate(t, a, "", meta("title", "New"), "n\n")
					}
					if c.removes {
						if err := a.Delete(Author{}, gone.ID); err != nil {
							t.Fatal(err)
						}
					}
					mustSync(t, a)
					tip, want := f.tip(), ""
					if both {
						setBody(t, dev, other.ID, func(string) string { return "device\n" })
						want = "M\tOther.md"
					}
					root, _, _ := cutAtTheIndex(t, f, dev)
					if c.lost {
						if err := os.Remove(filepath.Join(root, "New.md")); err != nil {
							t.Fatal(err)
						}
					}
					dev = openAfterACut(t, f, root, later)
					inStep(t, f, dev)
					if got := git(t, f.remote, "diff", "--name-status", tip, "main"); got != want {
						t.Errorf("sent:\n%s", got)
					}
				})
			}
		}
	}
}

// What a person did in the folder since is theirs: it is kept, and what git left
// in the index is not committed with it.
func TestAPersonsChangeBesideAnIndexThatGitLeft(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		change func(t *testing.T, root string)
		sent   string // what the others get
		// staged is what only the index has. Nobody can commit that but the
		// person, and until they do the sync says what is in its way.
		staged string
	}{
		"an edit": {func(t *testing.T, root string) {
			put(t, root, "Other.md", git(t, root, "show", "HEAD:Other.md")+"\nmine\n")
		}, "M\tOther.md", ""},
		"a staged edit": {func(t *testing.T, root string) {
			put(t, root, "Other.md", git(t, root, "show", "HEAD:Other.md")+"\nmine\n")
			git(t, root, "add", "Other.md")
		}, "M\tOther.md", ""},
		"a staged file": {func(t *testing.T, root string) {
			put(t, root, "mine.txt", "mine\n")
			git(t, root, "add", "mine.txt")
		}, "A\tmine.txt", ""},
		"their own file at the place of the new one": {func(t *testing.T, root string) {
			put(t, root, "new.txt", "mine\n")
		}, "", ""},
		"only staged": {func(t *testing.T, root string) {
			put(t, root, "mine.txt", "mine\n")
			git(t, root, "add", "mine.txt")
			if err := os.Remove(filepath.Join(root, "mine.txt")); err != nil {
				t.Fatal(err)
			}
		}, "", "mine.txt"},
	} {
		for _, both := range []bool{false, true} {
			for _, later := range []bool{false, true} {
				name := name
				if both {
					name += ", both changed"
				}
				if later {
					name += ", before the next sync"
				}
				c := c // each run writes into its own
				t.Run(name, func(t *testing.T) {
					t.Parallel()
					// Its own copy: the subtests run at the same time, and one writes to it.
					c := c
					f := newSyncFx(t)
					a := f.first()
					mustCreate(t, a, "", meta("title", "Other"), "o\n")
					mustSync(t, a)
					dev := f.clone("dev")
					writeRaw(t, a, "new.txt", "new\n")
					commitRaw(t, a, "new")
					mustSync(t, a)
					tip := f.tip()
					if both {
						mustCreate(t, dev, "", meta("title", "Device"), "d\n")
					}
					root, from, _ := cutAtTheIndex(t, f, dev)
					if err := os.Remove(filepath.Join(root, "new.txt")); err != nil {
						t.Fatal(err)
					}
					c.change(t, root)
					dev = openAfterACut(t, f, root, later)
					if c.staged != "" {
						expectSyncCode(t, dev, SyncDirty)
						if got := git(t, root, "diff", "--cached", "--name-status"); got != "A\t"+c.staged {
							t.Errorf("staged:\n%s", got)
						}
						if got := git(t, root, "show", ":"+c.staged); got != "mine" {
							t.Errorf("staged is %q", got)
						}
						noNote(t, dev)
						gitO(t, root, "commit", "-qm", "theirs")
						git(t, root, "checkout", "-q", "--", c.staged)
						c.sent = "A\t" + c.staged
					}
					inStep(t, f, dev)
					sent := git(t, f.remote, "diff", "--name-status", tip, "main")
					if both {
						sent = strings.TrimSpace(strings.Replace(sent, "A\tDevice.md", "", 1))
					}
					if c.sent == "" { // both files are there, one as a copy
						all := ""
						for _, p := range strings.Split(git(t, f.remote, "ls-tree", "--name-only", "main"), "\n") {
							if strings.HasPrefix(p, "new") {
								all += git(t, f.remote, "show", "main:"+p) + "\n"
							}
						}
						if !strings.Contains(all, "mine\n") || !strings.Contains(all, "new\n") {
							t.Errorf("the two files have %q", all)
						}
					} else if sent != c.sent {
						t.Errorf("sent:\n%s", sent)
					}
					// No commit of the device takes the new file in as its own, or away.
					if c.sent != "" {
						if got := git(t, root, "log", "--format=%h %s", from+"..HEAD", "^"+tip, "--no-merges", "--", "new.txt"); got != "" {
							t.Errorf("committed as the device's: %s", got)
						}
					}
				})
			}
		}
	}
}

// The others made a folder of a file, and a person edited a file in it before
// the move was put right. The edit takes the move back, but the old file cannot
// be put where the folder is without taking the edit away.
func TestAnEditInAFolderThatReplacedAFile(t *testing.T) {
	t.Parallel()
	for _, edited := range []string{"x/in.txt", "x/deep/in.txt"} {
		for _, index := range []bool{false, true} { // whether git had written the index
			for _, later := range []bool{false, true} {
				name := edited
				if index {
					name += ", after the index"
				}
				if later {
					name += ", before the next sync"
				}
				t.Run(name, func(t *testing.T) {
					t.Parallel()
					f := newSyncFx(t)
					a := f.first()
					writeRaw(t, a, "x", "a file\n")
					commitRaw(t, a, "file")
					mustSync(t, a)
					dev := f.clone("dev")
					if err := os.Remove(filepath.Join(a.Root(), "x")); err != nil {
						t.Fatal(err)
					}
					writeRaw(t, a, edited, "in\n")
					writeRaw(t, a, "x/other.txt", "other\n")
					writeRaw(t, a, "z.txt", "z\n")
					commitRaw(t, a, "folder")
					mustSync(t, a)
					root, from, _ := cutAtTheIndex(t, f, dev)
					if !index {
						git(t, root, "read-tree", from)
					}
					if err := os.Remove(filepath.Join(root, "z.txt")); err != nil {
						t.Fatal(err)
					}
					put(t, root, edited, "in\nMINE\n")
					dev = openAfterACut(t, f, root, later)
					inStep(t, f, dev)
					// As when both add a file: the edit is there, the others' too.
					all := ""
					for _, p := range strings.Split(git(t, f.remote, "ls-tree", "-r", "--name-only", "main"), "\n") {
						if p == "x" {
							t.Error("the old file is back")
						}
						if strings.HasPrefix(p, "x/") {
							all += p + ": " + git(t, f.remote, "show", "main:"+p) + "\n"
						}
					}
					if !strings.Contains(all, "in\nMINE\n") || !strings.Contains(all, "x/other.txt: other\n") {
						t.Errorf("the folder has\n%s", all)
					}
					if got := git(t, f.remote, "show", "main:z.txt"); got != "z" {
						t.Errorf("z.txt is %q", got)
					}
				})
			}
		}
	}
}

func put(t *testing.T, root, rel, text string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(root, rel), []byte(text), 0o644); err != nil {
		t.Fatal(err)
	}
}

// The new index is on the disk, and neither the branch nor that an old file was
// taken away. The new index does not know the file, and it goes all the same.
func TestAnOldFileThatCameBackBesideTheNewIndex(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	gone := mustCreate(t, a, "", meta("title", "Gone"), "g\n")
	mustSync(t, a)
	dev := f.clone("dev")
	old := files(t, dev)["Gone.md"]
	if err := a.Delete(Author{}, gone.ID); err != nil {
		t.Fatal(err)
	}
	mustCreate(t, a, "", meta("title", "New"), "n\n")
	mustSync(t, a)
	root, _, _ := cutAtTheIndex(t, f, dev)
	put(t, root, "Gone.md", old)
	dev = reopenAt(f, root)
	inStep(t, f, dev)
	sameFiles(t, a, dev)
}
