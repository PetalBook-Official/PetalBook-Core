package space

import (
	"bytes"
	"errors"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"syscall"
	"testing"
)

// noHardLinks is how a file system that cannot link answers.
func noHardLinks(src, target string) error {
	return &os.LinkError{Op: "link", Old: src, New: target, Err: syscall.EPERM}
}

func folderNames(t *testing.T, dir string) []string {
	t.Helper()
	es, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, e := range es {
		names = append(names, e.Name())
	}
	return names
}

// partWriter fails once n bytes are through it, after looking at what is under
// the target's name at that moment.
type partWriter struct {
	w      io.Writer
	n      int
	target string
	t      *testing.T
}

func (p *partWriter) Write(b []byte) (int, error) {
	if p.n <= 0 {
		if _, err := os.Lstat(p.target); err == nil {
			p.t.Error("the target is there while its content is still being written")
		}
		return 0, errors.New("disk on fire")
	}
	if len(b) > p.n {
		b = b[:p.n]
	}
	n, err := p.w.Write(b)
	p.n -= n
	if err == nil && p.n <= 0 {
		if _, err := os.Lstat(p.target); err == nil {
			p.t.Error("the target is there while its content is still being written")
		}
		return n, errors.New("disk on fire")
	}
	return n, err
}

func TestACopyForAFileSystemWithoutHardLinksIsWholeOrNotThere(t *testing.T) {
	t.Parallel()
	data := bytes.Repeat([]byte("0123456789abcdef"), 16<<10) // 256 KB: several writes
	setup := func() (dir, src, target string) {
		dir = t.TempDir()
		src = filepath.Join(t.TempDir(), "src")
		if err := os.WriteFile(src, data, 0o600); err != nil {
			t.Fatal(err)
		}
		return dir, src, filepath.Join(dir, "x.bin")
	}
	t.Run("content", func(t *testing.T) {
		t.Parallel()
		dir, src, target := setup()
		if err := linkNoClobberWith(noHardLinks, nil)(src, target); err != nil {
			t.Fatal(err)
		}
		if got, err := os.ReadFile(target); err != nil || !bytes.Equal(got, data) {
			t.Fatalf("content wrong: %v", err)
		}
		if names := folderNames(t, dir); len(names) != 1 {
			t.Errorf("left in the folder: %v", names)
		}
	})
	t.Run("exists", func(t *testing.T) {
		t.Parallel()
		dir, src, target := setup()
		if err := os.WriteFile(target, []byte("mine"), 0o644); err != nil {
			t.Fatal(err)
		}
		if err := linkNoClobberWith(noHardLinks, nil)(src, target); !errors.Is(err, fs.ErrExist) {
			t.Fatalf("got %v", err)
		}
		if got, _ := os.ReadFile(target); string(got) != "mine" {
			t.Errorf("the file there was replaced: %q", got)
		}
		if names := folderNames(t, dir); len(names) != 1 {
			t.Errorf("left in the folder: %v", names)
		}
	})
	t.Run("a write that fails partway", func(t *testing.T) {
		t.Parallel()
		dir, src, target := setup()
		wrap := func(w io.Writer) io.Writer { return &partWriter{w: w, n: len(data) / 2, target: target, t: t} }
		if err := linkNoClobberWith(noHardLinks, wrap)(src, target); err == nil {
			t.Fatal("no error")
		}
		if names := folderNames(t, dir); len(names) != 0 {
			t.Errorf("left in the folder: %v", names)
		}
	})
	t.Run("renameNoReplace", func(t *testing.T) {
		t.Parallel()
		dir := t.TempDir()
		a, b := filepath.Join(dir, "a"), filepath.Join(dir, "b")
		os.WriteFile(a, []byte("a"), 0o644)
		os.WriteFile(b, []byte("b"), 0o644)
		if err := renameNoReplace(a, b); !errors.Is(err, fs.ErrExist) {
			t.Fatalf("got %v", err)
		}
		if got, _ := os.ReadFile(b); string(got) != "b" {
			t.Errorf("replaced: %q", got)
		}
		if _, err := os.Lstat(a); err != nil {
			t.Errorf("the source is gone: %v", err)
		}
		if err := renameNoReplaceChecked(a, b); !errors.Is(err, fs.ErrExist) {
			t.Fatalf("checked: %v", err)
		}
		c := filepath.Join(dir, "c")
		if err := renameNoReplace(a, c); err != nil {
			t.Fatal(err)
		}
	})
}

// A page and an attachment made where there are no hard links: whole, once.
func TestCreatesWorkWhereThereAreNoHardLinks(t *testing.T) {
	t.Parallel()
	root := t.TempDir()
	s := openAt(t, root)
	s.ops.Link = linkNoClobberWith(noHardLinks, nil)
	p := mustCreate(t, s, "", meta("title", "Doc"), "x\n")
	if got := readDisk(t, s, p.Path); got == "" {
		t.Fatal("empty page")
	}
	a, err := s.PutAssetFrom(Author{}, p.ID, "b.bin", &streamBody{n: 2 << 20}, 0, nil)
	if err != nil || !a.Created {
		t.Fatalf("%v %+v", err, a)
	}
	if got, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(a.Rel))); err != nil || !bytes.Equal(got, (&streamBody{n: 2 << 20}).bytes()) {
		t.Fatalf("the attachment: %v", err)
	}
	for _, n := range folderNames(t, filepath.Dir(filepath.Join(root, p.Path))) {
		if isTempName(n) {
			t.Errorf("temporary file left: %s", n)
		}
	}
}
