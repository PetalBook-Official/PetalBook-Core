package space

import (
	"errors"
	"reflect"
	"testing"
)

// Where the server keeps the settings, a change that would write them is refused
// as a whole, before anything is touched, whatever way it comes.
func TestWhatTheServerKeepsIsNotChangedHere(t *testing.T) {
	t.Parallel()
	needGit(t)
	root := t.TempDir()
	s := openAt(t, root)
	p := mustCreate(t, s, "Pinned/In", meta("title", "One", "tags", []any{"red"}), "x\n")
	q := mustCreate(t, s, "Pinned/In", meta("title", "Three"), "x\n")
	mustCreate(t, s, "Plain", meta("title", "Two"), "[One](../Pinned/In/One.md)\n")
	if _, err := s.PinPage(Author{}, "Pinned/In", p.ID, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.SetTagColor(Author{}, "red", "red"); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s = openAt(t, root, func(o *Options) { o.ServerKeeps = true })
	before := snapshot(t, s)
	for name, f := range map[string]func() error{
		"move":       func() error { _, err := s.MoveFolder(Author{}, "Pinned/In", "New/There"); return err },
		"move above": func() error { _, err := s.MoveFolder(Author{}, "Pinned", "New/There"); return err },
		"delete":     func() error { _, err := s.DeleteFolder(Author{}, "Pinned", true); return err },
		"pin":        func() error { _, err := s.PinPage(Author{}, "Pinned/In", q.ID, ""); return err },
		"color":      func() error { return s.SetTagColor(Author{}, "red", "blue") },
		"tag": func() error {
			_, err := s.ChangeTag(Author{}, TagChange{From: "red", To: "blue", Pages: 1})
			return err
		},
		"preferences": func() error { return s.WritePrefs(Author{}, func(m map[string]any) bool { m["a"] = "b"; return true }) },
	} {
		if err := f(); !errors.Is(err, ErrServerKeeps) {
			t.Errorf("%s: %v", name, err)
		}
		if after := snapshot(t, s); !reflect.DeepEqual(before, after) {
			t.Fatalf("%s changed something:\n%+v\n%+v", name, before, after)
		}
	}
	if _, err := s.MoveFolder(Author{}, "Plain", "New/There"); err != nil {
		t.Error(err)
	}
	if _, err := s.DeleteFolder(Author{}, "New", true); err != nil {
		t.Error(err)
	}
}
