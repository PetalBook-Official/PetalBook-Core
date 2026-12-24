package space

import (
	"context"
	"errors"
	"fmt"
	"math/rand"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
)

func blobOf(text string) string { return gitstore.BlobID([]byte(text)) }

// fromCommit is the base of a file as it is in the space at its tip.
func fromCommit(t *testing.T, s *Space, p string) *ApplyBase {
	t.Helper()
	if s.rem.Load() == nil {
		if err := s.Flush(); err != nil {
			t.Fatal(err)
		}
	}
	return &ApplyBase{Commit: headOf(t, s), Path: p, Blob: blobOf(readDisk(t, s, p))}
}

func putPage(id, p, text string, base *ApplyBase) ApplyFile {
	return ApplyFile{Page: id, Path: p, Data: []byte(text), Base: base}
}

func apply(t *testing.T, s *Space, change string, files ...ApplyFile) *ApplyResult {
	t.Helper()
	res, err := s.Apply(context.Background(), deviceBo, change, files)
	if err != nil {
		t.Fatalf("%s: %v", change, err)
	}
	checkAnswer(t, s, res)
	again, err := s.Apply(context.Background(), deviceBo, change, files)
	if err != nil || !again.Repeated || again.Commit != res.Commit || again.Written != res.Written || !reflect.DeepEqual(again.Files, res.Files) {
		t.Fatalf("%s again: %v\n%+v\n%+v", change, err, again, res)
	}
	return res
}

// checkAnswer has the answer say what the commit has.
func checkAnswer(t *testing.T, s *Space, res *ApplyResult) {
	t.Helper()
	for _, f := range res.Files {
		id, err := s.cm.git.own().BlobIDAt(context.Background(), res.Commit, f.Path)
		if f.Deleted {
			if err == nil && f.Page != "" && page.Parse([]byte(git(t, s.Root(), "cat-file", "blob", id))).Meta().ID() == f.Page {
				t.Errorf("%s is said to be gone and is at %s", f.Page, f.Path)
			}
			continue
		}
		if err != nil || id != f.Blob || f.Text != nil && blobOf(string(f.Text)) != id {
			t.Errorf("the answer says %+v, the commit has %q %v", f, id, err)
		}
	}
}

func titled(id, title, body string) string { return pageText(id, title, body) }

// The path of a page is a wish. A name that is taken is not refused, and what
// has it stays; also when the space has not changed since, and when two pages
// of one change want names that differ only in case.
func TestApplyThePathIsAWish(t *testing.T) {
	t.Parallel()
	s := open(t)
	same := mustCreate(t, s, "", meta("title", "Same"), "theirs\n")
	mine := mustCreate(t, s, "", meta("title", "Mine"), "mine\n")
	writeRaw(t, s, "data.csv", "theirs\n")
	commitRaw(t, s, "a file")
	before := readDisk(t, s, "Same.md")
	base := fromCommit(t, s, "Mine.md")
	res := apply(t, s, "chg-1",
		putPage("AAAAAAAAA1", "Same.md", titled("AAAAAAAAA1", "Same", "new\n"), nil),
		putPage("AAAAAAAAA2", "n/x.md", titled("AAAAAAAAA2", "x", "small\n"), nil),
		putPage("AAAAAAAAA3", "N/X.md", titled("AAAAAAAAA3", "X", "large\n"), nil),
		ApplyFile{Page: mine.ID, Path: "SAME.md", Base: base},
		ApplyFile{Path: "DATA.csv", Data: []byte("mine\n")})
	var at []string
	for _, f := range res.Files {
		at = append(at, f.Path)
	}
	if want := []string{"Same 3.md", "N/x 2.md", "N/X.md", "SAME 2.md", "DATA 2.csv"}; !slices.Equal(at, want) {
		t.Errorf("the files are at %q", at)
	}
	if readDisk(t, s, "Same.md") != before || readDisk(t, s, "data.csv") != "theirs\n" {
		t.Error("what had the name was changed")
	}
	ids := idsAt(t, s)
	if len(ids) != 5 || ids[same.ID] != "Same.md" || exists(s, "Mine.md") {
		t.Errorf("the pages are at %v", ids)
	}
	applied(t, s)
}

