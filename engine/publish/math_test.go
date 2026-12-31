package publish

import (
	"strings"
	"testing"
	"time"
)

func TestAFormulaGoesOnOverTheLinesOfItsParagraph(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"[]()$$a_1 % why\nb_1 *c* <d \n\\\\ e$$\n\nafter", "<span class=\"math inline\">a_1 % why\nb_1 *c* &lt;d \n\\\\ e</span></p>\n<p>after</p>"},
		{"so\n    $$a\nb$$\n\nafter", "<p>so<br>\n<span class=\"math inline\">a\nb</span></p>\n<p>after</p>"},
		{"[]()$$\na % c\nb\n    $$\n\nafter", "<span class=\"math inline\">\na % c\nb\n</span></p>\n<p>after</p>"},
		{"**x $a +\nb$** y", "<strong>x <span class=\"math inline\">a +\nb</span></strong> y"},
		{"- x $$a\n  b$$ y\n- z", "x <span class=\"math inline\">a\nb</span> y"},
		{"> x $$a\n> b$$ y", "x <span class=\"math inline\">a\nb</span> y"},
		{"x $$a\nb$$ and $c$", "<span class=\"math inline\">a\nb</span> and <span class=\"math inline\">c</span>"},
		{"x $a \\$\nb$ y", "<span class=\"math inline\">a \\$\nb</span> y"},
		{"\\$$x$ y", "$<span class=\"math inline\">x</span> y"},
	} {
		if r := Body(c.in, opts()); !r.HasMath || !strings.Contains(r.HTML, c.want) {
			t.Errorf("%q: math %v, %s", c.in, r.HasMath, r.HTML)
		}
	}
}

func TestDollarSignsOnSeveralLinesStayText(t *testing.T) {
	for _, in := range []string{
		"costs $5\nand $6",
		"costs $5\n$6 more",
		"costs $5\n\nand 6$ more",
		"$5 or\n6$5",
		"a $\nb$ c",
		"a $$b\n\nc$$ d",
		"a $b\n- c$ d",
		"$$$a\nb$$ c",
		"`$a`\n`b$`",
		"open $$a\nb",
	} {
		if r := Body(in, opts()); r.HasMath || strings.Count(r.HTML, "$") != strings.Count(in, "$") {
			t.Errorf("%q: math %v, %s", in, r.HasMath, r.HTML)
		}
	}
}

func TestABlockFormulaStaysABlock(t *testing.T) {
	for _, in := range []string{
		"$$\na\nb\n$$",
		"text\n$$\na\nb\n$$\nmore",
		"text $5\n$$\na\nb\n$$\nmore $6",
		"- $$\n  a\n  b\n  $$",
	} {
		r := Body(in, opts())
		if !strings.Contains(r.HTML, "<div class=\"math display\">a\nb\n</div>") || strings.Contains(r.HTML, "math inline") {
			t.Errorf("%q: %s", in, r.HTML)
		}
	}
}

