package space

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"runtime"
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
			at := filepath.Join(t.TempDir(), "s")
			for _, end := range []string{"", "-kept"} {
				err := filepath.WalkDir(root+end, func(name string, e os.DirEntry, err error) error {
					// What SQLite shares between processes: Windows does not let
					// it be read, and SQLite makes it anew.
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
