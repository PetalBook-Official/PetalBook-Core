package space

import (
	"os"
	"path/filepath"
	"slices"
	"testing"

	"petalbook.app/core/engine/gitstore"
)

// Somebody has written a text into the file that keeps a folder. A device moves
// and deletes it with the folder. One that makes the folder too has it, and the
// text stays.
func TestAnApplyWithAFolderKeptByAText(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	text, other := []byte("keep this folder\n"), []byte("and this\n")
	write := func(data []byte, dirs ...string) string {
		t.Helper()
		for _, d := range dirs {
			if err := os.MkdirAll(filepath.Join(s.Root(), d), 0o755); err != nil {
				t.Fatal(err)
			}
			if err := os.WriteFile(filepath.Join(s.Root(), d, ".gitkeep"), data, 0o644); err != nil {
				t.Fatal(err)
			}
		}
		git(t, s.Root(), "add", "-A")
		git(t, s.Root(), "-c", "user.name=O", "-c", "user.email=o@example.com", "commit", "-qm", "outside")
		return git(t, s.Root(), "rev-parse", "HEAD")
	}
	at := write(text, "Move", "Go", "Again", "Changed", "Both")
	write(other, "Changed")
	from := func(f ApplyFile, dir string) ApplyFile {
		f.Base = &ApplyBase{Commit: at, Path: dir + "/.gitkeep", Blob: gitstore.BlobID(text)}
		return f
	}
	res, err := s.Apply(t.Context(), deviceBo, "change", []ApplyFile{
		from(ApplyFile{Path: "Moved/.gitkeep"}, "Move"),
		from(ApplyFile{Delete: true}, "Go"),
		from(ApplyFile{Path: "Again/.gitkeep", Data: []byte{}}, "Again"), // deleted, and made again
		from(ApplyFile{Path: "Changed/.gitkeep", Data: []byte{}}, "Changed"),
		{Path: "Both/.gitkeep", Data: []byte{}},
		{Path: "New/.gitkeep", Data: text}, // of a folder that was moved, as a device sends it
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(res.FileConflicts)+len(res.Conflicts) != 0 {
		t.Errorf("%+v", res)
	}
	want := map[string]string{"Moved": string(text), "Again": "", "Changed": string(other), "Both": string(text), "New": string(text)}
	kept, err := filepath.Glob(filepath.Join(s.Root(), "*", ".gitkeep*"))
	if err != nil {
		t.Fatal(err)
	}
	if len(kept) != len(want) {
		t.Errorf("%q", kept)
	}
	for dir, text := range want {
		if got, err := os.ReadFile(filepath.Join(s.Root(), dir, ".gitkeep")); err != nil || string(got) != text {
			t.Errorf("%s: %q, %v", dir, got, err)
		}
		if !slices.ContainsFunc(res.Files, func(f AppliedFile) bool {
			return f.Path == dir+"/.gitkeep" && f.Blob == gitstore.BlobID([]byte(text)) && !f.Deleted
		}) {
			t.Errorf("the answer does not say where %s is: %+v", dir, res.Files)
		}
	}
}
