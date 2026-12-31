package mdparse

import (
	"bytes"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	extast "github.com/yuin/goldmark/extension/ast"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/renderer"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

// maxFilled is how many cells the tables of a page may have beyond one for each
// byte of it. Rows that are shorter than the head are filled up with empty cells,
// so that a short text could be a table of millions. A table beyond it is shown
// as text.
const maxFilled = 200_000

// tables is extension.Table with that limit.
type tables struct{}

func (tables) Extend(m goldmark.Markdown) {
	m.Parser().AddOptions(
		parser.WithParagraphTransformers(util.Prioritized(tableBlocks{extension.NewTableParagraphTransformer()}, 200)),
		parser.WithASTTransformers(util.Prioritized(barsInCode{}, 0)),
	)
	m.Renderer().AddOptions(renderer.WithNodeRenderers(
		util.Prioritized(extension.NewTableHTMLRenderer(), 500),
	))
}

type tableBlocks struct{ parser.ParagraphTransformer }

// cellsKey is how many cells the tables of a page had so far.
var cellsKey = parser.NewContextKey()

func (t tableBlocks) Transform(node *ast.Paragraph, reader text.Reader, pc parser.Context) {
	src, lines := reader.Source(), node.Lines()
	cells := 0
	for i := 1; i < lines.Len(); i++ {
		l := lines.At(i)
		if line := src[l.Start:l.Stop]; underHead(line) {
			cells = max(cells, (bytes.Count(line, []byte{'|'})+1)*(lines.Len()-i))
		}
	}
	if cells == 0 {
		return
	}
	used, _ := pc.Get(cellsKey).(int)
	if used+cells > len(src)+maxFilled {
		pc.Set(cutKey, true)
		return
	}
	pc.Set(cellsKey, used+cells)
	t.ParagraphTransformer.Transform(node, reader, pc)
}

// underHead reports whether a line can be the one under the head of a table.
func underHead(line []byte) bool {
	dash := false
	for _, c := range line {
		switch {
		case c == '-':
			dash = true
		case c != '|' && c != ':' && !util.IsSpace(c):
			return false
		}
	}
	return dash
}

// barsInCode takes the backslash of "\|" out of the code in the cells of tables,
// as the extension does, which compares each cell with all others that have one.
type barsInCode struct{}

func (barsInCode) Transform(doc *ast.Document, reader text.Reader, pc parser.Context) {
	if pc.Get(cellsKey) == nil {
		return
	}
	src := reader.Source()
	inCell := false
	_ = ast.Walk(doc, func(n ast.Node, entering bool) (ast.WalkStatus, error) {
		switch n.Kind() {
		case extast.KindTableCell:
			inCell = entering
		case ast.KindCodeSpan:
			if entering && inCell {
				for c := n.FirstChild(); c != nil; {
					next := c.NextSibling()
					if t, ok := c.(*ast.Text); ok {
						splitAtBars(n, t, src)
					}
					c = next
				}
			}
			return ast.WalkSkipChildren, nil
		}
		return ast.WalkContinue, nil
	})
}

// splitAtBars puts the parts of t between the backslashes before bars in its place.
func splitAtBars(code ast.Node, t *ast.Text, src []byte) {
	seg := t.Segment
	from := seg.Start
	put := func(to int) {
		part := seg.WithStart(from)
		code.InsertBefore(code, t, ast.NewRawTextSegment(part.WithStop(to)))
	}
	for at := seg.Start; at < seg.Stop; at++ {
		if src[at] == '\\' && at+1 < len(src) && src[at+1] == '|' {
			put(at)
			from = at + 1
		}
	}
	if from > seg.Start {
		put(seg.Stop)
		code.RemoveChild(code, t)
	}
}
