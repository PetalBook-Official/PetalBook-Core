package mdparse_test

import (
	"fmt"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/publish"
	"petalbook.app/core/internal/headings"
	"petalbook.app/core/internal/links"
	"petalbook.app/core/internal/mdparse"
)

func body(in string) publish.Rendered {
	served := func(rel string) (string, bool) { return "/p/h/" + rel, true }
	return publish.Body(in, publish.Options{Dir: "Notes", PageURL: served, AssetURL: served})
}

// long are texts that a parser without limits takes a time for that grows with
// the square of their length, each about size bytes.
func long(size int) map[string]string {
	fill := func(s string, share int) string { return strings.Repeat(s, max(size/share/len(s), 1)) }
	var refs, notes strings.Builder
	for i := 0; refs.Len()+notes.Len() < size; i++ {
		fmt.Fprintf(&refs, "[^%d] ", i)
		fmt.Fprintf(&notes, "[^%d]: a\n", i)
	}
	return map[string]string{
		"numbered lists and empty lines": fill("1. ", 2) + fill("\n", 2),
		"bulleted lists":                 fill("- ", 1) + "a",
		"quotes":                         fill("> ", 1) + "a",
		"quotes without spaces":          fill(">", 1) + "a",
		"quotes and lists":               fill("> - ", 2) + "a\n" + fill("\n", 2),
		"notes":                          fill("[^a]: ", 2) + "a\n" + fill("\n", 2),
		"lists in quotes over lines":     fill("> ", 2) + "a\n" + fill("b\n", 2),
		"code spans that do not end":     fill("\\```\n", 1),
		"code spans of two on one line":  fill("\\```", 1),
		"addresses that do not end":      fill("[a](", 1),
		"addresses in angle brackets":    fill("[a](<", 1) + ">",
		"pictures that do not end":       fill("![a](b", 1),
		"marks that close nothing":       fill("~a*", 1),
		"brackets around brackets":       fill("[", 4) + fill("a*]", 1),
		"brackets on many lines":         fill("[^a]\n[ ]\n", 1),
		"many footnotes":                 refs.String() + "\n\n" + notes.String(),
		"definitions":                    fill("[a]: b.md\n", 1),
		"definitions with open titles":   fill("[a]: b.md \"\n", 1),
		"definitions and many lines":     strings.Repeat("[a]: b.md\n", min(size/20, 4999)) + fill("a\n", 2),
		"one title over many lines":      "[a]: b.md\n\"" + fill("a\n", 1) + "\"",
		"one label over many lines":      "[" + fill("a\n", 1) + "]: b.md",
		"titles that do not end":         fill("[a]: b.md\n(a\n", 1),
		"titles with words after them":   fill("[a]: b.md\n'a' ", 1),
		"notes with no mark":             fill("[^a]: b\n", 1),
		"addresses that open twice":      fill("[a](<b<", 1) + ">",
		"a table of short rows":          fill("|a", 40) + "\n" + fill("|-", 40) + "\n" + fill("|\n", 2),
		"many tables of short rows":      strings.Repeat(strings.Repeat("|a", 300)+"\n"+strings.Repeat("|-", 300)+"\n"+strings.Repeat("|\n", 300)+"\n", max(size/1800, 1)),
		"code with bars in cells":        "|a|\n|-|\n" + fill("|`a\\|b`|\n", 1),
		"code with bars in one cell":     "|a|\n|-|\n|" + fill("`a\\|b` ", 1),
		"one code of bars":               "|a|\n|-|\n|`" + fill("\\|", 1) + "`",
		"a long address used many times": "[a]: " + fill("x", 2) + ".md\n\n" + fill("[a] ", 2),
	}
}

// Each of these is read in a second, by all who read pages. The limit is for a busy machine with the
// race detector: what grows with the square of the length takes minutes.
func TestLongTextsAreRead(t *testing.T) {
	for name, in := range long(longSize) {
		for who, read := range map[string]func(){
			"the page":     func() { body(in) },
			"its links":    func() { links.Extract("a.md", []byte(in+"\n\nb.md")) },
			"its shape":    func() { links.Look(in) },
			"its headings": func() { headings.Of("# a\n\n" + in) },
		} {
			start := time.Now()
			read()
			if d := time.Since(start); d > 20*time.Second {
				t.Errorf("%s, %s: %v", name, who, d)
			} else {
				t.Logf("%s, %s: %v", name, who, d)
			}
		}
	}
}