// The files of one change come from different commits: an edit, a move and two
// pages that trade their names, and a new page where one of them was.
func TestApplyFilesFromSeveralCommits(t *testing.T) {
	t.Parallel()
	for _, remote := range []bool{false, true} {
		t.Run(fmt.Sprintf("remote %v", remote), func(t *testing.T) {
			t.Parallel()
			var s *Space
			if remote {
				s = newRemoteSpace(t).s
			} else {
				s = open(t)
			}
			a := mustCreate(t, s, "", meta("title", "Alpha"), lines)
			ba, ta := fromCommit(t, s, a.Path), readDisk(t, s, a.Path)
			setBody(t, s, a.ID, func(b string) string { return strings.Replace(b, "one\n", "ONE\n", 1) })
			x := mustCreate(t, s, "", meta("title", "X"), "x\n")
			bx := fromCommit(t, s, x.Path)
			y := mustCreate(t, s, "", meta("title", "Y"), "y\n")
			by, ty := fromCommit(t, s, y.Path), readDisk(t, s, y.Path)
			m := mustCreate(t, s, "", meta("title", "Moved"), "m\n")
			bm := fromCommit(t, s, m.Path)
			setBody(t, s, x.ID, func(b string) string { return b + "server\n" })
			res := apply(t, s, "chg-1",
				putPage(a.ID, a.Path, strings.Replace(ta, "eight\n", "EIGHT\n", 1), ba),
				ApplyFile{Page: x.ID, Path: "Y.md", Base: bx},
				putPage(y.ID, "X.md", ty+"device\n", by),
				ApplyFile{Page: m.ID, Path: "Sub/Moved.md", Base: bm},
				putPage("AAAAAAAAA1", "Moved.md", titled("AAAAAAAAA1", "Moved", "new\n"), nil))
			if len(res.Conflicts) != 0 {
				t.Errorf("%+v", res.Conflicts)
			}
			if at := idsAt(t, s); at[x.ID] != "Y.md" || at[y.ID] != "X.md" || at[m.ID] != "Sub/Moved.md" || at["AAAAAAAAA1"] != "Moved.md" || at[a.ID] != "Alpha.md" {
				t.Errorf("the pages are at %v", at)
			}
			if b := bodyOf(t, s, a.ID); !strings.HasPrefix(b, "ONE\n") || !strings.HasSuffix(b, "EIGHT\n") {
				t.Errorf("%q", b)
			}
			if bodyOf(t, s, x.ID) != "x\nserver\n" || bodyOf(t, s, y.ID) != "y\ndevice\n" {
				t.Errorf("%q %q", bodyOf(t, s, x.ID), bodyOf(t, s, y.ID))
			}
			// The page that only moved was changed by others: the answer has its text.
			if f := res.Files[1]; !strings.Contains(string(f.Text), "server\n") || res.Files[2].Text != nil {
				t.Errorf("%+v", res.Files)
			}
			applied(t, s)
		})
	}
}

