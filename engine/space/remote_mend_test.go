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

// around sets what runs in place of each git command, nil for git itself.
func (f *rfx) around(run func(c gitstore.Cmd, run func() error) error) {
	f.net.mu.Lock()
	f.net.around = run
	f.net.mu.Unlock()
}

// rewritten is a space whose repository has another history now.
func rewritten(t *testing.T) *rfx {
	t.Helper()
	f := followedSpace(t)
	o := f.theirs()
	f.everyKind(o)
	gitO(t, o.dir, "checkout", "-q", "--orphan", "fresh")
	gitO(t, o.dir, "add", "-A")
	gitO(t, o.dir, "commit", "-qm", "new history")
	gitO(t, o.dir, "push", "-q", "--force", "origin", "fresh:main")
	f.syncNow()
	if st := f.last(); st.State != RemoteRewritten {
		t.Fatalf("status %+v", st)
	}
	return f
}

// wellNow: a pull goes through, the space is at the repository's commit with
// nothing changed, and takes changes.
func (f *rfx) wellNow() {
	f.t.Helper()
	if err := f.syncNow(); err != nil {
		f.t.Errorf("a pull: %v", err)
	}
	if out := git(f.t, f.root, "status", "--porcelain"); out != "" {
		f.t.Errorf("left:\n%s", out)
	}
	if head := git(f.t, f.root, "rev-parse", "HEAD"); head != f.tip() {
		f.t.Errorf("HEAD is %s, the repository at %s", head, f.tip())
	}
	if _, err := f.s.Create(Author{}, CreateInput{Meta: meta("title", "Afterwards"), Body: "a\n"}); err != nil {
		f.t.Errorf("a change: %v", err)
	}
	noNote(f.t, f.s)
	consistent(f.t, f.s)
}

// A clone that could not be looked at is looked at again: only what is found in
// it has changes refused until somebody comes.
func TestALookAtTheCloneThatFailsIsMadeAgain(t *testing.T) {
	t.Parallel()
	status := func(c gitstore.Cmd) bool { sub, _ := gitstore.Subcommand(c.Args); return sub == "status" }
	t.Run("the request to accept a history goes away", func(t *testing.T) {
		t.Parallel()
		f := rewritten(t)
		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()
		f.around(func(c gitstore.Cmd, run func() error) error {
			if status(c) {
				cancel()
			}
			return run()
		})
		f.s.Accept(ctx, f.tip())
		f.around(nil)
		if ctx.Err() == nil {
			t.Fatal("nobody looked at the clone")
		}
		if err := f.s.Accept(context.Background(), f.tip()); err != nil && !errors.Is(err, ErrNothingToAccept) {
			t.Errorf("accepting again: %v", err)
		}
		f.wellNow()
		if st := f.last(); st.State != RemoteOK {
			t.Errorf("status %+v", st)
		}
	})
	fails := func(f *rfx) {
		f.around(func(c gitstore.Cmd, run func() error) error {
			if status(c) {
				return errors.New("exit status 128")
			}
			return run()
		})
	}
	t.Run("accepting", func(t *testing.T) {
		t.Parallel()
		f := rewritten(t)
		fails(f)
		if err := f.s.Accept(context.Background(), f.tip()); err == nil {
			t.Fatal("accepted without a look")
		}
		f.around(nil)
		if err := f.s.Accept(context.Background(), f.tip()); err != nil {
			t.Errorf("accepting again: %v", err)
		}
		f.wellNow()
	})
	t.Run("a pull that sets commits aside", func(t *testing.T) {
		t.Parallel()
		m := followedMoves["a pull that sets commits aside"](t)
		fails(m.f)
		if err := m.f.syncNow(); err == nil {
			t.Fatal("pulled without a look")
		}
		m.f.around(nil)
		m.f.wellNow()
	})
	t.Run("the open", func(t *testing.T) {
		t.Parallel()
		f := followedSpace(t)
		f.s.Close()
		fails(f)
		f.openAlone()
		if _, err := f.s.Create(Author{}, CreateInput{Meta: meta("title", "Unseen"), Body: "a\n"}); err == nil {
			t.Error("a change was taken before anybody looked")
		}
		f.around(nil)
		f.wellNow()
		if st := f.last(); st.State != RemoteOK {
			t.Errorf("status %+v", st)
		}
	})
	t.Run("a person's edit is found by the next look", func(t *testing.T) {
		t.Parallel()
		m := followedMoves["a pull that sets commits aside"](t)
		put(t, m.f.root, "Other.md", "a person's words\n")
		fails(m.f)
		m.f.syncNow()
		m.f.around(nil)
		for range 2 {
			if err := m.f.syncNow(); err == nil || !strings.Contains(err.Error(), "the clone has changes the server did not make (Other.md)") {
				t.Errorf("a pull: %v", err)
			}
		}
		if got := readDisk(t, m.f.s, "Other.md"); got != "a person's words\n" {
			t.Errorf("the file is %q", got)
		}
	})
}

