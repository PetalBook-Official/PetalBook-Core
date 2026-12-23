package space

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

// smudge has the files with the attribute filter=bad written in root by cmd,
// which is required to work, as Git LFS is.
func smudge(t *testing.T, root, cmd string) {
	t.Helper()
	git(t, root, "config", "filter.bad.clean", "cat")
	git(t, root, "config", "filter.bad.smudge", cmd)
	git(t, root, "config", "filter.bad.required", "true")
}

func reopen(t *testing.T, f *syncFx, s *Space) *Space {
	t.Helper()
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	return reopenAt(f, s.Root())
}

func reopenAt(f *syncFx, root string) *Space {
	f.t.Helper()
	s := openAt(f.t, root, func(o *Options) { o.Committer = "Service <svc@example.test>"; o.ClearStaleGitLocks = true })
	f.enable(s)
	return s
}

// cutAtTheNote leaves the space as a process that ended right after it noted
// the move to the repository's tip, before git touched a file, and returns its
// folder. half, when not nil, is what git had done.
func cutAtTheNote(t *testing.T, f *syncFx, s *Space, half func(root string)) string {
	t.Helper()
	root := s.Root()
	git(t, root, "fetch", "-q", f.remote, "main:refs/remotes/origin/main")
	from := headOf(t, s)
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	if err := writeNotedMove(filepath.Join(root, ".git"), notedMove{From: from, To: f.tip()}); err != nil {
		t.Fatal(err)
	}
	if half != nil {
		half(root)
	}
	return root
}

func noNote(t *testing.T, s *Space) {
	t.Helper()
	if _, err := os.Lstat(filepath.Join(s.Root(), ".git", moveNoteFile)); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the note is left: %v", err)
	}
}

// inStep syncs s until it and the repository are the same, with nothing left over.
func inStep(t *testing.T, f *syncFx, s *Space) {
	t.Helper()
	mustSync(t, s)
	if st := git(t, s.Root(), "status", "--porcelain"); st != "" || headOf(t, s) != f.tip() {
		t.Errorf("not in step: %s", st)
	}
	noNote(t, s)
	consistent(t, s)
}

// A filter that must work and does not (Git LFS without its server) stops every
// sync that brings a file of it. The sync waits; the person's own work does not.
func TestAMoveThatAFilterStops(t *testing.T) {
	t.Parallel()
	for _, both := range []bool{false, true} {
		for _, known := range []bool{false, true} { // whether the device has a version of the file
			name := "a new file"
			if known {
				name = "a changed file"
			}
			if both {
				name += ", both changed"
			}
			t.Run(name, func(t *testing.T) {
				t.Parallel()
				f := newSyncFx(t)
				a := f.first()
				other := mustCreate(t, a, "", meta("title", "Above"), lines) // git comes to it first
				var bad *Page
				writeRaw(t, a, ".gitattributes", "Bad.md filter=bad\n")
				commitRaw(t, a, "attributes")
				if known {
					bad = mustCreate(t, a, "", meta("title", "Bad"), "old\n")
				}
				mustSync(t, a)
				dev := f.clone("dev")
				smudge(t, dev.Root(), "false")
				if known {
					setBody(t, a, bad.ID, func(string) string { return "new\n" })
				} else {
					bad = mustCreate(t, a, "", meta("title", "Bad"), "new\n")
				}
				setBody(t, a, other.ID, func(b string) string { return strings.Replace(b, "one\n", "others\n", 1) })
				mustSync(t, a)
				tip := f.tip()
				if both {
					setBody(t, dev, other.ID, func(b string) string { return strings.Replace(b, "eight\n", "device\n", 1) })
				}
				for i, title := range []string{"First", "Second"} {
					if i == 1 {
						dev = reopen(t, f, dev)
					}
					if _, err := dev.Sync(context.Background()); err == nil {
						t.Fatal("the sync did not fail")
					}
					mustCreate(t, dev, "", meta("title", title), "typed\n")
					if err := dev.Flush(); err != nil {
						t.Fatal(err)
					}
					if got := git(t, dev.Root(), "show", "--name-status", "--format=", "HEAD"); got != "A\t"+title+".md" {
						t.Errorf("the commit has %q", got)
					}
					if known {
						// Its page is not there; a new one in its place would delete it.
						var ue *UnavailableError
						if _, err := dev.Create(Author{}, CreateInput{Meta: meta("title", "Bad"), Body: "mine\n"}); !errors.As(err, &ue) {
							t.Errorf("a page at the place of one that is away: %v", err)
						}
					} else if st := git(t, dev.Root(), "status", "--porcelain"); st != "" {
						t.Errorf("left over: %s", st)
					}
				}
				if f.tip() != tip {
					t.Error("something was sent")
				}
				smudge(t, dev.Root(), "cat")
				inStep(t, f, dev)
				if got := bodyOf(t, dev, bad.ID); got != "new\n" {
					t.Errorf("the page is %q", got)
				}
				if got := bodyOf(t, dev, other.ID); !strings.Contains(got, "others\n") || strings.Contains(got, "device\n") != both {
					t.Errorf("the other page is %q", got)
				}
				for _, title := range []string{"First", "Second"} {
					if got := git(t, f.remote, "show", "main:"+title+".md"); !strings.Contains(got, "typed") {
						t.Errorf("%s was not sent", title)
					}
				}
			})
		}
	}
}

