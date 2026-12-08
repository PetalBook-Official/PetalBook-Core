package page

import "testing"

// Math notation in a body: `$...$` and `$$...$$` are kept as written (the
// clients render them), so the plain text used for excerpts and search must
// not rewrite the formula.
func TestPlainTextKeepsMath(t *testing.T) {
	cases := map[string]string{
		"inline":            `The area is $a^2$ here.`,
		"subscript":         `Take $x_1 + x_2$ and $y_{i}$.`,
		"backslash command": `Sum $\alpha + \beta$ done.`,
		"thin space":        `Spacing $x\,y$ and $a\;b$.`,
		"braces":            `Set $\{a, b\}$ here.`,
		"asterisk":          `Convolution $f * g$ here.`,
		"display":           "Before.\n$$\n\\int_0^1 x\\,dx\n$$\nAfter.",
		"prices":            `It costs $5 and $6.`,
	}
	for name, in := range cases {
		t.Run(name, func(t *testing.T) {
			if got := PlainText(in); got != in {
				t.Errorf("PlainText(%q) = %q", in, got)
			}
		})
	}
}

func TestPlainTextAroundMath(t *testing.T) {
	cases := []struct{ name, in, want string }{
		{"emphasis around a formula", `**bold $a_1 * b_2$ text** and *it*`, `bold $a_1 * b_2$ text and it`},
		{"double dollar inline", `Text $$x_1\,y$$ more.`, `Text $$x_1\,y$$ more.`},
		{"escaped dollars are text", `\$5 and \$6 and _x_`, `$5 and $6 and x`},
		{"a price is stripped as text", `It costs $5 and *more* than $6`, `It costs $5 and more than $6`},
		{"code span keeps its text", "Use `$a_b$` here", `Use $a_b$ here`},
		{"a formula in a heading", `## About $\alpha_1$`, `About $\alpha_1$`},
		{"a formula in a list", `- one $\{a\}$`, `one $\{a\}$`},
		{"a formula in a table row", "| $|x|$ | b |", `$|x|$ b`},
		{"a link next to a formula", `[a_b](http://x) and $c_d$`, `a_b and $c_d$`},
		{"block in a quote", "> $$\n> a\\,b\n> $$\n\nAfter _x_", "$$\na\\,b\n$$\n\nAfter x"},
		{"block lines keep their spacing", "$$\n\\begin{a}\n  x &= y\n\\end{a}\n$$", "$$\n\\begin{a}\n  x &= y\n\\end{a}\n$$"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			if got := PlainText(c.in); got != c.want {
				t.Errorf("PlainText(%q) = %q, want %q", c.in, got, c.want)
			}
		})
	}
}

// What a listing shows has no formula notation: it does not draw formulas. A
// block formula is left out, one in a line is its TeX; the searched text keeps
// both as written (above).
func TestExcerptAndLabelDropMathNotation(t *testing.T) {
	for _, c := range []struct{ name, in, excerpt string }{
		{"inline", `The area is $a^2$ here.`, `The area is a^2 here.`},
		{"double dollar inline", `Text $$x_1\,y$$ more.`, `Text x_1\,y more.`},
		{"block", "Before.\n$$\n\\int_0^1 x\\,dx\n$$\nAfter.", "Before.\nAfter."},
		{"block in a quote", "> $$\n> a\\,b\n> $$\n\nAfter _x_", "After x"},
		{"prices stay", `It costs $5 and $6.`, `It costs $5 and $6.`},
		{"escaped dollars stay", `\$5 and \$6`, `$5 and $6`},
		{"a task with a formula", `- [x] solve $x^2=1$`, `[x] solve x^2=1`},
	} {
		t.Run(c.name, func(t *testing.T) {
			if got := Excerpt(c.in); got != c.excerpt {
				t.Errorf("Excerpt(%q) = %q, want %q", c.in, got, c.excerpt)
			}
		})
	}
	if l, untitled := Label("", "$$\nx\n$$\n$E=mc^2$ is it"); l != "E=mc^2 is it" || !untitled {
		t.Errorf("label %q %v", l, untitled)
	}
	if got := PlainText(`The area is $a^2$ here.`); got != `The area is $a^2$ here.` {
		t.Errorf("searched text changed: %q", got)
	}
}
