package space

import (
	"strings"
	"testing"
)

// Pages as PetalBook exports them: they link by relative path with the id of
// the target as the title. Some names are taken, one link leaves the import.
func TestImportOfExportedPagesKeepsItsLinksWorking(t *testing.T) {
	t.Parallel()
	s := open(t)
	mustCreate(t, s, "", meta("title", "Alpha"), "taken\n")
	items := []ImportPage{
		{WasID: oldA, Meta: meta("title", "Alpha"), Body: "To [Beta](Notes/Beta.md#top \"" + oldB + "\") and [C](Notes/C.md \"" + oldC + "\") and [x](Gone.md \"" + gone + "\").\n"},
		{WasID: oldB, Folder: "Notes", Meta: meta("title", "Beta"), Body: "Back to [Alpha](../Alpha.md \"" + oldA + "\").\n"},
		{WasID: oldC, Folder: "Notes", Meta: meta("title", "C"), Body: "To [Beta](Beta.md \"" + oldB + "\").\n"},
	}
	if n, _, err := s.Import(svc, "In", items); err != nil || n != 3 {
		t.Fatalf("%d %v", n, err)
	}
	a, b, c := importedBody(t, s, "Alpha", ""), importedBody(t, s, "Beta"), importedBody(t, s, "C")
	if !strings.Contains(a.Body, "(Notes/Beta.md#top \""+b.ID+"\")") || !strings.Contains(a.Body, "(Notes/C.md \""+c.ID+"\")") ||
		!strings.Contains(a.Body, "(Gone.md \""+gone+"\")") {
		t.Fatalf("%q", a.Body)
	}
	if bad := brokenLinks(t, s); len(bad) != 1 || !strings.Contains(bad[0], "Gone.md") {
		t.Fatalf("only the link to a page outside the import is broken: %v", bad)
	}
	if bl, _, _, err := s.Backlinks(b.ID, ""); err != nil || len(bl) != 2 {
		t.Fatalf("%+v %v", bl, err)
	}
}
