package space

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// Everything that moves the files of a space that follows a repository, cut
// short: git is killed in it, or the power goes before what it wrote is on the
// disk.

// followed is one of these moves.
type followed struct {
	f *rfx
	// do makes the move, and git the command that is cut.
	do  func()
	git func(sub string, args []string) bool
	// open is what the server does with the space after its start; nil is an open
	// and a pull.
	open func(f *rfx)
	// made are the messages of the commits that may be new in the repository.
	made []string
}

// treeImage is a folder as it was at a moment, kept in memory.
type treeImage struct {
	dirs  []string
	files map[string]string
	git   map[string]string // the files in .git
}

func takeImage(t *testing.T, root string) *treeImage {
	t.Helper()
	im := &treeImage{files: map[string]string{}, git: map[string]string{}}
	err := filepath.WalkDir(root, func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, err := filepath.Rel(root, p)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		if d.IsDir() {
			im.dirs = append(im.dirs, rel)
			return nil
		}
		// index.db is made anew, and is open; the samples are never run.
		if strings.HasPrefix(d.Name(), "index.db") || strings.HasSuffix(d.Name(), ".sample") {
			return nil
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		if strings.HasPrefix(rel, ".git/") {
			im.git[rel] = string(b)
		} else {
			im.files[rel] = string(b)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	return im
}

// writeTo makes root what the image is.
func (im *treeImage) writeTo(t *testing.T, root string) {
	t.Helper()
	if err := os.RemoveAll(root); err != nil {
		t.Fatal(err)
	}
	for _, d := range im.dirs {
		if err := os.MkdirAll(filepath.Join(root, filepath.FromSlash(d)), 0o755); err != nil {
			t.Fatal(err)
		}
	}
	for _, m := range []map[string]string{im.files, im.git} {
		for p, text := range m {
			if err := os.WriteFile(filepath.Join(root, filepath.FromSlash(p)), []byte(text), 0o644); err != nil {
				t.Fatal(err)
			}
		}
	}
}

// storedSpace is a closed space and the repository it follows. It is made once,
// and every test that begins there has a copy, for which git is not run.
type storedSpace struct {
	url          string
	root, remote *treeImage
}

// store closes the space.
func (f *rfx) store() *storedSpace {
	f.t.Helper()
	f.s.Close()
	return &storedSpace{url: f.remote, root: takeImage(f.t, f.root), remote: takeImage(f.t, f.remote)}
}

// copy is a copy of the two in folders of the test's own. The space is not open.
func (st *storedSpace) copy(t *testing.T) *rfx {
	t.Helper()
	f := st.follow(t)
	f.put(st.at(st.root, f))
	return f
}

// follow is copy without the space: the test puts its folder there.
func (st *storedSpace) follow(t *testing.T) *rfx {
	t.Helper()
	f := &rfx{t: t, remote: filepath.Join(t.TempDir(), "remote.git"), root: filepath.Join(realTempDir(t), "space"), net: &netRunner{}}
	t.Cleanup(f.checkPushes)
	st.remote.writeTo(t, f.remote)
	return f
}

// at is an image of the space with the repository of f in the place of the
// stored one. In git's settings a backslash is doubled.
func (st *storedSpace) at(im *treeImage, f *rfx) *treeImage {
	twice := func(p string) string { return strings.ReplaceAll(p, `\`, `\\`) }
	moved := *im
	moved.git = maps.Clone(im.git)
	moved.git[".git/config"] = strings.ReplaceAll(im.git[".git/config"], twice(st.url), twice(f.remote))
	return &moved
}

func (f *rfx) put(im *treeImage) {
	f.t.Helper()
	im.writeTo(f.t, f.root)
}

// cutShort is a move with the folder as it was before the command that is cut and
// after it, and the repository as it was then.
type cutShort struct {
	followed
	storedSpace
	before, after *treeImage
	tip           string
}

// cut makes the move. The space is closed.
func (m *followed) cut(t *testing.T) *cutShort {
	t.Helper()
	c := &cutShort{followed: *m}
	m.f.around(func(cmd gitstore.Cmd, run func() error) error {
		sub, args := gitstore.Subcommand(cmd.Args)
		if c.before != nil || cmd.Dir != m.f.root || !m.git(sub, args) {
			return run()
		}
		c.before = takeImage(t, m.f.root)
		err := run()
		c.after = takeImage(t, m.f.root)
		return err
	})
	m.do()
	m.f.around(nil)
	m.f.net.setDown(false)
	m.f.net.beforePush = nil
	if c.before == nil {
		t.Fatal("git did not come to the command")
	}
	if len(movedFiles(c.before, c.after)) == 0 {
		t.Fatal("no file was moved")
	}
	c.tip = m.f.tip()
	c.storedSpace = *m.f.store()
	return c
}

// once is what make returns the first time, for every test that asks for it: it
// must not be of the test that came first (its folders go with it).
func once[T any](make func(t *testing.T) *T) func(t *testing.T) *T {
	var o sync.Once
	var v *T
	return func(t *testing.T) *T {
		t.Helper()
		needGit(t)
		o.Do(func() { v = make(t) })
		if v == nil {
			t.Fatal("what this test begins with could not be made: see the test that failed first")
		}
		return v
	}
}

// cutShorts are followedMoves, each made once and cut.
var cutShorts = map[string]func(t *testing.T) *cutShort{}

func init() {
	for name, make := range followedMoves {
		cutShorts[name] = once(func(t *testing.T) *cutShort { return make(t).cut(t) })
	}
}

// leave is the space as the cut leaves it, closed, for one test.
func (c *cutShort) leave(t *testing.T, cut string) *followed {
	t.Helper()
	m := c.followed
	m.f = c.follow(t)
	followedCuts[cut](t, &m, c.at(c.before, m.f), c.at(c.after, m.f))
	return &m
}

// movedFiles are the files that differ, sorted.
func movedFiles(before, after *treeImage) (out []string) {
	for p := range before.files {
		if before.files[p] != after.files[p] || !has(after.files, p) {
			out = append(out, p)
		}
	}
	for p := range after.files {
		if !has(before.files, p) {
			out = append(out, p)
		}
	}
	slices.Sort(out)
	return out
}

func has(m map[string]string, p string) bool { _, ok := m[p]; return ok }

func setFile(t *testing.T, root, p string, text *string) {
	t.Helper()
	file := filepath.Join(root, filepath.FromSlash(p))
	if text == nil {
		if err := os.Remove(file); err != nil && !errors.Is(err, fs.ErrNotExist) {
			t.Fatal(err)
		}
		return
	}
	os.MkdirAll(filepath.Dir(file), 0o755)
	if err := os.WriteFile(file, []byte(*text), 0o644); err != nil {
		t.Fatal(err)
	}
}

func fileIn(m map[string]string, p string) *string {
	if s, ok := m[p]; ok {
		return &s
	}
	return nil
}

// followedCuts are what a cut leaves, made of the two images.
var followedCuts = map[string]func(t *testing.T, m *followed, before, after *treeImage){}

func init() {
	half := func(part string, lock time.Duration) func(*testing.T, *followed, *treeImage, *treeImage) {
		return func(t *testing.T, m *followed, before, after *treeImage) {
			m.f.put(before)
			l := movedFiles(before, after)
			for i, p := range l {
				if i <= len(l)/2 && has(after.files, p) { // git makes the folder first
					if err := os.MkdirAll(filepath.Dir(filepath.Join(m.f.root, filepath.FromSlash(p))), 0o755); err != nil {
						t.Fatal(err)
					}
				}
				switch s := fileIn(after.files, p); {
				case i < len(l)/2:
					setFile(t, m.f.root, p, s)
				case i == len(l)/2 && part == "missing":
					setFile(t, m.f.root, p, nil)
				case i == len(l)/2 && s != nil:
					b := (*s)[:len(*s)/2]
					setFile(t, m.f.root, p, &b)
				}
			}
			file := filepath.Join(m.f.root, ".git", "index.lock")
			if err := os.WriteFile(file, nil, 0o644); err != nil {
				t.Fatal(err)
			}
			at := time.Now().Add(-lock)
			if err := os.Chtimes(file, at, at); err != nil {
				t.Fatal(err)
			}
		}
	}
	followedCuts["killed, a file missing"] = half("missing", 2*gitstore.StaleLockAge)
	followedCuts["killed, a file in part"] = half("part", 2*gitstore.StaleLockAge)
	followedCuts["killed, the lock young"] = half("missing", 0)
	followedCuts["killed before the branch moved"] = func(t *testing.T, m *followed, before, after *treeImage) {
		m.f.put(before)
		for _, p := range movedFiles(before, after) {
			setFile(t, m.f.root, p, fileIn(after.files, p))
		}
		put(t, m.f.root, ".git/index", after.git[".git/index"])
	}
	for state, of := range fileStates {
		for _, index := range []string{"new", "old", "zeros"} {
			followedCuts["power, "+state+", index "+index] = func(t *testing.T, m *followed, before, after *treeImage) {
				m.f.put(after)
				for _, p := range movedFiles(before, after) {
					if !has(after.files, p) { // it came back
						setFile(t, m.f.root, p, fileIn(before.files, p))
						continue
					}
					s := of(before.files[p], after.files[p])
					if s == "" {
						setFile(t, m.f.root, p, nil)
						continue
					}
					if s == "\x00empty" {
						s = ""
					}
					setFile(t, m.f.root, p, &s)
				}
				ix := indexStates[index]([]byte(before.git[".git/index"]), []byte(after.git[".git/index"]))
				put(t, m.f.root, ".git/index", string(ix))
			}
		}
	}
}

func (f *rfx) openAlone() {
	f.t.Helper()
	o := f.options()
	f.s = openAt(f.t, f.root, func(opt *Options) {
		opt.Committer = "Service <svc@example.test>"
		opt.Author = "Ann <ann@example.test>"
		opt.Remote = &o
		opt.ClearStaleGitLocks = true
	})
}

// openLocal opens the space as one that was not connected yet.
func (f *rfx) openLocal() {
	f.t.Helper()
	f.s = openAt(f.t, f.root, func(opt *Options) {
		opt.Committer = "Service <svc@example.test>"
		opt.ClearStaleGitLocks = true
	})
}

// ageLock makes the lock one that is known for a dead git's.
func ageLock(root string) bool {
	at := time.Now().Add(-2 * gitstore.StaleLockAge)
	return os.Chtimes(filepath.Join(root, ".git", "index.lock"), at, at) == nil
}

// everyKind has somebody else change a file in every way.
func (f *rfx) everyKind(o *theirs) {
	f.t.Helper()
	b, err := os.ReadFile(filepath.Join(o.dir, "Page.md"))
	if err != nil {
		f.t.Fatal(err)
	}
	o.write("Page.md", strings.Replace(string(b), "one\n", "others\n", 1))
	os.Remove(filepath.Join(o.dir, "Gone.md"))
	o.write("Folder/New.md", pageText("NEWPAGE001", "New", "a new page\n"))
	b, _ = os.ReadFile(filepath.Join(o.dir, ".petalbook", "space.yml"))
	o.write(".petalbook/space.yml", strings.Replace(string(b), "Notes", newName, 1))
	o.write("assets/pic.bin", strings.Repeat("new picture ", 40))
}

// followedStored is what followedSpace gives.
var followedStored = once(func(t *testing.T) *storedSpace {
	f := newRemoteSpace(t)
	mustCreate(t, f.s, "", meta("title", "Page"), lines)
	mustCreate(t, f.s, "", meta("title", "Gone"), "a page that goes\n")
	mustCreate(t, f.s, "", meta("title", "Other"), "o\n")
	o := f.theirs()
	o.write("assets/pic.bin", strings.Repeat("old picture ", 40))
	o.push("picture")
	if err := f.syncNow(); err != nil {
		t.Fatal(err)
	}
	return f.store()
})

// followedSpace is an open space with pages and a picture, in step with its
// repository.
func followedSpace(t *testing.T) *rfx {
	t.Helper()
	f := followedStored(t).copy(t)
	o := f.options()
	f.s = openAt(t, f.root, func(opt *Options) {
		opt.Committer = "Service <svc@example.test>"
		opt.Author = "Ann <ann@example.test>"
		opt.Remote = &o
	})
	return f
}

func gitMerge(sub string, _ []string) bool { return sub == "merge" }
func gitResetHard(sub string, args []string) bool {
	return sub == "reset" && slices.Contains(args, "--hard")
}
func gitCheckout(sub string, _ []string) bool { return sub == "checkout" }

// second is match from its second time on.
func second(match func(string, []string) bool) func(string, []string) bool {
	n := 0
	return func(sub string, args []string) bool {
		if match(sub, args) {
			n++
		}
		return n > 1
	}
}

// localWith is a space that follows nothing, and a repository that others have
// content in; related says whether it goes on from the space's.
func localWith(t *testing.T, related, settings bool) *rfx {
	t.Helper()
	f := followedSpace(t)
	if err := f.s.Disconnect(); err != nil {
		t.Fatal(err)
	}
	o := f.theirs()
	if related {
		f.everyKind(o)
		o.push("theirs")
		return f
	}
	o.write("A/B/Deep.md", pageText("DEEPPAGE01", "Deep", "in folders\n"))
	o.push("folders")
	f.s.Close()
	f.root = filepath.Join(realTempDir(t), "new")
	f.s = openAt(t, f.root, func(opt *Options) { opt.Committer = "Service <svc@example.test>" })
	if err := f.s.Flush(); err != nil {
		t.Fatal(err)
	}
	noAutoMaintenance(t, f.root)
	if !settings {
		gitO(t, o.dir, "rm", "-q", ".petalbook/space.yml")
		o.push("no settings")
	}
	return f
}

var followedMoves = map[string]func(t *testing.T) *followed{
	"a pull": func(t *testing.T) *followed {
		f := followedSpace(t)
		o := f.theirs()
		f.everyKind(o)
		o.push("theirs")
		return &followed{f: f, git: gitMerge, do: func() { f.syncNow() }}
	},
	"a pull that sets commits aside": func(t *testing.T) *followed {
		f := followedSpace(t)
		f.crashedWithUnpushedCommit("Mine", "MINE0000001")
		f.reopen()
		o := f.theirs()
		f.everyKind(o)
		o.push("theirs")
		return &followed{f: f, git: gitResetHard, do: func() { f.syncNow() }}
	},
	"an accepted history": func(t *testing.T) *followed {
		f := followedSpace(t)
		o := f.theirs()
		f.everyKind(o)
		gitO(t, o.dir, "checkout", "-q", "--orphan", "fresh")
		gitO(t, o.dir, "add", "-A")
		gitO(t, o.dir, "commit", "-qm", "new history")
		gitO(t, o.dir, "push", "-q", "--force", "origin", "fresh:main")
		f.syncNow()
		return &followed{f: f, git: gitResetHard, do: func() { f.s.Accept(context.Background(), f.tip()) }, open: func(f *rfx) {
			f.openAlone()
			f.syncNow()
			if ageLock(f.root) {
				f.syncNow()
			}
			// The owner, who was not answered, does it again.
			if st := f.last(); st.State == RemoteRewritten {
				if err := f.s.Accept(context.Background(), f.tip()); err != nil {
					t.Error(err)
				}
			}
		}}
	},
	"connecting, further on": func(t *testing.T) *followed {
		f := localWith(t, true, true)
		return &followed{f: f, git: gitMerge, do: func() { f.s.Connect(context.Background(), f.options()) }, open: (*rfx).connectAgain}
	},
	"connecting, from nothing": func(t *testing.T) *followed {
		f := localWith(t, false, true)
		return &followed{f: f, git: gitResetHard, do: func() { f.s.Connect(context.Background(), f.options()) }, open: (*rfx).connectAgain}
	},
	"connecting, taken back": func(t *testing.T) *followed {
		f := localWith(t, false, false)
		f.net.beforePush = func() { f.net.setDown(true) }
		return &followed{f: f, git: second(gitResetHard), do: func() { f.s.Connect(context.Background(), f.options()) }, open: (*rfx).connectAgain, made: []string{"Update space.yml"}}
	},
	"the switch of the attachments": func(t *testing.T) *followed {
		f := followedSpace(t)
		return &followed{f: f, git: gitResetHard, do: func() { f.switchAssets() }, open: (*rfx).openAfterSwitch, made: []string{SwitchMessage}}
	},
	"the switch of the attachments, taken back": func(t *testing.T) *followed {
		f := followedSpace(t)
		f.net.beforePush = func() { f.net.setDown(true) }
		return &followed{f: f, git: second(gitResetHard), do: func() { f.switchAssets() }, open: (*rfx).openAfterSwitch, made: []string{SwitchMessage}}
	},
	"a change taken back at the start": func(t *testing.T) *followed {
		f := followedSpace(t)
		p := mustCreate(t, f.s, "", meta("title", "Aim"), "aim\n")
		for _, n := range []string{"A", "B", "C"} {
			mustCreate(t, f.s, "", meta("title", n), "to [Aim](Aim.md)\n")
		}
		stopAt(f.s, "remote committed", 1)
		survive(t, func() { f.s.Move(Author{}, p.ID, "Folder") })
		crash(f.s)
		// With a lock the open cannot, and the pull after it does, through f.net.
		lock := filepath.Join(f.root, ".git", "index.lock")
		if err := os.WriteFile(lock, nil, 0o644); err != nil {
			t.Fatal(err)
		}
		f.openAlone()
		os.Remove(lock)
		return &followed{f: f, git: gitCheckout, do: func() { f.syncNow() }}
	},
	"a change taken back": func(t *testing.T) *followed {
		f := followedSpace(t)
		p := mustCreate(t, f.s, "", meta("title", "Aim"), "aim\n")
		for _, n := range []string{"A", "B", "C"} {
			mustCreate(t, f.s, "", meta("title", n), "to [Aim](Aim.md)\n")
		}
		f.net.beforePush = func() { f.net.setDown(true) }
		return &followed{f: f, git: gitCheckout, do: func() { f.s.Move(Author{}, p.ID, "Folder") }}
	},
}

func (f *rfx) switchAssets() error {
	return f.s.SwitchAssets(context.Background(), func(context.Context, []SpaceAsset) error { return nil }, nil)
}

func (f *rfx) openAfterSwitch() {
	f.openAlone()
	if _, err := f.s.RecoverSwitch(context.Background()); err != nil {
		f.t.Log(err)
	}
	f.syncNow()
}

func (f *rfx) connectAgain() {
	f.t.Helper()
	f.openLocal()
	err := f.s.Connect(context.Background(), f.options())
	if err != nil && ageLock(f.root) {
		err = f.s.Connect(context.Background(), f.options())
	}
	if err != nil {
		f.t.Errorf("connecting again: %v", err)
	}
}

// wellAgain: the space is as the repository has it, takes changes, and nothing
// that nobody did was sent.
func (m *followed) wellAgain(t *testing.T, tip string) {
	t.Helper()
	f := m.f
	if m.open != nil {
		m.open(f)
	} else {
		f.openAlone()
		f.syncNow()
	}
	if ageLock(f.root) {
		if m.open != nil {
			f.s.RecoverSwitch(context.Background())
		}
		f.syncNow()
	}
	if err := f.syncNow(); err != nil {
		t.Errorf("a pull: %v", err)
	}
	if st := f.last(); st.State != RemoteOK && st.Kind != KindRescued {
		t.Errorf("the space is refused: %+v", st)
	}
	if head := git(t, f.root, "rev-parse", "HEAD"); head != f.tip() {
		t.Errorf("HEAD is %s, the repository at %s", head, f.tip())
	}
	for _, msg := range strings.Split(git(t, f.remote, "log", "--format=%s", tip+"..main"), "\n") {
		if msg != "" && !slices.Contains(m.made, msg) {
			t.Errorf("sent: %s", git(t, f.remote, "log", "--stat", "--format=%s", tip+"..main"))
		}
	}
	noNote(t, f.s)
	if _, err := f.s.Create(Author{}, CreateInput{Meta: meta("title", "After"), Body: "a\n"}); err != nil {
		t.Errorf("a change: %v", err)
	}
	if ops := journalOpsAt(t, f.s); len(ops) != 0 {
		t.Errorf("journal left: %v", ops)
	}
	consistent(t, f.s)
}

// cutsOf are the cuts each move is tried with, not all with all. What puts files
// right is one piece of code for all that note their move (finishMove), and
// another for a change that is taken back (rollbackRemote): "a pull" and "a
// change taken back" have every kind of cut, with every state of a file and every
// state of the index, paired differently in the two. What the others have of
// their own is that they note the move at all, which way it goes when it was cut
// before the branch moved and when after, and what they do while the lock is
// young: they have a cut for each of these. Every pair of states is tried for
// finishMove in TestAPowerCutAfterTheMove.
var cutsOf = map[string][]string{
	"a pull": {
		"killed, a file missing", "killed, a file in part", "killed, the lock young", "killed before the branch moved",
		"power, missing, index zeros", "power, empty, index new", "power, zeros, index old",
		"power, partial, index new", "power, torn, index zeros", "power, old, index old",
	},
	"a change taken back": {
		"killed, a file missing", "killed, a file in part", "killed, the lock young", "killed before the branch moved",
		"power, missing, index old", "power, empty, index zeros", "power, zeros, index new",
		"power, partial, index old", "power, torn, index new", "power, old, index zeros",
	},
	"a change taken back at the start": {
		"killed, a file missing", "killed, a file in part", "power, zeros, index zeros", "power, old, index new",
	},
	"a pull that sets commits aside": {
		"killed, a file in part", "killed before the branch moved", "power, missing, index new",
	},
	"an accepted history": {
		"killed, a file missing", "killed, the lock young", "killed before the branch moved", "power, zeros, index zeros",
	},
	"connecting, further on": {
		"killed, a file missing", "killed before the branch moved", "power, partial, index zeros",
	},
	"connecting, from nothing": {
		"killed, a file in part", "killed, the lock young", "killed before the branch moved", "power, empty, index old",
	},
	"connecting, taken back": {
		"killed, a file missing", "killed before the branch moved", "power, torn, index old",
	},
	"the switch of the attachments": {
		"killed, a file missing", "killed, the lock young", "killed before the branch moved", "power, old, index new",
	},
	"the switch of the attachments, taken back": {
		"killed, a file in part", "killed before the branch moved", "power, missing, index old",
	},
}

func TestAMoveOfAFollowingSpaceCutShort(t *testing.T) {
	t.Parallel()
	for move := range followedMoves {
		if len(cutsOf[move]) == 0 {
			t.Errorf("%s is never cut", move)
		}
		for _, cut := range cutsOf[move] {
			t.Run(move+"/"+cut, func(t *testing.T) {
				t.Parallel()
				c := cutShorts[move](t)
				c.leave(t, cut).wellAgain(t, c.tip)
			})
		}
	}
}

// What a person changed beside a move that was cut short stays, uncommitted, and
// the space is refused in the words it has for that; the rest is put right.
func TestAPersonsEditBesideACutMoveIsLeft(t *testing.T) {
	t.Parallel()
	edits := map[string]func(t *testing.T, root string) (file, want string){
		"another page": func(t *testing.T, root string) (string, string) {
			put(t, root, "Other.md", "a person's words\n")
			return "Other.md", "a person's words\n"
		},
		"a page of the move": func(t *testing.T, root string) (string, string) {
			put(t, root, "Page.md", "a person's words\n")
			return "Page.md", "a person's words\n"
		},
		"a page deleted": func(t *testing.T, root string) (string, string) {
			setFile(t, root, "Other.md", nil)
			return "Other.md", ""
		},
	}
	// The page of the move is looked at in each way a move is cut; the other two
	// only have to be found, and to keep the move from being made to its end.
	for _, c := range []struct{ move, cut, what string }{
		{"a pull", "killed, a file missing", "a page of the move"},
		{"a pull", "power, zeros, index old", "a page of the move"},
		{"a pull", "power, missing, index zeros", "a page of the move"},
		{"a pull", "killed, a file missing", "another page"},
		{"a pull", "power, missing, index zeros", "a page deleted"},
		{"a pull that sets commits aside", "killed, a file missing", "a page deleted"},
	} {
		t.Run(c.move+"/"+c.cut+"/"+c.what, func(t *testing.T) {
			t.Parallel()
			cut := cutShorts[c.move](t)
			m, tip := cut.leave(t, c.cut), cut.tip
			file, want := edits[c.what](t, m.f.root)
			for range 2 {
				m.f.openAlone()
				m.f.syncNow()
				if st := m.f.last(); st.State != RemoteError || !strings.Contains(st.Error, "the clone has changes the server did not make ("+file+")") {
					t.Errorf("status %+v", st)
				}
				if _, err := m.f.s.Create(Author{}, CreateInput{Meta: meta("title", "After"), Body: "a\n"}); err == nil {
					t.Error("a change was taken")
				}
				m.f.s.Close()
			}
			b, err := os.ReadFile(filepath.Join(m.f.root, file))
			if string(b) != want || (want == "") != errors.Is(err, fs.ErrNotExist) {
				t.Errorf("%s is %q, %v", file, b, err)
			}
			if m.f.tip() != tip {
				t.Error("something was sent")
			}
			if out := git(t, m.f.root, "status", "--porcelain"); strings.Contains(out, "\n") || !strings.HasSuffix(out, file) {
				t.Errorf("not only the person's file differs:\n%s", out)
			}
		})
	}
}

// A file that is not tracked where the pull has one: git moves nothing, and the
// refusal is the one it was, without a note.
func TestAPullThatGitRefusesLeavesNoNote(t *testing.T) {
	t.Parallel()
	f := followedSpace(t)
	o := f.theirs()
	f.everyKind(o)
	o.push("theirs")
	mine := "mine\n"
	setFile(t, f.root, "Folder/New.md", &mine)
	head := git(t, f.root, "rev-parse", "HEAD")
	if err := f.syncNow(); err == nil {
		t.Error("the pull went through")
	}
	if st := f.last(); st.State != RemoteError || st.Kind != KindClone || !strings.HasPrefix(st.Error, "the clone could not be moved to the remote: ") {
		t.Errorf("status %+v", st)
	}
	noNote(t, f.s)
	if got := readDisk(t, f.s, "Folder/New.md"); got != "mine\n" {
		t.Errorf("the file is %q", got)
	}
	if git(t, f.root, "rev-parse", "HEAD") != head {
		t.Error("the branch moved")
	}
}

// Git is killed while the server goes on: changes wait, and the pulls after it
// put the space right without anybody.
func TestAGitKilledInAPullOfARunningServer(t *testing.T) {
	t.Parallel()
	f := followedStored(t).copy(t)
	f.openAlone()
	o := f.theirs()
	f.everyKind(o)
	o.push("theirs")
	f.net.mu.Lock()
	f.net.around = func(c gitstore.Cmd, run func() error) error {
		if sub, args := gitstore.Subcommand(c.Args); gitMerge(sub, args) {
			page := git(t, f.root, "show", "origin/main:Page.md")
			put(t, f.root, "Page.md", page[:len(page)/2])
			put(t, f.root, ".git/index.lock", "")
			return errors.New("signal: killed")
		}
		return run()
	}
	f.net.mu.Unlock()
	if err := f.syncNow(); err == nil {
		t.Fatal("the pull went through")
	}
	f.net.mu.Lock()
	f.net.around = nil
	f.net.mu.Unlock()
	if _, err := f.s.Create(Author{}, CreateInput{Meta: meta("title", "After"), Body: "a\n"}); err == nil {
		t.Error("a change was taken")
	}
	if !ageLock(f.root) {
		t.Fatal("no lock")
	}
	if err := f.syncNow(); err != nil {
		t.Fatal(err)
	}
	if st := f.last(); st.State != RemoteOK {
		t.Errorf("status %+v", st)
	}
	noNote(t, f.s)
	mustCreate(t, f.s, "", meta("title", "After"), "a\n")
	if out := git(t, f.root, "status", "--porcelain"); out != "" {
		t.Errorf("left:\n%s", out)
	}
	consistent(t, f.s)
}

// The note of a pull is there until all of it is flushed; the journal of a change
// taken back is there until its files are.
func TestAFollowingSpaceFlushesWhatItMoves(t *testing.T) {
	t.Parallel()
	t.Run("a pull", func(t *testing.T) {
		t.Parallel()
		f := followedSpace(t)
		o := f.theirs()
		f.everyKind(o)
		o.push("theirs")
		w := watchFlushes(t, f.root)
		early := ""
		w.mu.Lock()
		w.look = func(name string) {
			if slices.Contains([]string{"Page.md", "Folder/New.md", "assets/pic.bin", ".petalbook/space.yml"}, name) {
				if _, err := os.Lstat(filepath.Join(f.root, ".git", moveNoteFile)); err != nil {
					early = name
				}
			}
		}
		w.mu.Unlock()
		if err := f.syncNow(); err != nil {
			t.Fatal(err)
		}
		if left := w.missing(everyMoved...); len(left) > 0 {
			t.Errorf("not flushed: %v", left)
		}
		if early != "" {
			t.Errorf("no note while %s was flushed", early)
		}
		noNote(t, f.s)
	})
	t.Run("a change taken back", func(t *testing.T) {
		t.Parallel()
		m := followedMoves["a change taken back"](t)
		w := watchFlushes(t, m.f.root)
		w.set("A.md")
		m.do()
		m.f.net.setDown(false)
		m.f.net.beforePush = nil
		if len(journalOpsAt(t, m.f.s)) == 0 {
			t.Fatal("the journal was cleared with a file not flushed")
		}
		if _, err := m.f.s.Create(Author{}, CreateInput{Meta: meta("title", "After"), Body: "a\n"}); err == nil {
			t.Error("a change was taken")
		}
		w.set("")
		if err := m.f.syncNow(); err != nil {
			t.Fatal(err)
		}
		if left := w.missing("A.md", "B.md", "C.md", "Aim.md"); len(left) > 0 {
			t.Errorf("not flushed: %v", left)
		}
		if st := m.f.last(); st.State != RemoteOK {
			t.Errorf("status %+v", st)
		}
		if ops := journalOpsAt(t, m.f.s); len(ops) != 0 {
			t.Errorf("journal left: %v", ops)
		}
		mustCreate(t, m.f.s, "", meta("title", "After"), "a\n")
		consistent(t, m.f.s)
	})
}

// A space that stops following its repository moves no file.
func TestDisconnectMovesNoFile(t *testing.T) {
	t.Parallel()
	f := followedSpace(t)
	before := takeImage(t, f.root)
	f.net.mu.Lock()
	f.net.around = func(c gitstore.Cmd, run func() error) error {
		if sub, _ := gitstore.Subcommand(c.Args); slices.Contains([]string{"merge", "reset", "checkout", "read-tree", "update-ref"}, sub) {
			t.Errorf("git %v", c.Args)
		}
		return run()
	}
	f.net.mu.Unlock()
	if err := f.s.Disconnect(); err != nil {
		t.Fatal(err)
	}
	if l := movedFiles(before, takeImage(t, f.root)); len(l) > 0 {
		t.Errorf("moved: %v", l)
	}
}

// The repair of a folder of the settings, taken back: the files go by renames
// that the journal knows, and git moves the branch and the index only. Cut at
// any git command of it, the space is well at its next open. Commands that find
// the folder as the one before did are one cut.
func TestARepairOfTheSettingsTakenBackAndCutShort(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	mustCreate(t, f.s, "A", meta("title", "A"), "x\n")
	o := f.theirs()
	os.RemoveAll(filepath.Join(o.dir, ".petalbook"))
	o.write(".petalbook", "not a folder\n")
	o.push("a file in the place of the settings")
	if err := f.syncNow(); err != nil {
		t.Fatal(err)
	}
	tip := f.tip()
	down := false
	var cuts []*treeImage
	f.net.beforePush = func() { f.net.setDown(true); down = true }
	f.around(func(c gitstore.Cmd, run func() error) error {
		if down && c.Dir == f.root {
			im := takeImage(t, f.root)
			if n := len(cuts); n == 0 || !reflect.DeepEqual(cuts[n-1], im) {
				cuts = append(cuts, im)
			}
		}
		return run()
	})
	if _, err := putCurrent(f.s, "fresh", TypeInput{Title: "Fresh"}); err == nil {
		t.Fatal("the change went through")
	}
	f.around(nil)
	f.net.beforePush = nil
	if len(cuts) < 2 { // before the branch goes back, and after
		t.Fatalf("only %d states", len(cuts))
	}
	st := f.store()
	for n, im := range cuts {
		for _, index := range []string{"as it was", "zeros"} {
			t.Run(fmt.Sprintf("%d, index %s", n, index), func(t *testing.T) {
				t.Parallel()
				f := st.follow(t)
				f.put(st.at(im, f))
				if index == "zeros" {
					put(t, f.root, ".git/index", strings.Repeat("\x00", len(im.git[".git/index"])))
				}
				f.openAlone()
				if err := f.syncNow(); err != nil {
					t.Error(err)
				}
				if f.tip() != tip {
					t.Errorf("sent %s", git(t, f.remote, "log", "--stat", "--format=%s", tip+"..main"))
				}
				if out := git(t, f.root, "status", "--porcelain"); out != "" {
					t.Errorf("left\n%s", out)
				}
				if _, err := putCurrent(f.s, "fresh", TypeInput{Title: "Fresh"}); err != nil {
					t.Error(err)
				}
			})
		}
	}
}
