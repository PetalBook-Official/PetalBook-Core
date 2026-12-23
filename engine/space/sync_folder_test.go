package space

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
)

// filesAt is every file of a commit: mode, blob id and path.
func filesAt(t *testing.T, s *Space, commit string) []string {
	t.Helper()
	return strings.Split(git(t, s.Root(), "ls-tree", "-r", "-z", commit), "\x00")
}

// noFileIsAFolder fails when a page id is there twice, or a path of the tree is
// also a folder of it in some case.
func noFileIsAFolder(t *testing.T, s *Space) {
	t.Helper()
	ids, isFile := map[string]string{}, map[string]string{}
	fs := files(t, s)
	for p, text := range fs {
		isFile[page.NameKey(p)] = p
		if id := page.Parse([]byte(text)).Meta().ID(); id != "" && isPagePath(p) {
			if q := ids[id]; q != "" {
				t.Errorf("%s and %s have the same id", p, q)
			}
			ids[id] = p
		}
	}
	for p := range fs {
		for d := filepath.ToSlash(filepath.Dir(p)); d != "."; d = filepath.ToSlash(filepath.Dir(d)) {
			if q := isFile[page.NameKey(d)]; q != "" {
				t.Errorf("%s is a file and the folder of %s", q, p)
			}
		}
	}
}

// commitIndexed is commitRaw for a space that has seen the files.
func commitIndexed(t *testing.T, s *Space, msg string) {
	t.Helper()
	commitRaw(t, s, msg)
	if _, err := s.idx.Sync(s.src, false); err != nil {
		t.Fatal(err)
	}
}

func rm(t *testing.T, s *Space, rel string) {
	t.Helper()
	if err := os.RemoveAll(filepath.Join(s.Root(), filepath.FromSlash(rel))); err != nil {
		t.Fatal(err)
	}
}

const (
	rawID1 = "01JFMF0001"
	rawID2 = "01JFMF0002"
)

func copyName(p, text string) string { return conflictFilePath(p, gitstore.BlobID([]byte(text))) }

type folderCase struct {
	name       string
	base       map[string]string
	one, other func(t *testing.T, s *Space)
	want       map[string]string // the files that are not the space's own
	page       bool              // what moves aside is a page
	from       string            // the name that is a folder
}

