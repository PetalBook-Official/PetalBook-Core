package space

import (
	"bytes"
	"errors"
	"log/slog"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// afterTheMove is a space whose sync git had ended when the power went: the
// branch is at the target, and the note is still there.
type afterTheMove struct {
	f     *syncFx
	root  string
	moved map[string][2]string // what the move changed, before and after ("" for no file)
	index []byte               // the index before the move
}

// moveThenCut has a device take in a change of every kind. With both it had one
// of its own, and what it moves to is a merge.
func moveThenCut(t *testing.T, both bool) *afterTheMove {
	t.Helper()
	f := newSyncFx(t)
	a := f.first()
	page := mustCreate(t, a, "", meta("title", "Page"), lines)
	gone := mustCreate(t, a, "", meta("title", "Gone"), "a page that goes\n")
	mustCreate(t, a, "", meta("title", "Other"), "o\n")
	mustCreate(t, a, "", meta("title", "Extra"), "e\n")
	mustSync(t, a)
	writeRaw(t, a, "assets/pic.bin", strings.Repeat("old picture ", 40))
	commitRaw(t, a, "picture")
	mustSync(t, a)
	dev := f.clone("dev")
	if both {
		mustCreate(t, dev, "", meta("title", "Device"), "made here\n")
		if err := dev.Flush(); err != nil {
			t.Fatal(err)
		}
	}
	setBody(t, a, page.ID, func(b string) string { return strings.Replace(b, "one\n", "others\n", 1) })
	if err := a.Delete(Author{}, gone.ID); err != nil {
		t.Fatal(err)
	}
	mustCreate(t, a, "Folder", meta("title", "New"), "a new page\n")
	if err := a.SetName(Author{}, newName); err != nil {
		t.Fatal(err)
	}
	if err := a.Flush(); err != nil {
		t.Fatal(err)
	}
	writeRaw(t, a, "assets/pic.bin", strings.Repeat("new picture ", 40))
	commitRaw(t, a, "picture")
	mustSync(t, a)

	h := &afterTheMove{f: f, root: dev.Root(), moved: map[string][2]string{}}
	from, before := headOf(t, dev), files(t, dev)
	var err error
	if h.index, err = os.ReadFile(filepath.Join(h.root, ".git", "index")); err != nil {
		t.Fatal(err)
	}
	if err := dev.syncFetch(t.Context(), dev.syn.Load()); err != nil {
		t.Fatal(err)
	}
	if _, err := dev.Join(t.Context(), JoinOptions{}); err != nil {
		t.Fatal(err)
	}
	to := headOf(t, dev)
	after := files(t, dev)
	if err := dev.Close(); err != nil {
		t.Fatal(err)
	}
	for p := range before {
		if before[p] != after[p] {
			h.moved[p] = [2]string{before[p], after[p]}
		}
	}
	for p := range after {
		if before[p] != after[p] {
			h.moved[p] = [2]string{before[p], after[p]}
		}
	}
	if len(h.moved) != 5 {
		t.Fatalf("moved: %v", slices.Collect(maps.Keys(h.moved)))
	}
	if err := writeNotedMove(filepath.Join(h.root, ".git"), notedMove{From: from, To: to}); err != nil {
		t.Fatal(err)
	}
	return h
}

// fileStates are what a power cut leaves of a file that was moved and not
// flushed. One that the move took away can only be there again.
var fileStates = map[string]func(before, after string) string{
	"missing": func(string, string) string { return "" },
	"empty":   func(string, string) string { return "\x00empty" },
	"zeros":   func(_, after string) string { return strings.Repeat("\x00", len(after)) },
	"partial": func(_, after string) string { return after[:len(after)/2] },
	"torn": func(_, after string) string {
		return after[:len(after)/2] + strings.Repeat("\x00", len(after)-len(after)/2)
	},
	"old": func(before, _ string) string { return before },
}

// damage puts the moved files, but for those named, in a state of fileStates.
func (h *afterTheMove) damage(t *testing.T, state string, but ...string) {
	t.Helper()
	for p, c := range h.moved {
		if slices.Contains(but, p) {
			continue
		}
		s := c[0]
		if c[1] != "" {
			s = fileStates[state](c[0], c[1])
		}
		file := filepath.Join(h.root, filepath.FromSlash(p))
		if s == "" {
			if err := os.Remove(file); err != nil {
				t.Fatal(err)
			}
			continue
		}
		if s == "\x00empty" {
			s = ""
		}
		put(t, h.root, p, s)
	}
}

// indexStates are what a power cut leaves of the index.
var indexStates = map[string]func(before, after []byte) []byte{
	"new":       func(_, after []byte) []byte { return after },
	"old":       func(before, _ []byte) []byte { return before },
	"empty":     func(_, _ []byte) []byte { return []byte{} },
	"zeros":     func(_, after []byte) []byte { return make([]byte, len(after)) },
	"no end":    func(_, after []byte) []byte { return append(bytes.Clone(after[:len(after)-40]), make([]byte, 40)...) },
	"cut short": func(_, after []byte) []byte { return after[:len(after)*2/3] },
	"gone":      func(_, _ []byte) []byte { return nil },
}

func (h *afterTheMove) damageIndex(t *testing.T, state string) {
	t.Helper()
	file := filepath.Join(h.root, ".git", "index")
	after, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if b := indexStates[state](h.index, after); b == nil {
		err = os.Remove(file)
	} else {
		err = os.WriteFile(file, b, 0o644)
	}
	if err != nil {
		t.Fatal(err)
	}
}

// A power cut after git had ended, with the note still there: the branch is at
// the target, and nothing says that the files are. What is not as it was
// written is put right, and nothing of it is taken for anybody's change.
func TestAPowerCutAfterTheMove(t *testing.T) {
	t.Parallel()
	run := func(state, index string, both bool) {
		name := state + ", index " + index
		if both {
			name += ", both changed"
		}
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			h := moveThenCut(t, both)
			h.damage(t, state)
			h.damageIndex(t, index)
			head := git(t, h.root, "rev-parse", "HEAD")
			s := reopenAt(h.f, h.root)
			noNote(t, s)
			if got := git(t, h.root, "rev-parse", "HEAD"); got != head {
				t.Errorf("committed:\n%s", git(t, h.root, "log", "--stat", head+"..HEAD"))
			}
			if s.Name() != newName {
				t.Errorf("the space is called %q", s.Name())
			}
			got := files(t, s)
			for p, c := range h.moved {
				if got[p] != c[1] {
					t.Errorf("%s is %q", p, got[p])
				}
			}
			inStep(t, h.f, s)
		})
	}
	for state := range fileStates {
		for _, both := range []bool{false, true} {
			run(state, "new", both)
			run(state, "old", both)
			run(state, "zeros", both)
		}
	}
	for index := range indexStates {
		if index != "new" && index != "old" && index != "zeros" {
			run("empty", index, false)
		}
	}
}