// Work that grows with the square of the text would take minutes here.
func TestLongParagraphsOfDollarSignsAreRead(t *testing.T) {
	const n = 100_000
	for name, in := range map[string]string{
		"an open formula over many lines":     "$$a" + strings.Repeat("\nb", n),
		"an open single one over many lines":  "$a" + strings.Repeat("\nb \\$", n),
		"prices on many lines":                strings.Repeat("costs $5\n", n),
		"prices on one line":                  strings.Repeat("costs $5 ", n),
		"runs of three on many lines":         strings.Repeat("$$$a\n", n),
		"runs of three on one line":           strings.Repeat("$$$a ", n),
		"one run":                             strings.Repeat("$", n),
		"escaped ones after an open formula":  "$$a\n" + strings.Repeat("\\$$b\n", n),
		"formulas over two lines, many times": strings.Repeat("$a\nb$ ", n),
		"a formula over many lines":           "$$a" + strings.Repeat("\nb", n) + "$$",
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

// In a table cell a bar is written with a backslash, which is not part of the formula.
func TestABarInAFormulaOfATable(t *testing.T) {
	for in, want := range map[string]string{
		`$P(A\|B)$`:       `P(A|B)`,
		`$\|x\|$`:         `|x|`,
		`$\\|x\\|$`:       `\|x\|`,
		`$$P(A\|B)$$`:     `P(A|B)`,
		`**$P(A\|B)$**`:   `P(A|B)`,
		`[$P(A\|B)$](#x)`: `P(A|B)`,
	} {
		want = `<span class="math inline">` + want + `</span>`
		for _, table := range []string{"| a |\n| --- |\n| " + in + " |", "| " + in + " |\n| --- |\n| a |"} {
			if r := Body(table, opts()); !strings.Contains(r.HTML, want) {
				t.Errorf("%q: %s", table, r.HTML)
			}
		}
	}
	if r := Body(`a norm $\|x\|$`, opts()); !strings.Contains(r.HTML, `>\|x\|</span>`) {
		t.Errorf("outside a table: %s", r.HTML)
	}
}

// A formula that begins and ends within a line of its text is part of the
// paragraph, and the page goes on after it (as in the editor).
func TestAFormulaWithTextAfterItsDollarSignsHidesNothing(t *testing.T) {
	const tex = "$$\\begin{aligned}\na &= b\n\\end{aligned}$$"
	const want = "<span class=\"math inline\">\\begin{aligned}\na &amp;= b\n\\end{aligned}</span>"
	for _, in := range []string{
		tex + "\n\n## Next\n\nMore.",
		"So:\n" + tex + "\n\n## Next\n\nMore.",
		"- $$\\begin{aligned}\n  a &= b\n  \\end{aligned}$$\n\n## Next\n\nMore.",
		"> $$\\begin{aligned}\n> a &= b\n> \\end{aligned}$$\n\n## Next\n\nMore.",
	} {
		r := Body(in, opts())
		if !strings.Contains(r.HTML, want) || !strings.Contains(r.HTML, "Next</h2>") || !strings.Contains(r.HTML, "<p>More.</p>") {
			t.Errorf("%q: %s", in, r.HTML)
		}
	}
}

// The editor fences a formula that holds dollar signs with more of them, and
// what follows the opening ones is kept but not drawn.
func TestABlockFormulaWithALongerFence(t *testing.T) {
	const after = "<p>after</p>"
	for in, want := range map[string]string{
		"$$$\na $$ b\n$$$\n\nafter":                    "a $$ b\n",
		"$$$$\na\n$$$\nb\n$$$$\n\nafter":               "a\n$$$\nb\n",
		"$$$\r\na $$ b\r\n$$$\r\n\r\nafter":            "a $$ b\r\n",
		"$$$\\begin{x}\na\n\\end{x}$$\n\n$$$\n\nafter": "a\n\\end{x}$$\n\n",
		"$$\na\n$$$\n\nafter":                          "a\n",
		"$$\na\n    $$\nb\n$$\n\nafter":                "a\n    $$\nb\n",
		"  $$$\n  a $$ b\n    c\n  $$$  \n\nafter":     "a $$ b\n  c\n",
		"text\n$$$\na $$ b\n$$$\nafter":                "a $$ b\n",
	} {
		r := Body(in, opts())
		if !strings.Contains(r.HTML, `<div class="math display">`+want+"</div>") || !strings.Contains(r.HTML, after) {
			t.Errorf("%q: %s", in, r.HTML)
		}
	}
	for _, in := range []string{"> $$$\n> a $$ b\n> $$$", "- $$$\n  a $$ b\n  $$$", "1. x\n\n   $$$\n   a $$ b\n   $$$"} {
		if r := Body(in, opts()); !strings.Contains(r.HTML, "<div class=\"math display\">a $$ b\n</div>") {
			t.Errorf("%q: %s", in, r.HTML)
		}
	}
	// Three dollar signs that nothing closes are text, and hide nothing of the page.
	for _, in := range []string{"$$$ a night\n\nmore", "$$$\n\nmore", "$$$ a $ b\n\nmore\n\n$$$"} {
		if r := Body(in, opts()); r.HasMath || !strings.Contains(r.HTML, "<p>more</p>") {
			t.Errorf("%q: math %v, %s", in, r.HasMath, r.HTML)
		}
	}
}