// Typed while the answer was on its way: the page comes from the change before,
// which was merged, so no commit has what the device sent. What others took back
// in the meantime does not come back; from the old base it does, which is why
// that is not the way (the second half shows what is avoided).
func TestApplyOnAChangeThatWasMerged(t *testing.T) {
	t.Parallel()
	for _, old := range []bool{false, true} {
		s := open(t)
		a := mustCreate(t, s, "", meta("title", "Alpha"), lines)
		base, text := fromCommit(t, s, a.Path), readDisk(t, s, a.Path)
		setBody(t, s, a.ID, func(b string) string { return strings.Replace(b, "one\n", "ONE\n", 1) })
		sent := strings.Replace(text, "eight\n", "eight\ndevice\n", 1)
		first := apply(t, s, "chg-1", putPage(a.ID, a.Path, sent, base))
		setBody(t, s, a.ID, func(b string) string { return strings.Replace(b, "device\n", "", 1) })
		b := &ApplyBase{Change: "chg-1", Commit: first.Commit, Path: a.Path, Content: []byte(sent)}
		if old {
			b = base
		}
		res := apply(t, s, "chg-2", putPage(a.ID, a.Path, strings.Replace(sent, "four\n", "four\nmore\n", 1), b))
		want := "ONE\ntwo\nthree\nfour\nmore\nfive\nsix\nseven\neight\n"
		if old {
			want += "device\n"
		}
		if got := bodyOf(t, s, a.ID); got != want || len(res.Conflicts) != 0 {
			t.Errorf("old base %v: %q %+v", old, got, res.Conflicts)
		}
		applied(t, s)
	}
}

// A new page got a number because its name was taken. Typed on, moved or
// deleted before the device knew: the number is nobody's move.
func TestApplyOnAChangeThatGaveANumber(t *testing.T) {
	t.Parallel()
	for name, c := range map[string]struct {
		next  func(ApplyFile, string) ApplyFile
		space func(*testing.T, *Space)
		want  string
		body  string
	}{
		"typed on": {func(f ApplyFile, text string) ApplyFile { f.Data = []byte(text + "more\n"); return f }, nil, "Same 2.md", "new\nmore\n"},
		"moved":    {func(f ApplyFile, _ string) ApplyFile { f.Path = "Sub/Same.md"; return f }, nil, "Sub/Same.md", "new\n"},
		"deleted":  {func(f ApplyFile, _ string) ApplyFile { f.Delete = true; return f }, nil, "", ""},
		"deleted, and others wrote in it": {func(f ApplyFile, _ string) ApplyFile { f.Delete = true; return f },
			func(t *testing.T, s *Space) {
				setBody(t, s, "AAAAAAAAA1", func(b string) string { return b + "theirs\n" })
			}, "Same 2.md", "new\ntheirs\n"},
		"moved, and others moved it": {func(f ApplyFile, _ string) ApplyFile { f.Path = "Sub/Same.md"; return f },
			func(t *testing.T, s *Space) {
				if _, err := s.Move(Author{}, "AAAAAAAAA1", "Else"); err != nil {
					t.Fatal(err)
				}
			}, "Else/Same.md", "new\n"},
		"typed on, and others deleted it": {func(f ApplyFile, text string) ApplyFile { f.Data = []byte(text + "more\n"); return f },
			func(t *testing.T, s *Space) {
				if err := s.Delete(Author{}, "AAAAAAAAA1"); err != nil {
					t.Fatal(err)
				}
			}, "Same 2.md", "new\nmore\n"},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s := open(t)
			mustCreate(t, s, "", meta("title", "Same"), "theirs\n")
			fromCommit(t, s, "Same.md")
			text := titled("AAAAAAAAA1", "Same", "new\n")
			res := apply(t, s, "chg-1", putPage("AAAAAAAAA1", "Same.md", text, nil))
			if res.Files[0].Path != "Same 2.md" {
				t.Fatalf("%+v", res.Files)
			}
			if c.space != nil {
				c.space(t, s)
			}
			b := &ApplyBase{Change: "chg-1", Commit: res.Commit, Path: "Same.md", Content: []byte(text)}
			apply(t, s, "chg-2", c.next(ApplyFile{Page: "AAAAAAAAA1", Path: "Same.md", Base: b}, text))
			if at := idsAt(t, s); at["AAAAAAAAA1"] != c.want {
				t.Fatalf("the pages are at %v", at)
			}
			if c.want != "" && bodyOf(t, s, "AAAAAAAAA1") != c.body {
				t.Errorf("%q", bodyOf(t, s, "AAAAAAAAA1"))
			}
			applied(t, s)
		})
	}
}

