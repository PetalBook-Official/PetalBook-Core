package space

import (
	"context"
	"errors"
	"fmt"
	"math/rand"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
)

var deviceBo = Author{Name: "Bo", Email: "bo@example.test"}

// away is a device's copy of a space, as files: what it had when it went away
// and what it has now.
type away struct {
	base string
	was  map[string]string
	now  map[string]string
}

// goAway takes a copy of the space at its tip.
func goAway(t *testing.T, s *Space) *away {
	t.Helper()
	if s.rem.Load() == nil {
		if err := s.Flush(); err != nil {
			t.Fatal(err)
		}
	}
	d := &away{base: headOf(t, s), was: map[string]string{}, now: map[string]string{}}
	for p, c := range files(t, s) {
		if !strings.HasPrefix(p, ".") && !strings.Contains(p, "/.") {
			d.was[p], d.now[p] = c, c
		}
	}
	return d
}

func (d *away) edit(t *testing.T, p, from, to string) {
	t.Helper()
	if !strings.Contains(d.now[p], from) {
		t.Fatalf("%s has no %q: %q", p, from, d.now[p])
	}
	i := strings.LastIndex(d.now[p], from) // the body comes last
	d.now[p] = d.now[p][:i] + to + d.now[p][i+len(from):]
}

func (d *away) move(from, to string) {
	d.now[to] = d.now[from]
	delete(d.now, from)
}

// changes is what the device sends.
func (d *away) changes() []ApplyFile {
	var out []ApplyFile
	blob := func(m map[string]string, p string) string {
		if c, ok := m[p]; ok {
			return gitstore.BlobID([]byte(c))
		}
		return ""
	}
	for p := range d.was {
		if _, ok := d.now[p]; !ok {
			out = append(out, ApplyFile{Path: p, BaseBlob: blob(d.was, p), Delete: true})
		}
	}
	for p, c := range d.now {
		if had, ok := d.was[p]; ok && had == c {
			continue
		}
		f := ApplyFile{Path: p, BaseBlob: blob(d.was, p), Data: []byte(c)}
		if isPagePath(p) {
			f.ID = page.Parse(f.Data).Meta().ID()
		}
		out = append(out, f)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	return out
}

func mustApply(t *testing.T, s *Space, d *away, change string) *ApplyResult {
	t.Helper()
	res, err := s.Apply(context.Background(), deviceBo, change, d.base, d.changes())
	if err != nil {
		t.Fatalf("apply: %v", err)
	}
	return res
}

func countCommits(t *testing.T, s *Space) int {
	return len(strings.Split(git(t, s.Root(), "log", "--format=%H"), "\n"))
}

// applied checks what holds after every apply: a clean clone, an index that
// matches the files, an empty journal and no temporary file.
func applied(t *testing.T, s *Space) {
	t.Helper()
	consistent(t, s)
	if ops := journalOpsAt(t, s); len(ops) != 0 {
		t.Errorf("journal left: %v", ops)
	}
	for p := range files(t, s) {
		if isTempName(filepath.Base(p)) {
			t.Errorf("a temporary file is left: %s", p)
		}
	}
}

func TestApplyOnAnUnchangedSpace(t *testing.T) {
	t.Parallel()
	s := open(t, func(o *Options) { o.Committer = "Service <svc@example.test>" })
	a := mustCreate(t, s, "", meta("title", "Alpha"), lines)
	b := mustCreate(t, s, "Old", meta("title", "Beta"), "b\n")
	d := goAway(t, s)
	before := countCommits(t, s)

	d.edit(t, a.Path, "two\n", "zwei\n")
	delete(d.now, b.Path)
	d.now["New/Gamma.md"] = pageText("AAAAAAAAA1", "Gamma", "g\n")
	d.now["data.csv"] = "1,2\n"
	res := mustApply(t, s, d, "chg-1")
	if res.Written != 4 || len(res.Conflicts)+len(res.FileConflicts) != 0 || res.Repeated {
		t.Fatalf("%+v", res)
	}
	if res.Tip != headOf(t, s) || res.Commit != res.Tip || countCommits(t, s) != before+1 {
		t.Fatalf("not one commit: %+v", res)
	}
	want := "Bo <bo@example.test>|Service <svc@example.test>|Offline changes: add Gamma, edit Alpha, delete Beta, update data.csv\n\nChanged-via: offline\nOffline-change: chg-1"
	if got := git(t, s.Root(), "log", "-1", "--format=%an <%ae>|%cn <%ce>|%B"); strings.TrimSpace(got) != want {
		t.Errorf("the commit is\n%s", got)
	}
	if got := bodyOf(t, s, a.ID); !strings.Contains(got, "zwei") {
		t.Errorf("the page is %q", got)
	}
	if _, err := s.Get(b.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("the deleted page: %v", err)
	}
	if p, err := s.Get("AAAAAAAAA1"); err != nil || p.Path != "New/Gamma.md" {
		t.Errorf("the new page: %v %v", p, err)
	}
	if exists(s, "Old") {
		t.Error("the folder whose last page went is still there")
	}
	if ed, ok, err := s.idx.EditorOf("New/Gamma.md"); err != nil || !ok || ed.Name != "Bo" {
		t.Errorf("the last editor: %+v %v", ed, err)
	}
	applied(t, s)
	// Nothing was left for a later commit.
	if err := s.Flush(); err != nil || headOf(t, s) != res.Tip {
		t.Errorf("a second commit followed: %v", err)
	}
}

// The space moved on: changes to other places are combined, and one commit is
// made on top.
func TestApplyMergesWithWhatTheSpaceHasNow(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), lines)
	b := mustCreate(t, s, "", meta("title", "Beta"), "b\n")
	c := mustCreate(t, s, "", meta("title", "Gamma"), "c\n")
	d := goAway(t, s)
	setBody(t, s, a.ID, func(b string) string { return strings.Replace(b, "one\n", "ONE\n", 1) })
	if _, err := s.Move(Author{}, b.ID, "Sub"); err != nil {
		t.Fatal(err)
	}
	d.edit(t, a.Path, "eight\n", "EIGHT\n")
	d.edit(t, b.Path, "b\n", "b\nmore\n")
	d.edit(t, c.Path, "c\n", "c\nmore\n")
	before := countCommits(t, s)
	res := mustApply(t, s, d, "chg-1")
	if len(res.Conflicts) != 0 || res.Written != 3 {
		t.Fatalf("%+v", res)
	}
	if got := bodyOf(t, s, a.ID); !strings.HasPrefix(got, "ONE\n") || !strings.HasSuffix(got, "EIGHT\n") {
		t.Errorf("the page is %q", got)
	}
	if p, _ := s.Get(b.ID); p.Path != "Sub/Beta.md" || !strings.HasSuffix(p.Body, "more\n") {
		t.Errorf("the moved page: %s %q", p.Path, p.Body)
	}
	if exists(s, "Beta.md") {
		t.Error("the moved page is back at its old place")
	}
	if n := countCommits(t, s); n != before+2 { // what was pending, and the change
		t.Errorf("%d commits more", n-before)
	}
	applied(t, s)
}

