package osfile

import (
	"errors"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"golang.org/x/sys/unix"
)

// What a WriteOut flushed is on the disk before a name that is given after it,
// or it fails: it never says so of nothing.
func TestWriteOutKeepsTheOrder(t *testing.T) {
	sysBarrier, sysFull, sysPlain := barrier, full, plain
	defer func() { barrier, full, plain = sysBarrier, sysFull, sysPlain }()
	dir := t.TempDir()
	file := filepath.Join(dir, "a")
	if err := os.WriteFile(file, []byte("a"), 0o644); err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{file, dir} { // the system's own
		if err := WriteOut(name); err != nil {
			t.Fatal(err)
		}
	}
	broken := errors.New("broken")
	for _, c := range []struct {
		name string
		errs []error // of one flush after the other
		want []string
		err  error
	}{
		{"barriers", []error{nil}, []string{"barrier"}, nil},
		{"one that was interrupted", []error{unix.EINTR, nil}, []string{"barrier", "barrier"}, nil},
		{"no barriers", []error{unix.ENOTSUP, nil}, []string{"barrier", "full"}, nil},
		{"no barriers, said otherwise", []error{unix.ENOTTY, nil}, []string{"barrier", "full"}, nil},
		{"no full flush either", []error{unix.EINVAL, unix.EINVAL, nil}, []string{"barrier", "full", "plain"}, nil},
		{"a disk that fails", []error{broken}, []string{"barrier"}, broken},
		{"a disk that fails after", []error{unix.EINVAL, broken}, []string{"barrier", "full"}, broken},
	} {
		var did []string
		one := func(kind string) func(*os.File) error {
			return func(*os.File) error {
				did = append(did, kind)
				return c.errs[len(did)-1]
			}
		}
		barrier, full, plain = one("barrier"), one("full"), one("plain")
		if err := WriteOut(file); !errors.Is(err, c.err) || !slices.Equal(did, c.want) {
			t.Errorf("%s: %v after %q", c.name, err, did)
		}
	}
}
