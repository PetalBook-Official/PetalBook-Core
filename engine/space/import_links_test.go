package space

import (
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/index"
)

// Ids the pages of an import had where they came from. The import gives every
// page a new id.
const (
	oldA = "01JD3K8Q7Z"
	oldB = "01JD3K8Q80"
	oldC = "01JD3K8Q81"
	gone = "01JD3K8Q82"
)

// importedBody is the page with the title; with body, the one whose body is
// that, or ("" ) the one whose body is not just "taken\n" (a page made before).
func importedBody(t *testing.T, s *Space, title string, body ...string) *Page {
	t.Helper()
	res, err := s.List(index.Query{Recursive: true, Limit: 200})
	if err != nil {
		t.Fatal(err)
	}
	for _, it := range res.Items {
		if it.Title != title {
			continue
		}
		p, err := s.Get(it.ID)
		if err != nil {
			t.Fatal(err)
		}
		if len(body) == 0 || body[0] == "" && p.Body != "taken\n" || p.Body == body[0] {
			return p
		}
	}
	t.Fatalf("no page titled %q", title)
	return nil
}

func TestImportRewritesLinksBetweenImportedPages(t *testing.T) {
	t.Parallel()
	s := open(t)
	items := []ImportPage{
		{WasID: oldA, Meta: meta("title", "Alpha"), Body: "To [Beta](Beta.md \"" + oldB + "\").\n"},
		{WasID: oldB, Meta: meta("title", "Beta"), Body: "Back to [Alpha](Alpha.md \"" + oldA + "\").\n"},
	}
	if n, _, err := s.Import(svc, "", items); err != nil || n != 2 {
		t.Fatalf("%d %v", n, err)
	}
	a, b := importedBody(t, s, "Alpha"), importedBody(t, s, "Beta")
	if a.ID == oldA || b.ID == oldB {
		t.Fatal("the pages must have new ids")
	}
	if !strings.Contains(a.Body, "(Beta.md \""+b.ID+"\")") || !strings.Contains(b.Body, "(Alpha.md \""+a.ID+"\")") {
		t.Fatalf("links: %q %q", a.Body, b.Body)
	}
	if bad := brokenLinks(t, s); len(bad) != 0 {
		t.Fatalf("broken: %v", bad)
	}
	for _, p := range []*Page{a, b} {
		if bl, _, _, err := s.Backlinks(p.ID, ""); err != nil || len(bl) != 1 {
			t.Fatalf("backlinks of %s: %+v %v", p.Meta.Title(), bl, err)
		}
	}
}

func TestImportRewritesLinksAcrossFoldersAndIntoAFolder(t *testing.T) {
	t.Parallel()
	s := open(t)
	items := []ImportPage{
		{WasID: oldA, Meta: meta("title", "Alpha"), Body: "To [Beta](Sub/Beta.md \"" + oldB + "\").\n"},
		{WasID: oldB, Folder: "Sub", Meta: meta("title", "Beta"), Body: "Up to [Alpha](../Alpha.md \"" + oldA + "\").\n"},
	}
	if _, _, err := s.Import(svc, "Into", items); err != nil {
		t.Fatal(err)
	}
	a, b := importedBody(t, s, "Alpha"), importedBody(t, s, "Beta")
	if a.Path != "Into/Alpha.md" || b.Path != "Into/Sub/Beta.md" {
		t.Fatalf("%s %s", a.Path, b.Path)
	}
	if !strings.Contains(a.Body, "(Sub/Beta.md \""+b.ID+"\")") || !strings.Contains(b.Body, "(../Alpha.md \""+a.ID+"\")") {
		t.Fatalf("links: %q %q", a.Body, b.Body)
	}
	if bad := brokenLinks(t, s); len(bad) != 0 {
		t.Fatalf("broken: %v", bad)
	}
	if bl, _, _, err := s.Backlinks(b.ID, ""); err != nil || len(bl) != 1 {
		t.Fatalf("%+v %v", bl, err)
	}
}