// What a person did in the folder before the space was opened again is theirs.
func TestAPersonsChangesBesideAPowerCut(t *testing.T) {
	t.Parallel()
	for state := range fileStates {
		for _, index := range []string{"new", "old", "zeros"} {
			t.Run(state+", index "+index, func(t *testing.T) {
				t.Parallel()
				h := moveThenCut(t, false)
				h.damage(t, state, "Page.md")
				h.damageIndex(t, index)
				tip := h.f.tip()
				put(t, h.root, "Page.md", h.moved["Page.md"][1]+"mine\n")
				put(t, h.root, "Other.md", git(t, h.root, "show", "HEAD:Other.md")+"\nmine too\n")
				put(t, h.root, "loose.txt", "loose\n")
				put(t, h.root, "staged.txt", "staged\n")
				want := "M\tOther.md\nM\tPage.md"
				if err := os.Remove(filepath.Join(h.root, "Extra.md")); err != nil {
					t.Fatal(err)
				}
				want = "D\tExtra.md\n" + want
				if index != "zeros" { // nothing can be staged there
					git(t, h.root, "add", "staged.txt")
					want += "\nA\tstaged.txt"
				}
				s := reopenAt(h.f, h.root)
				noNote(t, s)
				mustSync(t, s)
				if got := git(t, h.f.remote, "diff", "--name-status", tip, "main"); got != want {
					t.Errorf("sent:\n%s", got)
				}
				got := files(t, s)
				if got["loose.txt"] != "loose\n" || got["staged.txt"] != "staged\n" {
					t.Errorf("the person's files: %q %q", got["loose.txt"], got["staged.txt"])
				}
				if !strings.HasSuffix(got["Page.md"], "mine\n") || !strings.Contains(got["Page.md"], "others\n") {
					t.Errorf("the page is %q", got["Page.md"])
				}
				for _, p := range []string{"loose.txt", "staged.txt"} {
					os.Remove(filepath.Join(h.root, p))
				}
				git(t, h.root, "checkout", "-q", "--", ".")
				consistent(t, s)
			})
		}
	}
}

