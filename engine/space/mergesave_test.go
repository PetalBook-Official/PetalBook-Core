package space

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/engine/page"
)

// saveAs saves body on the rev of p, keeping its header but for the fields given.
func saveAs(t *testing.T, s *Space, by Author, p *Page, body string, set ...any) *Page {
	t.Helper()
	q, err := s.Save(by, p.ID, p.Rev, with(p.Meta, set...), body)
	if err != nil {
		t.Fatal(err)
	}
	return q
}

func with(m page.Meta, set ...any) page.Meta {
	m = m.Clone()
	for _, f := range meta(set...) {
		if i := m.Index(f.Key); i >= 0 {
			m[i].Value = f.Value
		} else {
			m = append(m, f)
		}
	}
	return m
}

func asks(t *testing.T, s *Space, by Author, p *Page, body string, set ...any) *Page {
	t.Helper()
	before, err := s.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	_, err = s.Save(by, p.ID, p.Rev, with(p.Meta, set...), body)
	var ce *ConflictError
	if !errors.As(err, &ce) {
		t.Fatalf("want a conflict, got %v", err)
	}
	if now, _ := s.Get(p.ID); now.Rev != before.Rev || ce.Current.Rev != before.Rev {
		t.Fatal("a save that asks has changed the page, or shows another one")
	}
	return ce.Current
}

func TestTwoPeopleInDifferentParagraphsLoseNothing(t *testing.T) {
	t.Parallel()
	needGit(t)
	root := t.TempDir()
	s := openTwoAuthors(t, root)
	p, err := s.Create(ann, CreateInput{Meta: meta("title", "Notes", "tags", []any{"x"}), Body: "One.\n\nTwo.\n\nThree.\n"})
	if err != nil {
		t.Fatal(err)
	}
	if q := saveAs(t, s, ann, p, p.Body); q.Merged || q.Rev != p.Rev {
		t.Fatalf("an ordinary save counts as merged: %+v", q)
	}
	b := saveAs(t, s, bo, p, "One.\n\nTwo.\n\nThree, by Bo.\n", "tags", []any{"x", "bo"})
	a := saveAs(t, s, ann, p, "One, by Ann.\n\nTwo.\n\nThree.\n", "title", "Ann's notes")
	if want := "One, by Ann.\n\nTwo.\n\nThree, by Bo.\n"; a.Body != want || !a.Merged {
		t.Fatalf("merged %v, body %q", a.Merged, a.Body)
	}
	if a.Meta.Title() != "Ann's notes" || strings.Join(a.Meta.Tags(), ",") != "x,bo" || a.Path != "Ann's notes.md" {
		t.Fatalf("header %v at %s", a.Meta, a.Path)
	}
	if a.TextRev == a.Rev || a.TextRev == b.Rev {
		t.Fatal("the text as sent has no rev of its own")
	}
	// Each commit holds what its author did.
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	log := commitLog(t, root)
	if !strings.HasPrefix(log[0], "Ann Lee|") || !strings.HasPrefix(log[1], "Bo Chen|") {
		t.Fatalf("%q", log)
	}
	diff := git(t, root, "show", "-M", "--format=", "HEAD")
	if !strings.Contains(diff, "+One, by Ann.") || strings.Contains(diff, "+Three, by Bo.") {
		t.Fatalf("Ann's commit:\n%s", diff)
	}
}

func TestTheSameParagraphAsks(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "N"), "One.\n\nTwo.\n")
	saveAs(t, s, bo, p, "One, by Bo.\n\nTwo.\n")
	asks(t, s, ann, p, "One, by Ann.\n\nTwo.\n")
	// A field of the header is as a paragraph: the title both changed, whatever the text.
	q := mustCreate(t, s, "", meta("title", "M"), "One.\n\nTwo.\n")
	saveAs(t, s, bo, q, q.Body, "title", "M, by Bo")
	asks(t, s, ann, q, "One.\n\nTwo, by Ann.\n", "title", "M, by Ann")
}

// Nothing is guessed about a base that is not known: not one that never was,
// not a text of a burst of saves that made one commit, not another page's.
func TestABaseThatIsNotFoundAsks(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "N"), "One.\n\nTwo.\n")
	other := mustCreate(t, s, "", meta("title", "O"), "One.\n\nTwo.\n")
	mid := mustSave(t, s, p, "N", "One.\n\nTwo.\n\nThree.\n")
	mustSave(t, s, mid, "N", "One, again.\n\nTwo.\n\nThree.\n") // mid is in no commit
	flushed(t, s)
	asks(t, s, ann, mid, "One.\n\nTwo.\n\nThree, by Ann.\n")
	for _, rev := range []string{other.Rev, strings.Repeat("0", 40), "HEAD", "", "--help"} {
		q := *p
		q.Rev = rev
		asks(t, s, ann, &q, "One.\n\nTwo, by Ann.\n")
	}
}

