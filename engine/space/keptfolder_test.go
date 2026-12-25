package space

import (
	"errors"
	"os"
	"path/filepath"
	"testing"
)

// A folder without a page is kept by an empty file, the one hidden file a device
// may send: made, moved and deleted, it is the space's folder; made on both sides
// it is one; and with a text, or as something else, it is refused.
func TestAnApplyKeepsAFolder(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	if _, err := s.CreateFolder(Author{}, "Both"); err != nil {
		t.Fatal(err)
	}
	keep := func(dir string) ApplyFile { return ApplyFile{Path: dir + "/.gitkeep", Data: []byte{}} }
	from := func(f ApplyFile, commit, dir string) ApplyFile {
		f.Base = &ApplyBase{Commit: commit, Path: dir + "/.gitkeep", Blob: emptyBlob}
		return f
	}
	folders := func(want ...string) {
		t.Helper()
		tree, err := s.Tree()
		if err != nil {
			t.Fatal(err)
		}
		got := map[string]bool{}
		for _, f := range tree {
			got[f.Path] = f.Path != ""
		}
		for _, f := range want {
			if !got[f] {
				t.Errorf("no folder %q: %v", f, tree)
			}
			delete(got, f)
		}
		for f, is := range got {
			if is {
				t.Errorf("a folder %q", f)
			}
			if _, err := os.Stat(filepath.Join(s.Root(), f)); is && err == nil {
				t.Errorf("%q is on the disk", f)
			}
		}
	}
	apply := func(id string, fs ...ApplyFile) *ApplyResult {
		t.Helper()
		res, err := s.Apply(t.Context(), deviceBo, id, fs)
		if err != nil {
			t.Fatal(err)
		}
		if len(res.FileConflicts)+len(res.Conflicts) != 0 {
			t.Errorf("%+v", res)
		}
		return res
	}
	made := apply("made", keep("Both"), keep("New/Deep"))
	folders("Both", "New", "New/Deep")
	moved := apply("moved", from(ApplyFile{Path: "Other/.gitkeep"}, made.Commit, "New/Deep"))
	folders("Both", "Other")
	apply("gone", from(ApplyFile{Delete: true}, moved.Commit, "Other"))
	folders("Both")
	for name, f := range map[string]ApplyFile{
		"a text":              {Path: "X/.gitkeep", Data: []byte("x")},
		"of the root":         {Path: ".gitkeep", Data: []byte{}},
		"in a hidden folder":  {Path: ".x/.gitkeep", Data: []byte{}},
		"of the attachments":  {Path: "assets/.gitkeep", Data: []byte{}},
		"to another name":     from(ApplyFile{Path: "keep.txt"}, moved.Commit, "Both"),
		"another hidden file": {Path: "X/.gitignore", Data: []byte{}},
	} {
		if _, err := s.Apply(t.Context(), deviceBo, "refused", []ApplyFile{f}); !errors.Is(err, ErrApplyPath) {
			t.Errorf("%s: %v", name, err)
		}
	}
	folders("Both")
}

// The journal of a space without a repository has changes that are over until it is
// trimmed. They are in the records, and nothing is lost with it; one that is not
// over, or that cannot be read, may be.
func TestUnfinished(t *testing.T) {
	t.Parallel()
	x := `{"op":"x","tx":1,"pn":1}` + "\n" + `{"op":"p","tx":1,"p":"A.md","rev":"1"}` + "\n"
	for name, c := range map[string]struct {
		data []byte
		lost bool
	}{
		"nothing":    {nil, false},
		"made":       {[]byte(framed(x + `{"op":"a","tx":1}` + "\n")), false},
		"given up":   {[]byte(framed(x + `{"op":"k","tx":1}` + "\n")), false},
		"open":       {[]byte(framed(x)), true},
		"cut short":  {append([]byte(framed(x+`{"op":"a","tx":1}`+"\n")), "000000"...), true},
		"another is": {[]byte(framed(x + `{"op":"a","tx":7}` + "\n")), true},
	} {
		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, "pending.journal"), c.data, 0o600); err != nil {
			t.Fatal(err)
		}
		if why := Unfinished(dir); (why != "") != c.lost {
			t.Errorf("%s: %q", name, why)
		}
	}
	if why := Unfinished(filepath.Join(t.TempDir(), "none")); why != "" {
		t.Error(why)
	}
}