// The settings are away and cannot be written: nobody makes them anew.
func TestSettingsThatAFilterKeepsAway(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	writeRaw(t, a, ".gitattributes", "space.yml filter=bad\n")
	commitRaw(t, a, "attributes")
	mustSync(t, a)
	dev := f.clone("dev")
	smudge(t, dev.Root(), "false")
	if err := a.SetName(Author{}, newName); err != nil {
		t.Fatal(err)
	}
	mustSync(t, a)
	if _, err := dev.Sync(context.Background()); err == nil {
		t.Fatal("the sync did not fail")
	}
	dev = reopen(t, f, dev)
	mustCreate(t, dev, "", meta("title", "First"), "typed\n")
	var ue *UnavailableError
	if err := dev.SetName(Author{}, "Mine"); !errors.As(err, &ue) {
		t.Errorf("the name: %v", err)
	}
	if _, err := os.Lstat(filepath.Join(dev.Root(), ".petalbook", "space.yml")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the settings were made anew: %v", err)
	}
	smudge(t, dev.Root(), "cat")
	inStep(t, f, dev)
	dev = reopen(t, f, dev) // a name that a sync brings is read at the open
	if got := git(t, f.remote, "show", "main:.petalbook/space.yml"); !strings.Contains(got, newName) || dev.Name() != newName {
		t.Errorf("the settings are %q, the name %q", got, dev.Name())
	}
}

// gitlink puts a submodule at the commit id into the space's history.
func gitlink(t *testing.T, s *Space, id string) {
	t.Helper()
	os.MkdirAll(filepath.Join(s.Root(), "sub"), 0o755)
	git(t, s.Root(), "update-index", "--add", "--cacheinfo", "160000,"+id+",sub")
	gitO(t, s.Root(), "commit", "-qm", "sub")
}

// A merge whose commit cannot be checked out leaves the space as it was.
func TestAMergeThatCannotBeCheckedOut(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Page"), lines)
	if err := a.Flush(); err != nil {
		t.Fatal(err)
	}
	gitlink(t, a, strings.Repeat("ab", 20))
	mustSync(t, a)
	dev := f.clone("dev")
	setBody(t, a, p.ID, func(b string) string { return strings.Replace(b, "one\n", "others\n", 1) })
	mustSync(t, a)
	setBody(t, dev, p.ID, func(b string) string { return strings.Replace(b, "eight\n", "device\n", 1) })
	if err := dev.Flush(); err != nil {
		t.Fatal(err)
	}
	from := headOf(t, dev)
	// What a merge comes to when one of its files is not in the repository.
	broken := git(t, dev.Root(), "-c", "user.name=X", "-c", "user.email=x@example.test", "commit-tree", "-p", from, "-m", "broken", brokenTree(t, dev.Root()))
	root := dev.Root()
	if err := dev.Close(); err != nil {
		t.Fatal(err)
	}
	if err := writeNotedMove(filepath.Join(root, ".git"), notedMove{From: from, To: broken}); err != nil {
		t.Fatal(err)
	}
	dev = reopenAt(f, root)
	mustCreate(t, dev, "", meta("title", "First"), "typed\n")
	inStep(t, f, dev)
	if got := bodyOf(t, dev, p.ID); !strings.Contains(got, "others\n") || !strings.Contains(got, "device\n") {
		t.Errorf("the page is %q", got)
	}
}

