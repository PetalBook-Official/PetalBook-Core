package page

import (
	"html"
	"regexp"
	"strings"
	"unicode"
	"unicode/utf8"
)

const (
	// ExcerptRunes is the length of a page summary's excerpt.
	ExcerptRunes = 400
	// LabelRunes is where the label of an untitled page is cut.
	LabelRunes = 30
)

var (
	reHR        = regexp.MustCompile(`^([-*_]\s*){3,}$`)
	reSetext    = regexp.MustCompile(`^=+$`)
	reTableSep  = regexp.MustCompile(`^\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?$`)
	reQuote     = regexp.MustCompile(`^(\s*>)+ ?`)
	reHeading   = regexp.MustCompile(`^#{1,6}(\s+|$)`)
	reHeadClose = regexp.MustCompile(`\s+#+\s*$`)
	reList      = regexp.MustCompile(`^\s*([-*+]|\d{1,9}[.)])\s+`)
	reTask      = regexp.MustCompile(`^\[[ xX]\]\s+`)
	reFootDef   = regexp.MustCompile(`^\[\^[^\]]+\]:\s*`)
	reRefDef    = regexp.MustCompile(`^\[[^\]^]+\]:\s*\S+(\s+("[^"]*"|'[^']*'|\([^)]*\)))?\s*$`)
	reFootRef   = regexp.MustCompile(`\[\^[^\]]+\]`)
	reImage     = regexp.MustCompile(`!\[([^\]]*)\]\([^)]*\)`)
	reLink      = regexp.MustCompile(`\[([^\]]*)\]\([^)]*\)`)
	reRefLink   = regexp.MustCompile(`\[([^\]]+)\]\[[^\]]*\]`)
	reAutolink  = regexp.MustCompile(`<((?:https?|mailto):[^>\s]+)>`)
	reBR        = regexp.MustCompile(`(?i)<br\s*/?>`)
	reTag       = regexp.MustCompile(`</?[A-Za-z][^>]*>|<!--.*?-->`)
	reCode      = regexp.MustCompile("`+([^`]+)`+")
	reEscape    = regexp.MustCompile("\\\\([!-/:-@\\[-`{-~])")
	reSpaces    = regexp.MustCompile(`[ \t\x{3000}]+`)
)

// markupChars lets a line without any Markdown punctuation skip the regular
// expressions, which is most lines of short copy.
const escapeBase = 0xF0000

const markupChars = "*_`[]<>!~\\#|&"

// PlainText strips Markdown syntax from body: heading marks, emphasis, link
// and image syntax (keeping the visible text), code fences, quotes, list
// markers, tables and HTML tags. It is not a Markdown parser; it only has to
// make a readable excerpt and something sensible to index. Lines are joined
// with "\n" and a blank line marks a paragraph break.
func PlainText(body string) string { return plainText(body, textMode{}) }

// textMode is how plainText reads a body. With tasks, a task item keeps its
// state as a "[x] " or "[ ] " at the start of its line (the excerpt shows it).
// With shown, the text is what a listing shows rather than what is searched:
// a block formula is left out and a formula in a line is its TeX without the
// dollar signs, since a listing does not draw formulas.
type textMode struct{ tasks, shown bool }

func plainText(body string, mode textMode) string {
	var out []string
	inFence := false
	var fenceChar byte
	mathFence := 0 // the length of the `$$` fence of a block formula being read, or 0
	for _, raw := range strings.Split(body, "\n") {
		t := strings.TrimSpace(raw)
		if mathFence > 0 || !inFence {
			// A block formula keeps its lines as written, and its fence lines.
			core := strings.TrimSpace(reQuote.ReplaceAllString(t, ""))
			if mathFence > 0 {
				if n := dollarRun(core); n >= mathFence && n == len(core) {
					mathFence = 0
				}
				if !mode.shown {
					out = append(out, strings.TrimRight(reQuote.ReplaceAllString(raw, ""), " \t"))
				}
				continue
			}
			if n := mathFenceOpen(reList.ReplaceAllString(core, "")); n > 0 {
				mathFence = n
				if !mode.shown {
					out = append(out, reList.ReplaceAllString(core, ""))
				}
				continue
			}
		}
		if c, n := fenceRun(t); n >= 3 {
			if !inFence {
				inFence, fenceChar = true, c
				continue
			}
			if c == fenceChar && strings.Trim(t, string(c)) == "" {
				inFence = false
				continue
			}
		}
		if inFence {
			out = append(out, collapseSpaces(t))
			continue
		}
		l := plainLine(t, mode)
		if l == skipLine {
			continue
		}
		out = append(out, l)
	}
	// Squeeze runs of blank lines to one and trim the ends.
	var b strings.Builder
	pendingBlank := false
	for _, l := range out {
		if l == "" {
			pendingBlank = b.Len() > 0
			continue
		}
		if b.Len() > 0 {
			b.WriteByte('\n')
			if pendingBlank {
				b.WriteByte('\n')
			}
		}
		pendingBlank = false
		b.WriteString(l)
	}
	return b.String()
}

