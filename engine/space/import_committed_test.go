package space

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
)

var svc = Author{Name: "Service", Email: "svc@example.test"}

func TestImportCommittedKeepsIdsLinksAndAttachmentsInOneCommit(t *testing.T) {
	t.Parallel()
	needGit(t)
	root := t.TempDir()
	s := openTwoAuthors(t, root)
	s.Flush()
	// A change by another author is waiting: it must be committed on its own, before the import.
	pending, err := s.Create(ann, CreateInput{Meta: meta("title", "Pending"), Body: "p\n"})
	if err != nil {
		t.Fatal(err)
	}
	const aID, bID = "01JD3K8Q7Z", "01JD3K8Q80"
	pic := []byte("\x89PNG picture")
	stored := AssetName("pic.png", pic)
	items := []ImportPage{
		{ID: aID, Folder: "Basics", Meta: meta("title", "First", "created", "2026-01-02"),
			Body:   "See [Second](../Second.md \"" + bID + "\").\n\n![pic](/assets/" + aID + "/" + stored + ")\n",
			Assets: []ImportAsset{{Name: stored, Data: pic, Stored: true}}},
		{ID: bID, Meta: meta("title", "Second"), Body: "Back to [First](Basics/First.md \"" + aID + "\").\n"},
	}
	pages, files, err := s.ImportCommitted(svc, "Getting started", items, "Add the welcome pages")
	if err != nil || pages != 2 || files != 1 {
		t.Fatalf("%d %d %v", pages, files, err)
	}
	// Committed already: nothing is pending and the work tree is clean.
	if got, _ := gitTry(root, "status", "--porcelain"); got != "" {
		t.Fatalf("not committed: %q", got)
	}
	log := commitLog(t, root)
	if len(log) < 2 {
		t.Fatalf("%q", log)
	}
	top := strings.SplitN(log[0], "|", 4)
	if top[0] != "Service" || top[2] != "Add the welcome pages" {
		t.Fatalf("the import's commit: %q", log[0])
	}
	if strings.Contains(log[0], pending.Path) {
		t.Fatalf("the waiting change was swept into the import's commit: %q", log[0])
	}
	if !strings.Contains(log[1], "Ann Lee") || !strings.Contains(log[1], pending.Path) {
		t.Fatalf("the waiting change keeps its own commit: %q", log[1])
	}
	// The ids are the given ones, so the links name pages that exist.
	a, err := s.Get(aID)
	if err != nil || a.Folder != "Getting started/Basics" || a.Meta.String("created") != "2026-01-02" {
		t.Fatalf("%+v %v", a, err)
	}
	if _, err := s.Get(bID); err != nil {
		t.Fatal(err)
	}
	links, err := s.Links(aID)
	if err != nil || len(links) != 1 || links[0].Target == nil || links[0].Target.ID != bID {
		t.Fatalf("%+v %v", links, err)
	}
	data, err := os.ReadFile(filepath.Join(root, "assets", aID, stored))
	if err != nil || string(data) != string(pic) {
		t.Fatalf("the attachment: %v", err)
	}
	if !strings.Contains(a.Body, "/assets/"+aID+"/"+stored) {
		t.Fatalf("the body's address changed: %q", a.Body)
	}
}

func TestImportCommittedGivesAnewIdWhenTheGivenOneIsTaken(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "Mine"), "m\n")
	pages, _, err := s.ImportCommitted(svc, "Copy", []ImportPage{{ID: p.ID, Meta: meta("title", "Theirs"), Body: "t\n"}}, "Add the welcome pages")
	if err != nil || pages != 1 {
		t.Fatalf("%d %v", pages, err)
	}
	got, err := s.Get(p.ID)
	if err != nil || got.Meta.Title() != "Mine" {
		t.Fatalf("the page that was there was replaced: %+v %v", got, err)
	}
	if n, _ := s.PageCount(); n != 2 {
		t.Fatalf("%d pages", n)
	}
}

func TestImportCommittedRefusesAnEmptyMessageAndABadStoredName(t *testing.T) {
	t.Parallel()
	s := open(t)
	if _, _, err := s.ImportCommitted(svc, "X", []ImportPage{{Meta: meta("title", "A")}}, " "); err == nil {
		t.Fatal("a commit without a message")
	}
	bad := []ImportPage{{Meta: meta("title", "A"), Assets: []ImportAsset{{Name: "../x.png", Data: []byte("x"), Stored: true}}}}
	if _, _, err := s.ImportCommitted(svc, "X", bad, "m"); err == nil {
		t.Fatal("a stored name that is a path")
	}
	if n, _ := s.PageCount(); n != 0 {
		t.Fatalf("%d pages after refusals", n)
	}
}

func TestImportWithoutAnIDOrTokenIsAsBefore(t *testing.T) {
	t.Parallel()
	s := open(t)
	data := []byte("x")
	pages, files, err := s.Import(Author{}, "In", []ImportPage{{Meta: meta("title", "A"), Body: "![i](@@pic@@)\n",
		Assets: []ImportAsset{{Token: "@@pic@@", Name: "pic.png", Data: data}, {Name: "other.png", Data: []byte("y")}}}})
	if err != nil || pages != 1 || files != 2 {
		t.Fatalf("%d %d %v", pages, files, err)
	}
	list, err := s.List(indexQueryAll())
	if err != nil || len(list.Items) != 1 || !page.ValidID(list.Items[0].ID) {
		t.Fatalf("%+v %v", list, err)
	}
	p, _ := s.Get(list.Items[0].ID)
	if !strings.Contains(p.Body, "/assets/"+p.ID+"/"+AssetName("pic.png", data)) {
		t.Fatalf("%q", p.Body)
	}
}

func indexQueryAll() index.Query { return index.Query{Limit: 50} }
