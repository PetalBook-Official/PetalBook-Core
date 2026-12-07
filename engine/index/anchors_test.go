package index

import (
	"strings"
	"testing"
)

func anchorsOfPage(t *testing.T, x *Index, id string) []string {
	t.Helper()
	var out []string
	err := x.one(func(db querier) error {
		rows, err := db.Query(`SELECT a.anchor FROM anchors a JOIN pages p ON p.rowid = a.page WHERE p.id = ? ORDER BY a.anchor`, id)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var a string
			if err := rows.Scan(&a); err != nil {
				return err
			}
			out = append(out, a)
		}
		return rows.Err()
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func anchorChecks(t *testing.T, x *Index) []string {
	t.Helper()
	var out []string
	for _, c := range listChecks(t, x, KindBrokenAnchor, "").items {
		out = append(out, c.Path+">"+detailOf(t, c)["target"].(string))
	}
	return out
}

func TestAnchorsAreKeptPerPage(t *testing.T) {
	t.Parallel()
	x, m := openIndex(t), newMem()
	body := "# 总览\n\n## 小节\n\n## 小节\n\n### Notes & ideas\n\n```\n# in code\n```\n\nSetext\n------\n"
	m.put("a.md", linkPage("0000000001", "A", body))
	m.put("b.md", linkPage("0000000002", "B", "no headings\n"))
	syncAll(t, x, m, false)
	if got := strings.Join(anchorsOfPage(t, x, "0000000001"), ","); got != "notes--ideas,setext,小节,小节-1,总览" {
		t.Fatalf("after the sync: %s", got)
	}
	if got := anchorsOfPage(t, x, "0000000002"); len(got) != 0 {
		t.Fatalf("a page without headings: %v", got)
	}
	// A write replaces the rows; a rename keeps them; a delete removes them.
	if _, err := x.Put("a.md", []byte(linkPage("0000000001", "A", "## Only\n")), clock()); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(anchorsOfPage(t, x, "0000000001"), ","); got != "only" {
		t.Fatalf("after a write: %s", got)
	}
	delete(m.files, "a.md")
	m.put("n/a.md", linkPage("0000000001", "A", "## Only\n"))
	if _, err := x.Put("n/a.md", m.files["n/a.md"].data, clock()); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(anchorsOfPage(t, x, "0000000001"), ","); got != "only" {
		t.Fatalf("after a move: %s", got)
	}
	if err := x.Forget([]string{"n/a.md"}, nil); err != nil {
		t.Fatal(err)
	}
	var left int
	if err := x.one(func(db querier) error {
		return db.QueryRow(`SELECT count(*) FROM anchors`).Scan(&left)
	}); err != nil || left != 0 {
		t.Fatalf("rows left after a delete: %d %v", left, err)
	}
}

func TestAnchorBrokenOfLinks(t *testing.T) {
	t.Parallel()
	x, m := openIndex(t), newMem()
	m.put("a.md", linkPage("0000000001", "A", "## 小节\n\n## Other\n"))
	m.put("s.md", linkPage("0000000002", "S",
		"[ok](a.md#小节)\n\n[enc](a.md#%E5%B0%8F%E8%8A%82)\n\n[bad](a.md#nope)\n\n[id](a.md#nope-too \"0000000001\")\n\n[top](a.md)\n\n[gone](z.md#x)\n"))
	syncAll(t, x, m, false)
	out, ok, err := x.OutLinks("0000000002")
	if err != nil || !ok || len(out) != 6 {
		t.Fatalf("%+v %v %v", out, ok, err)
	}
	var got []bool
	for _, l := range out {
		got = append(got, l.AnchorBroken)
	}
	if want := []bool{false, false, true, true, false, false}; !equalBools(got, want) {
		t.Fatalf("anchorBroken %v, want %v", got, want)
	}
	if out[1].Anchor != "小节" {
		t.Errorf("a percent-encoded anchor is kept decoded: %q", out[1].Anchor)
	}
}

func equalBools(a, b []bool) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i] != b[i] {
			return false
		}
	}
	return true
}

func TestBrokenAnchorCheckFollowsTheTarget(t *testing.T) {
	t.Parallel()
	x, m := openIndex(t), newMem()
	m.put("a.md", linkPage("0000000001", "A", "## Alpha\n"))
	m.put("s.md", linkPage("0000000002", "S", "[a](a.md#alpha)\n\n[b](a.md#beta)\n\n[c](a.md#gamma \"0000000001\")\n\n[z](z.md#x)\n"))
	syncAll(t, x, m, false)
	if got := strings.Join(anchorChecks(t, x), " "); got != "s.md>a.md#beta s.md>a.md#gamma" {
		t.Fatalf("after the sync: %s", got)
	}
	c := listChecks(t, x, KindBrokenAnchor, "")
	if c.counts[KindBrokenAnchor] != 2 || c.counts[KindBrokenLink] != 1 {
		t.Fatalf("counts %v", c.counts)
	}
	// The target gains a heading: one link is fine now, with no write to the linking page.
	if _, err := x.Put("a.md", []byte(linkPage("0000000001", "A", "## Alpha\n\n## Beta\n")), clock()); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(anchorChecks(t, x), " "); got != "s.md>a.md#gamma" {
		t.Fatalf("after the heading was added: %s", got)
	}
	// It loses all of them: both are broken again.
	if _, err := x.Put("a.md", []byte(linkPage("0000000001", "A", "text\n")), clock()); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(anchorChecks(t, x), " "); got != "s.md>a.md#alpha s.md>a.md#beta s.md>a.md#gamma" {
		t.Fatalf("after the headings went: %s", got)
	}
	// The linking page changes its links.
	if _, err := x.Put("s.md", []byte(linkPage("0000000002", "S", "[a](a.md)\n")), clock()); err != nil {
		t.Fatal(err)
	}
	if got := anchorChecks(t, x); len(got) != 0 {
		t.Fatalf("after the links went: %v", got)
	}
	// A link to a page that is not there is a broken link, not a broken anchor; when the page appears
	// without the heading, the anchor is.
	if _, err := x.Put("s.md", []byte(linkPage("0000000002", "S", "[z](z.md#x)\n")), clock()); err != nil {
		t.Fatal(err)
	}
	if got := anchorChecks(t, x); len(got) != 0 {
		t.Fatalf("a link to nowhere: %v", got)
	}
	if _, err := x.Put("z.md", []byte(linkPage("0000000003", "Z", "## Y\n")), clock()); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(anchorChecks(t, x), " "); got != "s.md>z.md#x" {
		t.Fatalf("after the target appeared: %s", got)
	}
	// Deleting the page that links removes its rows.
	if err := x.Forget([]string{"s.md"}, nil); err != nil {
		t.Fatal(err)
	}
	if got := anchorChecks(t, x); len(got) != 0 {
		t.Fatalf("after the delete: %v", got)
	}
}
