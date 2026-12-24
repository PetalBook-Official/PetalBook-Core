package links

import (
	"slices"
	"strings"

	"github.com/yuin/goldmark/ast"
	extast "github.com/yuin/goldmark/extension/ast"
	"github.com/yuin/goldmark/text"

	"petalbook.app/core/internal/mdparse"
)

// Unescape undoes the backslash escapes and character references of a
// destination as CommonMark does.
func Unescape(dest string) string {
	if strings.ContainsAny(dest, "\\&") {
		return unescape(dest)
	}
	return dest
}

// Span is a run of bytes, [Start, End).
type Span struct{ Start, End int }

// Dest is a destination the parser found in a body: of a link, an image, a
// link reference definition (used or not) or an address in angle brackets.
type Dest struct {
	Dest string
	// The bytes of the block it is in, or of the address with its brackets; -1
	// when they are not known.
	Start, End int
	Auto       bool // an address in angle brackets
	// Where a definition has its destination, with its brackets, and its title;
	// -1 for what is not known, and for everything but a definition.
	DestStart, DestEnd, TitleStart, TitleEnd int
}

// Shape is what the parser made of a body, for a text that is changed in place.
type Shape struct {
	Dests []Dest
	Code  []Span   // the text of code, blocks and spans, in order
	HTML  [][]Span // the lines of each piece of raw HTML
	Inner []Span   // the texts inside links and images
	Cells []Span   // the cells of tables
	// Surplus is what stands in the rows of tables after their last column. It is
	// not shown, and nothing in it is among the others here.
	Surplus []Span
	// Refused are destinations in angle brackets, with these, that are text for
	// a "<" inside.
	Refused []Span
	// Whole is false when a limit of the parser made text of what may hold a
	// destination (see mdparse.Parse): Dests may then lack some.
	Whole bool
}

// Look parses a body. Bare web addresses are not links here.
func Look(body string) Shape {
	b := []byte(body)
	root, read := mdparse.Parse(md, b)
	out := Shape{Whole: read.Whole}
	for _, r := range read.Refused {
		out.Refused = append(out.Refused, Span{r.Start, r.Stop})
	}
	spans := func(ls *text.Segments) (l []Span) {
		if ls != nil {
			for i := range ls.Len() {
				l = append(l, Span{ls.At(i).Start, ls.At(i).Stop})
			}
		}
		return l
	}
	add := func(dest []byte, n ast.Node) {
		d := Dest{Dest: string(dest), DestStart: -1, DestEnd: -1, TitleStart: -1, TitleEnd: -1}
		if ls := blockLines(n); ls != nil {
			d.Start, d.End = ls.At(0).Start, ls.At(ls.Len()-1).Stop
		} else {
			d.Start, d.End = block(b, n)
		}
		if def, ok := n.(*ast.LinkReferenceDefinition); ok {
			l := Link{DestStart: -1, DestEnd: -1, TitleStart: -1, TitleEnd: -1}
			locateDef(&l, b, def)
			d.DestStart, d.DestEnd, d.TitleStart, d.TitleEnd = l.DestStart, l.DestEnd, l.TitleStart, l.TitleEnd
		}
		out.Dests = append(out.Dests, d)
	}
	inside := 0 // links and images open around the node
	ast.Walk(root, func(n ast.Node, entering bool) (ast.WalkStatus, error) {
		if !entering {
			switch n.(type) {
			case *ast.Image, *ast.Link:
				inside--
			}
			return ast.WalkContinue, nil
		}
		switch v := n.(type) {
		case *ast.LinkReferenceDefinition:
			add(v.Destination, v)
		case *ast.Image:
			add(v.Destination, v)
			inside++
		case *ast.Link:
			add(v.Destination, v)
			inside++
		case *ast.AutoLink:
			if v.AutoLinkType == ast.AutoLinkURL {
				d := Dest{Dest: string(v.Label(b)), Start: -1, End: -1, Auto: true, DestStart: -1, DestEnd: -1, TitleStart: -1, TitleEnd: -1}
				if end := endOf(v, b); end >= 0 {
					d.Start, d.End = end-len(d.Dest)-2, end
				}
				out.Dests = append(out.Dests, d)
				if inside > 0 && d.Start >= 0 {
					out.Inner = append(out.Inner, Span{d.Start, d.End})
				}
			}
		case *ast.FencedCodeBlock:
			out.Code = append(out.Code, spans(v.Lines())...)
		case *ast.CodeBlock:
			out.Code = append(out.Code, spans(v.Lines())...)
		case *ast.CodeSpan:
			for c := v.FirstChild(); c != nil; c = c.NextSibling() {
				if t, ok := c.(*ast.Text); ok {
					out.Code = append(out.Code, Span{t.Segment.Start, t.Segment.Stop})
				}
			}
			return ast.WalkSkipChildren, nil
		case *ast.HTMLBlock:
			l := spans(v.Lines())
			if v.HasClosure() {
				l = append(l, Span{v.ClosureLine.Start, v.ClosureLine.Stop})
			}
			out.HTML = append(out.HTML, l)
		case *ast.RawHTML:
			out.HTML = append(out.HTML, spans(v.Segments))
		case *ast.Text:
			if inside > 0 {
				out.Inner = append(out.Inner, Span{v.Segment.Start, v.Segment.Stop})
			}
		case *extast.TableCell:
			out.Cells = append(out.Cells, spans(v.Lines())...)
		case *extast.TableRow:
			if s, ok := surplus(body, v); ok {
				out.Surplus = append(out.Surplus, s)
			}
		}
		return ast.WalkContinue, nil
	})
	for _, l := range [][]Span{out.Code, out.Inner, out.Cells} {
		slices.SortFunc(l, func(a, b Span) int { return a.Start - b.Start })
	}
	return out
}

// surplus is what follows the last cell of a row.
func surplus(body string, row *extast.TableRow) (Span, bool) {
	last := row.LastChild()
	if last == nil || last.Lines() == nil || last.Lines().Len() == 0 {
		return Span{}, false // filled up: the row is short
	}
	start := last.Lines().At(0).Stop
	rest, _, _ := strings.Cut(body[start:], "\n")
	if t := strings.TrimSpace(rest); t == "" || t == "|" {
		return Span{}, false
	}
	return Span{start, start + len(rest)}, true
}

func blockLines(n ast.Node) *text.Segments {
	if n.Type() != ast.TypeBlock {
		return nil
	}
	if ls := n.Lines(); ls != nil && ls.Len() > 0 {
		return ls
	}
	return nil
}

// Plain is s with its escapes and character references undone, and for each of
// its bytes (and its end) the place in s it comes from; nil for a text that has
// none, where the places are the same.
func Plain(s string) (string, []int) {
	if !strings.ContainsAny(s, "\\&") {
		return s, nil
	}
	var b strings.Builder
	at := make([]int, 0, len(s)+1)
	put := func(t string, from int) {
		b.WriteString(t)
		for range len(t) {
			at = append(at, from)
		}
	}
	for i := 0; i < len(s); i++ {
		n := 0
		switch s[i] {
		case '\\':
			if i+1 < len(s) && isPunct(s[i+1]) {
				n = 2
			}
		case '&':
			n = entityLen(s[i:])
		}
		if n > 0 {
			put(unescape(s[i:i+n]), i)
			i += n - 1
			continue
		}
		put(s[i:i+1], i)
	}
	return b.String(), append(at, len(s))
}
