package space

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// A change of the settings that is refused while they are away leaves nothing to
// commit: not their deletion, which the others would get.
func TestARefusedChangeOfSettingsThatAreAway(t *testing.T) {
	t.Parallel()
	for name, back := range map[string]bool{"restarted": false, "the others go back": true} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			f := newSyncFx(t)
			a := f.first()
			writeRaw(t, a, ".gitattributes", "space.yml filter=bad\n")
			commitRaw(t, a, "attributes")
			mustSync(t, a)
			old := a.Name()
			dev := f.clone("dev")
			smudge(t, dev.Root(), "false")
			if err := a.SetName(Author{}, newName); err != nil {
				t.Fatal(err)
			}
			mustSync(t, a)
			if _, err := dev.Sync(context.Background()); err == nil {
				t.Fatal("the sync did not fail")
			}
			head := headOf(t, dev)
			var ue *UnavailableError
			if err := dev.SetName(Author{}, "Mine"); !errors.As(err, &ue) {
				t.Errorf("the name: %v", err)
			}
			if err := dev.SetInbox(Author{}, "In"); !errors.As(err, &ue) {
				t.Errorf("the inbox: %v", err)
			}
			if err := dev.Flush(); err != nil {
				t.Fatal(err)
			}
			if got := headOf(t, dev); got != head {
				t.Errorf("committed: %s", git(t, dev.Root(), "show", "--name-status", "--format=%s", got))
			}
			dev = reopen(t, f, dev)
			want := newName
			if back {
				want = old
				if err := a.SetName(Author{}, old); err != nil {
					t.Fatal(err)
				}
				mustSync(t, a)
			}
			smudge(t, dev.Root(), "cat")
			dev = reopen(t, f, dev)
			inStep(t, f, dev)
			if got := git(t, f.remote, "show", "main:.petalbook/space.yml"); !strings.Contains(got, want) {
				t.Errorf("the settings are %q", got)
			}
			if got := git(t, f.remote, "ls-tree", "-r", "--name-only", "main"); strings.Contains(got, "conflict") {
				t.Errorf("the repository has\n%s", got)
			}
		})
	}
}

// While a move waits to be put right pages can be changed. A change that is not
// committed yet when it is tried again is not taken for what git left.
func TestAChangeNotCommittedWhenAMoveIsPutRight(t *testing.T) {
	t.Parallel()
	for _, what := range []string{"delete", "shorten", "revert"} {
		for _, crash := range []bool{false, true} {
			name := what
			if crash {
				name += ", crash"
			}
			t.Run(name, func(t *testing.T) {
				t.Parallel()
				f := newSyncFx(t)
				a := f.first()
				above := mustCreate(t, a, "", meta("title", "Above"), lines)
				writeRaw(t, a, ".gitattributes", "Bad.md filter=bad\n")
				commitRaw(t, a, "attributes")
				bad := mustCreate(t, a, "", meta("title", "Bad"), "old\n")
				mustSync(t, a)
				dev := f.clone("dev")
				smudge(t, dev.Root(), "false")
				setBody(t, a, bad.ID, func(string) string { return "new\n" })
				setBody(t, a, above.ID, func(b string) string { return strings.Replace(b, "one\n", "others\n", 1) })
				mustSync(t, a)
				if _, err := dev.Sync(context.Background()); err == nil {
					t.Fatal("the sync did not fail")
				}
				was := bodyOf(t, dev, above.ID)
				changeLikeGit(t, dev, above.ID, what)
				if crash {
					root := filepath.Join(realTempDir(t), "crashed")
					if err := os.CopyFS(root, os.DirFS(dev.Root())); err != nil {
						t.Fatal(err)
					}
					dev = reopenAt(f, root)
				}
				dev.Sync(context.Background()) // fails, for the filter
				b, err := os.ReadFile(filepath.Join(dev.Root(), "Above.md"))
				switch what {
				case "delete":
					if !errors.Is(err, os.ErrNotExist) {
						t.Errorf("the page is back: %v", err)
					}
				case "shorten":
					if err != nil || strings.Contains(string(b), "eight\n") {
						t.Errorf("the page is %q %v", b, err)
					}
				case "revert":
					if got := bodyOf(t, dev, above.ID); got != was {
						t.Errorf("the page is %q", got)
					}
				}
				smudge(t, dev.Root(), "cat")
				inStep(t, f, dev)
				if what == "shorten" {
					if got := bodyOf(t, dev, above.ID); strings.Contains(got, "eight\n") || !strings.Contains(got, "others\n") {
						t.Errorf("the page is %q", got)
					}
				}
			})
		}
	}
}