// What only the index has is not taken out of it when files are put right.
func TestAStagedContentBesideAPowerCut(t *testing.T) {
	t.Parallel()
	for _, index := range []string{"new", "old"} {
		t.Run(index, func(t *testing.T) {
			t.Parallel()
			h := moveThenCut(t, false)
			h.damageIndex(t, index)
			put(t, h.root, "staged.txt", "staged\n")
			git(t, h.root, "add", "staged.txt")
			if err := os.Remove(filepath.Join(h.root, "staged.txt")); err != nil {
				t.Fatal(err)
			}
			h.damage(t, "empty")
			s := reopenAt(h.f, h.root)
			noNote(t, s)
			if got := git(t, h.root, "status", "--porcelain"); got != "AD staged.txt" {
				t.Errorf("status:\n%s", got)
			}
			if got := git(t, h.root, "show", ":staged.txt"); got != "staged" {
				t.Errorf("staged is %q", got)
			}
			s.Close()
		})
	}
}

// Some file systems bring a file back at its full size and with its times, and
// zeros in it. For git it is as the index has it.
func TestAZeroedFileThatGitTakesForUnchanged(t *testing.T) {
	t.Parallel()
	h := moveThenCut(t, false)
	git(t, h.root, "config", "core.trustctime", "false")
	file := filepath.Join(h.root, "Page.md")
	hour := time.Now().Add(-time.Hour)
	if err := os.Chtimes(file, hour, hour); err != nil {
		t.Fatal(err)
	}
	git(t, h.root, "status")
	h.damage(t, "zeros", "Gone.md", "Folder/New.md", ".petalbook/space.yml", "assets/pic.bin")
	if err := os.Chtimes(file, hour, hour); err != nil {
		t.Fatal(err)
	}
	if got := git(t, h.root, "status", "--porcelain"); got != "" {
		t.Fatalf("git sees it: %s", got)
	}
	s := reopenAt(h.f, h.root)
	if got := files(t, s)["Page.md"]; got != h.moved["Page.md"][1] {
		t.Errorf("the page is %q", got)
	}
	inStep(t, h.f, s)
}

// With no note, what is not there was taken away by somebody.
func TestADeletionAfterASyncIsKept(t *testing.T) {
	t.Parallel()
	for _, app := range []bool{false, true} {
		name := "in the folder"
		if app {
			name = "in the app"
		}
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			f := newSyncFx(t)
			a := f.first()
			p := mustCreate(t, a, "", meta("title", "Page"), lines)
			mustSync(t, a)
			dev := f.clone("dev")
			setBody(t, a, p.ID, func(b string) string { return b + "more\n" })
			mustSync(t, a)
			mustSync(t, dev)
			noNote(t, dev)
			root := dev.Root()
			if app {
				if err := dev.Delete(Author{}, p.ID); err != nil {
					t.Fatal(err)
				}
			} else if err := os.Remove(filepath.Join(root, "Page.md")); err != nil {
				t.Fatal(err)
			}
			if err := dev.Close(); err != nil {
				t.Fatal(err)
			}
			dev = reopenAt(f, root)
			if !app {
				if err := dev.CommitOutside(t.Context(), []string{"Page.md"}); err != nil {
					t.Fatal(err)
				}
			}
			inStep(t, f, dev)
			if got := git(t, f.remote, "ls-tree", "--name-only", "main"); strings.Contains(got, "Page.md") {
				t.Errorf("the page is back:\n%s", got)
			}
		})
	}
}