func TestImportFollowsTheNewFileNameOfALinkedPage(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Beta"), "already here\n")
	items := []ImportPage{
		{WasID: oldA, Meta: meta("title", "Alpha"), Body: "To [Beta](Beta.md#part \"" + oldB + "\").\n"},
		{WasID: oldB, Meta: meta("title", "Beta"), Body: "x\n"},
	}
	if _, _, err := s.Import(svc, "", items); err != nil {
		t.Fatal(err)
	}
	a := importedBody(t, s, "Alpha")
	b := importedBody(t, s, "Beta", "x\n")
	if b.Path == "Beta.md" {
		t.Fatalf("the imported page must have a numbered name: %+v", b)
	}
	// The anchor stays, the path and the id are the imported page's.
	want := "(" + strings.ReplaceAll(b.Path, " ", "%20") + "#part \"" + b.ID + "\")"
	if !strings.Contains(a.Body, want) {
		t.Fatalf("want %s in %q", want, a.Body)
	}
	if bad := brokenLinks(t, s); len(bad) != 0 {
		t.Fatalf("broken: %v", bad)
	}
	if bl, _, _, err := s.Backlinks(b.ID, ""); err != nil || len(bl) != 1 {
		t.Fatalf("%+v %v", bl, err)
	}
}

func TestImportLeavesOtherLinksAsWritten(t *testing.T) {
	t.Parallel()
	s := open(t)
	body := "[out](Elsewhere.md \"" + gone + "\") [web](https://example.test/a.md \"" + oldB + "\") [plain](Beta.md) [mail](mailto:a@b.test)\n"
	items := []ImportPage{
		{WasID: oldA, Meta: meta("title", "Alpha"), Body: body},
		{WasID: oldB, Meta: meta("title", "Beta"), Body: "x\n"},
	}
	if _, _, err := s.Import(svc, "", items); err != nil {
		t.Fatal(err)
	}
	if a := importedBody(t, s, "Alpha"); a.Body != body {
		t.Fatalf("changed: %q", a.Body)
	}
}

// A copy that keeps ids (the welcome pages) gives a page whose id is taken a
// new one; when its file name is taken too, the links to it follow the path.
func TestImportCommittedFollowsTheNewPathOfARenamedPage(t *testing.T) {
	t.Parallel()
	s := open(t)
	mine := mustCreate(t, s, "", meta("title", "First"), "mine\n")
	const bID = "01JD3K8Q80"
	items := []ImportPage{
		{ID: mine.ID, Meta: meta("title", "First"), Body: "theirs\n"},
		{ID: bID, Meta: meta("title", "Second"), Body: "Back to [First](First.md \"" + mine.ID + "\").\n"},
	}
	if _, _, err := s.ImportCommitted(svc, "", items, "Add the welcome pages"); err != nil {
		t.Fatal(err)
	}
	first := importedBody(t, s, "First", "theirs\n")
	second, err := s.Get(bID)
	if err != nil || first.Path == "First.md" {
		t.Fatalf("%+v %v", first, err)
	}
	if want := "(" + strings.ReplaceAll(first.Path, " ", "%20") + " \"" + first.ID + "\")"; !strings.Contains(second.Body, want) {
		t.Fatalf("want %s in %q", want, second.Body)
	}
	if bad := brokenLinks(t, s); len(bad) != 0 {
		t.Fatalf("broken: %v", bad)
	}
}

// The files of a page whose old id was only where it came from are not at
// that id here: an absolute address stays as written.
func TestImportLeavesAbsoluteAssetAddressesOfAnOldIDAlone(t *testing.T) {
	t.Parallel()
	s := open(t)
	body := "![i](/assets/" + oldB + "/x.png)\n\nTo [Beta](Beta.md \"" + oldB + "\").\n"
	items := []ImportPage{
		{WasID: oldA, Meta: meta("title", "Alpha", "cover", "/assets/"+oldB+"/x.png"), Body: body},
		{WasID: oldB, Meta: meta("title", "Beta"), Body: "x\n"},
	}
	if _, _, err := s.Import(svc, "", items); err != nil {
		t.Fatal(err)
	}
	a, b := importedBody(t, s, "Alpha"), importedBody(t, s, "Beta")
	want := "![i](/assets/" + oldB + "/x.png)\n\nTo [Beta](Beta.md \"" + b.ID + "\").\n"
	if a.Body != want || a.Meta.String("cover") != "/assets/"+oldB+"/x.png" {
		t.Fatalf("%q %q", a.Body, a.Meta.String("cover"))
	}
}

// An old id that more than one imported file had names no page: links to it
// stay as written.
func TestImportDoesNotFollowAnOldIDThatTwoFilesHad(t *testing.T) {
	t.Parallel()
	s := open(t)
	link := "[a](A1.md \"" + oldA + "\")\n"
	items := []ImportPage{
		{WasID: oldA, Meta: meta("title", "A1"), Body: "one\n"},
		{WasID: oldA, Meta: meta("title", "A2"), Body: "two\n"},
		{WasID: oldB, Meta: meta("title", "Linker"), Body: link},
	}
	if _, _, err := s.Import(svc, "", items); err != nil {
		t.Fatal(err)
	}
	if got := importedBody(t, s, "Linker"); got.Body != link {
		t.Fatalf("%q", got.Body)
	}
}