func TestNestingIsReadToALimit(t *testing.T) {
	for _, c := range []struct {
		in, tag string
		want    int
	}{
		{strings.Repeat("> ", 40) + "a", "<blockquote>", 40},
		{strings.Repeat("- ", 40) + "a", "<ul>", 40},
		{strings.Repeat("> ", 500) + "a", "<blockquote>", mdparse.MaxNestingForTest},
		{strings.Repeat("- ", 500) + "a", "<ul>", mdparse.MaxNestingForTest / 2},
		{strings.Repeat("[^a]: x\n\n", mdparse.MaxNotesForTest+5) + strings.Repeat("[^a] ", 3), `<li id="fn:`, 1},
	} {
		r := body(c.in)
		if got := strings.Count(r.HTML, c.tag); got != c.want || !strings.Contains(r.HTML, "a") {
			t.Errorf("%.20q: %d of %s, want %d", c.in, got, c.tag, c.want)
		}
	}
	// The items of a list at the limit stay items, and what follows it is read as always.
	deep := strings.Repeat("> ", mdparse.MaxNestingForTest-2)
	r := body(deep + "- a\n" + deep + "- b\n" + deep + "- c\n\n- d\n- e")
	if strings.Count(r.HTML, "<ul>") != 2 || strings.Count(r.HTML, "<li>") != 5 {
		t.Errorf("items at the limit: %s", r.HTML)
	}
}

func TestCodeSpansAreFound(t *testing.T) {
	for in, want := range map[string]string{
		"`a` ``b`c`` `d":            "<code>a</code> <code>b`c</code> `d",
		"``a` b` ``` c``":           "<code>a` b` ``` c</code>",
		"\\``a` b":                  "`<code>a</code> b",
		"a `b\nc` d `` e":           "a <code>b c</code> d `` e",
		"`a [`b`](#x) c":            "<code>a [</code>b`](#x) c",
		"[``a``](#x) ``b":           `<a href="#x"><code>a</code></a> ` + "``b",
		"``a\n\n``b``":              "``a</p>\n<p><code>b</code>",
		"| a |\n| - |\n| `b\\|c` |": "<code>b|c</code>",
	} {
		if r := body(in); !strings.Contains(r.HTML, want) {
			t.Errorf("%q: %s", in, r.HTML)
		}
	}
}

func TestAddressesOfLinksAreFound(t *testing.T) {
	for in, want := range map[string]string{
		"[a](#b(c)d)":        `<a href="#b(c)d">a</a>`,
		"[a](<#b c>)":        `<a href="#b%20c">a</a>`,
		"[a](\n#b)":          `<a href="#b">a</a>`,
		"[a](#b 'c')":        `<a href="#b">a</a>`,
		"[a](#b\\()":         `<a href="#b(">a</a>`,
		"[a](<#b)":           "[a](&lt;#b)",
		"[a](<#b [c](<#d>)":  `[a](&lt;#b <a href="#d">c</a>`,
		"[a](#b [c](#d)":     `[a](#b <a href="#d">c</a>`,
		"[a](<b)\n\n[a]: #c": `<a href="#c">a</a>(&lt;b)`,
		"[a](#" + strings.Repeat("(", 32) + strings.Repeat(")", 32) + ")": `<a href="#`,
		"[a](#" + strings.Repeat("(", 33) + strings.Repeat(")", 33) + ")": "<p>[a](#",
	} {
		if r := body(in); !strings.Contains(r.HTML, want) {
			t.Errorf("%q: %s", in, r.HTML)
		}
	}
}

func TestMarksAreReadToALimit(t *testing.T) {
	const n = mdparse.MaxMarksForTest / 2
	r := body(strings.Repeat("**a** ", n+5) + "~~b~~\n\n**c**")
	if strings.Count(r.HTML, "<strong>") != n+1 || strings.Count(r.HTML, "**a**") != 5 ||
		!strings.Contains(r.HTML, "~~b~~</p>\n<p><strong>c</strong>") {
		t.Errorf("%d bold, %d as text: %s", strings.Count(r.HTML, "<strong>"), strings.Count(r.HTML, "**a**"), r.HTML[len(r.HTML)-200:])
	}
}

