// Package publish renders the pages of a space that are made public (docs/api.md,
// "Public pages"): Markdown to HTML with no dependence on the editor, the one
// built-in theme around it, and the static files a page needs (the KaTeX files
// for math). The server serves the result from its publish store; GitHub Pages
// and the local engine use the same rendering.
//
// The Markdown is read as the engine reads every page (internal/mdparse), with
// the editor's math notation. What a public page may contain is narrower than what
// the editor shows: raw HTML (blocks and inline) is dropped, a link to a page
// that is not public becomes its text, a link outside PetalBook gets
// rel="noopener nofollow ugc", and an image or file is kept only when the
// caller says it is a public attachment.
package publish

import (
	"bytes"
	"net/url"
	"path"
	"regexp"
	"strings"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	extast "github.com/yuin/goldmark/extension/ast"
	"github.com/yuin/goldmark/renderer/html"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/headings"
	"petalbook.app/core/internal/links"
	"petalbook.app/core/internal/mdparse"
)

// MaxBody is the largest page body that is rendered; a longer one is cut.
const MaxBody = 4 << 20

// Options say how the addresses in a body are made.
type Options struct {
	// Dir is the folder of the page file, from the root of the space, for the
	// relative paths of attachments.
	Dir string
	// PageURL is the public address of the page with this id in the same space;
	// ok is false when that page is not public (the link is then its text).
	PageURL func(id string) (url string, ok bool)
	// AssetURL is the public address of the attachment at rel (a path from the
	// root of the space); ok is false when it is not one the site serves (an
	// image is then its alt text, a link its text).
	AssetURL func(rel string) (url string, ok bool)
}

// Rendered is the HTML of a body and what it refers to.
type Rendered struct {
	HTML string
	// HasMath says the body has a formula: the page loads KaTeX.
	HasMath bool
	// HasAlert says the body has a callout: the page has the style for it.
	HasAlert bool
	// Pages are the ids of the pages the body links to by id, without repeats:
	// what the rendering depends on besides the body (which of them are public,
	// and under which address).
	Pages []string
	// Assets are the paths (from the root of the space) of the attachments the
	// body refers to, in order, without repeats, whether or not they are served.
	Assets []string
}

var md = mdparse.New(
	goldmark.WithExtensions(mathExt{}),
	goldmark.WithRendererOptions(html.WithHardWraps()),
)

// Body renders a page body.
func Body(body string, o Options) Rendered {
	if len(body) > MaxBody {
		body = body[:MaxBody]
	}
	src := []byte(body)
	doc, _ := mdparse.Parse(md, src)
	var out Rendered
	seenAsset := map[string]bool{}
	var maker headings.Maker
	type edit struct {
		n    ast.Node
		kind int // 1: link to text, 2: image to alt text
	}
	var edits []edit
	_ = ast.Walk(doc, func(n ast.Node, entering bool) (ast.WalkStatus, error) {
		if !entering {
			return ast.WalkContinue, nil
		}
		switch v := n.(type) {
		case *ast.Heading:
			if a := maker.Next(plainText(v, src)); a != "" {
				v.SetAttributeString("id", []byte(a))
			}
		case *ast.Link:
			if replace := rewriteLink(v, o, seenAsset, &out); replace {
				edits = append(edits, edit{v, 1})
			}
		case *ast.AutoLink:
			if v.AutoLinkType == ast.AutoLinkURL {
				// A bare web address is a link outside PetalBook.
				return ast.WalkContinue, nil
			}
		case *ast.Image:
			if rewriteImage(v, o, seenAsset, &out) {
				edits = append(edits, edit{v, 2})
			}
		case *inlineMath, *blockMath:
			out.HasMath = true
		}
		return ast.WalkContinue, nil
	})
	for _, e := range edits {
		switch e.kind {
		case 1:
			unwrap(e.n)
		case 2:
			alt := ast.NewString([]byte(plainText(e.n, src)))
			alt.SetRaw(false)
			e.n.Parent().ReplaceChild(e.n.Parent(), e.n, alt)
		}
	}
	markCodeGaps(doc)
	out.HasAlert = markAlerts(doc, src)
	var buf bytes.Buffer
	if err := md.Renderer().Render(&buf, src, doc); err != nil {
		buf.Reset()
	}
	out.HTML = buf.String()
	return out
}