// A base the space cannot use: nothing is written, and every such page is named
// at once.
func TestApplyNamesAllBasesItCannotUse(t *testing.T) {
	t.Parallel()
	for _, remote := range []bool{false, true} {
		t.Run(fmt.Sprintf("remote %v", remote), func(t *testing.T) {
			t.Parallel()
			var s *Space
			if remote {
				s = newRemoteSpace(t).s
			} else {
				s = open(t)
			}
			var pages []*Page
			for i := range 6 {
				pages = append(pages, mustCreate(t, s, "", meta("title", fmt.Sprintf("P%d", i)), "a\n"))
			}
			edit := func(i int) (ApplyFile, *ApplyBase) {
				b := fromCommit(t, s, pages[i].Path)
				return putPage(pages[i].ID, pages[i].Path, readDisk(t, s, pages[i].Path)+"device\n", b), b
			}
			good, _ := edit(0)
			gone, b := edit(1)
			b.Commit = strings.Repeat("a", 40)
			beside, b := edit(2)
			b.Commit = git(t, s.Root(), "-c", "user.name=x", "-c", "user.email=x@example.test", "commit-tree", "-m", "side", "HEAD^{tree}")
			other, b := edit(3)
			b.Blob = blobOf("other")
			elsewhere, b := edit(4)
			b.Path = "Else.md"
			unnamed, b := edit(5)
			b.Change, b.Content, b.Blob = "never", []byte(readDisk(t, s, pages[5].Path)), ""
			fresh := putPage("AAAAAAAAA1", "New.md", titled("AAAAAAAAA1", "New", "n\n"), nil)
			before := snapshot(t, s)
			names := func(files ...ApplyFile) []string {
				t.Helper()
				_, err := s.Apply(context.Background(), deviceBo, "chg-1", files)
				var be *BasesError
				if !errors.As(err, &be) || !errors.Is(err, ErrBaseUnknown) {
					t.Fatalf("%v", err)
				}
				var ids []string
				for _, f := range be.Files {
					ids = append(ids, f.Page)
				}
				if after := snapshot(t, s); !reflect.DeepEqual(before, after) {
					t.Fatalf("something changed:\n%+v\n%+v", before, after)
				}
				return ids
			}
			if got, want := names(good, gone, fresh, beside, other, elsewhere, unnamed), []string{pages[1].ID, pages[2].ID, pages[3].ID, pages[4].ID, pages[5].ID}; !slices.Equal(got, want) {
				t.Errorf("named %v, not %v", got, want)
			}
			if got := names(good, beside, fresh); !slices.Equal(got, []string{pages[2].ID}) {
				t.Errorf("named %v", got)
			}
			// The rest goes under another id.
			apply(t, s, "chg-2", good, fresh)
			applied(t, s)
		})
	}
}

// The text of a page whose base was lost goes as a page that names the first as
// what it is a copy of. The original stays, and sent twice it is there once.
func TestApplyAPageThatIsACopy(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	fromCommit(t, s, a.Path)
	id := merge.CopyID(merge.Page{Data: []byte(titled(a.ID, "Alpha", "mine\n"))})
	text := "---\nid: " + id + "\ntitle: Alpha (conflict copy)\n" + page.ConflictOfKey + ": " + a.ID + "\n---\nmine\n"
	f := putPage(id, "Alpha (conflict copy).md", text, nil)
	apply(t, s, "chg-1", f)
	res := apply(t, s, "chg-2", f)
	if at := idsAt(t, s); len(at) != 2 || at[id] != f.Path || res.Files[0].Path != f.Path || len(res.Conflicts) != 0 {
		t.Errorf("%v %+v", at, res)
	}
	if bodyOf(t, s, a.ID) != "a\n" {
		t.Error("the original changed")
	}
	applied(t, s)
}