// flushes watches what a space flushes, and what git was told to flush.
type flushes struct {
	mu   sync.Mutex
	done map[string]bool // relative to the space's folder
	fail string          // a file whose flush fails
	look func(name string)
}

func watchFlushes(t *testing.T, root string) *flushes {
	t.Helper()
	w := &flushes{done: map[string]bool{}}
	t.Cleanup(gitstore.WatchFlush(root, func(name string) error {
		rel, err := filepath.Rel(root, name)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		w.mu.Lock()
		defer w.mu.Unlock()
		if w.look != nil {
			w.look(rel)
		}
		if w.fail == rel {
			return errors.New("the disk is broken")
		}
		w.done[rel] = true
		return nil
	}))
	return w
}

func (w *flushes) set(fail string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.fail, w.done = fail, map[string]bool{}
}

func (w *flushes) missing(want ...string) (left []string) {
	w.mu.Lock()
	defer w.mu.Unlock()
	for _, p := range want {
		if !w.done[p] {
			left = append(left, p)
		}
	}
	return left
}

// everyMoved are the files that moveThenCut moves, and what else has to be on
// the disk with them.
var everyMoved = []string{"Page.md", "Gone.md", "Folder/New.md", ".petalbook/space.yml", "assets/pic.bin", ".", "Folder", ".petalbook", "assets", ".git/refs/heads", ".git"}

// The note is there until each file that was moved, each folder of one, and the
// branch have been flushed, when a sync ends and when a move is put right.
func TestTheNoteGoesAfterTheFlush(t *testing.T) {
	t.Parallel()
	for _, both := range []bool{false, true} {
		name := "a sync"
		if both {
			name = "a merge"
		}
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			f := newSyncFx(t)
			a := f.first()
			p := mustCreate(t, a, "", meta("title", "Page"), lines)
			gone := mustCreate(t, a, "", meta("title", "Gone"), "g\n")
			mustSync(t, a)
			dev := f.clone("dev")
			if both {
				mustCreate(t, dev, "", meta("title", "Device"), "d\n")
			}
			setBody(t, a, p.ID, func(b string) string { return b + "more\n" })
			mustCreate(t, a, "Folder", meta("title", "New"), "n\n")
			if err := a.Delete(Author{}, gone.ID); err != nil {
				t.Fatal(err)
			}
			mustSync(t, a)
			w := watchFlushes(t, dev.Root())
			w.look = func(name string) {
				if _, err := os.Lstat(filepath.Join(dev.Root(), ".git", moveNoteFile)); err != nil {
					t.Errorf("the note is gone before %s is flushed", name)
				}
			}
			f.net.mu.Lock()
			f.net.all = nil
			f.net.mu.Unlock()
			mustSync(t, dev)
			// What git wrote for the move was flushed by git, and so was on the disk
			// before the note of it.
			f.net.mu.Lock()
			for _, args := range f.net.all {
				if sub, _ := gitstore.Subcommand(args); slices.Contains([]string{"fetch", "reset", "commit-tree", "mktree", "hash-object"}, sub) && args[1] != "core.fsync=all" {
					t.Errorf("not flushed: git %s", strings.Join(args, " "))
				}
			}
			f.net.mu.Unlock()
			if left := w.missing("Page.md", "Gone.md", "Folder/New.md", ".", "Folder", ".git/refs/heads", ".git"); len(left) > 0 {
				t.Errorf("not flushed: %q", left)
			}
			noNote(t, dev)
		})
	}
	for _, state := range []string{"empty", "nothing wrong", "taken back"} {
		t.Run("put right, "+state, func(t *testing.T) {
			t.Parallel()
			h := moveThenCut(t, false)
			switch state {
			case "empty":
				h.damage(t, state)
			case "taken back":
				note := readNotedMove(filepath.Join(h.root, ".git"), slog.New(slog.DiscardHandler))
				h.damage(t, "empty")
				git(t, h.root, "update-ref", "HEAD", note.From)
				put(t, h.root, "Page.md", "mine\n") // so that it does not go on
			}
			w := watchFlushes(t, h.root)
			w.look = func(name string) {
				if _, err := os.Lstat(filepath.Join(h.root, ".git", moveNoteFile)); err != nil {
					t.Errorf("the note is gone before %s is flushed", name)
				}
			}
			s := reopenAt(h.f, h.root)
			if left := w.missing(everyMoved...); len(left) > 0 {
				t.Errorf("not flushed: %q", left)
			}
			noNote(t, s)
		})
	}
}