// What is typed while a merged save is out is typed on the text that was sent,
// which is in no commit: the next save is merged from there, also after a
// restart, and again after the page has changed once more.
func TestTextTypedDuringAMergedSaveIsKept(t *testing.T) {
	t.Parallel()
	needGit(t)
	root := t.TempDir()
	s := openTwoAuthors(t, root)
	p := mustCreate(t, s, "", meta("title", "N"), "One.\n\nTwo.\n\nThree.\n")
	saveAs(t, s, bo, p, "One.\n\nTwo.\n\nThree, by Bo.\n")
	a := saveAs(t, s, ann, p, "One, by A\n\nTwo.\n\nThree.\n")
	sent := *p
	sent.Rev = a.TextRev
	s.Close()
	s = openTwoAuthors(t, root)
	b := saveAs(t, s, bo, a, "One, by A\n\nTwo.\n\nThree, by Bo.\n\nFour, by Bo.\n")
	a2 := saveAs(t, s, ann, &sent, "One, by Ann.\n\nTwo.\n\nThree.\n")
	if want := "One, by Ann.\n\nTwo.\n\nThree, by Bo.\n\nFour, by Bo.\n"; a2.Body != want || !a2.Merged {
		t.Fatalf("%q", a2.Body)
	}
	// Where the other person wrote, it asks from there too.
	asks(t, s, ann, &sent, "One, by A\n\nTwo.\n\nThree, by Ann.\n")
	// The text sent is the merge itself when the typing had it all.
	if c := saveAs(t, s, ann, b, a2.Body); c.Rev != a2.Rev || c.Merged {
		t.Fatalf("%+v", c)
	}
}

func TestTextsOfMergedSavesAreKeptForADayAndTwentyAPage(t *testing.T) {
	t.Parallel()
	b := openMergeBases(t.TempDir())
	const id, other = "01JD3K8Q7Z", "01JD3K8Q7Y"
	text := func(id string, n int) []byte {
		return []byte("---\nid: " + id + "\n---\n\n" + strings.Repeat("x", n) + "\n")
	}
	if err := b.keep(other, text(other, 1)); err != nil {
		t.Fatal(err)
	}
	for n := range keptBases + 2 {
		if err := b.keep(id, text(id, n)); err != nil {
			t.Fatal(err)
		}
		at := time.Now().Add(time.Duration(n-100) * time.Second)
		if err := os.Chtimes(b.file(id, page.Rev(text(id, n))), at, at); err != nil {
			t.Fatal(err)
		}
	}
	b.prune(id)
	for n, want := range map[int]bool{0: false, 1: false, 2: true, keptBases + 1: true} {
		if got := b.kept(id, page.Rev(text(id, n))) != nil; got != want {
			t.Errorf("text %d is there: %v", n, got)
		}
	}
	name := b.file(other, page.Rev(text(other, 1)))
	if b.kept(other, page.Rev(text(other, 1))) == nil {
		t.Fatal("another page's text went")
	}
	old := time.Now().Add(-25 * time.Hour)
	os.Chtimes(name, old, old)
	if b.kept(other, page.Rev(text(other, 1))) != nil {
		t.Error("a text older than a day is used")
	}
	openMergeBases(filepath.Dir(b.dir))
	if _, err := os.Stat(name); err == nil {
		t.Error("a text older than a day is still on the disk")
	}
	// A damaged file is no base.
	os.WriteFile(b.file(id, page.Rev(text(id, 5))), []byte("---\nid: "+id), 0o644)
	if b.kept(id, page.Rev(text(id, 5))) != nil {
		t.Error("a damaged text is used")
	}
}