// changeLikeGit is a page changed in the app to what a git cut short could have left.
func changeLikeGit(t *testing.T, s *Space, id, what string) {
	t.Helper()
	switch what {
	case "delete":
		if err := s.Delete(Author{}, id); err != nil {
			t.Fatal(err)
		}
	case "shorten":
		setBody(t, s, id, func(b string) string { return strings.TrimSuffix(b, "eight\n") })
	case "revert":
		setBody(t, s, id, func(b string) string { return b + "more\n" })
		if err := s.Flush(); err != nil {
			t.Fatal(err)
		}
		setBody(t, s, id, func(b string) string { return strings.TrimSuffix(b, "more\n") })
	}
}

// The same for all the time that a person's merge is going, in which nothing can
// be committed.
func TestAChangeInAPersonsMergeBesideAMove(t *testing.T) {
	t.Parallel()
	for _, what := range []string{"delete", "shorten"} {
		t.Run(what, func(t *testing.T) {
			t.Parallel()
			f := newSyncFx(t)
			a := f.first()
			p := mustCreate(t, a, "", meta("title", "Page"), lines)
			q := mustCreate(t, a, "", meta("title", "Quill"), lines)
			writeRaw(t, a, "c.txt", "base\n")
			commitRaw(t, a, "c")
			mustSync(t, a)
			dev := f.clone("dev")
			for _, id := range []string{p.ID, q.ID} {
				setBody(t, a, id, func(b string) string { return strings.Replace(b, "one\n", "others\n", 1) })
			}
			mustSync(t, a)
			root := cutAtTheNote(t, f, dev, func(root string) {
				c := func(text string) {
					if err := os.WriteFile(filepath.Join(root, "c.txt"), []byte(text), 0o644); err != nil {
						t.Fatal(err)
					}
					gitO(t, root, "commit", "-qm", "c", "c.txt")
				}
				gitO(t, root, "checkout", "-q", "-b", "side")
				c("side\n")
				gitO(t, root, "checkout", "-q", "main")
				c("main\n")
				if _, err := gitTry(root, "-c", "user.name=X", "-c", "user.email=x@example.test", "merge", "side"); err == nil {
					t.Fatal("no conflict")
				}
				os.Remove(filepath.Join(root, "Quill.md"))
			})
			dev = reopenAt(f, root)
			changeLikeGit(t, dev, p.ID, what)
			expectSyncCode(t, dev, SyncBusy)
			writeRaw(t, dev, "c.txt", "both\n")
			gitO(t, root, "add", "c.txt")
			gitO(t, root, "commit", "-qm", "merged")
			inStep(t, f, dev)
			if got := bodyOf(t, dev, q.ID); !strings.Contains(got, "others\n") {
				t.Errorf("the page that was away is %q", got)
			}
			if what == "shorten" {
				if got := bodyOf(t, dev, p.ID); strings.Contains(got, "eight\n") || !strings.Contains(got, "others\n") {
					t.Errorf("the page is %q", got)
				}
			}
		})
	}
}