// A file that cannot be flushed: the sync fails and the note stays, for as long
// as it is so. What is in the space can be read and changed meanwhile. The file
// is written once more then, as a second flush of what failed once does nothing.
func TestAFlushThatFails(t *testing.T) {
	t.Parallel()
	for _, both := range []bool{false, true} {
		name := "a sync"
		if both {
			name = "a merge"
		}
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			f := newSyncFx(t)
			a := f.first()
			p := mustCreate(t, a, "", meta("title", "Page"), lines)
			mustSync(t, a)
			dev := f.clone("dev")
			if both {
				mustCreate(t, dev, "", meta("title", "Device"), "d\n")
			}
			setBody(t, a, p.ID, func(b string) string { return b + "more\n" })
			mustSync(t, a)
			w := watchFlushes(t, dev.Root())
			w.set("Page.md")
			for range 2 {
				expectSyncCode(t, dev, SyncOther)
				if _, err := os.Lstat(filepath.Join(dev.Root(), ".git", moveNoteFile)); err != nil {
					t.Fatalf("the note: %v", err)
				}
			}
			if !strings.Contains(bodyOf(t, dev, p.ID), "more\n") {
				t.Error("the page is not read as it is")
			}
			setBody(t, dev, p.ID, func(b string) string { return b + "typed\n" })
			mine := mustCreate(t, dev, "", meta("title", "Mine"), "mine\n")
			if err := dev.Flush(); err != nil {
				t.Fatal(err)
			}
			at := filepath.Join(dev.Root(), "Page.md")
			hour := time.Now().Add(-time.Hour)
			if err := os.Chtimes(at, hour, hour); err != nil {
				t.Fatal(err)
			}
			w.set("")
			inStep(t, f, dev)
			if now, err := os.Stat(at); err != nil || time.Since(now.ModTime()) > time.Minute {
				t.Errorf("not written again: %v", err)
			}
			if b := bodyOf(t, dev, p.ID); !strings.Contains(b, "more\ntyped\n") {
				t.Errorf("the page is %q", b)
			}
			if bodyOf(t, dev, mine.ID) != "mine\n" {
				t.Error("the new page")
			}
		})
	}
}

// The commit of a save is on the disk before the journal lets go of it. (Not
// parallel: the observer sees every space.)
func TestTheCommitOfASaveIsFlushed(t *testing.T) {
	needGit(t)
	s := openAt(t, realTempDir(t))
	journal := filepath.Join(s.StateDir(), "pending.journal")
	mustCreate(t, s, "", meta("title", "Page"), "p\n")
	full, err := os.Stat(journal)
	if err != nil {
		t.Fatal(err)
	}
	var mu sync.Mutex
	seen := map[string]bool{}
	see := func(dir string, args []string) {
		sub, _ := gitstore.Subcommand(args)
		if dir != s.Root() || !slices.Contains([]string{"hash-object", "mktree", "commit-tree", "update-ref", "update-index"}, sub) {
			return
		}
		mu.Lock()
		defer mu.Unlock()
		seen[sub] = true
		if args[1] != "core.fsync=all" {
			t.Errorf("git %s", strings.Join(args, " "))
		}
		if fi, err := os.Stat(journal); err != nil || fi.Size() < full.Size() {
			t.Errorf("the journal is cut before git %s: %v", sub, err)
		}
	}
	gitObserver.Store(&see)
	err = s.Flush()
	gitObserver.Store(nil)
	if err != nil {
		t.Fatal(err)
	}
	for _, sub := range []string{"hash-object", "mktree", "commit-tree", "update-ref"} {
		if !seen[sub] {
			t.Errorf("no git %s was seen", sub)
		}
	}
}