// A file someone took out of the page does not come back with the text of
// someone who still had it, and is asked about where they changed that very text.
func TestAMergeBringsBackNoFileReference(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "N", "cover", "assets/c.png"), "One.\n\n![](assets/a.png) Text.\n\nTwo.\n")
	bare := with(p.Meta)
	bare = append(bare[:bare.Index("cover")], bare[bare.Index("cover")+1:]...)
	if _, err := s.Save(bo, p.ID, p.Rev, bare, "One.\n\nText.\n\nTwo.\n"); err != nil {
		t.Fatal(err)
	}
	a := saveAs(t, s, ann, p, "One.\n\n![](assets/a.png) Text.\n\nTwo, by Ann.\n")
	if a.Body != "One.\n\nText.\n\nTwo, by Ann.\n" || a.Meta.Cover() != "" {
		t.Fatalf("%v %q", a.Meta, a.Body)
	}
	asks(t, s, ann, p, "One.\n\n![](assets/a.png) Text, by Ann.\n\nTwo.\n")
	// What a save refuses is refused in a merged one: the whole page is checked.
	if _, err := s.Save(ann, p.ID, p.Rev, with(p.Meta, "page_width", "huge"), "One, by Ann.\n\n![](assets/a.png) Text.\n\nTwo.\n"); !errors.As(err, new(*InvalidError)) {
		t.Fatalf("got %v", err)
	}
}

// Whether a page is public is no part of a save, merged or not.
func TestAMergeLeavesThePublicStateAlone(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "N"), "One.\n\nTwo.\n")
	if _, err := s.SetPublic(bo, p.ID, true, new("n")); err != nil {
		t.Fatal(err)
	}
	a := saveAs(t, s, ann, p, "One.\n\nTwo, by Ann.\n")
	if v, _ := a.Meta.Get("publish"); v != true || !a.Merged {
		t.Fatalf("%v", a.Meta)
	}
}

// The service's rewrite of a link between the base and someone's change is
// nobody's edit: the paragraph with the link can still be written in.
func TestAMergeAfterALinkRewrite(t *testing.T) {
	t.Parallel()
	s := open(t)
	tg := mustCreate(t, s, "Tang", meta("title", "暮雪"), "x\n")
	p := mustCreate(t, s, "Notes", meta("title", "引用"), "见[暮雪](../Tang/暮雪.md)。\n\nTwo.\n")
	flushed(t, s)
	mustSave(t, s, tg, "夜雪", "x\n")
	now, err := s.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	saveAs(t, s, bo, now, strings.Replace(now.Body, "Two.", "Two, by Bo.", 1))
	a := saveAs(t, s, ann, p, "见[暮雪](../Tang/暮雪.md)，好。\n\nTwo.\n")
	if want := "见[暮雪](../Tang/夜雪.md \"" + tg.ID + "\")，好。\n\nTwo, by Bo.\n"; a.Body != want {
		t.Fatalf("%q", a.Body)
	}
}

// Other line ends in the base are no change of anybody's.
func TestAMergeOfAFileWithOtherLineEnds(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "N"), "One.\n\nTwo.\n")
	file := filepath.Join(s.Root(), p.Path)
	data, _ := os.ReadFile(file)
	os.WriteFile(file, []byte(strings.ReplaceAll(string(data), "\n", "\r\n")), 0o644)
	time.Sleep(5 * time.Millisecond)
	p, err := s.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	git(t, s.Root(), "add", "-A")
	git(t, s.Root(), "-c", "user.name=O", "-c", "user.email=o@example.test", "commit", "-qm", "outside")
	saveAs(t, s, bo, p, "One, by Bo.\n\nTwo.\n")
	a := saveAs(t, s, ann, p, "One.\n\nTwo, by Ann.\n")
	if a.Body != "One, by Bo.\n\nTwo, by Ann.\n" {
		t.Fatalf("%q", a.Body)
	}
}

// In a space that follows a remote the change can arrive while the save is
// being pushed: the save is made again on the new tip, and merges there.
func TestASaveMergesWithAChangeThatCameBeforeItsPush(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	p := mustCreate(t, f.s, "", meta("title", "Shared"), "One.\n\nTwo.\n")
	o := f.theirs()
	var once sync.Once
	f.net.beforePush = func() {
		once.Do(func() {
			o.write(p.Path, pageText(p.ID, "Shared", "One, by them.\n\nTwo.\n"))
			o.push("their edit")
		})
	}
	a, err := f.s.Save(Author{}, p.ID, p.Rev, meta("title", "Shared"), "One.\n\nTwo, by me.\n")
	if err != nil {
		t.Fatal(err)
	}
	if a.Body != "One, by them.\n\nTwo, by me.\n" || !a.Merged {
		t.Fatalf("%v %q", a.Merged, a.Body)
	}
	if git(t, f.root, "rev-parse", "HEAD") != f.tip() {
		t.Fatal("not at the tip")
	}
	consistent(t, f.s)
}