func fenceRun(t string) (byte, int) {
	if t == "" || (t[0] != '`' && t[0] != '~') {
		return 0, 0
	}
	n := 0
	for n < len(t) && t[n] == t[0] {
		n++
	}
	return t[0], n
}

func collapseSpaces(s string) string {
	return strings.TrimSpace(reSpaces.ReplaceAllString(s, " "))
}

// skipLine marks a line that carries no text and is not a paragraph break
// either, such as the separator row of a table.
const skipLine = "\x00skip"

func plainLine(t string, mode textMode) string {
	if t == "" || reHR.MatchString(t) || reSetext.MatchString(t) {
		return ""
	}
	if strings.Contains(t, "|") && reTableSep.MatchString(t) {
		return skipLine
	}
	if reRefDef.MatchString(t) {
		return skipLine
	}
	t = reQuote.ReplaceAllString(t, "")
	t = reHeading.ReplaceAllString(t, "")
	t = reHeadClose.ReplaceAllString(t, "")
	t = reList.ReplaceAllString(t, "")
	mark := ""
	if m := reTask.FindString(t); m != "" {
		if mode.tasks {
			mark = "[ ] "
			if m[1] != ' ' {
				mark = "[x] "
			}
		}
		t = t[len(m):]
	}
	t = reFootDef.ReplaceAllString(t, "")
	// Formulas are kept as written: hidden from the stripping below.
	t, formulas := protectMath(t)
	if strings.HasPrefix(t, "|") {
		t = strings.ReplaceAll(strings.Trim(t, "|"), "|", " ")
	}
	if strings.ContainsAny(t, markupChars) {
		t = reBR.ReplaceAllString(t, "")
		t = reAutolink.ReplaceAllString(t, "$1")
		t = reImage.ReplaceAllString(t, "$1")
		t = reLink.ReplaceAllString(t, "$1")
		t = reRefLink.ReplaceAllString(t, "$1")
		t = reFootRef.ReplaceAllString(t, "")
		t = reCode.ReplaceAllString(t, "$1")
		t = reTag.ReplaceAllString(t, "")
		// Escaped characters are literal text: hide them from the stripping
		// below by moving them into a private-use block, then bring them back.
		t = reEscape.ReplaceAllStringFunc(t, func(m string) string { return string(rune(escapeBase) + rune(m[1])) })
		t = stripEmphasis(t)
		t = strings.Map(func(r rune) rune {
			if r > escapeBase && r < escapeBase+128 {
				return r - escapeBase
			}
			return r
		}, t)
		if strings.Contains(t, "&") && strings.Contains(t, ";") {
			t = html.UnescapeString(t)
		}
	}
	t = restoreMath(t, formulas, mode.shown)
	t = collapseSpaces(t)
	if t == "" {
		return ""
	}
	return mark + t
}

// Math notation, `$...$` and `$$...$$` inside a line, and a block of lines
// between two `$$` lines, is kept as written in the text that is searched
// (a formula is found by its TeX); what a listing shows drops the notation
// (see textMode).
// The rules are the editor's (web/src/markdown/math.ts): a single `$` opens
// only before a non-space, closes only after a non-space and before a
// non-digit, so prices stay text; `\$` is a dollar sign.
const mathBase = 0x100000

func dollarRun(s string) int {
	n := 0
	for n < len(s) && s[n] == '$' {
		n++
	}
	return n
}

// mathFenceOpen is the length of the fence when t opens a block formula (two or
// more dollar signs, then at most a word without any), else 0.
func mathFenceOpen(t string) int {
	n := dollarRun(t)
	if n < 2 || strings.Contains(t[n:], "$") {
		return 0
	}
	return n
}

// mathEnd is where the formula starting at r[from] ends (the index after its
// closing dollar signs), or -1.
func mathEnd(r []rune, from int) int {
	open := 0
	for from+open < len(r) && r[from+open] == '$' {
		open++
	}
	if open > 2 || from+open >= len(r) {
		return -1
	}
	start := from + open
	if open == 1 && unicode.IsSpace(r[start]) {
		return -1
	}
	for i := start; i < len(r); i++ {
		switch r[i] {
		case '\\':
			if i+1 < len(r) && (r[i+1] == '$' || r[i+1] == '\\') {
				i++
			}
		case '$':
			run := 0
			for i+run < len(r) && r[i+run] == '$' {
				run++
			}
			if open == 2 {
				if run == 2 {
					return i + 2
				}
				i += run - 1
				continue
			}
			if run == 1 && !unicode.IsSpace(r[i-1]) && (i+1 >= len(r) || r[i+1] < '0' || r[i+1] > '9') {
				return i + 1
			}
			return -1
		}
	}
	return -1
}