func TestApplyKeepsBothVersionsOfAConflict(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), lines)
	writeRaw(t, s, "data.csv", "base\n")
	commitRaw(t, s, "a file")
	d := goAway(t, s)
	setBody(t, s, a.ID, func(b string) string { return strings.Replace(b, "two\n", "server\n", 1) })
	writeRaw(t, s, "data.csv", "server\n")
	commitRaw(t, s, "a file")
	d.edit(t, a.Path, "two\n", "device\n")
	d.now["data.csv"] = "device\n"

	res := mustApply(t, s, d, "chg-1")
	if len(res.Conflicts) != 1 || res.Conflicts[0].Kind != merge.KindBody || len(res.FileConflicts) != 1 {
		t.Fatalf("%+v", res)
	}
	if got := bodyOf(t, s, a.ID); !strings.Contains(got, "server\n") {
		t.Errorf("the page is %q", got)
	}
	c, err := s.Get(res.Conflicts[0].CopyID)
	if err != nil || !strings.Contains(c.Body, "device\n") || c.Path != res.Conflicts[0].CopyPath || c.Meta.String(page.ConflictOfKey) != a.ID {
		t.Errorf("the copy: %+v %v", c, err)
	}
	want := merge.CopyID(merge.Page{Data: []byte(d.now[a.Path])})
	if c != nil && c.ID != want {
		t.Errorf("the copy's id is %s, not the one its content gives (%s)", c.ID, want)
	}
	fs := files(t, s)
	if fs["data.csv"] != "server\n" || fs[res.FileConflicts[0].CopyPath] != "device\n" {
		t.Errorf("the file: %q, %q", fs["data.csv"], fs[res.FileConflicts[0].CopyPath])
	}
	applied(t, s)

	// The same edit under another id adds no second copy of either.
	n := len(fs)
	mustApply(t, s, d, "chg-2")
	if got := len(files(t, s)); got != n {
		t.Errorf("%d files became %d: %v", n, got, keys(files(t, s)))
	}
	applied(t, s)
}

func TestApplyAChangeBeatsADeletion(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	b := mustCreate(t, s, "", meta("title", "Beta"), "b\n")
	c := mustCreate(t, s, "", meta("title", "Gone"), "c\n")
	d := goAway(t, s)
	if err := s.Delete(Author{}, a.ID); err != nil {
		t.Fatal(err)
	}
	setBody(t, s, b.ID, func(b string) string { return b + "server\n" })
	d.edit(t, a.Path, "a\n", "a\ndevice\n")
	delete(d.now, b.Path)
	delete(d.now, c.Path)
	if err := s.Delete(Author{}, c.ID); err != nil {
		t.Fatal(err)
	}
	mustApply(t, s, d, "chg-1")
	if got := bodyOf(t, s, a.ID); got != "a\ndevice\n" {
		t.Errorf("the page the space deleted: %q", got)
	}
	if got := bodyOf(t, s, b.ID); got != "b\nserver\n" {
		t.Errorf("the page the device deleted: %q", got)
	}
	if _, err := s.Get(c.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("deleted on both sides: %v", err)
	}
	applied(t, s)
}

func TestApplyNamesAndMoves(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	b := mustCreate(t, s, "", meta("title", "Beta"), "b\n")
	x := mustCreate(t, s, "", meta("title", "X"), "x\n")
	y := mustCreate(t, s, "", meta("title", "Y"), "y\n")
	d := goAway(t, s)
	// Both renamed one page; both made a page at one path, and at two that
	// differ only in case; the space linked to a page the device moved; the
	// device swapped two.
	if _, err := s.Update(Author{}, a.ID, "", func(m page.Meta, b string) (page.Meta, string, error) {
		m[m.Index("title")].Value = "Server"
		return m, b, nil
	}); err != nil {
		t.Fatal(err)
	}
	d.move("Alpha.md", "Device.md")
	d.edit(t, "Device.md", "title: Alpha", "title: Device")
	same := mustCreate(t, s, "", meta("title", "Same"), "server\n")
	d.now["Same.md"] = pageText("AAAAAAAAA1", "Same", "device\n")
	mustCreate(t, s, "", meta("title", "Case"), "server\n")
	d.now["case.md"] = pageText("AAAAAAAAA2", "case", "device\n")
	link := mustCreate(t, s, "", meta("title", "Link"), "[Beta](Beta.md \""+b.ID+"\")\n")
	d.move("Beta.md", "Deep/er/Beta.md")
	d.now["X.md"], d.now["Y.md"] = d.now["Y.md"], d.now["X.md"]

	res := mustApply(t, s, d, "chg-1")
	at := func(id string) string {
		p, err := s.Get(id)
		if err != nil {
			t.Errorf("%s: %v", id, err)
			return ""
		}
		return p.Path
	}
	for id, want := range map[string]string{a.ID: "Server.md", same.ID: "Same.md", "AAAAAAAAA1": "Same 2.md", "AAAAAAAAA2": "case 2.md",
		b.ID: "Deep/er/Beta.md", x.ID: "Y.md", y.ID: "X.md"} {
		if got := at(id); got != want {
			t.Errorf("%s is at %q, not %q", id, got, want)
		}
	}
	if got := bodyOf(t, s, link.ID); !strings.Contains(got, "(Deep/er/Beta.md") {
		t.Errorf("the link is %q", got)
	}
	kinds := map[merge.Kind]int{}
	for _, c := range res.Conflicts {
		kinds[c.Kind]++
	}
	if kinds[merge.KindName] != 2 || kinds[merge.KindPath] != 1 {
		t.Errorf("conflicts: %+v", res.Conflicts)
	}
	applied(t, s)
}