// brokenTree is HEAD's tree with a file whose content is nowhere.
func brokenTree(t *testing.T, root string) string {
	t.Helper()
	idx := filepath.Join(t.TempDir(), "index")
	b, err := os.ReadFile(filepath.Join(root, ".git", "index"))
	if err == nil {
		err = os.WriteFile(idx, b, 0o644)
	}
	if err != nil {
		t.Fatal(err)
	}
	e := func(args ...string) string {
		cmd := exec.Command("git", append([]string{"-C", root}, args...)...)
		cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull, "GIT_INDEX_FILE="+idx)
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
		return strings.TrimSpace(string(out))
	}
	e("update-index", "--add", "--cacheinfo", "100644,"+strings.Repeat("cd", 20)+",sub")
	return e("write-tree", "--missing-ok")
}

// The others made a file of a folder, or a folder of a file, or moved a
// submodule, and the process ended in that move.
func TestAMoveCutShortWhereAFolderIs(t *testing.T) {
	t.Parallel()
	file := func(s *Space, t *testing.T) { writeRaw(t, s, "data", "a file\n") }
	folder := func(s *Space, t *testing.T) {
		writeRaw(t, s, "data/a.txt", "a\n")
		writeRaw(t, s, "data/b.txt", "b\n")
	}
	commit := func(put func(*Space, *testing.T)) func(*Space, *testing.T) {
		return func(s *Space, t *testing.T) {
			os.RemoveAll(filepath.Join(s.Root(), "data"))
			put(s, t)
			commitRaw(t, s, "data")
		}
	}
	link := func(c string) func(*Space, *testing.T) {
		return func(s *Space, t *testing.T) { gitlink(t, s, strings.Repeat(c, 20)) }
	}
	for name, c := range map[string]struct {
		before, after func(*Space, *testing.T)
		half          func(t *testing.T, root string)
		mine          string // a file of the person's that is in the way
	}{
		"folder to file":                    {commit(folder), commit(file), nil, ""},
		"folder to file, half":              {commit(folder), commit(file), func(t *testing.T, root string) { os.Remove(filepath.Join(root, "data", "a.txt")) }, ""},
		"folder to file, beside a new file": {commit(folder), commit(file), func(t *testing.T, root string) { os.Remove(filepath.Join(root, "data", "a.txt")) }, "data/mine.txt"},
		"file to folder":                    {commit(file), commit(folder), nil, ""},
		"file to folder, half":              {commit(file), commit(folder), func(t *testing.T, root string) { halfFolder(t, root) }, ""},
		"submodule":                         {link("ab"), link("ac"), nil, ""},
		"submodule, half":                   {link("ab"), link("ac"), func(t *testing.T, root string) { os.Remove(filepath.Join(root, "Page.md")) }, ""},
		"a file in the submodule, half":     {link("ab"), link("ac"), func(t *testing.T, root string) { os.Remove(filepath.Join(root, "Page.md")) }, "sub/mine.txt"},
		"a new submodule":                   {func(*Space, *testing.T) {}, link("ac"), nil, ""},
		"a new submodule, half":             {func(*Space, *testing.T) {}, link("ac"), func(t *testing.T, root string) { os.Mkdir(filepath.Join(root, "sub"), 0o755) }, ""},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			f := newSyncFx(t)
			a := f.first()
			p := mustCreate(t, a, "", meta("title", "Page"), lines)
			if err := a.Flush(); err != nil {
				t.Fatal(err)
			}
			c.before(a, t)
			mustSync(t, a)
			dev := f.clone("dev")
			setBody(t, a, p.ID, func(b string) string { return strings.Replace(b, "one\n", "others\n", 1) })
			if err := a.Flush(); err != nil {
				t.Fatal(err)
			}
			c.after(a, t)
			mustSync(t, a)
			tip := f.tip()
			root := cutAtTheNote(t, f, dev, func(root string) {
				if c.half != nil {
					c.half(t, root)
				}
				if c.mine != "" {
					if err := os.WriteFile(filepath.Join(root, filepath.FromSlash(c.mine)), []byte("mine\n"), 0o644); err != nil {
						t.Fatal(err)
					}
				}
			})
			dev = reopenAt(f, root)
			mustCreate(t, dev, "", meta("title", "First"), "typed\n")
			if c.mine != "" {
				dev.Sync(context.Background()) // may refuse what is in its way
				if b, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(c.mine))); err != nil || string(b) != "mine\n" {
					t.Errorf("the person's file: %q %v", b, err)
				}
				noNote(t, dev)
				return
			}
			if name == "a new submodule" {
				// The index sees a folder without files when it next looks at them all.
				mustSync(t, dev)
				if _, err := dev.idx.Sync(dev.src, false); err != nil {
					t.Fatal(err)
				}
			}
			inStep(t, f, dev)
			if got := git(t, f.remote, "diff", "--name-status", tip, "main"); got != "A\tFirst.md" {
				t.Errorf("sent:\n%s", got)
			}
			if got := bodyOf(t, dev, p.ID); !strings.Contains(got, "others\n") {
				t.Errorf("the page is %q", got)
			}
		})
	}
}

