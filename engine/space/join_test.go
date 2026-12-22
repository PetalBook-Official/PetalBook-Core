package space

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
)

// shared is what a device that keeps a copy of a server's space does: the
// server is a space that pushes to the repository, the device joins what it
// fetched and never pushes.
var serverFirst = JoinOptions{RemoteIsOurs: true, NoServiceWrites: true}

func on(o JoinOptions, base string) JoinOptions { o.Base = base; return o }

func mustJoin(t *testing.T, s *Space, o JoinOptions) SyncResult {
	t.Helper()
	if _, err := s.FetchRemote(context.Background()); err != nil {
		t.Fatalf("fetch: %v", err)
	}
	res, err := s.Join(context.Background(), o)
	if err != nil {
		t.Fatalf("join: %v", err)
	}
	return res
}

// unsent lists what the space has that the commit has not, by path.
func unsent(t *testing.T, s *Space, commit string) []string {
	t.Helper()
	out := git(t, s.Root(), "diff", "--name-only", "--no-renames", commit, "HEAD")
	if out == "" {
		return nil
	}
	return strings.Split(out, "\n")
}

func headOf(t *testing.T, s *Space) string { return git(t, s.Root(), "rev-parse", "HEAD") }

func (f *syncFx) rewind(to string) { git(f.t, f.remote, "update-ref", "refs/heads/main", to) }

// Where both changed the same thing the repository's version stays, in the
// body, the header, the path and the name, and the space's is the copy.
func TestJoinRemoteIsOurs(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	srv := f.first()
	body := mustCreate(t, srv, "", meta("title", "Body"), lines)
	head := mustCreate(t, srv, "", meta("title", "Head", "status", "new"), "x\n")
	moved := mustCreate(t, srv, "", meta("title", "Moved"), "m\n")
	writeRaw(t, srv, "data.csv", "base\n")
	commitRaw(t, srv, "a file")
	mustSync(t, srv)
	dev := f.clone("dev")
	last := f.tip()

	setBody(t, srv, body.ID, func(b string) string { return strings.Replace(b, "two\n", "server\n", 1) })
	setBody(t, dev, body.ID, func(b string) string { return strings.Replace(b, "two\n", "device\n", 1) })
	setMeta := func(s *Space, v string) {
		if _, err := s.Update(Author{}, head.ID, "", func(m page.Meta, b string) (page.Meta, string, error) {
			m[m.Index("status")].Value = v
			return m, b, nil
		}); err != nil {
			t.Fatal(err)
		}
	}
	setMeta(srv, "server")
	setMeta(dev, "device")
	for s, name := range map[*Space]string{srv: "Server name", dev: "Device name"} {
		if _, err := s.Update(Author{}, moved.ID, "", func(m page.Meta, b string) (page.Meta, string, error) {
			m[m.Index("title")].Value = name
			return m, b, nil
		}); err != nil {
			t.Fatal(err)
		}
	}
	sn := mustCreate(t, srv, "", meta("title", "Same"), "server\n")
	dn := mustCreate(t, dev, "", meta("title", "Same"), "device\n")
	writeRaw(t, srv, "data.csv", "server\n")
	commitRaw(t, srv, "server's")
	writeRaw(t, dev, "data.csv", "device\n")
	commitRaw(t, dev, "device's")
	mustSync(t, srv)

	res := mustJoin(t, dev, on(serverFirst, last))
	if res.State != SyncMerged {
		t.Fatalf("%+v", res)
	}
	if b := bodyOf(t, dev, body.ID); !strings.Contains(b, "server") || strings.Contains(b, "device") {
		t.Errorf("the page is %q", b)
	}
	if p, _ := dev.Get(head.ID); p.Meta.String("status") != "server" {
		t.Errorf("the header is %v", p.Meta)
	}
	if p, _ := dev.Get(moved.ID); p.Path != "Server name.md" {
		t.Errorf("the page is at %q", p.Path)
	}
	if p, _ := dev.Get(sn.ID); p.Path != "Same.md" {
		t.Errorf("the server's page is at %q", p.Path)
	}
	if p, _ := dev.Get(dn.ID); p.Path != "Same 2.md" {
		t.Errorf("the device's page is at %q", p.Path)
	}
	fs := files(t, dev)
	if fs["data.csv"] != "server\n" || len(res.FileConflicts) != 1 || fs[res.FileConflicts[0].CopyPath] != "device\n" {
		t.Errorf("the file: %q, %+v", fs["data.csv"], res.FileConflicts)
	}
	copies := map[string]string{}
	for _, c := range res.Conflicts {
		if c.Kind == merge.KindBody || c.Kind == merge.KindHeader {
			cp, err := dev.Get(c.CopyID)
			if err != nil {
				t.Fatal(err)
			}
			if cp.Meta.String(page.ConflictOfKey) != c.ID {
				t.Errorf("the copy of %s says %q", c.ID, cp.Meta.String(page.ConflictOfKey))
			}
			copies[c.ID] = cp.Body + cp.Meta.String("status")
		}
	}
	if !strings.Contains(copies[body.ID], "device") || copies[head.ID] != "x\ndevice" {
		t.Errorf("copies: %q", copies)
	}
	// What is left to send never takes the server's files away.
	for p := range files(t, srv) {
		if _, ok := fs[p]; !ok {
			t.Errorf("%s of the server is gone", p)
		}
	}
	consistent(t, dev)

	// Nothing was pushed, and joining again finds nothing to do.
	tip, at := f.tip(), headOf(t, dev)
	if tip != headOf(t, srv) {
		t.Error("the join pushed")
	}
	if res := mustJoin(t, dev, on(serverFirst, tip)); res.State != SyncEqual || headOf(t, dev) != at {
		t.Errorf("again: %+v", res)
	}
}