// A name that changed only its case is a rename, not a clash.
func TestApplyARenameOfCaseOnly(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "alpha"), "a\n")
	d := goAway(t, s)
	d.move("alpha.md", "Alpha.md")
	mustApply(t, s, d, "chg-1")
	if p, err := s.Get(a.ID); err != nil || p.Path != "Alpha.md" {
		t.Fatalf("%+v %v", p, err)
	}
	applied(t, s)
}

// An edit made in the files by hand, not committed yet, is part of what the
// space has: it is merged, not overwritten.
func TestApplyKeepsAnEditMadeOutside(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), lines)
	d := goAway(t, s)
	writeRaw(t, s, a.Path, strings.Replace(readDisk(t, s, a.Path), "one\n", "outside\n", 1))
	d.edit(t, a.Path, "eight\n", "device\n")
	mustApply(t, s, d, "chg-1")
	if got := bodyOf(t, s, a.ID); !strings.HasPrefix(got, "outside\n") || !strings.HasSuffix(got, "device\n") {
		t.Errorf("the page is %q", got)
	}
	applied(t, s)
}

// Whatever is refused changes nothing: the tip, the index, the files.
func TestApplyRefusesAndChangesNothing(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	mustCreate(t, s, "Sub", meta("title", "Beta"), "b\n")
	writeRaw(t, s, "data.csv", "1\n")
	commitRaw(t, s, "a file")
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(s.Root(), "link")); err != nil {
		t.Skip("no symbolic links here")
	}
	d := goAway(t, s)
	delete(d.now, "link")
	old := mustApplyBlob(d, a.Path)
	pg := func(p, id, text string) ApplyFile { return ApplyFile{Path: p, ID: id, Data: []byte(text)} }
	good := pg("Good.md", "AAAAAAAAA1", pageText("AAAAAAAAA1", "Good", "g\n"))
	raw := func(p string) ApplyFile { return ApplyFile{Path: p, Data: []byte("x")} }
	big := make([]ApplyFile, MaxApplyFiles+1)
	for i := range big {
		big[i] = raw(fmt.Sprintf("f%d.txt", i))
	}
	limited := deviceBo
	limited.MaxFile = 100
	var tooLarge *FileTooLargeError

	before := snapshot(t, s)
	try := func(name string, by Author, change, base string, want error, fs ...ApplyFile) {
		t.Helper()
		_, err := s.Apply(context.Background(), by, change, base, append([]ApplyFile{good}, fs...))
		if want == nil && !errors.As(err, &tooLarge) || want != nil && !errors.Is(err, want) {
			t.Errorf("%s: %v", name, err)
		}
		if after := snapshot(t, s); !reflect.DeepEqual(before, after) {
			t.Fatalf("%s changed something:\n%+v\n%+v", name, before, after)
		}
		if ops := journalOpsAt(t, s); len(ops) != 0 {
			t.Fatalf("%s: journal left: %v", name, ops)
		}
	}
	for _, p := range []string{"", ".petalbook/space.yml", ".petalbook/types/x.md", ".git/config", ".gitignore", "Sub/.gitattributes", "Sub/.gitkeep",
		"../out.md", "a/../b.md", "/abs.md", "a//b.md", "Assets/x.png", "assets/.x", "assets/../x", "x\x00.md", "a\nb.md", "CON:.md", "End ", "New.md/x.csv", "\xff.md", "Good.md"} {
		try(fmt.Sprintf("path %q", p), deviceBo, "c", d.base, ErrApplyPath, raw(p))
	}
	for _, m := range []string{"120000", "100755", "160000", "040000"} {
		f := raw("new.txt")
		f.Mode = m
		try("mode "+m, deviceBo, "c", d.base, ErrApplyMode, f)
	}
	try("clash in the change", deviceBo, "c", d.base, ErrApplyClash, raw("x.txt"), raw("X.txt"))
	try("clash of folders", deviceBo, "c", d.base, ErrApplyClash, raw("n/x.txt"), raw("N/y.txt"))
	try("clash with the space", deviceBo, "c", d.base, ErrApplyClash, pg("alpha.md", "AAAAAAAAA2", pageText("AAAAAAAAA2", "alpha", "x\n")))
	try("clash with a file", deviceBo, "c", d.base, ErrApplyClash, raw("DATA.csv"))
	try("file and folder", deviceBo, "c", d.base, ErrApplyPath, raw("x"), raw("x/y"))
	try("file as a folder", deviceBo, "c", d.base, ErrApplyBlocked, raw("data.csv/y"))
	try("folder as a file", deviceBo, "c", d.base, ErrApplyBaseBlob, raw("Sub"))
	try("link", deviceBo, "c", d.base, ErrApplyBlocked, raw("link/x.txt"))
	try("wrong id", deviceBo, "c", d.base, ErrApplyPage, pg("P.md", "AAAAAAAAA3", pageText("AAAAAAAAA4", "P", "")))
	try("no id", deviceBo, "c", d.base, ErrApplyPage, pg("P.md", "", "text\n"))
	try("one id twice", deviceBo, "c", d.base, ErrApplyPage, pg("P.md", "AAAAAAAAA1", pageText("AAAAAAAAA1", "P", "")))
	try("not UTF-8", deviceBo, "c", d.base, ErrApplyPage, pg("P.md", "AAAAAAAAA3", pageText("AAAAAAAAA3", "P", "\xff\n")))
	wrong := ApplyFile{Path: a.Path, ID: a.ID, BaseBlob: gitstore.BlobID([]byte("other")), Data: []byte(d.now[a.Path] + "x\n")}
	try("wrong blob", deviceBo, "c", d.base, ErrApplyBaseBlob, wrong)
	wrong.BaseBlob = ""
	try("no blob", deviceBo, "c", d.base, ErrApplyBaseBlob, wrong)
	try("deletion of nothing", deviceBo, "c", d.base, ErrApplyBaseBlob, ApplyFile{Path: "None.md", Delete: true, BaseBlob: old})
	try("too many", deviceBo, "c", d.base, ErrApplyTooLarge, big...)
	try("too much text", deviceBo, "c", d.base, ErrApplyTooLarge, pg("P.md", "AAAAAAAAA3", pageText("AAAAAAAAA3", "P", strings.Repeat("x", MaxApplyText))))
	try("one file too large", limited, "c", d.base, nil, pg("P.md", "AAAAAAAAA3", pageText("AAAAAAAAA3", "P", strings.Repeat("x", 200))))
	try("unknown base", deviceBo, "c", strings.Repeat("a", 40), ErrBaseUnknown)
	try("no base", deviceBo, "c", "", ErrBaseUnknown)
	try("a name for a base", deviceBo, "c", "HEAD", ErrBaseUnknown)
	for _, c := range []string{"", "a b", "a\nX: y", strings.Repeat("a", 65), "é"} {
		try("change "+c, deviceBo, c, d.base, ErrApplyChange)
	}
	// A commit that is not in the history of the tip.
	side := git(t, s.Root(), "-c", "user.name=x", "-c", "user.email=x@example.test", "commit-tree", "-m", "side", "HEAD^{tree}")
	try("base beside the history", deviceBo, "c", side, ErrBaseUnknown)
}

