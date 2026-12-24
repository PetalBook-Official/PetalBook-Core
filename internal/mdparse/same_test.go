package mdparse

import (
	"fmt"
	"io/fs"
	"math/rand/v2"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	cjkfriendly "github.com/tats-u/goldmark-cjk-friendly/v2"
	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/text"
)

var limitless = goldmark.New(goldmark.WithExtensions(
	extension.Table, extension.TaskList, extension.Footnote,
	cjkfriendly.CJKFriendlyEmphasisAndStrikethrough,
))

var withLimits = New()

// tree is all that a reader of the tree can see of it: the nodes, where their
// texts stand, and the addresses.
func tree(root ast.Node, src []byte) string {
	var b strings.Builder
	depth := 0
	_ = ast.Walk(root, func(n ast.Node, entering bool) (ast.WalkStatus, error) {
		if !entering {
			depth--
			return ast.WalkContinue, nil
		}
		fmt.Fprintf(&b, "%*s%s %d", depth, "", n.Kind(), n.Pos())
		depth++
		if n.Type() == ast.TypeBlock && n.Lines() != nil {
			for i := range n.Lines().Len() {
				l := n.Lines().At(i)
				fmt.Fprintf(&b, " %d-%d", l.Start, l.Stop)
			}
		}
		switch v := n.(type) {
		case *ast.Text:
			fmt.Fprintf(&b, " %d-%d %t %t %t", v.Segment.Start, v.Segment.Stop, v.IsRaw(), v.SoftLineBreak(), v.HardLineBreak())
		case *ast.Link:
			fmt.Fprintf(&b, " %q %q %t", v.Destination, v.Title, v.Reference != nil)
		case *ast.Image:
			fmt.Fprintf(&b, " %q %q %t", v.Destination, v.Title, v.Reference != nil)
		case *ast.LinkReferenceDefinition:
			fmt.Fprintf(&b, " %q %q %q", v.Label, v.Destination, v.Title)
		case *ast.AutoLink:
			fmt.Fprintf(&b, " %q", v.Label(src))
		case *ast.Heading:
			fmt.Fprintf(&b, " %d", v.Level)
		case *ast.List:
			fmt.Fprintf(&b, " %c %d %t", v.Marker, v.Start, v.IsTight)
		}
		b.WriteByte('\n')
		return ast.WalkContinue, nil
	})
	return b.String()
}

func same(t *testing.T, name, in string) {
	t.Helper()
	src := []byte(in)
	want := tree(limitless.Parser().Parse(text.NewReader(src)), src)
	root, whole := Parse(withLimits, src)
	if got := tree(root, src); got != want {
		t.Errorf("%s: %.300q\nwith limits:\n%.1500s\nwithout:\n%.1500s", name, in, got, want)
	}
	if !whole {
		t.Errorf("%s: a limit cut it", name)
	}
}

// The limits change nothing in the texts that people write.
func TestLimitsChangeNoFileOfTheRepository(t *testing.T) {
	n := 0
	err := filepath.WalkDir("../..", func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && (d.Name() == "node_modules" || d.Name() == ".git") {
			return filepath.SkipDir
		}
		if d.IsDir() || filepath.Ext(p) != ".md" {
			return nil
		}
		b, err := os.ReadFile(p)
		if err != nil {
			return err
		}
		n++
		same(t, p, string(b))
		return nil
	})
	if err != nil || n < 10 {
		t.Fatalf("%d files, %v", n, err)
	}
}

// twoOpen is an address in angle brackets with another "<" in it: goldmark takes
// it, the editor (as CommonMark) does not, and neither does linkTexts.
var twoOpen = regexp.MustCompile(`\]\(\s*<[^>\n]*<`)

func TestLimitsChangeNoShortText(t *testing.T) {
	pieces := []string{"a", "b c", "暮雪", "。", " ", "  ", "    ", "\n", "\n\n", "\t", "*", "**", "_", "~", "~~", "`", "``", "```", "[", "]", "[a]",
		"[b]: c.md", "[b]: <c d.md> \"t\"\n", "[a](b.md)", "[a](<b c.md> 'd')", "![a](b.png)", "](", "](b.md", "](<b", "(", ")", "<", ">", "<b>", "<!-- ",
		"-->", "<https://a.b>", "[^a]", "[^a]: ", "\n> ", "\n- ", "\n1. ", "\n  - ", "\n# ", "\n---\n", "\n===\n", "|", "\n| a | b |\n|---|---|\n| ", "\\", "&amp;",
		"\"", "'", "!", "- [ ] ", "\r\n", "\\|", "`a\\|b`", "|`a\\\\|b\\|`|", "\n|---|---|\n"}
	r := rand.New(rand.NewPCG(1, 2))
	for i := range 40_000 {
		var b strings.Builder
		for range 1 + r.IntN(24) {
			b.WriteString(pieces[r.IntN(len(pieces))])
		}
		if twoOpen.MatchString(b.String()) {
			continue
		}
		same(t, fmt.Sprint("text ", i), b.String())
		if t.Failed() {
			return
		}
	}
}