// protectMath swaps each formula of the line for one private-use character and
// returns what they stood for. Code spans and escaped characters are passed
// over.
func protectMath(t string) (string, []string) {
	if !strings.Contains(t, "$") {
		return t, nil
	}
	r := []rune(t)
	var out []rune
	var saved []string
	for i := 0; i < len(r); {
		switch r[i] {
		case '\\':
			out = append(out, r[i])
			i++
			if i < len(r) {
				out = append(out, r[i])
				i++
			}
		case '`':
			n := 0
			for i+n < len(r) && r[i+n] == '`' {
				n++
			}
			j := i + n
			for j < len(r) {
				m := 0
				for j+m < len(r) && r[j+m] == '`' {
					m++
				}
				if m == n {
					break
				}
				j += max(m, 1)
			}
			if j >= len(r) {
				j = i + n // no closing run: the backticks are text
			} else {
				j += n
			}
			out = append(out, r[i:j]...)
			i = j
		case '$':
			// Not in the middle of a run of dollar signs.
			end := -1
			if len(out) == 0 || out[len(out)-1] != '$' {
				end = mathEnd(r, i)
			}
			if end < 0 || len(saved) >= 0x1000 {
				out = append(out, r[i])
				i++
				continue
			}
			out = append(out, rune(mathBase+len(saved)))
			saved = append(saved, string(r[i:end]))
			i = end
		default:
			out = append(out, r[i])
			i++
		}
	}
	return string(out), saved
}

// restoreMath puts the formulas back; with shown, each without its dollar
// signs (`$a^2$` is shown as a^2).
func restoreMath(t string, saved []string, shown bool) string {
	if len(saved) == 0 {
		return t
	}
	var b strings.Builder
	for _, r := range t {
		if k := int(r) - mathBase; k >= 0 && k < len(saved) {
			if shown {
				b.WriteString(strings.TrimSpace(strings.Trim(saved[k], "$")))
				continue
			}
			b.WriteString(saved[k])
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}

// stripEmphasis drops *, ** and ~~ markers, and _ markers where they open or
// close a word, so snake_case survives.
func stripEmphasis(s string) string {
	s = strings.ReplaceAll(s, "*", "")
	s = strings.ReplaceAll(s, "~~", "")
	if !strings.Contains(s, "_") {
		return s
	}
	r := []rune(s)
	var b strings.Builder
	for i, c := range r {
		if c == '_' {
			prevWord := i > 0 && wordRune(r[i-1])
			nextWord := i+1 < len(r) && wordRune(r[i+1])
			// Inside a word (word on both sides) it is part of the text.
			if prevWord && nextWord {
				b.WriteRune(c)
			}
			continue
		}
		b.WriteRune(c)
	}
	return b.String()
}

func wordRune(r rune) bool {
	return r == '_' || unicode.IsLetter(r) || unicode.IsDigit(r)
}

// Excerpt returns the first ExcerptRunes characters of the body as plain text.
// Line breaks inside the text are kept as single newlines; blank lines are not.
// A task item keeps "[x] " (done) or "[ ] " (not done) at the start of its line.
// A block formula is left out, and a formula in a line is shown without its
// dollar signs: listings do not draw formulas.
func Excerpt(body string) string {
	return cutRunes(strings.ReplaceAll(plainText(body, textMode{tasks: true, shown: true}), "\n\n", "\n"), ExcerptRunes, false)
}

// Label is what a listing shows for a page: the title, or for a page without
// one the first line of the body cut to about LabelRunes characters. untitled
// says which. The label of an empty untitled page is "".
func Label(title, body string) (label string, untitled bool) {
	if t := strings.TrimSpace(title); t != "" {
		return t, false
	}
	for _, l := range strings.Split(plainText(body, textMode{shown: true}), "\n") {
		if l = strings.TrimSpace(l); l != "" {
			return cutRunes(l, LabelRunes, true), true
		}
	}
	return "", true
}

func cutRunes(s string, n int, ellipsis bool) string {
	s = strings.TrimSpace(s)
	if utf8.RuneCountInString(s) <= n {
		return s
	}
	s = strings.TrimRightFunc(string([]rune(s)[:n]), unicode.IsSpace)
	if ellipsis {
		s += "…"
	}
	return s
}
