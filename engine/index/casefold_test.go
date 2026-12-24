package index

import (
	"testing"

	"petalbook.app/core/engine/page"
)

// foldSource is a file tree on a file system that ignores case (Windows,
// macOS): a name answers for the file whatever the case it is asked in, while
// the walk reports the one name the file has.
type foldSource struct{ *memSource }

func (f foldSource) find(rel string) (string, bool) {
	for p := range f.files {
		if page.NameKey(p) == page.NameKey(rel) {
			return p, true
		}
	}
	return "", false
}

func (f foldSource) Stat(rel string) (FileInfo, error) {
	p, ok := f.find(rel)
	if !ok {
		return FileInfo{}, ErrNotExist
	}
	fi, err := f.memSource.Stat(p)
	fi.Rel = rel // as os.Stat does: the name asked for, not the one on disk
	return fi, err
}

func (f foldSource) Read(rel string) ([]byte, error) {
	p, ok := f.find(rel)
	if !ok {
		return nil, ErrNotExist
	}
	return f.memSource.Read(p)
}

// A page renamed by case only (note.md to Note.md, as a pull does) keeps one
// row: the old name is not taken for a file written during the walk because
// a file system that ignores case finds the new file under it.
func TestARenameByCaseOnlyLeavesNoRowUnderTheOldName(t *testing.T) {
	t.Parallel()
	m := newMem()
	m.put("note.md", pageFile("6GJ5486MEM", "note", "", nil, "", "body\n"))
	src := foldSource{m}
	x := openIndex(t)
	if st := syncAll(t, x, src, false); st.Pages != 1 {
		t.Fatalf("%+v", st)
	}
	m.files["Note.md"] = m.files["note.md"] // a rename keeps the content and the time
	delete(m.files, "note.md")
	st := syncAll(t, x, src, false)
	if st.Pages != 1 || st.Problems != 0 || st.Removed != 1 {
		ps, _ := x.Problems()
		t.Fatalf("after the rename by case: %+v, problems %+v", st, ps)
	}
	// And again, as at the next start of the engine.
	if st := syncAll(t, x, src, true); st.Pages != 1 || st.Problems != 0 {
		ps, _ := x.Problems()
		t.Fatalf("after a rebuild: %+v, problems %+v", st, ps)
	}
}

// The same when the page is changed as well as renamed: the old name still
// finds the file, which is now another size.
func TestARenameByCaseWithAnEditLeavesNoRowUnderTheOldName(t *testing.T) {
	t.Parallel()
	m := newMem()
	m.put("dir/ideas.md", pageFile("6GJ5486MEN", "ideas", "", nil, "", "body\n"))
	src := foldSource{m}
	x := openIndex(t)
	syncAll(t, x, src, false)
	delete(m.files, "dir/ideas.md")
	m.put("dir/Ideas.md", pageFile("6GJ5486MEN", "Ideas", "", nil, "", "a longer body than before\n"))
	if st := syncAll(t, x, src, false); st.Pages != 1 || st.Problems != 0 || st.Removed != 1 {
		ps, _ := x.Problems()
		t.Fatalf("%+v, problems %+v", st, ps)
	}
}

// On a file system that heeds case, two names that differ only in case are two
// files: one written during the walk under the other's name keeps its row.
func TestTwoNamesThatDifferInCaseAreTwoFilesWhereCaseCounts(t *testing.T) {
	t.Parallel()
	m := newMem()
	m.put("a.md", pageFile("AAAAAAAAAA", "a", "", nil, "", "one\n"))
	m.put("A.md", pageFile("BBBBBBBBBB", "A", "", nil, "", "two!\n"))
	x := openIndex(t)
	if st := syncAll(t, x, m, false); st.Pages != 2 || st.Problems != 0 {
		t.Fatalf("%+v", st)
	}
	if st := syncAll(t, x, m, true); st.Pages != 2 || st.Problems != 0 {
		t.Fatalf("rebuild: %+v", st)
	}
}

// The same while a rebuild is under way that has still to read the old name.
func TestARenameByCaseDuringARebuildLeavesNoRowUnderTheOldName(t *testing.T) {
	t.Parallel()
	m := bigSource(20)
	m.put("z.md", pageFile("6GJ5486MEM", "z", "", nil, "", "body\n"))
	src := foldSource{m}
	x := slicedIndex(t)
	syncAll(t, x, src, false)
	done := false
	x.sliceHook = func() {
		if done {
			return
		}
		done = true
		m.files["Z.md"] = m.files["z.md"]
		delete(m.files, "z.md")
		if _, err := x.Put("Z.md", m.files["Z.md"].data, m.files["Z.md"].mtime); err != nil {
			t.Fatal(err)
		}
	}
	syncAll(t, x, src, true)
	if p := pathOf(t, x, "6GJ5486MEM"); p != "Z.md" {
		t.Fatalf("the page is at %s", p)
	}
	sameAsFresh(t, "after the rebuild", x, src, func(*Index) {})
}