// markCodeGaps gives a piece of code that another one follows with nothing
// between, as in **`a`***`b`*, the class the style draws a small gap for: each
// has its own ground, and without it they look like one that was cut.
func markCodeGaps(doc ast.Node) {
	var before *ast.CodeSpan
	_ = ast.Walk(doc, func(n ast.Node, entering bool) (ast.WalkStatus, error) {
		switch v := n.(type) {
		case *ast.CodeSpan:
			if entering {
				if before != nil {
					before.SetAttributeString("class", []byte("gap"))
				}
				before = v
			}
			return ast.WalkSkipChildren, nil
		case *ast.Emphasis, *extast.Strikethrough, *ast.Link:
			return ast.WalkContinue, nil // shows nothing of its own
		case *ast.RawHTML:
			return ast.WalkContinue, nil // dropped
		case *ast.Text:
			if v.Segment.IsEmpty() && !v.SoftLineBreak() && !v.HardLineBreak() {
				return ast.WalkContinue, nil
			}
		}
		before = nil
		return ast.WalkContinue, nil
	})
}

// The callouts of GitHub: a quote whose first line is one of these and nothing
// else, in any case.
var alertLine = regexp.MustCompile(`(?i)^\[!(note|tip|important|warning|caution)\]$`)

// markAlerts gives such a quote the class of its kind, whose name the style
// writes over it, and takes the line away. It says whether there is one.
func markAlerts(doc ast.Node, src []byte) (found bool) {
	_ = ast.Walk(doc, func(n ast.Node, entering bool) (ast.WalkStatus, error) {
		quote, ok := n.(*ast.Blockquote)
		if !ok || !entering {
			return ast.WalkContinue, nil
		}
		p, ok := quote.FirstChild().(*ast.Paragraph)
		if !ok || p.Lines().Len() == 0 {
			return ast.WalkContinue, nil
		}
		line := p.Lines().At(0)
		m := alertLine.FindSubmatch(bytes.TrimRight(line.Value(src), "\r\n"))
		if m == nil {
			return ast.WalkContinue, nil
		}
		for c := p.FirstChild(); c != nil; {
			t, ok := c.(*ast.Text)
			if !ok || t.Segment.Start >= line.Stop {
				break
			}
			next := c.NextSibling()
			p.RemoveChild(p, c)
			c = next
		}
		if p.FirstChild() == nil {
			quote.RemoveChild(quote, p)
		}
		quote.SetAttributeString("class", append([]byte("alert "), bytes.ToLower(m[1])...))
		found = true
		return ast.WalkContinue, nil
	})
	return found
}

// unwrap replaces a link by what it holds.
func unwrap(n ast.Node) {
	parent := n.Parent()
	if parent == nil {
		return
	}
	for c := n.FirstChild(); c != nil; {
		next := c.NextSibling()
		n.RemoveChild(n, c)
		parent.InsertBefore(parent, n, c)
		c = next
	}
	parent.RemoveChild(parent, n)
}

func hasScheme(dest string) bool {
	for i := 0; i < len(dest); i++ {
		c := dest[i]
		switch {
		case c >= 'a' && c <= 'z', c >= 'A' && c <= 'Z':
		case i > 0 && (c >= '0' && c <= '9' || c == '+' || c == '.' || c == '-'):
		case i > 0 && c == ':':
			return true
		default:
			return false
		}
	}
	return false
}

// external reports a link that leaves PetalBook and is safe to keep.
func external(dest string) bool {
	if strings.HasPrefix(dest, "//") {
		return false
	}
	l := strings.ToLower(dest)
	return strings.HasPrefix(l, "http://") || strings.HasPrefix(l, "https://") || strings.HasPrefix(l, "mailto:")
}