func mustApplyBlob(d *away, p string) string { return gitstore.BlobID([]byte(d.was[p])) }

// A commit that cannot be made leaves everything as it was, and the same apply
// works after.
func TestApplyWhoseCommitFails(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	d := goAway(t, s)
	d.edit(t, a.Path, "a\n", "b\n")
	d.now["New/P.md"] = pageText("AAAAAAAAA1", "P", "p\n")
	before := snapshot(t, s)
	lock := filepath.Join(s.Root(), ".git", "refs", "heads", "main.lock")
	if err := os.WriteFile(lock, nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Apply(context.Background(), deviceBo, "chg-1", d.base, d.changes()); err == nil {
		t.Fatal("applied without a commit")
	}
	os.Remove(lock)
	if after := snapshot(t, s); !reflect.DeepEqual(before, after) {
		t.Fatalf("something changed:\n%+v\n%+v", before, after)
	}
	mustApply(t, s, d, "chg-1")
	if bodyOf(t, s, a.ID) != "b\n" {
		t.Error("not applied after")
	}
	applied(t, s)
}

// The same change again, the answer to the first being lost: its commit is
// found and nothing is written, also when what it wrote changed since.
func TestApplyTheSameChangeAgain(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	b := mustCreate(t, s, "", meta("title", "Beta"), "b\n")
	d := goAway(t, s)
	d.edit(t, a.Path, "a\n", "device\n")
	d.edit(t, b.Path, "b\n", "device\n")
	first := mustApply(t, s, d, "chg-1")
	setBody(t, s, a.ID, func(string) string { return "a\n" }) // taken back
	if err := s.Delete(Author{}, b.ID); err != nil {
		t.Fatal(err)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	tip := headOf(t, s)
	res := mustApply(t, s, d, "chg-1")
	if !res.Repeated || res.Commit != first.Commit || res.Tip != tip || headOf(t, s) != tip {
		t.Fatalf("%+v, first %+v", res, first)
	}
	if bodyOf(t, s, a.ID) != "a\n" || exists(s, b.Path) {
		t.Error("what was taken back or deleted returned")
	}
	for _, c := range []struct{ change, since, want string }{
		{"chg-1", "", first.Commit}, {"chg-1", d.base, first.Commit}, {"chg-1", first.Commit, ""}, {"chg", "", ""},
	} {
		if got, err := s.FindApplied(context.Background(), c.change, c.since); err != nil || got != c.want {
			t.Errorf("%+v: %q %v", c, got, err)
		}
	}
	if _, err := s.FindApplied(context.Background(), "chg-1", strings.Repeat("b", 40)); !errors.Is(err, ErrBaseUnknown) {
		t.Errorf("unknown since: %v", err)
	}
	if _, err := s.FindApplied(context.Background(), ".*", ""); !errors.Is(err, ErrApplyChange) {
		t.Errorf("a pattern: %v", err)
	}
}

// A crash at any point: the next start has all of the change, in one commit
// that names it, and the same change again writes nothing.
func TestApplyCrash(t *testing.T) {
	t.Parallel()
	for _, step := range []string{"apply journaled", "apply committed", "apply written"} {
		t.Run(step, func(t *testing.T) {
			t.Parallel()
			needGit(t)
			root := t.TempDir()
			s := openAt(t, root)
			a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
			b := mustCreate(t, s, "", meta("title", "Beta"), "b\n")
			c := mustCreate(t, s, "", meta("title", "Gamma"), "c\n")
			d := goAway(t, s)
			d.edit(t, a.Path, "a\n", "device\n")
			d.move(b.Path, "Sub/Beta.md")
			delete(d.now, c.Path)
			before := countCommits(t, s)
			stopAt(s, step, 1)
			survive(t, func() { s.Apply(context.Background(), deviceBo, "chg-1", d.base, d.changes()) })
			crash(s)

			s = openAt(t, root)
			found, err := s.FindApplied(context.Background(), "chg-1", d.base)
			if err != nil || found == "" {
				t.Fatalf("the change is not found: %v", err)
			}
			if bodyOf(t, s, a.ID) != "device\n" || exists(s, b.Path) || !exists(s, "Sub/Beta.md") || exists(s, c.Path) {
				t.Errorf("the change is not whole: %v", keys(files(t, s)))
			}
			res := mustApply(t, s, d, "chg-1")
			if !res.Repeated || res.Commit != found || countCommits(t, s) != before+1 {
				t.Errorf("%+v, %d commits more", res, countCommits(t, s)-before)
			}
			if who := git(t, root, "log", "-1", "--format=%an"); who != "Bo" {
				t.Errorf("the author is %q", who)
			}
			if err := s.Flush(); err != nil {
				t.Fatal(err)
			}
			consistent(t, s)
		})
	}
}

// Crashed before its commit, with a file changed by hand before the next start:
// that file cannot be finished, so what is left does not claim to be the change,
// and sending it again brings the rest.
func TestApplyCrashThenAFileChangedOutside(t *testing.T) {
	t.Parallel()
	needGit(t)
	root := t.TempDir()
	s := openAt(t, root)
	a := mustCreate(t, s, "", meta("title", "Alpha"), lines)
	b := mustCreate(t, s, "", meta("title", "Beta"), "b\n")
	d := goAway(t, s)
	d.edit(t, a.Path, "eight\n", "device\n")
	d.edit(t, b.Path, "b\n", "device\n")
	stopAt(s, "apply journaled", 1)
	survive(t, func() { s.Apply(context.Background(), deviceBo, "chg-1", d.base, d.changes()) })
	crash(s)
	writeRaw(t, s, a.Path, strings.Replace(d.was[a.Path], "one\n", "outside\n", 1))

	s = openAt(t, root)
	if found, err := s.FindApplied(context.Background(), "chg-1", d.base); err != nil || found != "" {
		t.Fatalf("half of the change is taken for all of it: %q %v", found, err)
	}
	res := mustApply(t, s, d, "chg-1")
	if res.Repeated || len(res.Conflicts) != 0 {
		t.Fatalf("%+v", res)
	}
	if got := bodyOf(t, s, a.ID); !strings.HasPrefix(got, "outside\n") || !strings.HasSuffix(got, "device\n") {
		t.Errorf("the page is %q", got)
	}
	if got := bodyOf(t, s, b.ID); got != "device\n" {
		t.Errorf("the page is %q", got)
	}
	applied(t, s)
}

func TestApplyInASpaceThatFollowsARemote(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	a := mustCreate(t, f.s, "", meta("title", "Alpha"), lines)
	b := mustCreate(t, f.s, "", meta("title", "Beta"), "b\n")
	d := goAway(t, f.s)
	d.edit(t, a.Path, "eight\n", "device\n")
	d.move(b.Path, "Sub/Beta.md")

	// Unreachable: nothing changes here.
	before := snapshot(t, f.s)
	f.net.setDown(true)
	var un *UnavailableError
	if _, err := f.s.Apply(context.Background(), deviceBo, "chg-1", d.base, d.changes()); !errors.As(err, &un) {
		t.Fatalf("unreachable: %v", err)
	}
	f.net.setDown(false)
	if after := snapshot(t, f.s); !reflect.DeepEqual(before, after) {
		t.Fatalf("something changed:\n%+v\n%+v", before, after)
	}

	// Refused, because someone pushed meanwhile: planned again on that.
	o := f.theirs()
	once := false
	f.net.mu.Lock()
	f.net.beforePush = func() {
		if !once {
			once = true
			o.write(a.Path, strings.Replace(d.was[a.Path], "one\n", "theirs\n", 1))
			o.push("theirs")
		}
	}
	f.net.mu.Unlock()
	res := mustApply(t, f.s, d, "chg-1")
	if !once || res.Commit == "" || res.Commit != f.tip() || res.Tip != res.Commit || res.Written != 3 {
		t.Fatalf("%+v, the remote is at %s", res, f.tip())
	}
	if got := bodyOf(t, f.s, a.ID); !strings.HasPrefix(got, "theirs\n") || !strings.HasSuffix(got, "device\n") {
		t.Errorf("the page is %q", got)
	}
	if got := f.remoteLog(); !strings.HasPrefix(got[0], "Offline changes: ") || got[1] != "theirs" {
		t.Errorf("the remote's history: %v", got)
	}
	applied(t, f.s)

	res = mustApply(t, f.s, d, "chg-1")
	if !res.Repeated || res.Commit != f.tip() {
		t.Errorf("again: %+v", res)
	}
	if got, err := f.s.FindApplied(context.Background(), "chg-1", d.base); err != nil || got != res.Commit {
		t.Errorf("found %q, %v", got, err)
	}
}

// The remote refuses every push: the apply fails and leaves nothing.
func TestApplyWhosePushAlwaysFails(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	a := mustCreate(t, f.s, "", meta("title", "Alpha"), "a\n")
	b := mustCreate(t, f.s, "Old/Deep", meta("title", "Beta"), "b\n")
	d := goAway(t, f.s)
	d.edit(t, a.Path, "a\n", "device\n")
	delete(d.now, b.Path)
	d.now["New/P.md"] = pageText("AAAAAAAAA1", "P", "p\n")
	before := snapshot(t, f.s)
	f.net.mu.Lock()
	f.net.beforePush = func() { f.net.setDown(true) }
	f.net.mu.Unlock()
	if _, err := f.s.Apply(context.Background(), deviceBo, "chg-1", d.base, d.changes()); err == nil {
		t.Fatal("applied without a push")
	}
	f.net.mu.Lock()
	f.net.beforePush = nil
	f.net.mu.Unlock()
	f.net.setDown(false)
	if after := snapshot(t, f.s); !reflect.DeepEqual(before, after) {
		t.Fatalf("something changed:\n%+v\n%+v", before, after)
	}
	if got, err := f.s.FindApplied(context.Background(), "chg-1", d.base); err != nil || got != "" {
		t.Errorf("found %q, %v", got, err)
	}
	mustApply(t, f.s, d, "chg-1")
	applied(t, f.s)
}

// Killed after the commit and before the push: the next start takes it back,
// and the same change is applied.
func TestApplyCrashBeforeThePush(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	a := mustCreate(t, f.s, "", meta("title", "Alpha"), "a\n")
	d := goAway(t, f.s)
	d.edit(t, a.Path, "a\n", "device\n")
	stopAt(f.s, "remote committed", 1)
	survive(t, func() { f.s.Apply(context.Background(), deviceBo, "chg-1", d.base, d.changes()) })
	crash(f.s)
	f.reopen()
	if got, err := f.s.FindApplied(context.Background(), "chg-1", d.base); err != nil || got != "" {
		t.Errorf("found %q, %v", got, err)
	}
	if res := mustApply(t, f.s, d, "chg-1"); res.Repeated || res.Commit != f.tip() {
		t.Errorf("%+v", res)
	}
	if got := bodyOf(t, f.s, a.ID); got != "device\n" {
		t.Errorf("the page is %q", got)
	}
	applied(t, f.s)
}

func TestApplyAttachments(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	d := goAway(t, s)
	file := filepath.Join(t.TempDir(), "staged")
	if err := os.WriteFile(file, []byte("\x89PNG\x00"), 0o644); err != nil {
		t.Fatal(err)
	}
	rel := "assets/" + a.ID + "/x.png"
	d.edit(t, a.Path, "a\n", "![x](assets/"+a.ID+"/x.png)\n")
	fs := append(d.changes(), ApplyFile{Path: rel, File: file})
	res, err := s.Apply(context.Background(), deviceBo, "chg-1", d.base, fs)
	if err != nil || res.Written != 2 {
		t.Fatalf("%+v %v", res, err)
	}
	if got := files(t, s)[rel]; got != "\x89PNG\x00" {
		t.Errorf("the attachment is %q", got)
	}
	applied(t, s)
}

// What a device wrote while it was away and what the server got meanwhile both
// survive, in the page or in a copy, whatever the order; the history has no
// merge; and the device ends up with the server's tree.
func TestApplyRandomEditsSurvive(t *testing.T) {
	t.Parallel()
	rounds := 6
	for seed := int64(1); seed <= 4; seed++ {
		t.Run(fmt.Sprint(seed), func(t *testing.T) {
			t.Parallel()
			rnd := rand.New(rand.NewSource(seed))
			f := newSyncFx(t)
			srv := f.first()
			for i := range 6 {
				mustCreate(t, srv, []string{"", "Sub"}[i%2], meta("title", fmt.Sprintf("P%d", i)), lines)
			}
			mustSync(t, srv)
			dev := f.clone("dev")
			mark := 0
			edit := func(s *Space, who string) []string {
				var marks []string
				for range 1 + rnd.Intn(4) {
					items := listAll(t, s)
					it := items[rnd.Intn(len(items))]
					mark++
					m := fmt.Sprintf("%s-%d-%d", who, seed, mark)
					switch k := rnd.Intn(10); {
					case k < 6:
						setBody(t, s, it, func(b string) string {
							ls := strings.SplitAfter(b, "\n")
							i := rnd.Intn(len(ls))
							// Added, never replaced: nothing is lost by the edit itself.
							return strings.Join(ls[:i], "") + m + "\n" + strings.Join(ls[i:], "")
						})
						marks = append(marks, m)
					case k < 8:
						mustCreate(t, s, []string{"", "Sub", "New"}[rnd.Intn(3)], meta("title", fmt.Sprintf("N%d", rnd.Intn(3))), m+"\n")
						marks = append(marks, m)
					default:
						if _, err := s.Move(Author{}, it, []string{"", "Sub", "Else"}[rnd.Intn(3)]); err != nil {
							t.Fatal(err)
						}
					}
				}
				return marks
			}
			for round := range rounds {
				last := f.tip()
				marks := edit(dev, "dev")
				if rnd.Intn(4) > 0 {
					marks = append(marks, edit(srv, "srv")...)
				}
				if rnd.Intn(2) == 0 { // the server's changes come first
					mustSync(t, srv)
					mustJoin(t, dev, on(serverFirst, last))
					last = f.tip()
				}
				if err := dev.Flush(); err != nil {
					t.Fatal(err)
				}
				cut := headOf(t, dev)
				var send []ApplyFile
				for _, p := range unsentPaths(t, dev, last) {
					fl := ApplyFile{Path: p}
					fl.BaseBlob, _ = dev.syn.Load().repo.BlobIDAt(context.Background(), last, p)
					if data, _, err := dev.syn.Load().repo.ReadBlob(context.Background(), cut, p); err == nil {
						fl.Data, fl.ID = data, page.Parse(data).Meta().ID()
					} else {
						fl.Delete = true
					}
					if !strings.Contains(p, "/.") {
						send = append(send, fl)
					}
				}
				change := fmt.Sprintf("c-%d-%d", seed, round)
				res, err := srv.Apply(context.Background(), deviceBo, change, last, send)
				if err != nil {
					t.Fatalf("round %d: %v", round, err)
				}
				if again, err := srv.Apply(context.Background(), deviceBo, change, last, send); err != nil || again.Tip != res.Tip {
					t.Fatalf("again: %+v %v", again, err)
				}
				mustSync(t, srv)
				mustJoin(t, dev, on(serverFirst, cut))
				applied(t, srv)
				consistent(t, dev)
				if left := unsent(t, dev, f.tip()); len(left) != 0 {
					t.Fatalf("round %d: the device differs from the server: %v", round, left)
				}
				all := ""
				for _, c := range files(t, srv) {
					all += c
				}
				for _, m := range marks {
					if !strings.Contains(all, m+"\n") {
						t.Fatalf("round %d: %s is lost", round, m)
					}
				}
			}
			if m := git(t, srv.Root(), "log", "--merges", "--format=%H"); m != "" {
				t.Errorf("the server's history has merges: %s", m)
			}
		})
	}
}

func unsentPaths(t *testing.T, s *Space, commit string) []string { return unsent(t, s, commit) }

func listAll(t *testing.T, s *Space) []string {
	t.Helper()
	var ids []string
	for p, c := range files(t, s) {
		if isPagePath(p) {
			ids = append(ids, page.Parse([]byte(c)).Meta().ID())
		}
	}
	sort.Strings(ids)
	return ids
}

// Saves by the people on the server and applies from several devices at once:
// nothing is lost, every apply is one commit, and the index is right.
func TestApplyWithSavesGoingOn(t *testing.T) {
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
			for i := range 4 {
				pages = append(pages, mustCreate(t, s, "", meta("title", fmt.Sprintf("P%d", i)), lines))
			}
			base := goAway(t, s)
			var wg sync.WaitGroup
			const n = 5
			for dev := range 3 {
				wg.Add(1)
				go func() {
					defer wg.Done()
					for i := range n {
						d := &away{base: base.base, was: base.was, now: map[string]string{}}
						for p, c := range base.was {
							d.now[p] = c
						}
						p := pages[(dev+i)%len(pages)].Path
						d.now[p] += fmt.Sprintf("dev-%d-%d\n", dev, i)
						d.now[fmt.Sprintf("New/%d.md", i)] = pageText(fmt.Sprintf("DDDDDDD%d%02d", dev, i), fmt.Sprint(i), fmt.Sprintf("new-%d-%d\n", dev, i))
						if _, err := s.Apply(context.Background(), deviceBo, fmt.Sprintf("c-%d-%d", dev, i), d.base, d.changes()); err != nil {
							t.Errorf("apply: %v", err)
						}
					}
				}()
			}
			wg.Add(1)
			go func() {
				defer wg.Done()
				for i := range n {
					if _, err := s.Update(Author{}, pages[i%len(pages)].ID, "", func(m page.Meta, b string) (page.Meta, string, error) {
						return m, fmt.Sprintf("srv-%d\n", i) + b, nil
					}); err != nil {
						t.Errorf("save: %v", err)
					}
				}
			}()
			wg.Wait()
			if t.Failed() {
				return
			}
			if err := s.Flush(); err != nil {
				t.Fatal(err)
			}
			all := ""
			for _, c := range files(t, s) {
				all += c
			}
			for i := range n {
				if !strings.Contains(all, fmt.Sprintf("srv-%d\n", i)) {
					t.Errorf("srv-%d is lost", i)
				}
				for dev := range 3 {
					for _, m := range []string{"dev", "new"} {
						if !strings.Contains(all, fmt.Sprintf("%s-%d-%d\n", m, dev, i)) {
							t.Errorf("%s-%d-%d is lost", m, dev, i)
						}
					}
				}
			}
			if got := strings.Count(git(t, s.Root(), "log", "--format=%B"), OfflineTrailer+": "); got != 3*n {
				t.Errorf("%d commits of applies, not %d", got, 3*n)
			}
			consistent(t, s)
		})
	}
}