// A sync that makes a file of a folder takes the folder away, and does not when
// it has a file that no commit has.
func TestASyncLeavesAFolderWithAnotherFile(t *testing.T) {
	t.Parallel()
	for _, both := range []bool{false, true} {
		f := newSyncFx(t)
		a := f.first()
		writeRaw(t, a, "data/a.txt", "a\n")
		commitRaw(t, a, "data")
		mustSync(t, a)
		dev := f.clone("dev")
		os.RemoveAll(filepath.Join(a.Root(), "data"))
		writeRaw(t, a, "data", "a file\n")
		commitRaw(t, a, "data")
		mustSync(t, a)
		if both {
			mustCreate(t, dev, "", meta("title", "First"), "typed\n")
		}
		writeRaw(t, dev, "data/mine.txt", "mine\n")
		expectSyncCode(t, dev, SyncDirty)
		if got := readDisk(t, dev, "data/mine.txt"); got != "mine\n" {
			t.Errorf("the file is %q", got)
		}
		if err := os.Remove(filepath.Join(dev.Root(), "data", "mine.txt")); err != nil {
			t.Fatal(err)
		}
		inStep(t, f, dev)
	}
}

// Both sides moved the submodule: the space's stays, and the space can be used.
func TestSyncOfASubmoduleBothSidesMoved(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	gitlink(t, a, strings.Repeat("ab", 20))
	mustSync(t, a)
	dev := f.clone("dev")
	gitlink(t, a, strings.Repeat("ac", 20))
	mustSync(t, a)
	mine := strings.Repeat("ad", 20)
	gitlink(t, dev, mine)
	inStep(t, f, dev)
	if got := git(t, f.remote, "ls-tree", "main"); !strings.Contains(got, "160000 commit "+mine+"\tsub") || strings.Contains(got, "conflict") {
		t.Errorf("the repository has\n%s", got)
	}
}

// halfFolder is git on its way from the file data to the folder.
func halfFolder(t *testing.T, root string) {
	t.Helper()
	d := filepath.Join(root, "data")
	err := errors.Join(os.Remove(d), os.Mkdir(d, 0o755), os.WriteFile(filepath.Join(d, "a.txt"), []byte("a\n"), 0o644))
	if err != nil {
		t.Fatal(err)
	}
}

// A person's edit takes the move back, also over a file that was a folder.
func TestAMoveTakenBackWhereAFolderIs(t *testing.T) {
	t.Parallel()
	for _, toFile := range []bool{true, false} {
		f := newSyncFx(t)
		a := f.first()
		mustCreate(t, a, "", meta("title", "Other"), "o\n")
		if err := a.Flush(); err != nil {
			t.Fatal(err)
		}
		put := func(file bool) {
			os.RemoveAll(filepath.Join(a.Root(), "data"))
			if file {
				writeRaw(t, a, "data", "a file\n")
			} else {
				writeRaw(t, a, "data/a.txt", "a\n")
			}
			commitRaw(t, a, "data")
		}
		put(!toFile)
		mustSync(t, a)
		dev := f.clone("dev")
		put(toFile)
		mustSync(t, a)
		root := cutAtTheNote(t, f, dev, func(root string) {
			if toFile {
				d := filepath.Join(root, "data")
				if err := errors.Join(os.RemoveAll(d), os.WriteFile(d, []byte("a file\n"), 0o644)); err != nil {
					t.Fatal(err)
				}
			} else {
				halfFolder(t, root)
			}
			o, err := os.OpenFile(filepath.Join(root, "Other.md"), os.O_APPEND|os.O_WRONLY, 0)
			if err != nil {
				t.Fatal(err)
			}
			o.WriteString("by hand\n")
			o.Close()
		})
		dev = reopenAt(f, root)
		if st := git(t, root, "status", "--porcelain"); st != "" {
			t.Errorf("to a file %v: left over: %s", toFile, st)
		}
		inStep(t, f, dev)
		sameAfter := git(t, f.remote, "show", "main:Other.md")
		if !strings.Contains(sameAfter, "by hand") {
			t.Errorf("the edit is lost: %q", sameAfter)
		}
	}
}

