package publish

import (
	"fmt"
	"strings"
	"testing"
	"time"
)

// Each of these is read in well under a second.
func TestDeeplyNestedBlocksAreRead(t *testing.T) {
	const n = 50_000
	var refs, notes strings.Builder
	for i := range n / 5 {
		fmt.Fprintf(&refs, "[^%d] ", i)
		fmt.Fprintf(&notes, "[^%d]: a\n", i)
	}
	for name, in := range map[string]string{
		"numbered lists and empty lines": strings.Repeat("1. ", n) + strings.Repeat("\n", n),
		"bulleted lists":                 strings.Repeat("- ", n) + "a",
		"quotes":                         strings.Repeat("> ", n) + "a",
		"quotes without spaces":          strings.Repeat(">", n) + "a",
		"quotes and lists":               strings.Repeat("> - ", n) + "a\n" + strings.Repeat("\n", n),
		"notes":                          strings.Repeat("[^a]: ", n) + "a\n" + strings.Repeat("\n", n),
		"lists in quotes over lines":     strings.Repeat("> ", n) + "a\n" + strings.Repeat("b\n", n),
		"code spans that do not end":     strings.Repeat("\\```\n", n),
		"code spans of two on one line":  strings.Repeat("\\```", n),
		"addresses that do not end":      strings.Repeat("[a](", n),
		"addresses in angle brackets":    strings.Repeat("[a](<", n) + ">",
		"pictures that do not end":       strings.Repeat("![a](b", n),
		"marks that close nothing":       strings.Repeat("~a*", n),
		"brackets around brackets":       strings.Repeat("[", n) + strings.Repeat("a*]", n),
		"brackets on many lines":         strings.Repeat("[^a]\n[ ]\n", n),
		"many footnotes":                 refs.String() + "\n\n" + notes.String(),
	} {
		start := time.Now()
		Body(in, opts())
		if d := time.Since(start); d > 10*time.Second {
			t.Errorf("%s: %v", name, d)
		} else {
			t.Logf("%s: %v", name, d)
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
		{strings.Repeat("> ", 500) + "a", "<blockquote>", maxNesting},
		{strings.Repeat("- ", 500) + "a", "<ul>", maxNesting / 2},
		{strings.Repeat("[^a]: x\n\n", maxNotes+5) + strings.Repeat("[^a] ", 3), `<li id="fn:`, 1},
	} {
		r := Body(c.in, opts())
		if got := strings.Count(r.HTML, c.tag); got != c.want || !strings.Contains(r.HTML, "a") {
			t.Errorf("%.20q: %d of %s, want %d", c.in, got, c.tag, c.want)
		}
	}
	// The items of a list at the limit stay items, and what follows it is read as always.
	deep := strings.Repeat("> ", maxNesting-2)
	r := Body(deep+"- a\n"+deep+"- b\n"+deep+"- c\n\n- d\n- e", opts())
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
		if r := Body(in, opts()); !strings.Contains(r.HTML, want) {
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
		if r := Body(in, opts()); !strings.Contains(r.HTML, want) {
			t.Errorf("%q: %s", in, r.HTML)
		}
	}
}

func TestMarksAreReadToALimit(t *testing.T) {
	const n = maxMarks / 2
	r := Body(strings.Repeat("**a** ", n+5)+"~~b~~\n\n**c**", opts())
	if strings.Count(r.HTML, "<strong>") != n+1 || strings.Count(r.HTML, "**a**") != 5 ||
		!strings.Contains(r.HTML, "~~b~~</p>\n<p><strong>c</strong>") {
		t.Errorf("%d bold, %d as text: %s", strings.Count(r.HTML, "<strong>"), strings.Count(r.HTML, "**a**"), r.HTML[len(r.HTML)-200:])
	}
}

// What is nested deeper than the limit is shown as text, and none of it is lost.
func TestNestedTextIsKept(t *testing.T) {
	for _, mark := range []string{"- ", "1. ", "> "} {
		for _, depth := range []int{20, maxNesting + 30} {
			var in strings.Builder
			for i := range depth {
				if mark == "> " {
					fmt.Fprintf(&in, "%sw%dw\n\n", strings.Repeat(mark, i+1), i)
				} else {
					fmt.Fprintf(&in, "%s%sw%dw\n", strings.Repeat(" ", len(mark)*i), mark, i)
				}
			}
			r := Body(in.String(), opts())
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
	r := Body("[a]: #"+strings.Repeat("x", 490_000)+"\n\n"+strings.Repeat("[a] ", 10_000), opts())
	if n := strings.Count(r.HTML, "<a "); n != 4 || strings.Count(r.HTML, "[a]") != 9_996 {
		t.Errorf("%d links, %d bytes", n, len(r.HTML))
	}
	in := strings.Repeat("[a] ", 500) + "\n\n[a]: https://example.com/" + strings.Repeat("x", 100)
	if r := Body(in, opts()); strings.Count(r.HTML, "<a ") != 500 {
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
		if r := Body(in, opts()); !strings.Contains(r.HTML, want) {
			t.Errorf("%q: %s", in, r.HTML)
		}
	}
}