// A space that had no commit takes the repository's files: that is a move too.
func TestAPowerCutAfterTheFirstJoin(t *testing.T) {
	t.Parallel()
	for state := range fileStates {
		t.Run(state, func(t *testing.T) {
			t.Parallel()
			f := newSyncFx(t)
			a := f.first()
			p := mustCreate(t, a, "", meta("title", "Page"), lines)
			mustSync(t, a)
			root := filepath.Join(realTempDir(t), "dev")
			if err := os.Mkdir(root, 0o755); err != nil {
				t.Fatal(err)
			}
			dev := openAt(t, root, func(o *Options) { o.NoServiceWrites = true })
			f.enable(dev)
			w := watchFlushes(t, root)
			w.set("Page.md")
			expectSyncCode(t, dev, SyncOther) // the note is there, and git had ended
			root = dev.Root()
			note, err := os.ReadFile(filepath.Join(root, ".git", moveNoteFile))
			if err != nil {
				t.Fatal(err)
			}
			w.set("")
			dev.Close()
			if err := os.WriteFile(filepath.Join(root, ".git", moveNoteFile), note, 0o644); err != nil {
				t.Fatal(err)
			}
			h := &afterTheMove{f: f, root: root, moved: map[string][2]string{}}
			for p, text := range files(t, a) {
				h.moved[p] = [2]string{"", text}
			}
			h.damage(t, state)
			dev = reopenAt(f, root)
			noNote(t, dev)
			inStep(t, f, dev)
			sameFiles(t, a, dev)
			if bodyOf(t, dev, p.ID) != lines {
				t.Error("the page")
			}
		})
	}
}

// Whether a flush failed before the space was opened nobody knows, and a system
// may tell of it once only: what a note that is found is of is written again,
// and also after a flush at the open that failed.
func TestTheFlushOfANoteThatIsFoundWritesAgain(t *testing.T) {
	t.Parallel()
	for _, state := range []string{"nothing wrong", "empty"} {
		for _, how := range []string{"the open", "a flush that fails at the open", "a copy"} {
			t.Run(state+", "+how, func(t *testing.T) {
				t.Parallel()
				h := moveThenCut(t, false)
				note := readNotedMove(filepath.Join(h.root, ".git"), slog.New(slog.DiscardHandler))
				if how == "a copy" { // its note is not in the folder
					if err := os.Remove(filepath.Join(h.root, ".git", moveNoteFile)); err != nil {
						t.Fatal(err)
					}
				}
				// The files are made old when they are about to be flushed: only
				// one that is written after that is new.
				at := filepath.Join(h.root, "Page.md")
				hour := time.Now().Add(-time.Hour)
				age := func() {
					if err := os.Chtimes(at, hour, hour); err != nil {
						t.Error(err)
					}
				}
				isNew := func(when string) {
					t.Helper()
					if fi, err := os.Stat(at); err != nil || time.Since(fi.ModTime()) > time.Minute {
						t.Errorf("%s: not written again (%v)", when, err)
					}
				}
				w := watchFlushes(t, h.root)
				w.look = func(name string) {
					if name == "Page.md" {
						age()
					}
				}
				var s *Space
				if how == "a copy" {
					s = openAt(t, h.root)
					h.f.enable(s)
					if state != "nothing wrong" {
						h.damage(t, state)
					}
					if done, err := s.FinishMove(t.Context(), note.From, note.To); err != nil || !done {
						t.Fatal(done, err)
					}
					isNew("the first FinishMove")
					return
				}
				if state != "nothing wrong" {
					h.damage(t, state)
				}
				if how != "the open" {
					w.set("Page.md")
				}
				s = reopenAt(h.f, h.root)
				if how != "the open" {
					if _, err := os.Lstat(filepath.Join(h.root, ".git", moveNoteFile)); err != nil {
						t.Fatalf("the note: %v", err)
					}
					w.set("")
					mustSync(t, s)
				}
				isNew(how)
				inStep(t, h.f, s)
			})
		}
	}
}
