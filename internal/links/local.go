package links

import (
	"strings"

	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/text"
)

// Unescape undoes the backslash escapes and character references of a
// destination as CommonMark does.
func Unescape(dest string) string {
	if strings.ContainsAny(dest, "\\&") {
		return unescape(dest)
	}
	return dest
}

// Dest is a destination the parser found in a body: of a link, an image or a
// link reference definition (used or not), with the bytes of the block it is
// in, -1 when they are not known.
type Dest struct {
	Dest       string
	Start, End int
}

// Dests are the destinations of a body, without the bare web addresses.
func Dests(body string) []Dest {
	b := []byte(body)
	var out []Dest
	add := func(dest []byte, n ast.Node) {
		d := Dest{Dest: string(dest)}
		if ls := blockLines(n); ls != nil {
			d.Start, d.End = ls.At(0).Start, ls.At(ls.Len()-1).Stop
		} else {
			d.Start, d.End = block(b, n)
		}
		out = append(out, d)
	}
	ast.Walk(md.Parser().Parse(text.NewReader(b)), func(n ast.Node, entering bool) (ast.WalkStatus, error) {
		if entering {
			switch v := n.(type) {
			case *ast.LinkReferenceDefinition:
				add(v.Destination, v)
			case *ast.Image:
				add(v.Destination, v)
			case *ast.Link:
				add(v.Destination, v)
			}
		}
		return ast.WalkContinue, nil
	})
	return out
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