// What a person put into a folder that git made for a move is left when the move
// is taken back, and the folder with it; the folders with nothing in them go.
func TestTheFoldersOfAMoveTakenBackGo(t *testing.T) {
	t.Parallel()
	m := followedMoves["connecting, from nothing"](t)
	before, after := m.cut(t)
	followedCuts["killed, a file missing"](t, m, before, after)
	put(t, m.f.root, "A/mine.txt", "mine\n")
	m.f.openLocal()
	if _, err := os.Lstat(filepath.Join(m.f.root, "A", "B")); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("the empty folder: %v", err)
	}
	if got := readDisk(t, m.f.s, "A/mine.txt"); got != "mine\n" {
		t.Errorf("the file is %q", got)
	}
	noNote(t, m.f.s)
}

// The switch of the attachments resets the files: not over a person's change.
func TestTheSwitchOfTheAttachmentsLeavesAPersonsEdit(t *testing.T) {
	t.Parallel()
	f := followedSpace(t)
	put(t, f.root, "Other.md", "a person's words\n")
	head := git(t, f.root, "rev-parse", "HEAD")
	if err := f.switchAssets(); err == nil || !strings.Contains(err.Error(), "the clone has changes the server did not make (Other.md)") {
		t.Errorf("the switch: %v", err)
	}
	if got := readDisk(t, f.s, "Other.md"); got != "a person's words\n" {
		t.Errorf("the file is %q", got)
	}
	if git(t, f.root, "rev-parse", "HEAD") != head || f.tip() != head {
		t.Error("a commit was made")
	}
	noNote(t, f.s)
	git(t, f.root, "checkout", "--", "Other.md")
	f.s.ClearNotice()
	if err := f.switchAssets(); err != nil {
		t.Error(err)
	}
}

// A change whose taking back was cut short is taken back before the space stops
// following its repository, or follows it anew: nobody would come to it again.
func TestAChangeIsTakenBackBeforeTheRemoteGoes(t *testing.T) {
	t.Parallel()
	cut := func(t *testing.T) *rfx {
		m := followedMoves["a change taken back"](t)
		m.f.around(func(c gitstore.Cmd, run func() error) error {
			if sub, args := gitstore.Subcommand(c.Args); gitCheckout(sub, args) {
				os.Remove(filepath.Join(m.f.root, "Aim.md"))
				os.Remove(filepath.Join(m.f.root, "A.md"))
				return errors.New("signal: killed")
			}
			return run()
		})
		m.do()
		m.f.net.setDown(false)
		m.f.net.beforePush = nil
		if len(journalOpsAt(t, m.f.s)) == 0 {
			t.Fatal("nothing is left to take back")
		}
		return m.f
	}
	clean := func(t *testing.T, f *rfx) {
		t.Helper()
		if out := git(t, f.root, "status", "--porcelain"); out != "" {
			t.Errorf("left:\n%s", out)
		}
		if got := readDisk(t, f.s, "Aim.md"); !strings.Contains(got, "aim\n") {
			t.Errorf("the page is %q", got)
		}
	}
	t.Run("disconnecting", func(t *testing.T) {
		t.Parallel()
		f := cut(t)
		if err := f.s.Disconnect(); err == nil {
			t.Error("disconnected with a change half taken back")
		}
		if !f.s.IsRemote() {
			t.Fatal("the remote is gone")
		}
		f.around(nil)
		if err := f.s.Disconnect(); err != nil {
			t.Fatal(err)
		}
		clean(t, f)
		mustCreate(t, f.s, "", meta("title", "Alone"), "a\n")
		f.s.Close()
		f.openLocal()
		clean(t, f)
		if err := f.s.Connect(context.Background(), f.options()); err != nil {
			t.Fatal(err)
		}
		f.wellNow()
	})
	t.Run("connecting", func(t *testing.T) {
		t.Parallel()
		f := cut(t)
		if err := f.s.Connect(context.Background(), f.options()); err == nil {
			t.Error("connected with a change half taken back")
		}
		f.around(nil)
		if err := f.s.Connect(context.Background(), f.options()); err != nil {
			t.Fatal(err)
		}
		clean(t, f)
		f.wellNow()
		f.s.Close()
		f.openAlone()
		f.syncNow()
		clean(t, f)
		if st := f.last(); st.State != RemoteOK {
			t.Errorf("status %+v", st)
		}
	})
	t.Run("a connection that fails", func(t *testing.T) {
		t.Parallel()
		f := cut(t)
		f.around(nil)
		f.net.setDown(true)
		if err := f.s.Connect(context.Background(), f.options()); err == nil {
			t.Fatal("connected without a network")
		}
		f.net.setDown(false)
		clean(t, f)
		f.wellNow()
	})
}