// The server was set back by some commits, which leaves its tip an ancestor of
// what the device has: what it dropped goes here too, and only what the person
// wrote is left to send.
func TestJoinRewoundRepository(t *testing.T) {
	t.Parallel()
	for _, local := range []bool{false, true} {
		f := newSyncFx(t)
		srv := f.first()
		p := mustCreate(t, srv, "", meta("title", "Kept"), lines)
		q := mustCreate(t, srv, "", meta("title", "Theirs"), "q\n")
		mustSync(t, srv)
		early := f.tip()
		setBody(t, srv, p.ID, func(b string) string { return strings.Replace(b, "one\n", "dropped\n", 1) })
		gone := mustCreate(t, srv, "", meta("title", "Dropped"), "dropped\n")
		mustSync(t, srv)
		dev := f.clone("dev")
		last := f.tip()

		var mine *Page
		if local {
			setBody(t, dev, p.ID, func(b string) string { return strings.Replace(b, "eight\n", "mine\n", 1) })
			mine = mustCreate(t, dev, "", meta("title", "Mine"), "mine\n")
		}
		f.rewind(early)
		// What Sync would see: the space is only ahead. Its commits are the
		// dropped ones.
		res := mustJoin(t, dev, on(serverFirst, last))
		if _, err := dev.Get(gone.ID); err == nil {
			t.Error("a page the server dropped is still here")
		}
		b := bodyOf(t, dev, p.ID)
		if strings.Contains(b, "dropped") {
			t.Errorf("the dropped change is still here: %q", b)
		}
		if _, err := dev.Get(q.ID); err != nil {
			t.Error(err)
		}
		left := strings.Join(unsent(t, dev, early), " ")
		if !local {
			if res.State != SyncPulled || left != "" || headOf(t, dev) != early {
				t.Errorf("%+v, left to send %q", res, left)
			}
		} else {
			if res.State != SyncMerged || left != "Kept.md "+mine.Path || !strings.Contains(b, "mine") {
				t.Errorf("%+v, left to send %q, the page is %q", res, left, b)
			}
		}
		consistent(t, dev)
	}
}

// The server's history was written anew from an early commit: what was dropped
// goes, what is new comes, what the person wrote stays, page of a dropped
// commit included.
func TestJoinDivergedRepository(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	srv := f.first()
	p := mustCreate(t, srv, "", meta("title", "Kept"), lines)
	mustSync(t, srv)
	early := f.tip()
	gone := mustCreate(t, srv, "", meta("title", "Dropped"), "d\n")
	edited := mustCreate(t, srv, "", meta("title", "Edited"), "e\n")
	mustSync(t, srv)
	dev := f.clone("dev")
	last := f.tip()
	setBody(t, dev, edited.ID, func(b string) string { return b + "mine\n" })

	f.rewind(early)
	other := f.clone("other")
	setBody(t, other, p.ID, func(b string) string { return b + "nine\n" })
	fresh := mustCreate(t, other, "", meta("title", "Fresh"), "f\n")
	mustSync(t, other)

	mustJoin(t, dev, on(serverFirst, last))
	if _, err := dev.Get(gone.ID); err == nil {
		t.Error("the dropped page is still here")
	}
	if b := bodyOf(t, dev, edited.ID); b != "e\nmine\n" {
		t.Errorf("the edited page is %q", b)
	}
	if b := bodyOf(t, dev, p.ID); !strings.HasSuffix(b, "nine\n") {
		t.Errorf("the page is %q", b)
	}
	if _, err := dev.Get(fresh.ID); err != nil {
		t.Error(err)
	}
	if left := unsent(t, dev, f.tip()); len(left) != 1 || left[0] != edited.Path {
		t.Errorf("left to send: %v", left)
	}
	consistent(t, dev)
}

