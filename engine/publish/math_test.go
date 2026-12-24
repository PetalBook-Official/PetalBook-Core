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
