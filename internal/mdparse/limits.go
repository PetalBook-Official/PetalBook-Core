// Package mdparse is the one reader of the Markdown of a page: goldmark with the
// extensions that the editor's converter has (tables, task lists, footnotes, the
// CJK-friendly emphasis) and with limits, so that no short text takes long. The
// links of a page (internal/links), its headings (internal/headings) and the page
// as it is published (engine/publish) are all read with it, so they agree on what
// a text is.
package mdparse

import (
	"sort"

	cjkfriendly "github.com/tats-u/goldmark-cjk-friendly/v2"
	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	extast "github.com/yuin/goldmark/extension/ast"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/renderer"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

// What keeps the time that goldmark takes for a page in proportion to its
// length, whatever the page holds. Where it compares each line, mark or bracket
// with all that are open or came before, there is a limit on how many there are
// (maxNesting, maxMarks, maxBrackets, maxNotes, maxFilled), far above what a
// person writes; what is beyond it is shown as text. And neither the end of a
// code span nor that of a link's address is looked for again and again, and the
// definitions of links are read in one go (definitions.go).

// maxNesting is how many blocks may stand in each other: a quote counts as one,
// a list and its item as two. What is nested deeper is shown as text.
const maxNesting = 100

// New is goldmark with the limits and these options. Its tree is that of the page
// as it is shown: the footnotes are at the end, without those that no mark in the
// text leads to.
func New(opts ...goldmark.Option) goldmark.Markdown {
	return withNotes(footnotes{}, opts)
}

// NewInPlace is New for those who change the text: each footnote is in the tree
// where it is written, whether a mark leads to it or not.
func NewInPlace(opts ...goldmark.Option) goldmark.Markdown {
	return withNotes(notesInPlace{}, opts)
}

func withNotes(notes goldmark.Extender, opts []goldmark.Option) goldmark.Markdown {
	return goldmark.New(append([]goldmark.Option{
		goldmark.WithParser(limitedParser()),
		goldmark.WithExtensions(tables{}, extension.TaskList, notes, emphasis{}),
	}, opts...)...)
}

// Reading is what else there is to know of a text that was read.
type Reading struct {
	// Whole is false when a limit made text of something that could hold the
	// address of a link, or of the address itself: what is hidden from a reader
	// by its place in the tree must not rely on such a tree.
	Whole bool
	// Refused are the addresses in angle brackets, with these, that are not read
	// as ones for a "<" inside. They are text, but may name a place all the same.
	Refused []text.Segment
}

// Parse reads src with md, which New or NewInPlace made.
func Parse(md goldmark.Markdown, src []byte) (ast.Node, Reading) {
	pc := newReferences(src)
	root := md.Parser().Parse(text.NewReader(src), parser.WithContext(pc))
	r := Reading{Whole: pc.Get(cutKey) == nil}
	if l, ok := pc.Get(refusedKey).(*refused); ok {
		r.Refused = l.found
	}
	return root, r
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
			paragraphs[i].Value = definitions{}
		}
	}
	return parser.NewParser(
		parser.WithBlockParsers(blocks...),
		parser.WithInlineParsers(inlines...),
		parser.WithParagraphTransformers(paragraphs...),
	)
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

// notesInPlace are the footnotes for NewInPlace. They need no limit but that on
// nesting, for no mark is compared with them all.
type notesInPlace struct{}

func (notesInPlace) Extend(m goldmark.Markdown) {
	m.Parser().AddOptions(
		parser.WithBlockParsers(util.Prioritized(noteInPlace{limited{extension.NewFootnoteBlockParser()}}, 999)),
		parser.WithInlineParsers(util.Prioritized(noteMarks{}, 101)),
	)
}

// noteInPlace is the parser of a footnote's text that leaves it where it is.
type noteInPlace struct{ limited }

var labelsKey = parser.NewContextKey()

func (noteInPlace) Close(node ast.Node, _ text.Reader, pc parser.Context) {
	labels, _ := pc.Get(labelsKey).(map[string]bool)
	if labels == nil {
		labels = map[string]bool{}
		pc.Set(labelsKey, labels)
	}
	labels[string(node.(*extast.Footnote).Ref)] = true
}

// noteMarks reads the marks in the text that lead to a footnote, as goldmark does.
type noteMarks struct{}

func (noteMarks) Trigger() []byte { return []byte{'!', '['} }

func (noteMarks) Parse(parent ast.Node, block text.Reader, pc parser.Context) ast.Node {
	labels, _ := pc.Get(labelsKey).(map[string]bool)
	line, seg := block.PeekLine()
	open := 1
	if line[0] == '!' {
		open = 2
	}
	if labels == nil || len(line) <= open+1 || line[open-1] != '[' || line[open] != '^' {
		return nil
	}
	open++
	n := util.FindClosure(line[open:min(len(line), open+maxLabel)], '[', ']', false, false) //nolint:staticcheck
	if n < 0 || !labels[string(line[open:open+n])] {
		return nil
	}
	block.Advance(open + n + 1)
	if line[0] == '!' {
		parent.AppendChild(parent, ast.NewTextSegment(seg.WithStop(seg.Start+1)))
	}
	return extast.NewFootnoteLink(0)
}

// maxLabel is how long the label of a footnote may be, as in goldmark.
const maxLabel = 999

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
				refuse(line, i, block, pc)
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

var refusedKey = parser.NewContextKey()

// refused are the addresses of Reading.Refused, and what is known of the ">" that
// ends one: the first after any place in [from, to) is at to, or there is none
// before to if it is not found.
type refused struct {
	found    []text.Segment
	from, to int
	closed   bool
}

// refuse notes the address at the start of line, which has another "<" at i. One
// in an address that is noted already is not noted again.
func refuse(line []byte, i int, block text.Reader, pc parser.Context) {
	l, _ := pc.Get(refusedKey).(*refused)
	if l == nil {
		l = &refused{}
		pc.Set(refusedKey, l)
	}
	_, at := block.Position()
	if n := len(l.found); n > 0 && at.Start >= l.found[n-1].Start && at.Start < l.found[n-1].Stop {
		return
	}
	if at.Start < l.from || at.Start >= l.to {
		l.from, l.to, l.closed = at.Start, at.Start+len(line), false
		for ; i < len(line); i++ {
			if line[i] == '\\' && i+1 < len(line) && util.IsPunct(line[i+1]) {
				i++
			} else if line[i] == '>' {
				l.to, l.closed = at.Start+i, true
				break
			}
		}
	}
	if l.closed {
		l.found = append(l.found, text.NewSegment(at.Start, l.to+1))
	}
}

// Run is how many times c stands at the start of s.
func Run(s []byte, c byte) int {
	n := 0
	for n < len(s) && s[n] == c {
		n++
	}
	return n
}
