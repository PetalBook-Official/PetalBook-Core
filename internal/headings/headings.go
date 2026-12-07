// Package headings finds the headings of a page body and the anchors a link's
// "#" names them by. The anchor is GitHub's: the heading's text in lower case,
// spaces as "-", every character other than letters (of any script, with their
// marks), digits, "-" and "_" taken out; a repeated anchor gets "-1", "-2"... in
// order. The editor's TypeScript port (web/src/lib/anchors.ts) is held to the
// same cases, in web/src/markdown/__fixtures__/headings.json.
package headings

import (
	"strings"
	"unicode"

	cjkfriendly "github.com/tats-u/goldmark-cjk-friendly/v2"
	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

// MaxPerPage is the most headings of one page that are kept.
const MaxPerPage = 2000

// Heading is one heading of a page, in the order of the text.
type Heading struct {
	Level  int    // 1 to 6
	Text   string // the visible text, without formatting
	Anchor string // what a link's # names; never empty
}

// md parses what the editor's converter parses (the rules of internal/links).
var md = goldmark.New(goldmark.WithExtensions(
	extension.Table, extension.TaskList, extension.Footnote,
	cjkfriendly.CJKFriendlyEmphasisAndStrikethrough,
))

// Slug is the anchor a heading text gives before repeats are numbered.
func Slug(s string) string {
	var b strings.Builder
	b.Grow(len(s))
	for _, r := range s {
		r = unicode.ToLower(r)
		switch {
		case r == ' ':
			b.WriteByte('-')
		case r == '-' || r == '_' || unicode.IsLetter(r) || unicode.IsMark(r) || unicode.IsDigit(r):
			b.WriteRune(r)
		}
	}
	return b.String()
}

// Maker numbers the anchors of one page: the first heading of a text has the
// plain anchor, the next "-1", then "-2". An anchor that a number made counts
// as taken too (github-slugger's rule).
type Maker struct{ seen map[string]int }

// Next is the anchor of the next heading, which has this text; "" for a text
// with nothing to make an anchor of (which counts for nothing).
func (m *Maker) Next(text string) string {
	if m.seen == nil {
		m.seen = map[string]int{}
	}
	base := Slug(text)
	if base == "" {
		return ""
	}
	a := base
	for {
		if _, taken := m.seen[a]; !taken {
			break
		}
		m.seen[base]++
		a = base + "-" + itoa(m.seen[base])
	}
	m.seen[a] = 0
	return a
}

func itoa(n int) string {
	var d [20]byte
	i := len(d)
	for ; n > 0; n /= 10 {
		i--
		d[i] = byte('0' + n%10)
	}
	return string(d[i:])
}

// mayHave is a cheap test for a body that can hold a heading at all: a line
// that starts with "#", or a line of only "=" or "-" under a line of text. It
// lets most pages without headings skip the parse.
func mayHave(b string) bool {
	for len(b) > 0 {
		line := b
		if i := strings.IndexByte(b, '\n'); i >= 0 {
			line, b = b[:i], b[i+1:]
		} else {
			b = ""
		}
		t := strings.TrimLeft(line, " \t>-*+0123456789.)")
		if strings.HasPrefix(t, "#") {
			return true
		}
		if t = strings.TrimSpace(line); t != "" && (strings.Trim(t, "=") == "" || strings.Trim(t, "-") == "") {
			return true
		}
	}
	return false
}

// Of lists the headings of the Markdown body, ATX and setext, those inside code
// blocks excluded, at most MaxPerPage. A heading with no letter or digit has
// no anchor and is left out.
func Of(body string) []Heading {
	if !mayHave(body) {
		return nil
	}
	b := []byte(body)
	root := md.Parser().Parse(text.NewReader(b))
	var out []Heading
	var mk Maker
	ast.Walk(root, func(n ast.Node, entering bool) (ast.WalkStatus, error) {
		if !entering {
			return ast.WalkContinue, nil
		}
		h, ok := n.(*ast.Heading)
		if !ok {
			return ast.WalkContinue, nil
		}
		if len(out) >= MaxPerPage {
			return ast.WalkStop, nil
		}
		t := plain(h, b)
		if a := mk.Next(t); a != "" {
			out = append(out, Heading{Level: h.Level, Text: t, Anchor: a})
		}
		return ast.WalkSkipChildren, nil
	})
	return out
}

// plain is the text a heading shows: its descendants' text and code, no marks,
// images and raw HTML left out, a line break as a space.
func plain(n ast.Node, b []byte) string {
	var sb strings.Builder
	ast.Walk(n, func(c ast.Node, entering bool) (ast.WalkStatus, error) {
		if !entering {
			return ast.WalkContinue, nil
		}
		switch v := c.(type) {
		case *ast.Text:
			s := string(util.ResolveEntityNames(util.UnescapePunctuations(v.Segment.Value(b))))
			sb.WriteString(s)
			if v.SoftLineBreak() || v.HardLineBreak() {
				sb.WriteByte(' ')
			}
		case *ast.String:
			sb.Write(v.Value)
		case *ast.AutoLink:
			sb.Write(v.URL(b))
			return ast.WalkSkipChildren, nil
		case *ast.Image, *ast.RawHTML:
			return ast.WalkSkipChildren, nil
		}
		return ast.WalkContinue, nil
	})
	return strings.TrimSpace(sb.String())
}