// rewriteLink sets the destination of a link, and reports whether the link has
// to be replaced by its text.
func rewriteLink(n *ast.Link, o Options, seen map[string]bool, out *Rendered) (replace bool) {
	dest := string(n.Destination)
	title := string(n.Title)
	switch {
	case dest == "":
		return true
	case strings.HasPrefix(dest, "#"):
		n.Title = nil
		return false
	case external(dest):
		n.Title = nil
		n.SetAttributeString("rel", []byte("noopener nofollow ugc"))
		return false
	case hasScheme(dest) || strings.HasPrefix(dest, "//"):
		return true // javascript:, data:, file: and the like
	}
	if _, _, _, anchor, ok := links.Resolve(path.Join(o.Dir, "x.md"), dest); ok {
		// A link to a page: by its id, in the title, else it names nothing.
		if !page.ValidID(title) || o.PageURL == nil {
			return true
		}
		notePage(title, seen, out)
		u, ok := o.PageURL(title)
		if !ok {
			return true
		}
		if anchor != "" {
			u += "#" + url.PathEscape(anchor)
		}
		n.Destination = []byte(u)
		n.Title = nil
		return false
	}
	// A file of the space.
	rel, ok := resolveFile(o.Dir, dest)
	if !ok {
		return true
	}
	note(rel, seen, out)
	if o.AssetURL == nil {
		return true
	}
	u, ok := o.AssetURL(rel)
	if !ok {
		return true
	}
	n.Destination = []byte(u)
	n.Title = nil
	return false
}

// rewriteImage is rewriteLink for an image; true means the alt text replaces it.
func rewriteImage(n *ast.Image, o Options, seen map[string]bool, out *Rendered) (replace bool) {
	dest := string(n.Destination)
	n.Title = nil
	switch {
	case dest == "":
		return true
	case strings.HasPrefix(strings.ToLower(dest), "https://"):
		return false
	case hasScheme(dest) || strings.HasPrefix(dest, "//"):
		return true
	}
	rel, ok := resolveFile(o.Dir, dest)
	if !ok {
		return true
	}
	note(rel, seen, out)
	if o.AssetURL == nil {
		return true
	}
	u, ok := o.AssetURL(rel)
	if !ok {
		return true
	}
	n.Destination = []byte(u)
	return false
}

func notePage(id string, seen map[string]bool, out *Rendered) {
	if k := "\x00" + id; !seen[k] {
		seen[k] = true
		out.Pages = append(out.Pages, id)
	}
}

func note(rel string, seen map[string]bool, out *Rendered) {
	if !seen[rel] {
		seen[rel] = true
		out.Assets = append(out.Assets, rel)
	}
}

// resolveFile is the path from the root of the space of a relative destination
// written in a page of folder dir; ok is false for a path that leaves the space
// or names a hidden file or folder.
func resolveFile(dir, dest string) (string, bool) {
	if i := strings.IndexAny(dest, "#?"); i >= 0 {
		dest = dest[:i]
	}
	if d, err := url.PathUnescape(dest); err == nil {
		dest = d
	}
	if dest == "" || strings.Contains(dest, "\\") || strings.ContainsRune(dest, 0) {
		return "", false
	}
	var rel string
	if strings.HasPrefix(dest, "/") {
		rel = path.Clean(strings.TrimLeft(dest, "/"))
	} else {
		rel = path.Join(dir, dest)
	}
	if rel == "." || rel == ".." || strings.HasPrefix(rel, "../") || strings.HasPrefix(rel, "/") {
		return "", false
	}
	for _, seg := range strings.Split(rel, "/") {
		if seg == "" || strings.HasPrefix(seg, ".") {
			return "", false
		}
	}
	if strings.EqualFold(path.Ext(rel), ".md") {
		return "", false
	}
	return rel, true
}

// ResolveFile is the path from the root of the space of a relative destination
// written in a page of folder dir; ok is false for a path that leaves the
// space, names a hidden file or folder, or is a page.
func ResolveFile(dir, dest string) (string, bool) { return resolveFile(dir, dest) }

// ServableAsset says whether the file at rel may be a public attachment at all:
// a file of the space that is not hidden and not a page.
func ServableAsset(rel string) bool {
	got, ok := resolveFile("", rel)
	return ok && got == rel
}

// plainText is the text a node shows, without formatting.
func plainText(n ast.Node, src []byte) string {
	var b strings.Builder
	var walk func(ast.Node)
	walk = func(n ast.Node) {
		for c := n.FirstChild(); c != nil; c = c.NextSibling() {
			switch t := c.(type) {
			case *ast.Text:
				b.Write(t.Segment.Value(src))
				if t.SoftLineBreak() || t.HardLineBreak() {
					b.WriteByte(' ')
				}
			case *ast.String:
				b.Write(t.Value)
			case *ast.CodeSpan:
				walk(t)
			case *inlineMath:
				b.Write(t.tex)
			default:
				walk(c)
			}
		}
	}
	walk(n)
	return b.String()
}
