package index

import (
	"testing"
	"time"
)

func editorOf(t *testing.T, x *Index, rel string) (Editor, bool) {
	t.Helper()
	e, ok, err := x.EditorOf(rel)
	if err != nil {
		t.Fatal(err)
	}
	return e, ok
}

func TestAPageHasNoEditorUntilOneIsSet(t *testing.T) {
	t.Parallel()
	m := newMem()
	m.put("a.md", pageFile("AAAAAAAAAA", "A", "", nil, "", "x\n"))
	x := openIndex(t)
	syncAll(t, x, m, false)
	if _, ok := editorOf(t, x, "a.md"); ok {
		t.Fatal("a page nobody committed has an editor")
	}
	at := time.Unix(1_700_000_000, 0).UTC()
	if err := x.SetEditors(map[string]Editor{"a.md": {Name: "暮雪", At: at}, "gone.md": {Name: "Nobody", At: at}}); err != nil {
		t.Fatal(err)
	}
	got, ok := editorOf(t, x, "a.md")
	if !ok || got.Name != "暮雪" || !got.At.Equal(at) {
		t.Fatalf("got %+v %v", got, ok)
	}
	if _, ok := editorOf(t, x, "gone.md"); ok {
		t.Fatal("an editor was made up for a path with no page")
	}
}

func TestTheEditorSurvivesARewriteAndARename(t *testing.T) {
	t.Parallel()
	m := newMem()
	m.put("a.md", pageFile("AAAAAAAAAA", "A", "", nil, "", "x\n"))
	x := openIndex(t)
	syncAll(t, x, m, false)
	at := time.Unix(1_700_000_000, 0).UTC()
	if err := x.SetEditors(map[string]Editor{"a.md": {Name: "Ann", At: at}}); err != nil {
		t.Fatal(err)
	}
	// Rewritten in place.
	m.put("a.md", pageFile("AAAAAAAAAA", "A", "", nil, "", "changed\n"))
	syncAll(t, x, m, false)
	if e, ok := editorOf(t, x, "a.md"); !ok || e.Name != "Ann" {
		t.Fatalf("after a rewrite: %+v %v", e, ok)
	}
	// Renamed: the same id at another path.
	delete(m.files, "a.md")
	m.put("dir/b.md", pageFile("AAAAAAAAAA", "A", "", nil, "", "changed\n"))
	syncAll(t, x, m, false)
	if e, ok := editorOf(t, x, "dir/b.md"); !ok || e.Name != "Ann" || !e.At.Equal(at) {
		t.Fatalf("after a rename: %+v %v", e, ok)
	}
	if _, ok := editorOf(t, x, "a.md"); ok {
		t.Fatal("the old path still has an editor")
	}
}

func TestARebuildForgetsWhereTheEditorsWereReadAndKeepsThem(t *testing.T) {
	t.Parallel()
	m := newMem()
	m.put("a.md", pageFile("AAAAAAAAAA", "A", "", nil, "", "x\n"))
	x := openIndex(t)
	syncAll(t, x, m, false)
	if err := x.SetEditors(map[string]Editor{"a.md": {Name: "Ann", At: time.Unix(1_700_000_000, 0)}}); err != nil {
		t.Fatal(err)
	}
	if err := x.SetEditorsMark("abc", "log1"); err != nil {
		t.Fatal(err)
	}
	if c, l, err := x.EditorsMark(); err != nil || c != "abc" || l != "log1" {
		t.Fatalf("mark %q %q %v", c, l, err)
	}
	syncAll(t, x, m, true)
	if e, ok := editorOf(t, x, "a.md"); !ok || e.Name != "Ann" {
		t.Fatalf("while they are read again the page names %+v", e)
	}
	if c, l, err := x.EditorsMark(); err != nil || c != "" || l != "" {
		t.Fatalf("a rebuilt index keeps the mark: %q %q %v", c, l, err)
	}
	if got, err := x.PagePaths(); err != nil || len(got) != 1 || !got["a.md"] {
		t.Fatalf("page paths %v %v", got, err)
	}
}

func TestTheVersionBeforeEditorsWasRebuilt(t *testing.T) {
	const before = 16
	if schemaVersion <= before {
		t.Fatalf("schemaVersion is %d: an index of version %d would be kept", schemaVersion, before)
	}
}
