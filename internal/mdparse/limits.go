// Package mdparse is the one reader of the Markdown of a page: goldmark with the
// extensions that the editor's converter has (tables, task lists, footnotes, the
// CJK-friendly emphasis) and with limits, so that no short text takes long. The
// links of a page (internal/links), its headings (internal/headings) and the page
// as it is published (engine/publish) are all read with it, so they agree on what
// a text is.
package mdparse

import (
	"bytes"
	"sort"

	cjkfriendly "github.com/tats-u/goldmark-cjk-friendly/v2"
	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/renderer"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

// What keeps the time that goldmark takes for a page in proportion to its
// length, whatever the page holds. Where it compares each line, mark or bracket
// with all that are open or came before, there is a limit on how many there are
// (maxNesting, maxMarks, maxBrackets, maxNotes, maxFilled,
// maxDefinitions), far above what a person writes;
// what is beyond it is shown as text. And neither the end of a code span nor that
// of a link's address is looked for again and again.

// maxNesting is how many blocks may stand in each other: a quote counts as one,
// a list and its item as two. What is nested deeper is shown as text.
const maxNesting = 100

// New is goldmark with the limits and these options.
func New(opts ...goldmark.Option) goldmark.Markdown {
	return goldmark.New(append([]goldmark.Option{
		goldmark.WithParser(limitedParser()),
		goldmark.WithExtensions(tables{}, extension.TaskList, footnotes{}, emphasis{}),
	}, opts...)...)
}

// Parse reads src with md, which New made. whole is false when a limit made text
// of something that could hold the address of a link, or of the address itself:
// what is hidden from a reader by its place in the tree must not rely on such a
// tree.
func Parse(md goldmark.Markdown, src []byte) (root ast.Node, whole bool) {
	pc := newReferences(src)
	root = md.Parser().Parse(text.NewReader(src), parser.WithContext(pc))
	return root, pc.Get(cutKey) == nil
}

// cutKey is set in the context of a text that a limit cut (see Parse).
var cutKey = parser.NewContextKey()

func nesting(n ast.Node) int {
	depth := 0
	for p := n.Parent(); p != nil; p = p.Parent() {
		depth++
	}
	return depth
}

// limited is the parser of a block that holds others, down to maxNesting.
type limited struct{ parser.BlockParser }

func (l limited) Open(parent ast.Node, reader text.Reader, pc parser.Context) (ast.Node, parser.State) {
	// A list in a list is its next item, and goes no deeper.
	if parent.Kind() != ast.KindList && nesting(parent) >= maxNesting {
		pc.Set(cutKey, true)
		return nil, parser.NoChildren
	}
	return l.BlockParser.Open(parent, reader, pc)
}

// limitedParser is goldmark's default parser with these limits.
func limitedParser() parser.Parser {
	blocks := parser.DefaultBlockParsers()
	for i, b := range blocks {
		switch b.Value {
		case parser.NewListParser(), parser.NewBlockquoteParser():
			blocks[i].Value = limited{b.Value.(parser.BlockParser)}
		}
	}
	inlines := parser.DefaultInlineParsers()
	for i, p := range inlines {
		switch p.Value {
		case parser.NewCodeSpanParser():
			inlines[i].Value = codeSpans{p.Value.(parser.InlineParser)}
		case parser.NewLinkParser():
			inlines[i].Value = linkTexts{p.Value.(parser.InlineParser)}
		}
	}
	paragraphs := parser.DefaultParagraphTransformers()
	for i, p := range paragraphs {
		if p.Value == parser.LinkReferenceParagraphTransformer {
			paragraphs[i].Value = definitions{p.Value.(parser.ParagraphTransformer)}
		}
	}
	return parser.NewParser(
		parser.WithBlockParsers(blocks...),
		parser.WithInlineParsers(inlines...),
		parser.WithParagraphTransformers(paragraphs...),
	)
}

// maxDefinitions is how many definitions ("[a]: address") may follow each other
// with no empty line between, for goldmark goes through all their lines for each.
// Where there are more, all of them are shown as text.
const maxDefinitions = 5000

type definitions struct{ parser.ParagraphTransformer }

func (d definitions) Transform(node *ast.Paragraph, reader text.Reader, pc parser.Context) {
	src, lines := reader.Source(), node.Lines()
	n := 0
	for i := range lines.Len() {
		l := lines.At(i)
		if bytes.HasPrefix(util.TrimLeftSpace(src[l.Start:l.Stop]), []byte{'['}) {
			n++
		}
	}
	if n > maxDefinitions {
		pc.Set(cutKey, true)
		return
	}
	d.ParagraphTransformer.Transform(node, reader, pc)
}

// references is the context of a page. The addresses that its links take from
// definitions ("[a]: address") may together be four times as long as the page,
// or 1 MB for a small one; a link beyond that is shown as text. So a long
// address that is used many times does not make a page far larger than its text.
type references struct {
	parser.Context
	left int
}

func newReferences(src []byte) parser.Context {
	return &references{Context: parser.NewContext(), left: max(4*len(src), 1_000_000)}
}

func (r *references) Reference(label string) (parser.Reference, bool) {
	ref, ok := r.Context.Reference(label)
	if !ok {
		return nil, false
	}
	size := len(ref.Destination()) + len(ref.Title())
	if size > r.left {
		return nil, false
	}
	r.left -= size
	return ref, true
}

// maxNotes is how many footnotes a page may have, for each mark in the text is
// compared with all of them. The ones after them are shown as text.
const maxNotes = 2000

var notesKey = parser.NewContextKey()

// noteBlocks is the parser of a footnote's text, down to maxNesting and maxNotes.
type noteBlocks struct{ limited }

func (b noteBlocks) Open(parent ast.Node, reader text.Reader, pc parser.Context) (ast.Node, parser.State) {
	n, _ := pc.Get(notesKey).(int)
	if n == maxNotes {
		pc.Set(cutKey, true)
		return nil, parser.NoChildren
	}
	node, state := b.limited.Open(parent, reader, pc)
	if node != nil {
		pc.Set(notesKey, n+1)
	}
	return node, state
}

// footnotes is extension.Footnote with these two limits.
type footnotes struct{}

func (footnotes) Extend(m goldmark.Markdown) {
	m.Parser().AddOptions(
		parser.WithBlockParsers(util.Prioritized(noteBlocks{limited{extension.NewFootnoteBlockParser()}}, 999)),
		parser.WithInlineParsers(util.Prioritized(footnoteLinks{extension.NewFootnoteParser()}, 101)),
		parser.WithASTTransformers(util.Prioritized(extension.NewFootnoteASTTransformer(), 999)),
	)
	m.Renderer().AddOptions(renderer.WithNodeRenderers(
		util.Prioritized(extension.NewFootnoteHTMLRenderer(), 500),
	))
}

// footnoteLinks reads the marks in the text that lead to a footnote.
type footnoteLinks struct{ parser.InlineParser }

func (f footnoteLinks) Parse(parent ast.Node, block text.Reader, pc parser.Context) ast.Node {
	return f.InlineParser.Parse(parent, lineFinder{block, parent.Lines()}, pc)
}

// maxMarks is how many marks of bold, italics and strikethrough one paragraph,
// heading or table cell may have. The ones after them are shown as text.
const maxMarks = 2000

// emphasis is the CJK-friendly bold, italics and strikethrough with that limit.
type emphasis struct{}

func (emphasis) Extend(m goldmark.Markdown) {
	cjkfriendly.CJKFriendlyEmphasisAndStrikethrough.Extend(m)
	// Before the parsers of the extension.
	m.Parser().AddOptions(parser.WithInlineParsers(util.Prioritized(surplusMarks{}, 498)))
}

// surplusMarks makes text of the marks after maxMarks and leaves all others to
// the parsers that follow.
type surplusMarks struct{}

// marks is how many marks a paragraph had so far.
type marks struct {
	of ast.Node
	n  int
}

var marksKey = parser.NewContextKey()

func (surplusMarks) Trigger() []byte { return []byte{'*', '_', '~'} }

func (surplusMarks) Parse(parent ast.Node, block text.Reader, pc parser.Context) ast.Node {
	m, _ := pc.Get(marksKey).(*marks)
	if m == nil || m.of != parent {
		m = &marks{of: parent}
		pc.Set(marksKey, m)
	}
	if m.n++; m.n <= maxMarks {
		return nil
	}
	line, seg := block.PeekLine()
	n := Run(line, line[0])
	block.Advance(n)
	return ast.NewTextSegment(seg.WithStop(seg.Start + n))
}

// codeSpans reads a code span only where a run of backticks that closes it
// follows; goldmark's own parser reads to the end of the paragraph to find out.
type codeSpans struct{ parser.InlineParser }

// backticks says where the last run of each length starts in a paragraph.
type backticks struct {
	of   ast.Node
	last map[int]int
}

var backticksKey = parser.NewContextKey()

func (c codeSpans) Parse(parent ast.Node, block text.Reader, pc parser.Context) ast.Node {
	runs, _ := pc.Get(backticksKey).(*backticks)
	if runs == nil || runs.of != parent {
		runs = &backticks{of: parent, last: lastRuns(parent.Lines(), block.Source())}
		pc.Set(backticksKey, runs)
	}
	line, seg := block.PeekLine()
	n := Run(line, '`')
	if last, ok := runs.last[n]; ok && last > seg.Start {
		return c.InlineParser.Parse(parent, block, pc)
	}
	block.Advance(n)
	return ast.NewTextSegment(seg.WithStop(seg.Start + n))
}

func lastRuns(lines *text.Segments, src []byte) map[int]int {
	last := map[int]int{}
	for i := range lines.Len() {
		l := lines.At(i)
		for at := l.Start; at < l.Stop; at++ {
			if n := Run(src[at:l.Stop], '`'); n > 0 {
				last[n] = at
				at += n
			}
		}
	}
	return last
}

// maxParens is how many parentheses may stand in each other in the address of a
// link, as in the editor.
const maxParens = 32

// maxBrackets is how many brackets of links may stand open in a paragraph. The
// ones after them are shown as text.
const maxBrackets = 100

// linkTexts reads links and images, but no address that is not one in the
// editor either: one with more than maxParens, or one that "<" opens and that
// has another "<", or no ">", after it. goldmark would read to the end of the
// line for each of them, and at each closing bracket through all that follows
// the opening one.
type linkTexts struct{ parser.InlineParser }

// brackets is how many brackets stand open in a paragraph.
type brackets struct {
	of ast.Node
	n  int
}

var bracketsKey = parser.NewContextKey()

func (l linkTexts) Parse(parent ast.Node, block text.Reader, pc parser.Context) ast.Node {
	open, _ := pc.Get(bracketsKey).(*brackets)
	if open == nil || open.of != parent {
		open = &brackets{of: parent}
		pc.Set(bracketsKey, open)
	}
	line, _ := block.PeekLine()
	var in text.Reader = lineFinder{block, parent.Lines()}
	switch {
	case line[0] == ']':
		open.n = max(open.n-1, 0)
		if len(line) > 1 && line[1] == '(' && !hasAddress(block, pc) {
			in = noAddress{in}
		}
	case line[0] == '[' || len(line) > 1 && line[1] == '[':
		if open.n == maxBrackets {
			pc.Set(cutKey, true)
			return nil
		}
		open.n++
	}
	return l.InlineParser.Parse(parent, in, pc)
}

// CloseBlock makes text of the brackets that are still open.
func (l linkTexts) CloseBlock(parent ast.Node, block text.Reader, pc parser.Context) {
	l.InlineParser.(parser.CloseBlocker).CloseBlock(parent, block, pc)
}

// lineFinder is the reader of a paragraph with these lines. goldmark's own goes
// through the lines from the last one for each text that is asked of it.
type lineFinder struct {
	text.Reader
	lines *text.Segments
}

func (l lineFinder) Value(seg text.Segment) []byte {
	n := l.lines.Len()
	first := sort.Search(n, func(i int) bool { return l.lines.At(i).Start > seg.Start }) - 1
	if first < 0 {
		return l.Reader.Value(seg)
	}
	src := l.Source()
	out := make([]byte, 0, seg.Stop-seg.Start+1)
	for i := first; i < n; i++ {
		line := l.lines.At(i)
		if i > first && line.Start >= seg.Stop {
			break
		}
		out = line.ConcatPadding(out)
		if from, to := max(line.Start, seg.Start), min(line.Stop, seg.Stop); from < to {
			out = append(out, src[from:to]...)
		}
	}
	return out
}

// noAddress does not show the parenthesis after "]", so that only a link by
// reference is looked for.
type noAddress struct{ text.Reader }

func (noAddress) Peek() byte { return 0 }

func hasAddress(block text.Reader, pc parser.Context) bool {
	at, pos := block.Position()
	defer block.SetPosition(at, pos)
	block.Advance(2)
	block.SkipSpaces()
	line, _ := block.PeekLine()
	enclosed := len(line) > 0 && line[0] == '<'
	depth := 0
	for i := 0; i < len(line); i++ {
		c := line[i]
		switch {
		case c == '\\' && i+1 < len(line) && util.IsPunct(line[i+1]):
			i++
		case enclosed:
			if c == '>' {
				return true
			}
			if c == '<' && i > 0 {
				return false
			}
		case c == '(':
			if depth++; depth > maxParens {
				pc.Set(cutKey, true)
				return false
			}
		case c == ')':
			if depth--; depth < 0 {
				return true
			}
		case util.IsSpace(c):
			return true
		}
	}
	return !enclosed
}

// Run is how many times c stands at the start of s.
func Run(s []byte, c byte) int {
	n := 0
	for n < len(s) && s[n] == c {
		n++
	}
	return n
}
