package merge

import (
	"strings"
	"testing"

	"petalbook.app/core/engine/page"
)

// A page of a format this version does not know is taken whole from the side that
// changed it, and both are kept when both did, though their changes are far apart.
func TestANewerFormatIsNeverMerged(t *testing.T) {
	const later = "petalbook_format: 2"
	base := pg(idA, "n.md", "N", "a\n\nb\n\nc\n", later)
	first := pg(idA, "n.md", "N", "a1\n\nb\n\nc\n", later)
	last := pg(idA, "n.md", "N", "a\r\n\r\nb\n\nc1\n", later)
	plain := pg(idA, "n.md", "N", "a\n\nb\n\nc\n")
	for name, c := range map[string]struct {
		base, ours, theirs Page
		want               Page
		copies             int
	}{
		"theirs changed":  {base, base, last, last, 0},
		"ours changed":    {base, last, base, last, 0},
		"theirs is newer": {plain, plain, last, last, 0},
		"both":            {base, first, last, first, 1},
		"both, one newer": {plain, pg(idA, "n.md", "N", "a1\n\nb\n\nc\n"), last, pg(idA, "n.md", "N", "a1\n\nb\n\nc\n"), 1},
	} {
		r := Merge([]Page{c.base}, []Page{c.ours}, []Page{c.theirs})
		if got := find(t, r, idA); string(got.Data) != string(c.want.Data) || len(r.Pages) != 1+c.copies {
			t.Errorf("%s: %q, %d pages", name, got.Data, len(r.Pages))
		}
		for _, p := range r.Pages {
			if p.ID == idA {
				continue
			}
			if text := string(p.Data); !strings.HasSuffix(text, "---\na\r\n\r\nb\n\nc1\n") || !strings.Contains(text, later) || !strings.Contains(text, "conflict_of: "+idA) {
				t.Errorf("%s: the copy is %q", name, text)
			}
		}
	}
	if _, _, ok := Save(page.Parse(base.Data), page.Parse(first.Data), page.Parse(last.Data)); ok {
		t.Error("a save was merged")
	}
}