// A new page under an id the space has already, with another text: both stay.
func TestApplyANewPageUnderAKnownID(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "theirs\n")
	fromCommit(t, s, a.Path)
	res := apply(t, s, "chg-1", putPage(a.ID, "Else.md", titled(a.ID, "Alpha", "mine\n"), nil))
	all := strings.Join(slices.Collect(func(yield func(string) bool) {
		for _, c := range files(t, s) {
			if !yield(c) {
				return
			}
		}
	}), "")
	if bodyOf(t, s, a.ID) != "theirs\n" || !strings.Contains(all, "mine\n") || len(res.Conflicts) == 0 {
		t.Errorf("%+v\n%s", res, all)
	}
	applied(t, s)
}

// Files that are not pages are known by their paths; a move is one file too.
func TestApplyMovesOtherFiles(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	for _, n := range []string{"plain", "edited", "server", "both", "gone", "x", "y"} {
		writeRaw(t, s, n+".csv", n+"\n")
	}
	commitRaw(t, s, "files")
	base := map[string]*ApplyBase{}
	for _, n := range []string{"plain", "edited", "server", "both", "gone", "x", "y"} {
		base[n] = fromCommit(t, s, n+".csv")
	}
	writeRaw(t, s, "server.csv", "theirs\n")
	writeRaw(t, s, "both.csv", "theirs\n")
	os.Remove(filepath.Join(s.Root(), "gone.csv"))
	git(t, s.Root(), "add", "-A")
	gitO(t, s.Root(), "commit", "-qm", "theirs")
	res := apply(t, s, "chg-1",
		ApplyFile{Path: "Sub/plain.csv", Base: base["plain"]},
		ApplyFile{Path: "Sub/edited.csv", Data: []byte("mine\n"), Base: base["edited"]},
		ApplyFile{Path: "Sub/server.csv", Base: base["server"]},
		ApplyFile{Path: "Sub/both.csv", Data: []byte("mine\n"), Base: base["both"]},
		ApplyFile{Path: "Sub/gone.csv", Base: base["gone"]},
		ApplyFile{Path: "y.csv", Base: base["x"]},
		ApplyFile{Path: "x.csv", Base: base["y"]})
	got := files(t, s)
	for p, want := range map[string]string{"Sub/plain.csv": "plain\n", "Sub/edited.csv": "mine\n", "Sub/server.csv": "theirs\n", "both.csv": "theirs\n",
		"Sub/both.csv": "mine\n", "Sub/gone.csv": "gone\n", "y.csv": "x\n", "x.csv": "y\n", "plain.csv": "", "edited.csv": "", "server.csv": ""} {
		if got[p] != want {
			t.Errorf("%s is %q, not %q", p, got[p], want)
		}
	}
	if len(res.FileConflicts) != 1 || res.FileConflicts[0] != (FileConflict{Path: "both.csv", CopyPath: "Sub/both.csv"}) {
		t.Errorf("%+v", res.FileConflicts)
	}
	applied(t, s)
}

// Somebody made the device's very edit in the files by hand, and it is not
// committed yet: the commit that the answer names has it.
func TestApplyWhatIsOnDiskAlready(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	base, text := fromCommit(t, s, a.Path), readDisk(t, s, a.Path)+"device\n"
	writeRaw(t, s, a.Path, text)
	res, err := s.Apply(context.Background(), deviceBo, "chg-1", []ApplyFile{putPage(a.ID, a.Path, text, base)})
	if err != nil || res.Files[0].Blob != blobOf(text) || res.Files[0].Text != nil {
		t.Fatalf("%+v %v", res, err)
	}
	checkAnswer(t, s, res)
	applied(t, s)
}