// That commits were set aside is told until somebody has seen it, whatever became
// of the move that followed.
func TestTheNoticeOfCommitsSetAsideOutlivesACut(t *testing.T) {
	t.Parallel()
	closing := func(f *rfx) {
		f.around(func(c gitstore.Cmd, run func() error) error {
			sub, args := gitstore.Subcommand(c.Args)
			if gitResetHard(sub, args) || gitCheckout(sub, args) {
				os.Remove(filepath.Join(f.root, "Page.md"))
				f.s.cancel()
				return errors.New("signal: killed")
			}
			return run()
		})
	}
	noticed := func(t *testing.T, f *rfx) {
		t.Helper()
		if st := f.last(); st.Kind != KindRescued || !strings.Contains(st.Error, "refs/petalbook/unpushed/") {
			t.Errorf("status %+v", st)
		}
	}
	t.Run("the space closes", func(t *testing.T) {
		t.Parallel()
		f := followedMoves["a pull that sets commits aside"](t).f
		closing(f)
		if err := f.syncNow(); err == nil {
			t.Fatal("the pull went through")
		}
		f.s.Close()
		f.around(nil)
		f.mu.Lock()
		persisted := f.sts[len(f.sts)-1]
		f.mu.Unlock()
		f.mod = append(f.mod, func(o *RemoteOptions) { o.Status = persisted })
		f.openAlone()
		f.wellNow()
		noticed(t, f)
		f.s.ClearNotice()
		if st := f.last(); st.State != RemoteOK {
			t.Errorf("status %+v", st)
		}
	})
	t.Run("the disk fails for a while", func(t *testing.T) {
		t.Parallel()
		f := followedMoves["a pull that sets commits aside"](t).f
		w := watchFlushes(t, f.root)
		w.set("Page.md")
		if err := f.syncNow(); err == nil {
			t.Fatal("the pull went through")
		}
		noticed(t, f)
		w.set("")
		f.wellNow()
		noticed(t, f)
	})
	t.Run("seen before the space is well", func(t *testing.T) {
		t.Parallel()
		f := followedMoves["a pull that sets commits aside"](t).f
		w := watchFlushes(t, f.root)
		w.set("Page.md")
		f.syncNow()
		f.s.ClearNotice()
		if st := f.last(); st.State != RemoteError || st.Kind != KindClone {
			t.Errorf("status %+v", st)
		}
		w.set("")
		f.wellNow()
		if st := f.last(); st.State != RemoteOK {
			t.Errorf("status %+v", st)
		}
	})
	t.Run("a person's edit beside it", func(t *testing.T) {
		t.Parallel()
		f := followedMoves["a pull that sets commits aside"](t).f
		closing(f)
		f.syncNow()
		f.s.Close()
		f.around(nil)
		put(t, f.root, "Other.md", "a person's words\n")
		f.mu.Lock()
		persisted := f.sts[len(f.sts)-1]
		f.mu.Unlock()
		f.mod = append(f.mod, func(o *RemoteOptions) { o.Status = persisted })
		f.openAlone()
		noticed(t, f)
		f.s.ClearNotice()
		if st := f.last(); st.Kind != KindClone || !strings.Contains(st.Error, "(Other.md)") {
			t.Errorf("status %+v", st)
		}
	})
}
