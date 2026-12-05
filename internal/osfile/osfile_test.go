package osfile

import (
	"io"
	"os"
	"path/filepath"
	"testing"
)

// A file open for reading can be renamed over, from its own folder and from
// another, and removed; the reader reads on what it opened.
func TestAFileBeingReadCanBeReplacedAndRemoved(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	at := filepath.Join(dir, "a", "f.txt")
	if err := os.MkdirAll(filepath.Dir(at), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(at, []byte("first"), 0o644); err != nil {
		t.Fatal(err)
	}
	f, err := Open(at)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	if err := os.WriteFile(at+".new", []byte("second"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := Rename(at+".new", at); err != nil {
		t.Fatalf("replacing from the same folder: %v", err)
	}
	g, err := Open(at)
	if err != nil {
		t.Fatal(err)
	}
	defer g.Close()
	other := filepath.Join(dir, "b", "g.txt")
	if err := os.MkdirAll(filepath.Dir(other), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(other, []byte("third"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := Rename(other, at); err != nil {
		t.Fatalf("replacing from another folder: %v", err)
	}
	if b, err := ReadFile(at); err != nil || string(b) != "third" {
		t.Fatalf("%q %v", b, err)
	}
	if err := os.Remove(at); err != nil {
		t.Fatalf("removing a file being read: %v", err)
	}
	for want, r := range map[string]*os.File{"first": f, "second": g} {
		if b, err := io.ReadAll(r); err != nil || string(b) != want {
			t.Fatalf("the reader read %q %v, want %q", b, err, want)
		}
	}
	if _, err := os.Lstat(at); !os.IsNotExist(err) {
		t.Fatalf("removed, but: %v", err)
	}
}

// ReadFile reads a file whole, empty or larger than a read.
func TestReadFile(t *testing.T) {
	t.Parallel()
	dir := t.TempDir()
	for _, n := range []int{0, 1, 511, 512, 513, 1 << 20} {
		p := filepath.Join(dir, "f")
		want := make([]byte, n)
		for i := range want {
			want[i] = byte(i * 7)
		}
		if err := os.WriteFile(p, want, 0o644); err != nil {
			t.Fatal(err)
		}
		got, err := ReadFile(p)
		if err != nil || string(got) != string(want) {
			t.Fatalf("%d bytes: read %d, %v", n, len(got), err)
		}
	}
	if _, err := ReadFile(filepath.Join(dir, "none")); !os.IsNotExist(err) {
		t.Fatalf("a missing file: %v", err)
	}
}
