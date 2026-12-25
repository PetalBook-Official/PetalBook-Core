package space

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
)

// refusing is a store that notes nothing while full is set.
type refusing struct {
	*filestore.Store
	full bool
}

func (r *refusing) Note(ctx context.Context, files []gitstore.Noted) (gitstore.Noting, error) {
	if r.full {
		return nil, errors.New("no space left")
	}
	return r.Store.Note(ctx, files)
}

// A change that was refused does not come back over a later one that was
// answered. When the journal cannot say that it is given up (a full disk), no
// other change is made until it can.
func TestARefusedChangeDoesNotComeBack(t *testing.T) {
	t.Parallel()
	for _, how := range []string{"not noted", "not written"} {
		t.Run(how, func(t *testing.T) {
			t.Parallel()
			root := filepath.Join(t.TempDir(), "s")
			st := &refusing{Store: keptStore(root)}
			opt := Options{Root: root, StateDir: filepath.Join(root+"-kept", "state"), Store: st, CommitIdle: time.Hour, CommitMax: 2 * time.Hour, ResyncInterval: time.Millisecond}
			s, err := Open(opt)
			if err != nil {
				t.Fatal(err)
			}
			defer s.Close()
			p, err := s.Create(Author{}, CreateInput{Meta: page.Meta{{Key: "title", Value: "Alder"}}, Body: "first\n"})
			if err != nil {
				t.Fatal(err)
			}
			save := func(text string) error {
				now, err := s.Get(p.ID)
				if err != nil {
					return err
				}
				_, err = s.Update(Author{}, p.ID, now.Rev, func(m page.Meta, _ string) (page.Meta, string, error) { return m, text, nil })
				return err
			}
			// The disk is full: the change is journaled, then neither made nor
			// given up.
			j := s.cm.j
			j.write = func(f *os.File, b []byte) (int, error) {
				if bytes.Contains(b, []byte(`"op":"k"`)) {
					return 0, errors.New("no space left")
				}
				return f.Write(b)
			}
			if how == "not noted" {
				st.full = true
			} else {
				if os.Getuid() == 0 || runtime.GOOS == "windows" {
					t.Skip("needs a folder that refuses to be written")
				}
				if err := os.Chmod(root, 0o500); err != nil {
					t.Fatal(err)
				}
				defer os.Chmod(root, 0o700)
			}
			if err := save("second\n"); err == nil {
				t.Fatal("the change is answered")
			}
			st.full = false
			os.Chmod(root, 0o700)
			var un *UnavailableError
			if err := save("third\n"); !errors.As(err, &un) {
				t.Errorf("a change is made before the journal says that the one before is given up: %v", err)
			}
			j.write = nil
			if err := save("fourth\n"); err != nil {
				t.Fatal(err)
			}
			// The process is killed here.
			at := killedAt(t, root)
			again := opt
			again.Root, again.StateDir, again.Store = at, filepath.Join(at+"-kept", "state"), keptStore(at)
			s2, err := Open(again)
			if err != nil {
				t.Fatal(err)
			}
			defer s2.Close()
			if got, err := s2.Get(p.ID); err != nil || !strings.Contains(got.Body, "fourth") {
				t.Fatalf("after the start: %q %v", got.Body, err)
			}
		})
	}
}

