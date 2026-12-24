package publish

import (
	"bytes"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/renderer"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

// Math notation, read as the editor reads it (web/src/markdown/math.ts): `$...$`
// inline, `$$...$$` inline or, as a block, a `$$` line, the formula's lines and
// a closing `$$` line. The formula's text is kept as written, with no Markdown
// escaping; a single `$` opens a formula only when what follows is not a space
// and closes it only when what precedes is not a space and no digit follows, so
// "$5 and $6" is text. The page carries the formula's TeX in an element for the
// reader's browser to draw (the same KaTeX the app uses).

var (
	kindInlineMath = ast.NewNodeKind("InlineMath")
	kindBlockMath  = ast.NewNodeKind("BlockMath")
)

type inlineMath struct {
	ast.BaseInline
	tex []byte
}

func (n *inlineMath) Kind() ast.NodeKind         { return kindInlineMath }
func (n *inlineMath) Dump(src []byte, level int) { ast.DumpHelper(n, src, level, nil, nil) }
func (n *inlineMath) IsRaw() bool                { return true }
func newInlineMath(tex []byte) *inlineMath       { return &inlineMath{tex: tex} }
func (n *blockMath) Kind() ast.NodeKind          { return kindBlockMath }
func (n *blockMath) Dump(src []byte, level int)  { ast.DumpHelper(n, src, level, nil, nil) }
func (n *blockMath) IsRaw() bool                 { return true }

type blockMath struct {
	ast.BaseBlock
}

func isBlankByte(c byte) bool { return c == ' ' || c == '\t' || c == '\n' || c == '\r' }

// mathScan looks for the end of a formula, line by line, by the rules of the
// editor's mathSpanEnd. It never looks at a byte twice, and neither do all the
// scans of a paragraph together: one for a single dollar sign stops at the next
// one, and one for two that finds no end means that no other two follow.
type mathScan struct {
	open int // how many dollar signs opened the formula: 1 or 2
}

// opens reads the dollar signs that s starts with and returns how many there
// are, or 0 when they open no formula.
func opens(s []byte) int {
	n := 0
	for n < len(s) && n < 3 && s[n] == '$' {
		n++
	}
	if n > 2 || n == len(s) || n == 1 && isBlankByte(s[n]) {
		return 0
	}
	return n
}

// line looks for the closing dollar signs in the next line of the formula, and
// returns the index of the first one. done says that the search is over; at is
// -1 when the dollar signs found cannot close the formula.
func (m mathScan) line(s []byte) (at int, done bool) {
	for i := 0; i < len(s); i++ {
		switch s[i] {
		case '\\':
			if i+1 < len(s) && (s[i+1] == '$' || s[i+1] == '\\') {
				i++
			}
		case '$':
			run := 1
			for i+run < len(s) && s[i+run] == '$' {
				run++
			}
			if m.open == 2 {
				if run == 2 {
					return i, true
				}
				i += run - 1
				continue
			}
			next := i + 1
			if run == 1 && i > 0 && !isBlankByte(s[i-1]) && (next == len(s) || s[next] < '0' || s[next] > '9') {
				return i, true
			}
			return -1, true
		}
	}
	return -1, false
}

// escapedAt reports whether an odd number of backslashes stands before s[i].
func escapedAt(s []byte, i int) bool {
	n := 0
	for n < i && s[i-1-n] == '\\' {
		n++
	}
	return n%2 == 1
}

type mathInlineParser struct{}

func (mathInlineParser) Trigger() []byte { return []byte{'$'} }

// Parse reads a formula, which may go on over the lines of its paragraph.
func (mathInlineParser) Parse(_ ast.Node, block text.Reader, _ parser.Context) ast.Node {
	line, seg := block.PeekLine()
	// A dollar sign after a backslash is a dollar sign, and one in the middle of
	// a run of them opens nothing.
	src := block.Source()
	if escapedAt(src, seg.Start) || seg.Start > 0 && src[seg.Start-1] == '$' && !escapedAt(src, seg.Start-1) {
		return nil
	}
	open := opens(line)
	if open == 0 {
		return nil
	}
	first, pos := block.Position()
	scan := mathScan{open: open}
	block.Advance(open)
	line, _ = block.PeekLine()
	for lines := 0; line != nil; lines++ {
		at, done := scan.line(line)
		if done && at < 0 {
			return nil
		}
		if !done {
			block.AdvanceLine()
			line, _ = block.PeekLine()
			continue
		}
		last := line[:at]
		if lines == 0 {
			block.Advance(at + open)
			return newInlineMath(bytes.Clone(last))
		}
		// Once more over the lines, now that the formula is known to end.
		end, endPos := block.Position()
		block.SetPosition(first, pos)
		block.Advance(open)
		var tex []byte
		for range lines {
			line, _ = block.PeekLine()
			tex = append(tex, line...)
			block.AdvanceLine()
		}
		tex = append(tex, last...)
		block.SetPosition(end, endPos)
		block.Advance(at + open)
		return newInlineMath(tex)
	}
	return nil
}

type mathBlockParser struct{}

func (mathBlockParser) Trigger() []byte { return []byte{'$'} }

func (mathBlockParser) Open(_ ast.Node, reader text.Reader, _ parser.Context) (ast.Node, parser.State) {
	line, _ := reader.PeekLine()
	if string(bytes.TrimSpace(line)) != "$$" {
		return nil, parser.NoChildren
	}
	reader.Advance(len(line) - 1)
	return &blockMath{}, parser.NoChildren
}

func (mathBlockParser) Continue(node ast.Node, reader text.Reader, _ parser.Context) parser.State {
	line, segment := reader.PeekLine()
	if string(bytes.TrimSpace(line)) == "$$" {
		reader.Advance(len(line) - 1)
		return parser.Close
	}
	node.Lines().Append(segment)
	return parser.Continue | parser.NoChildren
}

func (mathBlockParser) Close(ast.Node, text.Reader, parser.Context) {}
func (mathBlockParser) CanInterruptParagraph() bool                 { return true }
func (mathBlockParser) CanAcceptIndentedLine() bool                 { return false }

type mathRenderer struct{}

func (r mathRenderer) RegisterFuncs(reg renderer.NodeRendererFuncRegisterer) {
	reg.Register(kindInlineMath, func(w util.BufWriter, _ []byte, n ast.Node, entering bool) (ast.WalkStatus, error) {
		if entering {
			_, _ = w.WriteString(`<span class="math inline">`)
			_, _ = w.Write(util.EscapeHTML(n.(*inlineMath).tex))
			_, _ = w.WriteString(`</span>`)
		}
		return ast.WalkSkipChildren, nil
	})
	reg.Register(kindBlockMath, func(w util.BufWriter, src []byte, n ast.Node, entering bool) (ast.WalkStatus, error) {
		if entering {
			_, _ = w.WriteString(`<div class="math display">`)
			lines := n.Lines()
			for i := 0; i < lines.Len(); i++ {
				l := lines.At(i)
				_, _ = w.Write(util.EscapeHTML(l.Value(src)))
			}
			_, _ = w.WriteString("</div>\n")
		}
		return ast.WalkSkipChildren, nil
	})
}

// dropRaw drops raw HTML, blocks and inline: a page cannot put script, forms or
// frames on a public page.
type dropRaw struct{}

func (dropRaw) RegisterFuncs(reg renderer.NodeRendererFuncRegisterer) {
	skip := func(util.BufWriter, []byte, ast.Node, bool) (ast.WalkStatus, error) { return ast.WalkSkipChildren, nil }
	reg.Register(ast.KindHTMLBlock, skip)
	reg.Register(ast.KindRawHTML, skip)
}

type mathExt struct{}

func (e mathExt) Extend(m goldmark.Markdown) {
	m.Parser().AddOptions(
		parser.WithInlineParsers(util.Prioritized(mathInlineParser{}, 50)),
		parser.WithBlockParsers(util.Prioritized(mathBlockParser{}, 50)),
	)
	m.Renderer().AddOptions(renderer.WithNodeRenderers(
		util.Prioritized(mathRenderer{}, 100),
		util.Prioritized(dropRaw{}, 1),
	))
}