// conflict_of is the application's: no property edit sets it, a duplicate of a
// copy is a page of its own, and taking the field out of the page's text works.
func TestConflictOfIsReserved(t *testing.T) {
	t.Parallel()
	if checkPropKey(page.ConflictOfKey) == nil {
		t.Error("a property may be named conflict_of")
	}
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "Copy", page.ConflictOfKey, "AAAAAAAAA1"), "x\n")
	if got, _ := s.Get(p.ID); got.Meta.String(page.ConflictOfKey) != "" {
		t.Error("a new page is somebody's conflict copy")
	}
	writeRaw(t, s, "Raw.md", "---\nid: AAAAAAAAA2\ntitle: Raw\nconflict_of: AAAAAAAAA1\n---\nx\n")
	got, err := s.Get("AAAAAAAAA2")
	if err != nil || got.Meta.String(page.ConflictOfKey) != "AAAAAAAAA1" {
		t.Fatalf("%+v %v", got, err)
	}
	if q, err := s.Save(Author{}, got.ID, got.Rev, meta("title", "Raw"), "x\n"); err != nil || q.Meta.String(page.ConflictOfKey) != "" {
		t.Errorf("the field stays: %+v %v", q, err)
	}
}

// Killed after the push, before the answer: the same change finds its commit.
func TestApplyCrashAfterThePush(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	a := mustCreate(t, f.s, "", meta("title", "Alpha"), "a\n")
	d := goAway(t, f.s)
	d.edit(t, a.Path, "a\n", "device\n")
	stopAt(f.s, "remote pushed", 1)
	survive(t, func() { f.s.Apply(context.Background(), deviceBo, "chg-1", d.base, d.changes()) })
	crash(f.s)
	f.reopen()
	setBody(t, f.s, a.ID, func(b string) string { return b + "later\n" })
	res := mustApply(t, f.s, d, "chg-1")
	if !res.Repeated || bodyOf(t, f.s, a.ID) != "device\nlater\n" {
		t.Errorf("%+v, %q", res, bodyOf(t, f.s, a.ID))
	}
	applied(t, f.s)
}