// The executable bit and symbolic links are git's too when a move is taken back.
func TestModesAndLinksOfAMoveTakenBack(t *testing.T) {
	t.Parallel()
	if runtime.GOOS == "windows" {
		t.Skip("has neither")
	}
	for _, what := range []string{"executable", "not executable", "link", "link, and once more", "a new link that goes again"} {
		t.Run(what, func(t *testing.T) {
			t.Parallel()
			f := newSyncFx(t)
			a := f.first()
			link := func(p, to string) {
				os.Remove(filepath.Join(a.Root(), p))
				if to != "" {
					if err := os.Symlink(to, filepath.Join(a.Root(), p)); err != nil {
						t.Fatal(err)
					}
				}
			}
			mode := func(m os.FileMode) {
				if err := os.Chmod(filepath.Join(a.Root(), "run.sh"), m); err != nil {
					t.Fatal(err)
				}
			}
			writeRaw(t, a, "run.sh", "echo\n")
			if what == "not executable" {
				mode(0o755)
			}
			link("L", "one")
			writeRaw(t, a, ".gitattributes", "z.bin filter=bad\n")
			commitRaw(t, a, "x")
			mustSync(t, a)
			dev := f.clone("dev")
			smudge(t, dev.Root(), "false")
			switch what {
			case "executable":
				mode(0o755)
			case "not executable":
				mode(0o644)
			case "a new link that goes again":
				link("N", "new")
			default:
				link("L", "two")
			}
			writeRaw(t, a, "z.bin", "big\n")
			commitRaw(t, a, "y")
			mustSync(t, a)
			head := headOf(t, dev)
			if _, err := dev.Sync(context.Background()); err == nil {
				t.Fatal("the sync did not fail")
			}
			if st := git(t, dev.Root(), "status", "--porcelain"); st != "" || headOf(t, dev) != head {
				t.Errorf("not as it was: %q\n%s", st, git(t, dev.Root(), "log", "--format=%an %s", "--name-status", head+".."))
			}
			switch what {
			case "link, and once more":
				link("L", "three")
				commitRaw(t, a, "z")
			case "a new link that goes again":
				link("N", "")
				commitRaw(t, a, "z")
			}
			mustSync(t, a)
			tip := f.tip()
			smudge(t, dev.Root(), "cat")
			inStep(t, f, dev)
			if f.tip() != tip {
				t.Errorf("sent:\n%s", git(t, f.remote, "diff", "--name-status", tip, "main"))
			}
		})
	}
}

// A person's file, or link, where a folder was is not taken away to put the
// folder there.
func TestAMoveCutShortAndAFileWhereAFolderWas(t *testing.T) {
	t.Parallel()
	for _, link := range []bool{false, true} {
		for _, changed := range []bool{false, true} {
			f := newSyncFx(t)
			a := f.first()
			writeRaw(t, a, "data/a.txt", "a\n")
			writeRaw(t, a, "z.txt", "z\n")
			commitRaw(t, a, "x")
			mustSync(t, a)
			dev := f.clone("dev")
			if changed {
				writeRaw(t, a, "data/a.txt", "a2\n")
			}
			writeRaw(t, a, "z.txt", "z2\n")
			commitRaw(t, a, "y")
			mustSync(t, a)
			data := filepath.Join(dev.Root(), "data")
			root := cutAtTheNote(t, f, dev, func(root string) {
				err := errors.Join(os.Remove(filepath.Join(root, "z.txt")), os.Rename(data, filepath.Join(root, "moved")))
				if link {
					err = errors.Join(err, os.Symlink("moved", data))
				} else {
					err = errors.Join(err, os.WriteFile(data, []byte("mine\n"), 0o644))
				}
				if err != nil {
					t.Skip(err) // no links on this system
				}
			})
			dev = reopenAt(f, root)
			dev.Sync(context.Background()) // may refuse what is in its way
			if link {
				if to, err := os.Readlink(data); err != nil || to != "moved" {
					t.Errorf("changed %v: the link is %q %v", changed, to, err)
				}
				if got := readDisk(t, dev, "moved/a.txt"); got != "a\n" {
					t.Errorf("changed %v: written through the link: %q", changed, got)
				}
			} else if b, err := os.ReadFile(data); err != nil || string(b) != "mine\n" {
				t.Errorf("changed %v: the file is %q %v", changed, b, err)
			}
			if got := readDisk(t, dev, "z.txt"); got != "z\n" && got != "z2\n" {
				t.Errorf("the other file is %q", got)
			}
			noNote(t, dev)
		}
	}
}