// What was in the space before is not touched by an import that gives pages
// new ids.
func TestImportLeavesExistingPagesByteIdentical(t *testing.T) {
	t.Parallel()
	s := open(t)
	old := mustCreate(t, s, "", meta("title", "Old"), "See [Alpha](Alpha.md \""+oldA+"\") and ![i](/assets/"+oldA+"/x.png).\n")
	before, _, err := s.readFile(old.Path)
	if err != nil {
		t.Fatal(err)
	}
	items := []ImportPage{
		{WasID: oldA, Meta: meta("title", "Alpha"), Body: "To [B](B.md \"" + oldB + "\")\n"},
		{WasID: oldB, Meta: meta("title", "B"), Body: "x\n"},
	}
	if _, _, err := s.Import(svc, "", items); err != nil {
		t.Fatal(err)
	}
	after, _, err := s.readFile(old.Path)
	if err != nil || string(after) != string(before) {
		t.Fatalf("changed: %q -> %q (%v)", before, after, err)
	}
}

func wasIDItems() []ImportPage {
	return []ImportPage{
		{WasID: oldA, Meta: meta("title", "Alpha"), Body: "To [Beta](Sub/Beta.md \"" + oldB + "\")\n"},
		{WasID: oldB, Folder: "Sub", Meta: meta("title", "Beta"), Body: "Up [Alpha](../Alpha.md \"" + oldA + "\")\n"},
		{WasID: oldC, Meta: meta("title", "C"), Body: "c\n"},
	}
}

// An import with followed ids that fails part way leaves nothing behind, and a
// second try makes all of it.
func TestImportWithOldIDsThatFailsLeavesNothing(t *testing.T) {
	t.Parallel()
	for _, at := range []struct {
		step string
		n    int
	}{{"import page made", 2}, {"import page made", 3}, {"import committing", 1}} {
		t.Run(fmt.Sprintf("%s %d", at.step, at.n), func(t *testing.T) {
			t.Parallel()
			needGit(t)
			root := t.TempDir()
			s := openTwoAuthors(t, root)
			s.Flush()
			before := len(commitLog(t, root))
			seen := 0
			s.step = func(name string) error {
				if name == at.step {
					if seen++; seen == at.n {
						return errors.New("injected")
					}
				}
				return nil
			}
			if _, _, err := s.ImportCommitted(svc, "In", wasIDItems(), "Add pages"); err == nil {
				t.Fatal("the failure was not reported")
			}
			s.step = nil
			if n, _ := s.PageCount(); n != 0 {
				t.Fatalf("%d pages left behind", n)
			}
			s.Flush()
			if got := commitLog(t, root); len(got) != before {
				t.Fatalf("a commit was made: %q", got[0])
			}
			if got, _ := gitTry(root, "status", "--porcelain"); got != "" {
				t.Fatalf("files left behind: %q", got)
			}
			if n, _, err := s.ImportCommitted(svc, "In", wasIDItems(), "Add pages"); err != nil || n != 3 {
				t.Fatalf("the second try: %d %v", n, err)
			}
			if bad := brokenLinks(t, s); len(bad) != 0 {
				t.Fatalf("broken: %v", bad)
			}
		})
	}
}

// renameAssetDirs works in one pass over a body: the cost does not grow with
// the number of renamed pages for every page (4000 pages, each with a file).
func TestRenameAssetDirsIsOnePassOverTheBody(t *testing.T) {
	t.Parallel()
	const n = 20000
	renamed := make(map[string]string, n)
	ids := make([]string, n)
	for i := range ids {
		ids[i] = fmt.Sprintf("%010d", i)
		renamed[ids[i]] = fmt.Sprintf("N%09d", i)
	}
	start := time.Now()
	for i, id := range ids {
		got := renameAssetDirs("![i](/assets/"+id+"/x.png) and assets/"+id+"/y.png", renamed)
		if want := "![i](/assets/" + renamed[id] + "/x.png) and assets/" + renamed[id] + "/y.png"; got != want {
			t.Fatalf("%d: %q", i, got)
		}
	}
	d := time.Since(start)
	t.Logf("%d bodies, %d renamed ids: %v", n, n, d)
	if d > 3*time.Second {
		t.Fatalf("too slow: %v", d)
	}
}
