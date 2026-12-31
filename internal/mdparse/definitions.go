package mdparse

import (
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

// definitions takes the definitions of links ("[a]: address") out of the start of
// a paragraph, as parser.LinkReferenceParagraphTransformer does. That one goes
// through all lines of the paragraph for each definition and for each line of a
// label or a title; this one goes through them once.
type definitions struct{}

func (definitions) Transform(node *ast.Paragraph, reader text.Reader, pc parser.Context) {
	src, lines := reader.Source(), node.Lines()
	block := lineFinder{text.NewBlockReader(src, lines), lines}
	kept := text.NewSegments()
	next := 0 // the first line that is neither kept nor taken
	for {
		def, start, end := definition(block)
		if def == nil {
			break
		}
		pc.AddReference(parser.NewReference(def.Label, def.Destination, def.Title))
		if start == 0 {
			def.SetBlankPreviousLines(node.HasBlankPreviousLines())
		}
		node.Parent().InsertBefore(node.Parent(), node, def)
		for i := start + 1; i < end; i++ {
			def.Lines().Append(lines.At(i))
		}
		last := def.Lines().Len() - 1
		seg := def.Lines().At(last)
		def.Lines().Set(last, seg.TrimRightSpace(src))
		// A title that does not end stays, and is stepped over.
		for ; next < start; next++ {
			kept.Append(lines.At(next))
		}
		next = max(next, end, start+1)
	}
	if next == 0 {
		return
	}
	for ; next < lines.Len(); next++ {
		kept.Append(lines.At(next))
	}
	if kept.Len() == 0 {
		node.Parent().RemoveChild(node.Parent(), node)
		return
	}
	node.SetLines(kept)
}

var toClosure = text.FindClosureOptions{Newline: true, Advance: true}

// definition reads the definition at the place of block: its first line and the
// one after its last; nil when there is none.
func definition(block text.Reader) (def *ast.LinkReferenceDefinition, start, end int) {
	block.SkipSpaces()
	line, _ := block.PeekLine()
	if line == nil {
		return nil, 0, 0
	}
	start, at := block.Position()
	width, pos := util.IndentWidth(line, 0)
	if width > 3 {
		return nil, 0, 0
	}
	if width != 0 {
		pos++
	}
	if line[pos] != '[' {
		return nil, 0, 0
	}
	block.Advance(pos + 1)
	label, ok := upTo(block, '[', ']')
	if !ok || util.IsBlank(label) || block.Peek() != ':' {
		return nil, 0, 0
	}
	block.Advance(1)
	block.SkipSpaces()
	dest, ok := destination(block)
	if !ok {
		return nil, 0, 0
	}
	line, _ = block.PeekLine()
	alone := line == nil || util.IsBlank(line) // nothing follows on the line
	end, _ = block.Position()
	made := func(title []byte, end int) (*ast.LinkReferenceDefinition, int, int) {
		d := ast.NewLinkReferenceDefinition(label, dest, title)
		d.Lines().Append(at)
		return d, start, end
	}

	_, spaces, _ := block.SkipSpaces()
	opener := block.Peek()
	if opener != '"' && opener != '\'' && opener != '(' {
		if !alone {
			return nil, 0, 0
		}
		return made(nil, end+1)
	}
	if spaces == 0 {
		return nil, 0, 0
	}
	block.Advance(1)
	closer := opener
	if opener == '(' {
		closer = ')'
	}
	title, ok := upTo(block, opener, closer)
	if !ok {
		if !alone {
			return nil, 0, 0
		}
		block.AdvanceLine()
		return made(nil, end+1)
	}
	if line, _ = block.PeekLine(); line != nil && !util.IsBlank(line) {
		if !alone {
			return nil, 0, 0
		}
		return made(title, end)
	}
	end, _ = block.Position()
	return made(title, end+1)
}

// upTo reads the text up to closer, which may be some lines below.
func upTo(block text.Reader, opener, closer byte) ([]byte, bool) {
	parts, ok := block.FindClosure(opener, closer, toClosure)
	if !ok {
		return nil, false
	}
	if parts.Len() == 1 {
		return block.Value(parts.At(0)), true
	}
	var out []byte
	for i := range parts.Len() {
		out = append(out, block.Value(parts.At(i))...)
	}
	return out, true
}

// destination reads an address, in angle brackets or up to a blank.
func destination(block text.Reader) ([]byte, bool) {
	block.SkipSpaces()
	line, _ := block.PeekLine()
	enclosed := block.Peek() == '<'
	depth, i := 0, 0
	if enclosed {
		i = 1
	}
scan:
	for ; i < len(line); i++ {
		switch c := line[i]; {
		case c == '\\' && i+1 < len(line) && util.IsPunct(line[i+1]):
			i++
		case enclosed:
			if c == '>' {
				block.Advance(i + 1)
				return line[1:i], true
			}
		case c == '(':
			depth++
		case c == ')':
			if depth--; depth < 0 {
				break scan
			}
		case util.IsSpace(c):
			break scan
		}
	}
	if enclosed {
		return nil, false
	}
	block.Advance(i)
	return line[:i], i > 0
}