// The copy of a conflict that a person has edited is theirs: another merge that
// comes to the same copy puts it beside it.
func TestAnEditedConflictCopyIsKept(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	writeRaw(t, a, "c.txt", "base\n")
	commitRaw(t, a, "x")
	mustSync(t, a)
	dev := f.clone("dev")
	writeRaw(t, a, "c.txt", "theirs\n")
	commitRaw(t, a, "y")
	mustSync(t, a)
	cp := conflictFilePath("c.txt", gitstore.BlobID([]byte("theirs\n")))
	writeRaw(t, dev, "c.txt", "ours\n")
	writeRaw(t, dev, cp, "theirs\nedited\n") // as a merge that was cut short and taken back leaves it
	commitRaw(t, dev, "y")
	res := mustSync(t, dev)
	if got := readDisk(t, dev, cp); got != "theirs\nedited\n" {
		t.Errorf("the edited copy is %q", got)
	}
	if len(res.FileConflicts) != 1 || res.FileConflicts[0].CopyPath == cp {
		t.Fatalf("conflicts %+v", res.FileConflicts)
	}
	if got := readDisk(t, dev, res.FileConflicts[0].CopyPath); got != "theirs\n" {
		t.Errorf("the other copy is %q", got)
	}
	inStep(t, f, dev)
}

// slowReset gives each move of the files a short time. A git that it ends leaves
// its lock, as on Windows.
type slowReset struct {
	gitstore.Runner
	root   string
	limit  time.Duration
	resets int
}

func (r *slowReset) Run(ctx context.Context, c gitstore.Cmd) (string, string, error) {
	if sub, args := gitstore.Subcommand(c.Args); sub != "reset" || len(args) < 2 || args[1] != "--hard" {
		return r.Runner.Run(ctx, c)
	}
	r.resets++
	ctx, cancel := context.WithTimeout(ctx, r.limit)
	defer cancel()
	out, errOut, err := r.Runner.Run(ctx, c)
	if err != nil {
		os.WriteFile(filepath.Join(r.root, ".git", "index.lock"), nil, 0o644)
	}
	return out, errOut, err
}

func shortRepairs(t *testing.T, d time.Duration) {
	was := repairLimit
	repairLimit = d
	t.Cleanup(func() { repairLimit = was })
}

const hangs = "touch .git/held; sleep 1000"

// A move that takes all its time is not begun again by each change, and a lock
// that it leaves refuses none.
func TestAMoveThatTakesAllItsTime(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("what a killed git had started goes on there")
	}
	shortRepairs(t, 2*time.Second)
	f := newSyncFx(t)
	a := f.first()
	writeRaw(t, a, ".gitattributes", "Bad.md filter=bad\n")
	commitRaw(t, a, "attributes")
	bad := mustCreate(t, a, "", meta("title", "Bad"), "old\n")
	mustSync(t, a)
	dev := f.clone("dev")
	smudge(t, dev.Root(), hangs)
	setBody(t, a, bad.ID, func(string) string { return "new\n" })
	mustSync(t, a)
	r := &slowReset{Runner: f.net, root: dev.Root(), limit: 2 * time.Second}
	if err := dev.EnableSync(context.Background(), SyncOptions{URL: f.remote, Branch: "main", AllowUnsafe: true, Runner: r}); err != nil {
		t.Fatal(err)
	}
	if _, err := dev.Sync(context.Background()); err == nil {
		t.Fatal("the sync did not fail")
	}
	if r.resets != 1 {
		t.Errorf("%d resets", r.resets)
	}
	os.Remove(filepath.Join(dev.Root(), ".git", "held"))
	for _, title := range []string{"First", "Second"} {
		mustCreate(t, dev, "", meta("title", title), "typed\n")
	}
	if err := dev.Flush(); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Lstat(filepath.Join(dev.Root(), ".git", "held")); err == nil {
		t.Error("a change began to write the file again")
	}
	r.limit = time.Minute
	smudge(t, dev.Root(), "cat")
	inStep(t, f, dev)
	if got := bodyOf(t, dev, bad.ID); got != "new\n" {
		t.Errorf("the page is %q", got)
	}
}