func folderCases() []folderCase {
	write := func(kv ...string) func(*testing.T, *Space) {
		return func(t *testing.T, s *Space) {
			for i := 0; i < len(kv); i += 2 {
				writeRaw(t, s, kv[i], kv[i+1])
			}
		}
	}
	replace := func(gone string, kv ...string) func(*testing.T, *Space) {
		return func(t *testing.T, s *Space) {
			rm(t, s, gone)
			write(kv...)(t, s)
		}
	}
	pg := rawPage(rawID1, "n", "mine\n")
	edited := rawPage(rawID2, "c", "edited\n")
	return []folderCase{
		{name: "a folder becomes a file, a file in it is edited",
			base: map[string]string{"d/a.txt": "a\n", "d/c.txt": "c\n"},
			one:  replace("d", "d", "file\n"), other: write("d/c.txt", "edited\n"),
			want: map[string]string{copyName("d", "file\n"): "file\n", "d/c.txt": "edited\n"}, from: "d"},
		{name: "a folder becomes a file, a page in it is edited",
			base: map[string]string{"d/c.md": rawPage(rawID2, "c", "c\n")},
			one:  replace("d", "d", "file\n"), other: write("d/c.md", edited),
			want: map[string]string{copyName("d", "file\n"): "file\n", "d/c.md": edited}, from: "d"},
		{name: "a file and a folder are added",
			one: write("n", "mine\n"), other: write("n/in.txt", "in\n"),
			want: map[string]string{copyName("n", "mine\n"): "mine\n", "n/in.txt": "in\n"}, from: "n"},
		{name: "a page and a folder are added",
			one: write("n.md", pg), other: write("n.md/in.txt", "in\n"),
			want: map[string]string{"n (conflict copy).md": pg, "n.md/in.txt": "in\n"}, page: true, from: "n.md"},
		{name: "a page and a folder with a page are added",
			one: write("n.md", pg), other: write("n.md/in.md", edited),
			want: map[string]string{"n (conflict copy).md": pg, "n.md/in.md": edited}, page: true, from: "n.md"},
		{name: "deep in folders",
			base: map[string]string{"x/d/e/f/c.txt": "c\n", "x/d/k.txt": "k\n"},
			one:  replace("x/d", "x/d", "file\n"), other: write("x/d/e/f/c.txt", "edited\n"),
			want: map[string]string{copyName("x/d", "file\n"): "file\n", "x/d/e/f/c.txt": "edited\n"}, from: "x/d"},
		{name: "a file that is edited becomes a folder",
			base: map[string]string{"n.txt": "n\n"},
			one:  write("n.txt", "edited\n"), other: replace("n.txt", "n.txt/in.txt", "in\n"),
			want: map[string]string{copyName("n.txt", "edited\n"): "edited\n", "n.txt/in.txt": "in\n"}, from: "n.txt"},
		{name: "a page that is edited becomes a folder",
			base: map[string]string{"n.md": rawPage(rawID1, "n", "n\n")},
			one:  write("n.md", pg), other: replace("n.md", "n.md/in.txt", "in\n"),
			want: map[string]string{"n (conflict copy).md": pg, "n.md/in.txt": "in\n"}, page: true, from: "n.md"},
		{name: "a file is renamed to the name of a new folder",
			base: map[string]string{"old.txt": "old\n"},
			one:  replace("old.txt", "n", "old\n"), other: write("n/in.txt", "in\n"),
			want: map[string]string{copyName("n", "old\n"): "old\n", "n/in.txt": "in\n"}, from: "n"},
		{name: "a page is renamed to the name of a new folder and edited",
			base: map[string]string{"old.md": rawPage(rawID1, "n", "n\n")},
			one:  replace("old.md", "n.md", rawPage(rawID1, "n", "n\n")),
			other: func(t *testing.T, s *Space) {
				write("old.md", pg, "n.md/in.txt", "in\n")(t, s)
			},
			want: map[string]string{"n (conflict copy).md": pg, "n.md/in.txt": "in\n"}, page: true, from: "n.md"},
		{name: "a page is moved into a folder of the name of a file",
			base: map[string]string{"p.md": pg},
			one:  replace("p.md", "n/p.md", pg), other: write("n", "file\n"),
			want: map[string]string{copyName("n", "file\n"): "file\n", "n/p.md": pg}, from: "n"},
		{name: "what one side deleted and the other left stays deleted",
			base: map[string]string{"d/a.txt": "a\n", "d/c.txt": "c\n"},
			one:  replace("d", "d", "file\n"), other: write("else.txt", "e\n"),
			want: map[string]string{"d": "file\n", "else.txt": "e\n"}},
		{name: "a folder with a page that one side deleted stays deleted",
			base: map[string]string{"d/c.md": edited, "p.md": pg},
			one:  replace("d", "d", "file\n"), other: write("else.txt", "e\n"),
			want: map[string]string{"d": "file\n", "p.md": pg, "else.txt": "e\n"}},
		{name: "the name of the copy is taken",
			one: write("n", "mine\n"), other: write("n/in.txt", "in\n", copyName("n", "mine\n"), "another\n"),
			want: map[string]string{numberedCopy("n", gitstore.BlobID([]byte("mine\n")), 2): "mine\n",
				copyName("n", "mine\n"): "another\n", "n/in.txt": "in\n"}, from: "n"},
		{name: "the copy is there already",
			one: write("n", "mine\n"), other: write("n/in.txt", "in\n", copyName("n", "mine\n"), "mine\n"),
			want: map[string]string{copyName("n", "mine\n"): "mine\n", "n/in.txt": "in\n"}, from: "n"},
		{name: "names that differ in case",
			one: write("N", "mine\n"), other: write("n/in.txt", "in\n"),
			want: map[string]string{copyName("N", "mine\n"): "mine\n", "n/in.txt": "in\n"}, from: "N"},
		{name: "names that differ in case, deep, a page",
			one: write("x/N.md", pg), other: write("x/n.md/e/in.txt", "in\n"),
			want: map[string]string{"x/N (conflict copy).md": pg, "x/n.md/e/in.txt": "in\n"}, page: true, from: "x/N.md"},
	}
}