// The server took what the device had: the device moves to the server's
// commit, and what was written since is all that is left.
func TestJoinSettles(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	srv := f.first()
	p := mustCreate(t, srv, "", meta("title", "Page"), lines)
	mustSync(t, srv)
	dev := f.clone("dev")
	last := f.tip()
	setBody(t, dev, p.ID, func(b string) string { return b + "sent\n" })
	if err := dev.Flush(); err != nil {
		t.Fatal(err)
	}
	cut := headOf(t, dev)
	setBody(t, srv, p.ID, func(b string) string { return b + "sent\n" })
	mustSync(t, srv)

	// Interrupted before it could settle, it knows only the last shared commit.
	if res := mustJoin(t, dev, on(serverFirst, last)); res.State != SyncPulled || headOf(t, dev) != f.tip() {
		t.Fatalf("%+v, at %s", res, headOf(t, dev))
	}
	consistent(t, dev)

	git(t, dev.Root(), "reset", "-q", "--hard", cut)
	if _, err := dev.idx.Sync(dev.src, false); err != nil {
		t.Fatal(err)
	}
	setBody(t, dev, p.ID, func(b string) string { return strings.Replace(b, "one\n", "later\n", 1) })
	mustJoin(t, dev, on(serverFirst, cut))
	if b := bodyOf(t, dev, p.ID); !strings.HasPrefix(b, "later\n") || strings.Count(b, "sent\n") != 1 {
		t.Fatalf("the page is %q", b)
	}
	if left := unsent(t, dev, f.tip()); len(left) != 1 {
		t.Errorf("left to send: %v", left)
	}
}

// A base the space does not have, or that is no commit id, changes nothing.
func TestJoinUnknownBase(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	srv := f.first()
	p := mustCreate(t, srv, "", meta("title", "Page"), "a\n")
	mustSync(t, srv)
	dev := f.clone("dev")
	setBody(t, srv, p.ID, func(string) string { return "b\n" })
	mustSync(t, srv)
	if _, err := dev.FetchRemote(context.Background()); err != nil {
		t.Fatal(err)
	}
	at := headOf(t, dev)
	for _, base := range []string{strings.Repeat("a", 40), "HEAD", "--all", "main"} {
		if _, err := dev.Join(context.Background(), on(serverFirst, base)); !errors.Is(err, ErrBaseUnknown) {
			t.Errorf("%q: %v", base, err)
		}
	}
	if headOf(t, dev) != at || bodyOf(t, dev, p.ID) != "a\n" {
		t.Error("something changed")
	}
}

// Names that differ only in case: the server's file keeps its own.
func TestJoinRemoteKeepsItsFileName(t *testing.T) {
	t.Parallel()
	if insensitiveDir(t) {
		t.Skip("the file system ignores case")
	}
	f := newSyncFx(t)
	srv := f.first()
	mustCreate(t, srv, "", meta("title", "Page"), "a\n")
	mustSync(t, srv)
	dev := f.clone("dev")
	last := f.tip()
	writeRaw(t, srv, "Table.csv", "server\n")
	commitRaw(t, srv, "server's")
	mustSync(t, srv)
	writeRaw(t, dev, "table.csv", "device\n")
	commitRaw(t, dev, "device's")
	res := mustJoin(t, dev, on(serverFirst, last))
	fs := files(t, dev)
	if fs["Table.csv"] != "server\n" || len(res.FileConflicts) != 1 || fs[res.FileConflicts[0].CopyPath] != "device\n" || fs["table.csv"] != "" {
		t.Errorf("%v, %+v", keys(fs), res)
	}
}

func insensitiveDir(t *testing.T) bool {
	d := t.TempDir()
	os.WriteFile(filepath.Join(d, "Probe"), nil, 0o644)
	_, err := os.Stat(filepath.Join(d, "probe"))
	return err == nil
}