// A merge that a person has going in the folder is theirs: nothing is put right
// under it, and nothing of it is committed or sent.
func TestAMoveIsNotPutRightInAPersonsMerge(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Page"), lines)
	mustSync(t, a)
	dev := f.clone("dev")
	setBody(t, a, p.ID, func(b string) string { return strings.Replace(b, "one\n", "others\n", 1) })
	mustSync(t, a)
	setBody(t, dev, p.ID, func(b string) string { return strings.Replace(b, "one\n", "device\n", 1) })
	if err := dev.Flush(); err != nil {
		t.Fatal(err)
	}
	tip := f.tip()
	root := cutAtTheNote(t, f, dev, func(root string) {
		if out, err := gitTry(root, "-c", "user.name=X", "-c", "user.email=x@example.test", "merge", "origin/main"); err == nil {
			t.Fatalf("no conflict: %s", out)
		}
	})
	merging := func() {
		t.Helper()
		if _, err := os.Lstat(filepath.Join(root, ".git", "MERGE_HEAD")); err != nil {
			t.Errorf("the merge is gone: %v", err)
		}
		if b, _ := os.ReadFile(filepath.Join(root, "Page.md")); !strings.Contains(string(b), "<<<<<<<") {
			t.Errorf("the page is %q", b)
		}
	}
	dev = reopenAt(f, root)
	merging()
	expectSyncCode(t, dev, SyncBusy)
	mustCreate(t, dev, "", meta("title", "First"), "typed\n") // as in any merge; committed after it
	merging()
	if f.tip() != tip {
		t.Error("something was sent")
	}
	// The person ends it.
	page := git(t, root, "show", "HEAD:Page.md") + "\n"
	writeRaw(t, dev, "Page.md", strings.Replace(page, "device\n", "device and others\n", 1))
	gitO(t, root, "add", "Page.md")
	gitO(t, root, "commit", "-qm", "merged")
	inStep(t, f, dev)
	if got := git(t, f.remote, "show", "main:Page.md"); !strings.Contains(got, "device and others") || strings.Contains(got, "<<<") {
		t.Errorf("the page is %q", got)
	}
	if got := git(t, f.remote, "ls-tree", "--name-only", "main"); !strings.Contains(got, "First.md") {
		t.Errorf("the repository has %s", got)
	}
}

// What git writes may differ from what it has: line ends, a filter. A page it
// wrote in part, or whole, is no edit there either.
func TestAPageWrittenInPartAsItIsCheckedOut(t *testing.T) {
	t.Parallel()
	for name, attr := range map[string]string{"line ends": "*.md text eol=crlf\n", "a filter": "*.md filter=up\n"} {
		for cut, part := range map[string]func(b []byte) []byte{
			"half":  func(b []byte) []byte { return b[:strings.Index(strings.ToLower(string(b)), "others")+9] },
			"whole": func(b []byte) []byte { return b },
		} {
			t.Run(name+", "+cut, func(t *testing.T) {
				t.Parallel()
				f := newSyncFx(t)
				a := f.first()
				p := mustCreate(t, a, "", meta("title", "Page"), lines)
				if err := a.Flush(); err != nil {
					t.Fatal(err)
				}
				writeRaw(t, a, ".gitattributes", attr)
				commitRaw(t, a, "attributes")
				mustSync(t, a)
				dev := f.clone("dev")
				setBody(t, a, p.ID, func(b string) string { return strings.Replace(b, "one\n", "others\n", 1) })
				mustSync(t, a)
				tip := f.tip()
				root := cutAtTheNote(t, f, dev, func(root string) {
					git(t, root, "config", "filter.up.clean", "sed s/OTHERS/others/")
					git(t, root, "config", "filter.up.smudge", "sed s/others/OTHERS/")
					out := filepath.Join(t.TempDir(), "out")
					git(t, root, "worktree", "add", "-q", "--detach", out, "origin/main")
					b, err := os.ReadFile(filepath.Join(out, "Page.md"))
					if err != nil || !strings.ContainsAny(string(b), "\rO") {
						t.Fatalf("%q %v", b, err)
					}
					git(t, root, "worktree", "remove", "--force", out)
					if err := os.WriteFile(filepath.Join(root, "Page.md"), part(b), 0o644); err != nil {
						t.Fatal(err)
					}
				})
				dev = reopenAt(f, root)
				if headOf(t, dev) != tip {
					t.Errorf("the move was not finished: %s", git(t, root, "log", "--oneline", "-3"))
				}
				inStep(t, f, dev)
				if f.tip() != tip {
					t.Errorf("sent:\n%s", git(t, f.remote, "diff", "--stat", tip, "main"))
				}
			})
		}
	}
}