// Attachments kept elsewhere are put there by the caller, not with the pages.
func TestApplyRefusesAttachmentsKeptElsewhere(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	d := goAway(t, s)
	s.SetAssets(&fakeRepo{got: map[string][]byte{}, via: map[string]AssetFile{}})
	_, err := s.Apply(context.Background(), deviceBo, "chg-1", d.base, []ApplyFile{{Path: "assets/AAAAAAAAA1/x.png", Data: []byte("x")}})
	if !errors.Is(err, ErrApplyAssets) {
		t.Fatal(err)
	}
}

// A folder the space spells in another case is that folder.
func TestApplyUsesTheFoldersOfTheSpace(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "Notes", meta("title", "Alpha"), "a\n")
	d := goAway(t, s)
	d.now["notes/Beta.md"] = pageText("AAAAAAAAA1", "Beta", "b\n")
	mustApply(t, s, d, "chg-1")
	if p, err := s.Get("AAAAAAAAA1"); err != nil || p.Path != "Notes/Beta.md" {
		t.Fatalf("%+v %v", p, err)
	}
	applied(t, s)
}

// A change that comes to nothing makes no commit.
func TestApplyOfNothing(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	d := goAway(t, s)
	setBody(t, s, a.ID, func(string) string { return "b\n" })
	d.now[a.Path] = readDisk(t, s, a.Path) // the device made the same edit
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	tip := headOf(t, s)
	if res := mustApply(t, s, d, "chg-1"); res.Tip != tip || res.Commit != "" || res.Written != 0 || headOf(t, s) != tip {
		t.Fatalf("%+v", res)
	}
	if res, err := s.Apply(context.Background(), deviceBo, "chg-2", d.base, nil); err != nil || res.Tip != tip {
		t.Fatalf("no files: %+v %v", res, err)
	}
}

