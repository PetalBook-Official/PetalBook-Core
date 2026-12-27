package filestore

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"petalbook.app/core/internal/testlink"
)

// A folder that has become a link, or a file, while nobody looked: what it leads
// to is not the space's, so nothing there is read, moved or written. The link is
// put aside and the folder is made again with what is known of it.
func TestAFolderThatIsALinkIsNotFollowed(t *testing.T) {
	t.Parallel()
	for name, seed := range map[string]func(testing.TB) *device{"owner": ownSeeded, "copy": func(t testing.TB) *device { return seeded(t) }} {
		for _, in := range []string{"link", "file"} {
			t.Run(name+" "+in, func(t *testing.T) {
				t.Parallel()
				d := seed(t).open()
				mustAll(t, update(d, idC, body("cedar by the river\n")))
				want := d.files()
				d.close()
				folder, out := filepath.Join(d.root(), "Wood"), t.TempDir()
				theirs := filepath.Join(out, "Cedar.md")
				mustAll(t, os.RemoveAll(folder), os.WriteFile(theirs, []byte("not of this space\n"), 0o644))
				if in == "link" {
					testlink.Symlink(t, out, folder)
				} else {
					mustAll(t, os.WriteFile(folder, []byte("a file in its place\n"), 0o644))
				}
				d.open()
				if fi, err := os.Lstat(folder); err != nil || !fi.IsDir() {
					t.Fatalf("the folder: %v %v", fi, err)
				}
				if err := errors.Join(same(want, d.files()), same(want, d.listed())); err != nil {
					t.Fatal(err)
				}
				mustAll(t, update(d, idC, body("cedar again\n")))
				es, err := os.ReadDir(out)
				if err != nil || len(es) != 1 {
					t.Fatalf("outside: %v %v", es, err)
				}
				if b, err := os.ReadFile(theirs); err != nil || string(b) != "not of this space\n" {
					t.Fatalf("outside: %q %v", b, err)
				}
			})
		}
	}
}
