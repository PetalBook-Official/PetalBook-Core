package space

import (
	"context"
	"errors"
	"fmt"
	"reflect"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

// manyCommits gives a space n commits that each change one small file, between
// two that write all of its pages: every page changed since each of the n. msg is
// the message of the i-th. It returns the n, the oldest first.
func manyCommits(t *testing.T, s *Space, pages, n int, msg func(i int) string) []string {
	t.Helper()
	var in strings.Builder
	head := headOf(t, s)
	commit := func(msg string) {
		fmt.Fprintf(&in, "commit refs/heads/main\ncommitter x <x@example.test> 1700000000 +0000\ndata %d\n%s\n", len(msg), msg)
	}
	all := func(v string) {
		for i := range pages {
			d := titled(manyID(i), "N", v)
			fmt.Fprintf(&in, "M 100644 inline %s\ndata %d\n%s\n", manyPath(i), len(d), d)
		}
	}
	commit("before")
	fmt.Fprintf(&in, "from %s\n", head)
	all("one\n")
	for i := range n {
		commit(msg(i))
		d := fmt.Sprintf("%d\n", i)
		fmt.Fprintf(&in, "M 100644 inline x.csv\ndata %d\n%s\n", len(d), d)
	}
	commit("after")
	all("two\n")
	gitIn(t, s.Root(), in.String(), "fast-import", "--quiet", "--force")
	git(t, s.Root(), "reset", "-q", "--hard")
	s.resyncNow()
	return strings.Fields(git(t, s.Root(), "rev-list", "--reverse", "--skip=1", fmt.Sprintf("--max-count=%d", n), "HEAD"))
}

func manyID(i int) string   { return fmt.Sprintf("BBBBBB%04d", i) }
func manyPath(i int) string { return fmt.Sprintf("D%02d/N%d.md", i%50, i) }

// ofOldChanges are pages the space has elsewhere than the device had them, each
// from a change of its own (manyCommits with oldChange), with what the device
// added to them.
func ofOldChanges(at []string, added string) (fs []ApplyFile) {
	for i, c := range at {
		p := fmt.Sprintf("Was%d.md", i)
		fs = append(fs, putPage(manyID(i), p, titled(manyID(i), "N", "one\n"+added),
			&ApplyBase{Commit: c, Path: p, Change: fmt.Sprintf("old-%d", i), Content: []byte(titled(manyID(i), "N", "one\n"))}))
	}
	return fs
}

func oldChange(i int) string { return fmt.Sprintf("c\n\n%s: old-%d\n", OfflineTrailer, i) }

// What a request costs depends on its files, not on how much the space changed
// since the commits it names.
func TestApplyManyBasesOfAChangedSpace(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "First"), "x\n")
	flushedAt(t, s)
	const pages, n = 5000, 2000
	at := manyCommits(t, s, pages, n, func(int) string { return "c" })
	var fs []ApplyFile
	for i, c := range at {
		fs = append(fs, putPage(manyID(i), manyPath(i), titled(manyID(i), "N", "mine\n"), &ApplyBase{Commit: c, Path: manyPath(i), Blob: blobOf("not that")}))
	}
	began := time.Now()
	_, err := s.Apply(context.Background(), deviceBo, "chg-1", fs)
	took := time.Since(began)
	var be *BasesError
	if !errors.As(err, &be) || len(be.Files) != n {
		t.Fatalf("%.200v", err)
	}
	t.Logf("%d bases: %v", n, took)
	if took > 8*time.Second {
		t.Errorf("%d bases take %v", n, took)
	}
}

// While Git looks for what a request comes from, others can save; and a request
// nobody waits for any more ends there, with nothing done.
func TestApplyLooksAtItsBasesWithoutTheLock(t *testing.T) {
	t.Parallel()
	s := open(t)
	o := mustCreate(t, s, "", meta("title", "First"), "x\n")
	flushedAt(t, s)
	const n = 40
	fs := ofOldChanges(manyCommits(t, s, n, n, oldChange), "mine\n")
	head := headOf(t, s)

	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	var looked, locked atomic.Int32
	watch := func(then func()) {
		s.cm.git.setBefore(func(args []string) {
			// Files of old commits: many at once, or one by one.
			if of := strings.Join(args, " "); strings.HasPrefix(of, "cat-file --batch-check") || strings.HasPrefix(of, "diff-tree --stdin") ||
				args[0] == "rev-parse" && strings.Contains(of, ":") {
				looked.Add(1)
				if !s.mu.TryLock() {
					locked.Add(1)
					return
				}
				s.mu.Unlock()
				then()
			}
		})
	}
	watch(stop)
	if _, err := s.Apply(ctx, deviceBo, "chg-1", fs); !errors.Is(err, context.Canceled) {
		t.Errorf("given up: %v", err)
	}
	s.cm.git.setBefore(nil)
	if now := headOf(t, s); now != head {
		t.Error("given up while it looked, and made")
	}

	looked.Store(0)
	watch(func() {})
	_, err := s.Apply(context.Background(), deviceBo, "chg-1", fs)
	s.cm.git.setBefore(nil)
	if err != nil {
		t.Fatal(err)
	}
	if looked.Load() == 0 || locked.Load() > 0 {
		t.Errorf("%d of %d looks at old commits held the space", locked.Load(), looked.Load())
	}
	setBody(t, s, o.ID, func(string) string { return "saved\n" })
}