// What is put right before a change is in the lists too.
func TestWhatIsPutRightIsInTheIndex(t *testing.T) {
	t.Parallel()
	root := filepath.Join(t.TempDir(), "s")
	st := &unsound{Store: keptStore(root)}
	s, err := Open(Options{Root: root, StateDir: filepath.Join(root+"-kept", "state"), Store: st, CommitIdle: time.Hour, CommitMax: 2 * time.Hour, ResyncInterval: time.Hour})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	p, err := s.Create(Author{}, CreateInput{Meta: page.Meta{{Key: "title", Value: "Alder"}}, Body: "first\n"})
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(root, "Alder.md")
	if err := os.WriteFile(file, []byte("---\nid: "+p.ID+"\ntitle: Damaged\n---\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := s.idx.Refresh(s.src, []string{"Alder.md"}, nil); err != nil {
		t.Fatal(err)
	}
	st.now = true
	if _, err := s.Create(Author{}, CreateInput{Meta: page.Meta{{Key: "title", Value: "Birch"}}}); err != nil {
		t.Fatal(err)
	}
	if got, ok, err := s.idx.Summary(p.ID); err != nil || !ok || got.Title != "Alder" {
		t.Fatalf("%+v %v %v", got, ok, err)
	}
}

// unsound says once that something has to be put right.
type unsound struct {
	*filestore.Store
	now bool
}

func (u *unsound) Unsound() bool { was := u.now; u.now = false; return was }

// A change whose staged file is gone is given up, also when the database has to
// be built anew at the same start.
func TestAStagedFileThatIsGoneBesideADamagedDatabase(t *testing.T) {
	t.Parallel()
	root := filepath.Join(t.TempDir(), "s")
	opt := Options{Root: root, StateDir: filepath.Join(root+"-kept", "state"), Store: keptStore(root), CommitIdle: time.Hour, CommitMax: 2 * time.Hour}
	s, err := Open(opt)
	if err != nil {
		t.Fatal(err)
	}
	p, err := s.Create(Author{}, CreateInput{Meta: page.Meta{{Key: "title", Value: "Alder"}}, Body: "first\n"})
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(filepath.Join(root, "Alder.md"))
	if err != nil {
		t.Fatal(err)
	}
	b := s.cm.j.newTx()
	long := append(append([]byte{}, data...), bytes.Repeat([]byte("long\n"), txInline)...)
	if err := b.add(txFile{path: "Alder.md", old: page.Rev(data), rev: page.Rev(long), data: long}); err != nil {
		t.Fatal(err)
	}
	if _, err := b.commit(Author{}, nil); err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	root = killedAt(t, root)
	opt.Root, opt.StateDir = root, filepath.Join(root+"-kept", "state")
	staged, _ := filepath.Glob(filepath.Join(opt.StateDir, "tx-*.blob"))
	if len(staged) != 1 {
		t.Fatal(staged)
	}
	if err := errors.Join(os.WriteFile(filepath.Join(root, "Alder.md"), long, 0o644), os.Remove(staged[0]), os.Remove(filepath.Join(root+"-kept", "copy", "copy.db"))); err != nil {
		t.Fatal(err)
	}
	opt.Store = keptStore(root)
	again, err := Open(opt)
	if err != nil {
		t.Fatal(err)
	}
	defer again.Close()
	if _, err := again.Get(p.ID); err != nil {
		t.Fatal(err)
	}
}

// killedAt is a copy of the space at root and of what is kept beside it, as a
// killed process leaves them.
func killedAt(t *testing.T, root string) string {
	t.Helper()
	at := filepath.Join(t.TempDir(), "s")
	for _, end := range []string{"", "-kept"} {
		err := filepath.WalkDir(root+end, func(name string, e os.DirEntry, err error) error {
			// What SQLite shares between processes: Windows does not let it be
			// read, and SQLite makes it anew.
			if err != nil || strings.HasSuffix(name, "-shm") {
				return err
			}
			to := at + end + strings.TrimPrefix(name, root+end)
			if e.IsDir() {
				return os.MkdirAll(to, 0o755)
			}
			data, err := os.ReadFile(name)
			return errors.Join(err, os.WriteFile(to, data, 0o644))
		})
		if err != nil {
			t.Fatal(err)
		}
	}
	return at
}

// A copy at the name a move took goes only while it is that and nothing else:
// the page is at its old place with the same text, and no transaction wrote it.
func TestOnlyTheCopyOfAMoveIsTakenBack(t *testing.T) {
	t.Parallel()
	took := jrec{Op: "mr", From: "a/x.md", To: "b/x.md"}
	wrote := jrec{Op: "p", Tx: 1, Path: "b/x.md"}
	for _, c := range []struct {
		name     string
		old, new string // "" for no file
		recs     []jrec
		goes     bool
	}{
		{"a copy", "text", "text", []jrec{took}, true},
		{"written before", "text", "text", []jrec{wrote, took}, true},
		{"written by a change given up", "text", "text", []jrec{took, wrote, {Op: "k", Tx: 1}}, true},
		{"written since", "text", "text", []jrec{took, wrote}, false},
		{"another text", "text", "other", []jrec{took}, false},
		{"the only one", "", "text", []jrec{took}, false},
		{"outside", "text", "text", []jrec{{Op: "mr", From: "a/x.md", To: "../b/x.md"}}, false},
	} {
		root := t.TempDir()
		for p, text := range map[string]string{"a/x.md": c.old, "b/x.md": c.new} {
			file := filepath.Join(root, filepath.FromSlash(p))
			if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
				t.Fatal(err)
			}
			if text == "" {
				continue
			}
			if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		takeBackCopies(root, c.recs)
		if got := revOf(filepath.Join(root, "b", "x.md")) == ""; got != c.goes {
			t.Errorf("%s: gone: %v", c.name, got)
		}
		if c.old != "" && revOf(filepath.Join(root, "a", "x.md")) == "" {
			t.Errorf("%s: the page is gone", c.name)
		}
	}
}

// A page whose old and new name are one file to the file system (iOS and macOS take
// two ways to write "é" for the same name) stays: there is no copy to take back.
func TestAPageThatIsBothNamesOfAMoveStays(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	page, same := filepath.Join(root, "e1.md"), filepath.Join(root, "e2.md")
	if err := os.WriteFile(page, []byte("text"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.Link(page, same); err != nil {
		t.Skip("no second names here:", err)
	}
	takeBackCopies(root, []jrec{{Op: "mr", From: "e1.md", To: "e2.md"}})
	if revOf(same) == "" {
		t.Error("the page is gone")
	}
}

// Each change is told of once it is noted for good, and one that was refused is
// not. What WhileStill reads is of no change that is half made.
func TestAChangeOfAKeptSpaceIsToldOf(t *testing.T) {
	t.Parallel()
	root := filepath.Join(t.TempDir(), "s")
	st := &refusing{Store: keptStore(root)}
	s, err := Open(Options{Root: root, StateDir: filepath.Join(root+"-kept", "state"), Store: st, CommitIdle: time.Hour, CommitMax: 2 * time.Hour, ResyncInterval: time.Hour})
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	told := 0
	s.OnKept(func() {
		if told++; len(s.cm.kept.open) != 0 {
			t.Error("told of before it was over")
		}
	})
	make := func(title string) error {
		_, err := s.Create(Author{}, CreateInput{Meta: page.Meta{{Key: "title", Value: title}}, Body: "text\n"})
		return err
	}
	if err := make("Alder"); err != nil || told != 1 {
		t.Fatalf("told %d times: %v", told, err)
	}
	st.full = true
	if err := make("Birch"); err == nil || told != 1 {
		t.Fatalf("told %d times: %v", told, err)
	}
	st.full = false
	if _, _, err := s.TakeIn(t.Context(), nil); err != nil || told != 1 {
		t.Fatalf("told %d times: %v", told, err)
	}
	if err := s.WhileStill(t.Context(), func() error {
		files, err := st.Unsent(t.Context())
		if !slices.Contains(files, "Alder.md") || len(s.cm.kept.open) != 0 || len(s.cm.kept.left) != 0 {
			t.Errorf("%q", files)
		}
		return err
	}); err != nil {
		t.Fatal(err)
	}
	stopped, stop := context.WithCancel(t.Context())
	stop()
	if err := s.WhileStill(stopped, func() error { t.Error("called"); return nil }); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
}