// checkFolderCase looks at what a merge of a case left in the space.
func checkFolderCase(t *testing.T, c folderCase, s *Space, r SyncResult) {
	t.Helper()
	got := files(t, s)
	for p := range got {
		if strings.HasPrefix(p, ".petalbook/") || p == ".gitignore" || p == ".gitattributes" {
			delete(got, p)
		}
	}
	if !reflect.DeepEqual(got, c.want) {
		t.Errorf("the space has %q\nwant %q", got, c.want)
	}
	noFileIsAFolder(t, s)
	consistent(t, s)
	switch {
	case c.from == "":
		if len(r.FileConflicts)+len(r.Conflicts) != 0 {
			t.Errorf("told of %+v %+v", r.Conflicts, r.FileConflicts)
		}
	case c.page:
		n := 0
		for _, x := range r.Conflicts {
			if x.Kind == merge.KindName && x.Ours == c.from && x.Path == x.Theirs && c.want[x.Path] != "" && x.ID == rawID1 {
				n++
			}
		}
		if n != 1 {
			t.Errorf("told of %+v", r.Conflicts)
		}
	default:
		if len(r.FileConflicts) != 1 || r.FileConflicts[0].Path != c.from || c.want[r.FileConflicts[0].CopyPath] == "" {
			t.Errorf("told of %+v", r.FileConflicts)
		}
	}
	if r.State == SyncMerged && (r.ConflictPages > 0) != (c.from != "") {
		t.Errorf("%d pages in conflict", r.ConflictPages)
	}
}

// Where one side has a file and the other a folder of its name, both stay: the
// folder keeps the name and the file moves aside, whichever side has which, and
// everybody comes to the same files.
func TestSyncKeepsAFileAndAFolderOfOneName(t *testing.T) {
	t.Parallel()
	for _, c := range folderCases() {
		for _, swapped := range []bool{false, true} {
			name := c.name
			first, second := c.one, c.other
			if swapped {
				name += ", the other way round"
				first, second = second, first
			}
			t.Run(name, func(t *testing.T) {
				t.Parallel()
				f := newSyncFx(t)
				a := f.first()
				writeRaw(t, a, ".petalbook/x", "x\n")
				for p, text := range c.base {
					writeRaw(t, a, p, text)
				}
				a.Flush()
				commitIndexed(t, a, "base")
				mustSync(t, a)
				b, twin := f.clone("b"), f.clone("twin")
				first(t, a)
				commitIndexed(t, a, "first")
				mustSync(t, a)
				second(t, b)
				commitIndexed(t, b, "second")
				second(t, twin)
				commitIndexed(t, twin, "second")

				// The twin has the same two sides, and merges them by itself.
				if _, err := twin.FetchRemote(context.Background()); err != nil {
					t.Fatal(err)
				}
				tr, err := twin.Join(context.Background(), JoinOptions{})
				if err != nil {
					t.Fatal(err)
				}
				checkFolderCase(t, c, twin, tr)

				r := mustSync(t, b)
				if r.State != SyncMerged {
					t.Fatalf("%+v", r)
				}
				checkFolderCase(t, c, b, r)
				want := filesAt(t, b, "HEAD")
				if f.tip() != headOf(t, b) {
					t.Error("the merge was not pushed")
				}
				if got := filesAt(t, twin, "HEAD"); !reflect.DeepEqual(got, want) {
					t.Errorf("the twin made\n%q\nnot\n%q", got, want)
				}
				if r := mustSync(t, b); r.State != SyncEqual {
					t.Errorf("a second sync: %+v", r)
				}
				mustSync(t, twin)
				mustSync(t, a)
				mustSync(t, b)
				for _, s := range []*Space{a, b, twin} {
					if got := filesAt(t, s, "HEAD"); !reflect.DeepEqual(got, want) {
						t.Errorf("in the end\n%q\nnot\n%q", got, want)
					}
				}
				sameFiles(t, a, b)
				sameFiles(t, b, twin)
			})
		}
	}
}

// The same for a device that keeps a copy of a server's space.
func TestJoinKeepsAFileAndAFolderOfOneName(t *testing.T) {
	t.Parallel()
	for _, c := range folderCases() {
		for _, swapped := range []bool{false, true} {
			name := c.name
			first, second := c.one, c.other
			if swapped {
				name += ", the other way round"
				first, second = second, first
			}
			t.Run(name, func(t *testing.T) {
				t.Parallel()
				f := newSyncFx(t)
				srv := f.first()
				writeRaw(t, srv, ".petalbook/x", "x\n")
				for p, text := range c.base {
					writeRaw(t, srv, p, text)
				}
				srv.Flush()
				commitIndexed(t, srv, "base")
				mustSync(t, srv)
				dev := f.clone("dev")
				last := f.tip()
				first(t, srv)
				commitIndexed(t, srv, "server's")
				mustSync(t, srv)
				second(t, dev)
				commitIndexed(t, dev, "device's")
				checkFolderCase(t, c, dev, mustJoin(t, dev, on(serverFirst, last)))
				at := headOf(t, dev)
				if r := mustJoin(t, dev, on(serverFirst, f.tip())); r.State != SyncEqual || headOf(t, dev) != at {
					t.Errorf("again: %+v", r)
				}
			})
		}
	}
}