// A table is read whole as long as its rows are not filled up with a great many cells.
func TestTablesAreReadToALimit(t *testing.T) {
	table := func(cols, rows int, row string) string {
		return strings.Repeat("|a", cols) + "\n" + strings.Repeat("|-", cols) + "\n" + strings.Repeat(row+"\n", rows)
	}
	for _, c := range []struct {
		name, in string
		cells    int
	}{
		{"full", table(200, 5000, strings.Repeat("|b", 200)), 1_000_000},
		{"sparse", table(50, 2000, "|b"), 100_000},
		{"far too sparse", table(1000, 2000, "|b"), 0},
	} {
		r := body(c.in)
		if got := strings.Count(r.HTML, "<td>"); got != c.cells || !strings.Contains(r.HTML, "b") {
			t.Errorf("%s: %d cells, want %d", c.name, got, c.cells)
		}
	}
}

// However many definitions follow each other, each is one.
func TestManyDefinitionsAreRead(t *testing.T) {
	many := func(at string) string {
		var in strings.Builder
		in.WriteString("[p1] [p5999]\n\n")
		for i := range 6000 {
			fmt.Fprintf(&in, "[p%d]: "+at+"\n", i, i)
		}
		return in.String() + "and words"
	}
	if r := body(many("#p%d")); strings.Count(r.HTML, "<a ") != 2 || !strings.Contains(r.HTML, "<p>and words</p>") {
		t.Errorf("%d links: %.300s", strings.Count(r.HTML, "<a "), r.HTML)
	}
	l := links.Extract("a.md", []byte(many("p%d.md")))
	if len(l) != 2 || l[0].Path != "p1.md" || l[1].Path != "p5999.md" || l[1].DestStart < 0 {
		t.Errorf("%+v", l)
	}
}

// What is nested deeper than the limit is shown as text, and none of it is lost.
func TestNestedTextIsKept(t *testing.T) {
	for _, mark := range []string{"- ", "1. ", "> "} {
		for _, depth := range []int{20, mdparse.MaxNestingForTest + 30} {
			var in strings.Builder
			for i := range depth {
				if mark == "> " {
					fmt.Fprintf(&in, "%sw%dw\n\n", strings.Repeat(mark, i+1), i)
				} else {
					fmt.Fprintf(&in, "%s%sw%dw\n", strings.Repeat(" ", len(mark)*i), mark, i)
				}
			}
			r := body(in.String())
			for i := range depth {
				if !strings.Contains(r.HTML, fmt.Sprintf("w%dw", i)) {
					t.Errorf("%q, %d deep: w%dw is lost", mark, depth, i)
					break
				}
			}
			if depth == 20 && strings.Contains(r.HTML, "<pre>") {
				t.Errorf("%q, %d deep: %s", mark, depth, r.HTML)
			}
		}
	}
}

func TestLongAddressesUsedManyTimes(t *testing.T) {
	r := body("[a]: #" + strings.Repeat("x", 490_000) + "\n\n" + strings.Repeat("[a] ", 10_000))
	if n := strings.Count(r.HTML, "<a "); n != 4 || strings.Count(r.HTML, "[a]") != 9_996 {
		t.Errorf("%d links, %d bytes", n, len(r.HTML))
	}
	in := strings.Repeat("[a] ", 500) + "\n\n[a]: https://example.com/" + strings.Repeat("x", 100)
	if r := body(in); strings.Count(r.HTML, "<a ") != 500 {
		t.Errorf("%d links of 500", strings.Count(r.HTML, "<a "))
	}
}

// A label of several lines, in a quote, is found as goldmark finds it.
func TestLabelsOverLines(t *testing.T) {
	for in, want := range map[string]string{
		"[a\nb]\n\n[a b]: #c":               `<a href="#c">a`,
		"> x\n> [y][a\n> b] z\n\n[a b]: #c": `<a href="#c">y</a> z`,
		"> x\n>\ty [a] z\n\n[a]: #c":        `y <a href="#c">a</a> z`,
	} {
		if r := body(in); !strings.Contains(r.HTML, want) {
			t.Errorf("%q: %s", in, r.HTML)
		}
	}
}
