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

// mathSpanEnd is where a formula that starts at s[from] ends (the index after
// its closing dollar signs), or -1 when s[from] starts none: the rules of the
// editor's mathSpanEnd, on one line.
func mathSpanEnd(s []byte, from int) (start, end, open int) {
	if from >= len(s) || s[from] != '$' {
		return 0, -1, 0
	}
	for from+open < len(s) && s[from+open] == '$' {
		open++
	}
	if open > 2 {
		return 0, -1, 0
	}
	start = from + open
	if start >= len(s) {
		return 0, -1, 0
	}
	if open == 1 && isBlankByte(s[start]) {
		return 0, -1, 0
	}
	for i := start; i < len(s); i++ {
		c := s[i]
		if c == '\\' {
			if i+1 < len(s) && (s[i+1] == '$' || s[i+1] == '\\') {
				i++
			}
			continue
		}
		if c != '$' {
			continue
		}
		run := 0
		for i+run < len(s) && s[i+run] == '$' {
			run++
		}
		if open == 2 {
			if run == 2 {
				return start, i + 2, open
			}
			i += run - 1
			continue
		}
		if run == 1 && !isBlankByte(s[i-1]) && !(i+1 < len(s) && s[i+1] >= '0' && s[i+1] <= '9') {
			return start, i + 1, open
		}
		return 0, -1, 0
	}
	return 0, -1, 0
}

type mathInlineParser struct{}

func (mathInlineParser) Trigger() []byte { return []byte{'$'} }

func (mathInlineParser) Parse(_ ast.Node, block text.Reader, _ parser.Context) ast.Node {
	line, seg := block.PeekLine()
	// A dollar sign after a backslash is a dollar sign.
	if seg.Start > 0 && block.Source()[seg.Start-1] == '\\' {
		n := 0
		for i := seg.Start - 1; i >= 0 && block.Source()[i] == '\\'; i-- {
			n++
		}
		if n%2 == 1 {
			return nil
		}
	}
	start, end, open := mathSpanEnd(line, 0)
	if end < 0 {
		return nil
	}
	tex := bytes.Clone(line[start : end-open])
	block.Advance(end)
	return newInlineMath(tex)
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