// A page that moves aside is the same page, but not public by itself, and the
// links to it follow.
func TestAPageThatMakesWayForAFolderIsNotPublic(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	n := mustCreate(t, a, "", meta("title", "n"), "one\n")
	l := mustCreate(t, a, "", meta("title", "links"), "[n](n.md \""+n.ID+"\")\n")
	setPublic(t, a, n.ID, true, "the-n")
	a.Flush()
	mustSync(t, a)
	b := f.clone("b")
	rm(t, a, "n.md")
	writeRaw(t, a, "n.md/in.txt", "in\n")
	commitIndexed(t, a, "a folder")
	mustSync(t, a)
	setBody(t, b, n.ID, func(s string) string { return s + "two\n" })
	mustSync(t, b)
	p, err := b.Get(n.ID)
	if err != nil {
		t.Fatal(err)
	}
	if p.Path != "n (conflict copy).md" || p.Body != "one\ntwo\n" || p.Meta.Index("publish") >= 0 || p.Meta.Index("slug") >= 0 || p.Meta.Title() != "n" {
		t.Errorf("%s %v %q", p.Path, p.Meta, p.Body)
	}
	if got := bodyOf(t, b, l.ID); !strings.Contains(got, "conflict") {
		t.Errorf("the link is %q", got)
	}
	consistent(t, b)
}

// addEntry commits one entry of any mode without a file for it.
func addEntry(t *testing.T, s *Space, mode, id, rel string) {
	t.Helper()
	git(t, s.Root(), "update-index", "--add", "--cacheinfo", mode+","+id+","+rel)
	gitO(t, s.Root(), "commit", "-qm", "an entry")
	git(t, s.Root(), "reset", "-q", "--hard")
}

// A link and a submodule move aside as they are.
func TestSyncMovesALinkOrASubmoduleOffAFolder(t *testing.T) {
	t.Parallel()
	for name, mode := range map[string]string{"link": "120000", "submodule": modeGitlink, "program": "100755"} {
		for _, incoming := range []bool{false, true} {
			t.Run(name+map[bool]string{true: ", incoming"}[incoming], func(t *testing.T) {
				t.Parallel()
				f := newSyncFx(t)
				a := f.first()
				writeRaw(t, a, "to.txt", "to\n")
				a.Flush()
				commitIndexed(t, a, "base")
				mustSync(t, a)
				b := f.clone("b")
				entry, folder := b, a
				if incoming {
					entry, folder = a, b
				}
				id := headOf(t, a)
				if mode != modeGitlink {
					writeRaw(t, entry, "tmp", "to.txt")
					id = git(t, entry.Root(), "hash-object", "-w", "tmp")
					rm(t, entry, "tmp")
				}
				addEntry(t, entry, mode, id, "n")
				writeRaw(t, folder, "n/in.txt", "in\n")
				commitIndexed(t, folder, "a folder")
				mustSync(t, a)
				r := mustSync(t, b)
				cp := conflictFilePath("n", id)
				if len(r.FileConflicts) != 1 || r.FileConflicts[0] != (FileConflict{Path: "n", CopyPath: cp}) {
					t.Errorf("%+v", r)
				}
				tree := strings.Join(filesAt(t, b, "HEAD"), "\n")
				if !strings.Contains(tree, mode+" ") || !strings.Contains(tree, id+"\t"+cp) || !strings.Contains(tree, "\tn/in.txt") {
					t.Errorf("%s", tree)
				}
				if st := git(t, b.Root(), "status", "--porcelain"); st != "" {
					t.Errorf("status %q", st)
				}
				if r := mustSync(t, b); r.State != SyncEqual {
					t.Errorf("again: %+v", r)
				}
				mustSync(t, a)
				if headOf(t, a) != headOf(t, b) {
					t.Error("the two differ")
				}
			})
		}
	}
}