// PETALBOOK_TIMING=1: applies in a space of 50,000 pages, the whole and the
// part under the space lock.
func TestTimingApply(t *testing.T) {
	if os.Getenv("PETALBOOK_TIMING") == "" {
		t.Skip("set PETALBOOK_TIMING=1")
	}
	needGit(t)
	root := t.TempDir()
	const total = 50000
	id := func(i int) string { return fmt.Sprintf("%010X", i+1) }
	at := func(i int) string { return fmt.Sprintf("d%03d/p%d.md", i%200, i) }
	text := func(i int) string {
		return pageText(id(i), fmt.Sprintf("p%d", i), strings.Repeat(fmt.Sprintf("Line of page %d.\n", i), 200))
	}
	for i := range total {
		p := filepath.Join(root, filepath.FromSlash(at(i)))
		os.MkdirAll(filepath.Dir(p), 0o755)
		if err := os.WriteFile(p, []byte(text(i)), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	git(t, root, "init", "-q", "-b", "main")
	git(t, root, "config", "gc.auto", "0") // the packing below is the only one
	git(t, root, "add", "-A")
	gitO(t, root, "commit", "-qm", "pages")
	git(t, root, "gc", "-q")
	s := openAt(t, root)
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	n := 0
	run := func(name string, rounds, pages int, moved bool) {
		var whole, locked []time.Duration
		for range rounds {
			n++
			base := headOf(t, s)
			var fs []ApplyFile
			for k := range pages {
				i := (n*977 + k*13) % total
				data, _, err := s.readFile(at(i))
				if err != nil {
					t.Fatal(err)
				}
				fs = append(fs, ApplyFile{Path: at(i), ID: id(i), BaseBlob: gitstore.BlobID(data), Data: append(data, fmt.Sprintf("device %d\n", n)...)})
				if moved && k == 0 {
					setBody(t, s, id(i), func(b string) string { return fmt.Sprintf("server %d\n", n) + b })
					if err := s.Flush(); err != nil {
						t.Fatal(err)
					}
				}
			}
			start := time.Now()
			got, err := s.checkApply(ctx, deviceBo, s.cm.git.r(), base, fs)
			if err != nil {
				t.Fatal(err)
			}
			bases := map[string][]byte{}
			if err := s.loadBases(ctx, s.cm.git.r(), got, bases); err != nil {
				t.Fatal(err)
			}
			in := time.Now()
			res, err := mutateIn(ctx, s, deviceBo, func(tx *txn) (*ApplyResult, error) {
				return s.applyLocked(tx, fmt.Sprintf("c-%d", n), base, got, bases)
			})
			locked = append(locked, time.Since(in))
			whole = append(whole, time.Since(start))
			if err != nil || res.Written != pages {
				t.Fatalf("%+v %v", res, err)
			}
		}
		sort.Slice(whole, func(i, j int) bool { return whole[i] < whole[j] })
		sort.Slice(locked, func(i, j int) bool { return locked[i] < locked[j] })
		t.Logf("%s: whole median %v, worst %v; under the lock median %v, worst %v", name,
			whole[rounds/2], whole[rounds-1], locked[rounds/2], locked[rounds-1])
	}
	run("one page, the space unchanged", 21, 1, false)
	run("one page, merged", 21, 1, true)
	run("500 pages, the space unchanged", 5, 500, false)
	for _, since := range []string{"", git(t, root, "rev-parse", "HEAD~20")} {
		start := time.Now()
		if _, err := s.FindApplied(ctx, "none", since); err != nil {
			t.Fatal(err)
		}
		t.Logf("find a change, since %q: %v", since, time.Since(start))
	}
}