// A read-only copy never commits: links that no longer fit are left as they
// came. The same join of a space of one's own repairs them.
func TestJoinWithoutServiceWritesCommitsNothing(t *testing.T) {
	t.Parallel()
	for _, quiet := range []bool{true, false} {
		f := newSyncFx(t)
		srv := f.first()
		target := mustCreate(t, srv, "", meta("title", "Target"), "t\n")
		mustCreate(t, srv, "", meta("title", "From"), "See [Target](Target.md \""+target.ID+"\").\n")
		mustSync(t, srv)
		dev := f.clone("dev")
		last := f.tip()
		// Moved by a program that knows nothing of links.
		other := filepath.Join(realTempDir(t), "other")
		git(t, filepath.Dir(other), "clone", "-q", f.remote, other)
		git(t, other, "mv", "Target.md", "Elsewhere.md")
		gitO(t, other, "commit", "-qm", "moved")
		git(t, other, "push", "-q", "origin", "HEAD:main")

		o := on(serverFirst, last)
		o.NoServiceWrites = quiet
		mustJoin(t, dev, o)
		if err := dev.Flush(); err != nil {
			t.Fatal(err)
		}
		stale := strings.Contains(files(t, dev)["From.md"], "(Target.md")
		if quiet && (headOf(t, dev) != f.tip() || !stale) {
			t.Errorf("a quiet join wrote: %q", files(t, dev)["From.md"])
		}
		if !quiet && stale {
			t.Error("the links were not repaired")
		}
	}
}

// Opening a read-only copy (a WriteGate that refuses) repairs nothing either.
func TestOpenBehindAGateCommitsNothing(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	srv := f.first()
	target := mustCreate(t, srv, "", meta("title", "Target"), "t\n")
	writeRaw(t, srv, "From.md", rawPage("AAAAAAAAA1", "From", "[Target](Old.md \""+target.ID+"\")\n"))
	commitRaw(t, srv, "a stale link")
	mustSync(t, srv)
	dir := filepath.Join(realTempDir(t), "copy")
	git(t, filepath.Dir(dir), "clone", "-q", f.remote, dir)
	s := openAt(t, dir, func(o *Options) { o.WriteGate = func() error { return errors.New("read only") } })
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if headOf(t, s) != f.tip() || !strings.Contains(files(t, s)["From.md"], "(Old.md") {
		t.Errorf("opening the copy wrote to it")
	}
	if st := git(t, dir, "status", "--porcelain", "--untracked-files=no"); st != "" {
		t.Errorf("the copy has changes: %s", st)
	}
}

// Nor does it write the settings file that a repository lacks: that of a space
// that follows a remote never gets one.
func TestOpenBehindAGateMakesNoSettings(t *testing.T) {
	t.Parallel()
	remote := filepath.Join(realTempDir(t), "remote")
	git(t, filepath.Dir(remote), "init", "-q", "-b", "main", remote)
	if err := os.WriteFile(filepath.Join(remote, "Alpha.md"), []byte(pageText("AAAAAAAAA1", "Alpha", "a\n")), 0o644); err != nil {
		t.Fatal(err)
	}
	git(t, remote, "add", "-A")
	gitO(t, remote, "commit", "-qm", "a page")
	dir := filepath.Join(realTempDir(t), "copy")
	git(t, filepath.Dir(dir), "clone", "-q", remote, dir)
	shut := true
	gate := func(o *Options) {
		o.Name = "Copy"
		o.WriteGate = func() error {
			if shut {
				return errors.New("read only")
			}
			return nil
		}
	}
	s := openAt(t, dir, gate)
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if headOf(t, s) != git(t, remote, "rev-parse", "HEAD") || exists(s, ".petalbook") || s.Name() != "Copy" {
		t.Errorf("opening the copy wrote to it: %s", git(t, dir, "log", "--format=%s", "-1"))
	}
	if st := git(t, dir, "status", "--porcelain"); st != "" {
		t.Errorf("the copy has changes: %s", st)
	}
	// Once it may be written, the next start makes it.
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	shut = false
	if s = openAt(t, dir, gate); !exists(s, ".petalbook/space.yml") {
		t.Error("no space.yml in a space that may be written")
	}
}

// A choice of the space that the join dropped is reported also when what is
// left is exactly the repository's.
func TestJoinThatComesToTheTipReportsItsConflicts(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	srv := f.first()
	a := mustCreate(t, srv, "", meta("title", "Alpha"), "a\n")
	mustSync(t, srv)
	dev := f.clone("dev")
	last := f.tip()
	for s, to := range map[*Space]string{srv: "Srv", dev: "Dev"} {
		if _, err := s.Move(Author{}, a.ID, to); err != nil {
			t.Fatal(err)
		}
	}
	mustSync(t, srv)
	res := mustJoin(t, dev, on(serverFirst, last))
	if res.State != SyncPulled || headOf(t, dev) != f.tip() {
		t.Fatalf("%+v", res)
	}
	if len(res.Conflicts) != 1 || res.Conflicts[0].Kind != merge.KindPath || res.Conflicts[0].Theirs != "Dev/Alpha.md" || res.ConflictPages != 1 {
		t.Errorf("%+v", res)
	}
	consistent(t, dev)
}