// The answer to a repeated change is the first one, whatever became of the
// pages since.
func TestApplyAnswersTheSameLater(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), lines)
	b := mustCreate(t, s, "", meta("title", "Beta"), lines)
	c := mustCreate(t, s, "", meta("title", "Gamma"), "c\n")
	e := mustCreate(t, s, "", meta("title", "Empty"), "e\n")
	d := goAway(t, s)
	setBody(t, s, a.ID, func(b string) string { return strings.Replace(b, "two\n", "theirs\n", 1) })
	if _, err := s.Move(Author{}, b.ID, "Sub"); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(Author{}, e.ID); err != nil {
		t.Fatal(err)
	}
	d.edit(t, a.Path, "two\n", "mine\n")
	d.edit(t, e.Path, "e\n", "mine\n")
	files := d.changes()
	// Deleted by the device, moved by others: it stays where they have it.
	files = append(files, ApplyFile{Page: b.ID, Delete: true, Base: &ApplyBase{Commit: d.base, Path: b.Path, Blob: blobOf(d.was[b.Path])}},
		ApplyFile{Page: c.ID, Delete: true, Base: &ApplyBase{Commit: d.base, Path: c.Path, Blob: blobOf(d.was[c.Path])}})
	first := apply(t, s, "chg-1", files...)
	for _, id := range []string{a.ID, b.ID, e.ID} {
		if _, err := s.Move(Author{}, id, "Far"); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Delete(Author{}, a.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	again, err := s.Apply(context.Background(), deviceBo, "chg-1", files)
	if err != nil || !again.Repeated || !reflect.DeepEqual(again.Files, first.Files) {
		t.Fatalf("%v\n%+v\n%+v", err, again.Files, first.Files)
	}
	if len(again.Conflicts) != 1 || again.Conflicts[0].CopyID != first.Conflicts[0].CopyID || again.Conflicts[0].CopyPath != first.Conflicts[0].CopyPath {
		t.Errorf("%+v, first %+v", again.Conflicts, first.Conflicts)
	}
}

// A change that writes nothing, in a space that follows a remote: its commit is
// pushed, and found.
func TestApplyOfNothingInASpaceThatFollowsARemote(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	a := mustCreate(t, f.s, "", meta("title", "Alpha"), "a\n")
	base := fromCommit(t, f.s, a.Path)
	setBody(t, f.s, a.ID, func(string) string { return "b\n" })
	res := apply(t, f.s, "chg-1", putPage(a.ID, a.Path, readDisk(t, f.s, a.Path), base))
	if res.Commit != f.tip() || res.Written != 0 {
		t.Errorf("%+v, the remote is at %s", res, f.tip())
	}
	f.net.setDown(true)
	if _, err := f.s.Apply(context.Background(), deviceBo, "chg-2", []ApplyFile{putPage(a.ID, a.Path, readDisk(t, f.s, a.Path), base)}); err == nil {
		t.Error("applied without a push")
	}
	f.net.setDown(false)
	applied(t, f.s)
}

func TestFilesOfPaths(t *testing.T) {
	t.Parallel()
	c := func(p, was, wasID, now, id string) PathChange {
		f := PathChange{File: ApplyFile{Path: p, Page: id, Delete: now == ""}, WasBlob: was, WasPage: wasID}
		if now != "" {
			f.File.Data = []byte(now)
		}
		return f
	}
	show := func(fs []ApplyFile) (out []string) {
		for _, f := range fs {
			base := "new"
			if f.Base != nil {
				base = f.Base.Path + "@" + f.Base.Blob
			}
			if f.Delete {
				out = append(out, fmt.Sprintf("%s gone, %s", f.Page, base))
			} else {
				out = append(out, fmt.Sprintf("%s %s=%s, %s", f.Page, f.Path, f.Data, base))
			}
		}
		return out
	}
	for name, k := range map[string]struct {
		in   []PathChange
		want []string
	}{
		"an edit":                 {[]PathChange{c("a.md", "1", "A", "2", "A")}, []string{"A a.md=2, a.md@1"}},
		"a move":                  {[]PathChange{c("a.md", "1", "A", "", ""), c("b.md", "", "", "1", "A")}, []string{"A b.md=1, a.md@1"}},
		"a trade":                 {[]PathChange{c("a.md", "1", "A", "2", "B"), c("b.md", "2", "B", "1", "A")}, []string{"B a.md=2, b.md@2", "A b.md=1, a.md@1"}},
		"another page in place":   {[]PathChange{c("a.md", "1", "A", "2", "B")}, []string{"A gone, a.md@1", "B a.md=2, new"}},
		"it got an id":            {[]PathChange{c("a.md", "1", "", "2", "A")}, []string{"A a.md=2, a.md@1"}},
		"no id, gone":             {[]PathChange{c("a.md", "1", "", "", "")}, []string{" gone, a.md@1"}},
		"two of one id, one goes": {[]PathChange{c("a.md", "1", "A", "", ""), c("b.md", "2", "A", "3", "A")}, []string{" gone, a.md@1", "A b.md=3, b.md@2"}},
		"two of one id go":        {[]PathChange{c("a.md", "1", "A", "", ""), c("b.md", "2", "A", "", "")}, []string{"A gone, a.md@1", " gone, b.md@2"}},
		"other files":             {[]PathChange{c("a.csv", "1", "", "2", ""), c("b.csv", "1", "", "", ""), c("c.csv", "", "", "1", "")}, []string{" a.csv=2, a.csv@1", " gone, b.csv@1", " c.csv=1, new"}},
	} {
		if got := show(FilesOfPaths("c", k.in)); !slices.Equal(got, k.want) {
			t.Errorf("%s: %q, not %q", name, got, k.want)
		}
	}
}

// phoneCopy is what a phone knows of a page: what it holds, and where that came
// from.
type phoneCopy struct {
	path, text string // as the phone has it, text "" for a deleted page
	base       *ApplyBase
	was        string // the text at base
}

// A phone that takes in some pages and not others, types while its answers are
// on their way or lost, and writes next to people who write, move, delete and
// take back: no line anybody wrote is lost but by somebody's deletion of it, and
// no line that was taken back returns.
func TestApplyFromAPhoneRandomly(t *testing.T) {
	t.Parallel()
	for seed := int64(1); seed <= 6; seed++ {
		t.Run(fmt.Sprint(seed), func(t *testing.T) {
			t.Parallel()
			rnd := rand.New(rand.NewSource(seed))
			s := open(t)
			var ids []string
			for i := range 5 {
				ids = append(ids, mustCreate(t, s, []string{"", "Sub"}[i%2], meta("title", fmt.Sprintf("P%d", i)), lines).ID)
			}
			phone := map[string]*phoneCopy{}
			takeIn := func(id string) {
				if c := phone[id]; c != nil && (c.base == nil || c.text != c.was || c.path != c.base.Path) {
					return // unsent text is left alone
				}
				p, ok := idsAt(t, s)[id]
				if !ok {
					delete(phone, id)
					return
				}
				b := fromCommit(t, s, p)
				text := readDisk(t, s, p)
				phone[id] = &phoneCopy{path: p, text: text, base: b, was: text}
			}
			for _, id := range ids {
				takeIn(id)
			}
			alive, back := map[string]bool{}, map[string]bool{}
			mark := 0
			put := func(text, who string) string {
				mark++
				m := fmt.Sprintf("%s-%d", who, mark)
				alive[m] = true
				head, body, _ := strings.Cut(text, "\n---\n")
				ls := strings.SplitAfter(body, "\n")
				i := rnd.Intn(len(ls))
				return head + "\n---\n" + strings.Join(ls[:i], "") + m + "\n" + strings.Join(ls[i:], "")
			}
			type out struct {
				change string
				files  []ApplyFile
				sent   map[string]phoneCopy
			}
			var on *out
			typeSome := func() {
				for range 1 + rnd.Intn(3) {
					id := ids[rnd.Intn(len(ids))]
					c := phone[id]
					switch {
					case rnd.Intn(5) == 0:
						id = fmt.Sprintf("N%09d", mark)
						ids = append(ids, id)
						phone[id] = &phoneCopy{path: []string{"New.md", "new.md", "Sub/P1.md"}[rnd.Intn(3)], text: put(titled(id, "New", ""), "dev")}
					case c == nil || c.text == "":
					case rnd.Intn(4) == 0:
						c.path = []string{"", "Sub/", "Else/"}[rnd.Intn(3)] + filepath.Base(c.path)
					default:
						c.text = put(c.text, "dev")
					}
				}
			}
			for round := range 12 {
				typeSome()
				at := idsAt(t, s)
				for range rnd.Intn(4) {
					id := ids[rnd.Intn(len(ids))]
					if at[id] == "" {
						continue
					}
					switch rnd.Intn(5) {
					case 0:
						if _, err := s.Move(Author{}, id, []string{"", "Sub", "Srv"}[rnd.Intn(3)]); err != nil {
							t.Fatal(err)
						}
					case 1: // takes back a line the device wrote
						setBody(t, s, id, func(b string) string {
							for m := range alive {
								if strings.HasPrefix(m, "dev") && strings.Contains(b, m+"\n") {
									delete(alive, m)
									back[m] = true
									return strings.Replace(b, m+"\n", "", 1)
								}
							}
							return b
						})
					default:
						setBody(t, s, id, func(b string) string {
							_, b, _ = strings.Cut(put("\n---\n"+b, "srv"), "\n---\n")
							return b
						})
					}
				}
				if on == nil {
					on = &out{change: fmt.Sprintf("c-%d", round), sent: map[string]phoneCopy{}}
					for _, id := range ids {
						c := phone[id]
						if c == nil || c.base != nil && c.text == c.was && c.path == c.base.Path {
							continue
						}
						f := ApplyFile{Page: id, Path: c.path, Base: c.base}
						if c.base == nil || c.text != c.was {
							f.Data = []byte(c.text)
						}
						on.files = append(on.files, f)
						on.sent[id] = *c
					}
				}
				res, err := s.Apply(context.Background(), deviceBo, on.change, on.files)
				if err != nil {
					t.Fatalf("round %d: %v", round, err)
				}
				checkAnswer(t, s, res)
				typeSome()
				if rnd.Intn(3) > 0 { // the answer comes
					for _, f := range res.Files {
						c, sent := phone[f.Page], on.sent[f.Page]
						if c.text == sent.text && c.path == sent.path {
							text := string(f.Text)
							if f.Text == nil {
								text = sent.text
							}
							if f.Deleted {
								delete(phone, f.Page)
								continue
							}
							phone[f.Page] = &phoneCopy{path: f.Path, text: text, was: text, base: &ApplyBase{Commit: res.Commit, Path: f.Path, Blob: f.Blob}}
							continue
						}
						c.base = &ApplyBase{Change: on.change, Commit: res.Commit, Path: sent.path, Content: []byte(sent.text)}
						c.was = sent.text
					}
					on = nil
				}
				for _, id := range ids {
					if rnd.Intn(3) == 0 && (on == nil || on.sent[id].text == "") {
						takeIn(id)
					}
				}
				all := ""
				for _, c := range files(t, s) {
					all += c
				}
				unsent := ""
				for _, c := range phone {
					unsent += c.text
				}
				for m := range alive {
					if !strings.Contains(all, m+"\n") && !strings.Contains(unsent, m+"\n") {
						t.Fatalf("round %d: %s is lost", round, m)
					}
				}
				for id, p := range idsAt(t, s) {
					text := readDisk(t, s, p)
					for m := range back {
						if strings.Contains(text, m+"\n") && page.Parse([]byte(text)).Meta().String(page.ConflictOfKey) == "" {
							t.Fatalf("round %d: %s came back in %s", round, m, id)
						}
					}
				}
			}
			applied(t, s)
		})
	}
}
