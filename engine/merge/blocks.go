package merge

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"sort"
	"strings"

	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	extast "github.com/yuin/goldmark/extension/ast"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

// blockParser finds the blocks the editor's converter finds. Nothing inside a
// line matters here, so there are no inline parsers: they are most of the time
// of a parse.
var blockParser = parser.NewParser(
	parser.WithBlockParsers(append(parser.DefaultBlockParsers(),
		util.Prioritized(formulaParser{}, 90),
		util.Prioritized(extension.NewFootnoteBlockParser(), 999),
	)...),
	parser.WithParagraphTransformers(append(parser.DefaultParagraphTransformers(),
		util.Prioritized(extension.NewTableParagraphTransformer(), 200),
	)...),
)

// block is one of the smallest blocks: its place and its text, and whether it
// is a row of a table.
type block struct {
	key string
	row bool
}

// blocksOf is the text cut into its smallest blocks (a paragraph, a heading, a
// code block, a row of a table), each with where it stands: "list item in a
// quote", and for a table under which head: a row's cells are what the columns
// say they are. ok is false for a text nested too deep to compare, one that w
// has no room for, or one with a block whose place the parser does not say.
func blocksOf(body string, w *work) (blocks []block, ok bool) {
	cost, ok := parseCost(body)
	if !ok || !w.spend(cost) || w.late() {
		return nil, false
	}
	src := []byte(body)
	root := blockParser.Parse(text.NewReader(src))
	var starts []int // of the lines
	for i := 0; i < len(src); {
		starts = append(starts, i)
		n := bytes.IndexByte(src[i:], '\n')
		if n < 0 {
			break
		}
		i += n + 1
	}
	lines := strings.Split(body, "\n")
	lineOf := func(pos int) int { return sort.SearchInts(starts, pos+1) - 1 }
	type leaf struct {
		line  int
		where string
		row   bool
	}
	var leaves []leaf
	var walk func(n ast.Node, where string, depth int) bool
	walk = func(n ast.Node, where string, depth int) bool {
		if depth > maxDepth {
			return false
		}
		for c := n.FirstChild(); c != nil; c = c.NextSibling() {
			if c.Type() != ast.TypeBlock {
				continue
			}
			in := where + "/" + c.Kind().String()
			switch v := c.(type) {
			case *ast.List:
				in += string(v.Marker)
			case *extast.Table:
				h := v.FirstChild()
				if h == nil || h.Pos() < 0 {
					return false
				}
				at := lineOf(h.Pos())
				in += fmt.Sprintf("%x", sha256.Sum256([]byte(strings.Join(lines[at:min(at+2, len(lines))], "\n"))))
			}
			if holdsBlocks(c) && c.HasChildren() {
				if !walk(c, in, depth+1) {
					return false
				}
				continue
			}
			pos := c.Pos()
			if pos < 0 && c.Lines().Len() > 0 {
				pos = c.Lines().At(0).Start
			}
			if pos < 0 {
				return false
			}
			leaves = append(leaves, leaf{lineOf(pos), in, c.Kind() == extast.KindTableRow})
		}
		return true
	}
	if !walk(root, "", 0) {
		return nil, false
	}
	sort.SliceStable(leaves, func(i, j int) bool { return leaves[i].line < leaves[j].line })
	for i, l := range leaves {
		end := len(lines)
		if i+1 < len(leaves) {
			end = leaves[i+1].line
		}
		for end > l.line && strings.TrimSpace(lines[end-1]) == "" {
			end--
		}
		blocks = append(blocks, block{l.where + "\x00" + strings.Join(lines[l.line:end], "\n"), l.row})
	}
	return blocks, true
}

// holdsBlocks: the blocks made of other blocks, whose lines are those of the
// blocks in them. A table's rows count as blocks of their own.
func holdsBlocks(n ast.Node) bool {
	switch n.Kind() {
	case ast.KindList, ast.KindListItem, ast.KindBlockquote, extast.KindTable, extast.KindFootnote, extast.KindFootnoteList:
		return true
	}
	return false
}

// formulaParser reads a formula block as the editor does
// (web/src/markdown/math.ts): a line `$$`, its lines, and a closing `$$`.
type formulaParser struct{}

var kindFormula = ast.NewNodeKind("Formula")

type formula struct{ ast.BaseBlock }

func (*formula) Kind() ast.NodeKind               { return kindFormula }
func (n *formula) Dump(src []byte, level int)     { ast.DumpHelper(n, src, level, nil, nil) }
func (*formula) IsRaw() bool                      { return true }
func (formulaParser) Trigger() []byte             { return []byte{'$'} }
func (formulaParser) CanInterruptParagraph() bool { return true }
func (formulaParser) CanAcceptIndentedLine() bool { return false }

func (formulaParser) Close(ast.Node, text.Reader, parser.Context) {}

func (formulaParser) Open(_ ast.Node, r text.Reader, _ parser.Context) (ast.Node, parser.State) {
	line, _ := r.PeekLine()
	if string(bytes.TrimSpace(line)) != "$$" {
		return nil, parser.NoChildren
	}
	r.Advance(len(line) - 1)
	return &formula{}, parser.NoChildren
}

func (formulaParser) Continue(_ ast.Node, r text.Reader, _ parser.Context) parser.State {
	line, _ := r.PeekLine()
	if string(bytes.TrimSpace(line)) == "$$" {
		r.Advance(len(line) - 1)
		return parser.Close
	}
	return parser.Continue | parser.NoChildren
}