// A page that is moved between the look at its base and the lock is looked for
// again where it is then.
func TestApplyOnAChangeWhosePageMovesMeanwhile(t *testing.T) {
	t.Parallel()
	const id = "AAAAAAAAA1"
	s := open(t)
	mustCreate(t, s, "", meta("title", "Alpha"), "x\n") // its name is taken
	sent := titled(id, "Alpha", lines)
	first := apply(t, s, "chg-1", putPage(id, "Alpha.md", sent, nil))
	if first.Files[0].Path == "Alpha.md" {
		t.Fatal("it has the name of another")
	}
	var once atomic.Bool
	s.cm.git.setBefore(func(args []string) {
		if len(args) > 1 && args[0] == "cat-file" && args[1] == "--batch-check" && s.mu.TryLock() {
			s.mu.Unlock()
			if once.CompareAndSwap(false, true) {
				if _, err := s.Move(Author{}, id, "Far"); err != nil {
					t.Error(err)
				}
			}
		}
	})
	// The device has not moved the page: it stays where the others put it.
	res, err := s.Apply(context.Background(), deviceBo, "chg-2", []ApplyFile{putPage(id, "Alpha.md", titled(id, "Alpha", lines+"mine\n"),
		&ApplyBase{Commit: first.Commit, Path: "Alpha.md", Change: "chg-1", Content: []byte(sent)})})
	s.cm.git.setBefore(nil)
	if err != nil {
		t.Fatal(err)
	}
	p := res.Files[0].Path
	if !once.Load() || !strings.HasPrefix(p, "Far/") || len(res.Conflicts) > 0 || !strings.Contains(readDisk(t, s, p), "mine\n") {
		t.Errorf("moved meanwhile %v: %+v", once.Load(), res)
	}
}

// A repeated change gets the first answer also about files that are no pages:
// where the device's copy was there already, was made by it, or is the file at
// the name the device moved it to.
func TestApplyTheSameAnswerForOtherFiles(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		to    string // where the device has it
		mine  string
		other bool // the name it has there is another's
	}{
		"changed":                       {"data.csv", "mine\n", false},
		"not changed":                   {"data.csv", "base\n", false},
		"changed and moved":             {"moved.csv", "mine\n", false},
		"changed, moved to a used name": {"moved.csv", "mine\n", true},
		"moved":                         {"moved.csv", "base\n", false},
		"moved to a used name":          {"moved.csv", "base\n", true},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s := open(t)
			writeRaw(t, s, "data.csv", "base\n")
			commitRaw(t, s, "a file")
			b := fromCommit(t, s, "data.csv")
			writeRaw(t, s, "data.csv", "others\n")
			if c.other {
				writeRaw(t, s, c.to, "in the way\n")
			}
			// A copy with this very name and text may be there from before.
			writeRaw(t, s, conflictFilePath("data.csv", blobOf("base\n")), "base\n")
			commitRaw(t, s, "others")
			f := ApplyFile{Path: c.to, Data: []byte(c.mine), Base: b}
			for _, change := range []string{"chg-1", "chg-2"} {
				first := apply(t, s, change, f)
				again, err := s.Apply(context.Background(), deviceBo, change, []ApplyFile{f})
				if err != nil {
					t.Fatal(err)
				}
				if !reflect.DeepEqual(first.Files, again.Files) || !reflect.DeepEqual(first.FileConflicts, again.FileConflicts) {
					t.Errorf("%s\nfirst %+v %+v\nagain %+v %+v", change, first.Files, first.FileConflicts, again.Files, again.FileConflicts)
				}
			}
		})
	}
}