// A filter that hangs holds up neither the open nor the close for ever.
func TestAFilterThatHangsWhenAMoveIsPutRight(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("what a killed git had started goes on there")
	}
	shortRepairs(t, 2*time.Second)
	f := newSyncFx(t)
	a := f.first()
	writeRaw(t, a, ".gitattributes", "Bad.md filter=bad\n")
	commitRaw(t, a, "attributes")
	bad := mustCreate(t, a, "", meta("title", "Bad"), "old\n")
	mustSync(t, a)
	dev := f.clone("dev")
	setBody(t, a, bad.ID, func(string) string { return "new\n" })
	mustSync(t, a)
	held := filepath.Join(dev.Root(), ".git", "held")
	edited := readDisk(t, dev, "Bad.md") + "edited\n"
	root := cutAtTheNote(t, f, dev, func(root string) {
		smudge(t, root, hangs)
		if err := os.WriteFile(filepath.Join(root, "Bad.md"), []byte(edited), 0o644); err != nil {
			t.Fatal(err)
		}
	})
	dev = reopenAt(f, root)
	if _, err := os.Lstat(held); err != nil {
		t.Fatal("the filter was not run")
	}
	mustCreate(t, dev, "", meta("title", "First"), "typed\n")
	var ue *UnavailableError
	if err := dev.Delete(Author{}, bad.ID); !errors.As(err, &ue) {
		t.Errorf("the page that is not right: %v", err)
	}
	os.Remove(held)
	ended := make(chan error, 1)
	go func() { _, err := dev.Sync(context.Background()); ended <- err }()
	waitHeld(t, root)
	if err := dev.Close(); err != nil {
		t.Error(err)
	}
	if err := <-ended; !errors.Is(err, ErrClosed) {
		t.Errorf("the sync: %v", err)
	}
	if b, err := os.ReadFile(filepath.Join(root, "Bad.md")); err != nil || string(b) != edited {
		t.Errorf("the page is %q %v", b, err)
	}
}

// A person's git may hold the lock of the index for as long as they write a
// message. A sync leaves it, however old, and nothing waits for it.
func TestASyncLeavesTheLockOfAPersonsGit(t *testing.T) {
	t.Parallel()
	if runtime.GOOS == "windows" {
		t.Skip("the editor is a shell script")
	}
	for _, half := range []bool{false, true} {
		f := newSyncFx(t)
		a := f.first()
		p := mustCreate(t, a, "", meta("title", "Page"), lines)
		mustSync(t, a)
		dev := f.clone("dev")
		setBody(t, a, p.ID, func(b string) string { return strings.Replace(b, "one\n", "others\n", 1) })
		mustSync(t, a)
		root := dev.Root()
		if half {
			cutAtTheNote(t, f, dev, func(root string) { os.Remove(filepath.Join(root, "Page.md")) })
		}
		editor := filepath.Join(t.TempDir(), "editor")
		script := "#!/bin/sh\ntouch '" + root + "/.git/held'\nwhile [ ! -e '" + root + "/.git/go-on' ]; do sleep 0.05; done\necho mine > \"$1\"\n"
		if err := os.WriteFile(editor, []byte(script), 0o755); err != nil {
			t.Fatal(err)
		}
		goOn := func() { os.WriteFile(filepath.Join(root, ".git", "go-on"), nil, 0o644) }
		t.Cleanup(goOn)
		ended := make(chan error, 1)
		args := []string{"-C", root, "-c", "user.name=X", "-c", "user.email=x@example.test", "commit", "-q", "--allow-empty"}
		if !half {
			args = append(args, "-a")
		} else {
			writeRaw(t, dev, "mine.txt", "mine\n")
			git(t, root, "add", "mine.txt")
			args = append(args, "--include", "mine.txt")
		}
		cmd := exec.Command("git", args...)
		cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull, "GIT_EDITOR="+editor)
		go func() { ended <- cmd.Run() }()
		waitHeld(t, root)
		lock := filepath.Join(root, ".git", "index.lock")
		old := time.Now().Add(-2 * gitstore.StaleLockAge)
		if err := os.Chtimes(lock, old, old); err != nil {
			t.Fatal(err)
		}
		if half {
			dev = openAt(t, root, func(o *Options) { o.Committer = "Service <svc@example.test>"; o.ClearStaleGitLocksIfNoGit = true })
			f.enable(dev)
		}
		if _, err := dev.Sync(context.Background()); err == nil {
			t.Error("the sync did not fail")
		}
		if _, err := os.Lstat(lock); err != nil {
			t.Errorf("half %v: the lock: %v", half, err)
		}
		mustCreate(t, dev, "", meta("title", "First"), "typed\n")
		goOn()
		if err := <-ended; err != nil {
			t.Errorf("half %v: the person's commit: %v", half, err)
		}
		inStep(t, f, dev)
		if got := bodyOf(t, dev, p.ID); !strings.Contains(got, "others\n") {
			t.Errorf("half %v: the page is %q", half, got)
		}
	}
}