// A repository that had LICENSE and license/ all along keeps them.
func TestSyncLeavesAFileAndAFolderThatDifferInCase(t *testing.T) {
	t.Parallel()
	if insensitiveDir(t) {
		t.Skip("the file system ignores case")
	}
	f := newSyncFx(t)
	a := f.first()
	writeRaw(t, a, "LICENSE", "l\n")
	writeRaw(t, a, "license/mit.txt", "m\n")
	a.Flush()
	commitIndexed(t, a, "base")
	mustSync(t, a)
	b := f.clone("b")
	writeRaw(t, a, "LICENSE", "l2\n")
	writeRaw(t, a, "license/new.txt", "n\n")
	commitIndexed(t, a, "a")
	mustSync(t, a)
	writeRaw(t, b, "license/mit.txt", "m2\n")
	commitIndexed(t, b, "b")
	r := mustSync(t, b)
	fs := files(t, b)
	if len(r.FileConflicts) != 0 || fs["LICENSE"] != "l2\n" || fs["license/mit.txt"] != "m2\n" || fs["license/new.txt"] != "n\n" {
		t.Errorf("%+v %v", r, keys(fs))
	}
}

// Having them does not make one name both: where one side makes the file a folder
// and the other edits it, both stay here too.
func TestAFileMeetsAFolderBesideOneThatDiffersInCase(t *testing.T) {
	t.Parallel()
	if insensitiveDir(t) {
		t.Skip("the file system ignores case")
	}
	for _, c := range []struct{ file, beside string }{{"LICENSE", "license/mit.txt"}, {"d", "D/keep.txt"}} {
		for _, folderFirst := range []bool{false, true} {
			for _, join := range []bool{false, true} {
				t.Run(fmt.Sprintf("%s, folder first %v, join %v", c.file, folderFirst, join), func(t *testing.T) {
					t.Parallel()
					f := newSyncFx(t)
					a := f.first()
					writeRaw(t, a, c.file, "l\n")
					writeRaw(t, a, c.beside, "m\n")
					a.Flush()
					commitIndexed(t, a, "base")
					mustSync(t, a)
					b, last := f.clone("b"), f.tip()
					edits, folder := a, b
					if folderFirst {
						edits, folder = b, a
					}
					writeRaw(t, edits, c.file, "edited\n")
					rm(t, folder, c.file)
					writeRaw(t, folder, c.file+"/in.txt", "in\n")
					commitIndexed(t, a, "a")
					commitIndexed(t, b, "b")
					mustSync(t, a)
					var r SyncResult
					if join {
						r = mustJoin(t, b, on(serverFirst, last))
					} else {
						r = mustSync(t, b)
					}
					cp := copyName(c.file, "edited\n")
					fs := files(t, b)
					if fs[cp] != "edited\n" || fs[c.file+"/in.txt"] != "in\n" || fs[c.beside] != "m\n" {
						t.Errorf("the space has %q", fs)
					}
					if len(r.FileConflicts) != 1 || r.FileConflicts[0] != (FileConflict{Path: c.file, CopyPath: cp}) {
						t.Errorf("told of %+v", r.FileConflicts)
					}
					consistent(t, b)
				})
			}
		}
	}
}

// A file and a folder that differ in case cannot come in as they are where the
// file system folds case.
func TestSyncRefusesAFileAndAFolderThatDifferInCase(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	writeRaw(t, a, "n/in.txt", "in\n")
	a.Flush()
	commitIndexed(t, a, "base")
	mustSync(t, a)
	b := f.clone("b")
	f.pushElsewhere("N", "file\n", "a file")
	b.syn.Load().insensitive = func() bool { return true }
	head := headOf(t, b)
	expectSyncCode(t, b, SyncCase)
	if headOf(t, b) != head || files(t, b)["n/in.txt"] != "in\n" {
		t.Error("something changed")
	}
}

// A file that no commit has is not taken away by a folder of its name.
func TestSyncNeverPutsAFolderOverAnUntrackedFile(t *testing.T) {
	t.Parallel()
	for _, merging := range []bool{false, true} {
		for _, text := range []string{"mine\n", ""} {
			f := newSyncFx(t)
			a := f.first()
			a.Flush()
			mustSync(t, a)
			b := f.clone("b")
			writeRaw(t, a, "x/n/e/in.txt", "in\n")
			commitIndexed(t, a, "a folder")
			mustSync(t, a)
			if merging {
				writeRaw(t, b, "else.txt", "e\n")
				commitIndexed(t, b, "b")
			}
			writeRaw(t, b, "x/n", text)
			expectSyncCode(t, b, SyncDirty)
			if got, ok := files(t, b)["x/n"]; !ok || got != text {
				t.Errorf("the file is %q", got)
			}
			rm(t, b, "x/n")
			mustSync(t, b)
		}
	}
}
