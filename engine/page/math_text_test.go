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
