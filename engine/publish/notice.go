package publish

import (
	"bufio"
	"bytes"
	"html"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	cjkfriendly "github.com/tats-u/goldmark-cjk-friendly/v2"
	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/ast"
	"github.com/yuin/goldmark/extension"
	extast "github.com/yuin/goldmark/extension/ast"
	goldhtml "github.com/yuin/goldmark/renderer/html"
	"github.com/yuin/goldmark/text"
	"github.com/yuin/goldmark/util"
)

// The text of an announcement (docs/api.md, "Announcements"): a small part of
// Markdown, made into the HTML and the plain text that the app, the preview and
// the e-mail all show. What it may hold is paragraphs, line breaks, headings of
// two levels, bold, italic, lists, inline code and links. Everything else is
// named as a problem and left out of the result (or left as its plain words).
//
// The HTML is written here node by node, never by a Markdown renderer with a
// filter behind it, so nothing but these elements can appear in it: p, br, h2,
// h3, strong, em, ul, ol (with start), li, code and a (with href).

// MaxNoticeBody is the most of a body that is rendered; a longer one is cut.
const MaxNoticeBody = 32 << 10

// The codes of a NoticeProblem.
const (
	// NoticeMarkup: the body holds Markdown that an announcement may not.
	NoticeMarkup = "markup"
	// NoticeLink: a link leads somewhere an announcement may not.
	NoticeLink = "link"
)

// NoticeOptions say how a body is rendered.
type NoticeOptions struct {
	// Base is the public address of the app without a final slash. It is put
	// before the links that are paths of the app, for text that leaves the app
	// (e-mail); "" leaves them as paths.
	Base string
}

// NoticeProblem is something a body holds that an announcement may not.
type NoticeProblem struct {
	Code string
	// Text is an English sentence that says what.
	Text string
}

// NoticeRendered is a body made ready to be shown.
type NoticeRendered struct {
	HTML string
	Text string
	// Hosts are the hosts outside the app that links lead to, lower case,
	// sorted, without repeats (for a mail address, its domain).
	Hosts []string
	// Problems is empty for a body that holds only what an announcement may.
	Problems []NoticeProblem
}

var noticeMarkdown = goldmark.New(
	goldmark.WithExtensions(
		// Read so that they can be named and dropped, not to be shown.
		extension.Table, extension.TaskList, extension.Footnote, extension.Strikethrough, mathExt{},
		extension.Linkify,
		cjkfriendly.CJKFriendlyEmphasis,
	),
)

// Notice renders the body of an announcement.
func Notice(body string, o NoticeOptions) NoticeRendered {
	if len(body) > MaxNoticeBody {
		cut := MaxNoticeBody
		for cut > 0 && !utf8.RuneStart(body[cut]) {
			cut--
		}
		body = body[:cut]
	}
	src := []byte(strings.ToValidUTF8(body, "\uFFFD"))
	src, deep := capNesting(src)
	doc := noticeMarkdown.Parser().Parse(text.NewReader(src))
	n := &notice{src: src, o: o, hosts: map[string]bool{}}
	if deep {
		n.markup("A list or a quotation nested so deeply")
	}
	h, t := n.blocks(doc, false)
	out := NoticeRendered{HTML: h, Text: t, Problems: n.problems}
	for host := range n.hosts {
		out.Hosts = append(out.Hosts, host)
	}
	slices.Sort(out.Hosts)
	return out
}

// How deeply a line may nest: the markers of lists and quotations it may open,
// and the columns it may be indented by. What is read of a body costs its
// length times its depth, so the depth is bounded before it is parsed.
const (
	maxLineMarkers = 4
	maxLineIndent  = 16
)

// capNesting drops from the start of each line what nests deeper than that, and
// says whether it dropped anything.
func capNesting(src []byte) ([]byte, bool) {
	var out []byte
	changed := false
	for line := range bytes.Lines(src) {
		indent := 0
		i := 0
		for ; i < len(line) && (line[i] == ' ' || line[i] == '\t'); i++ {
			if line[i] == '\t' {
				indent += 4 - indent%4
			} else {
				indent++
			}
		}
		lead := line[:i]
		if indent > maxLineIndent {
			lead, changed = bytes.Repeat([]byte{' '}, maxLineIndent), true
		}
		out = append(out, lead...)
		for markers := 0; ; markers++ {
			n := markerLen(line[i:])
			if n == 0 {
				break
			}
			if markers < maxLineMarkers {
				out = append(out, line[i:i+n]...)
			} else {
				changed = true
			}
			i += n
		}
		out = append(out, line[i:]...)
	}
	return out, changed
}

// markerLen is the length of the marker of a list or a quotation at the start
// of s, with the space after it; 0 when there is none.
func markerLen(s []byte) int {
	i := 0
	switch {
	case len(s) == 0:
		return 0
	case s[0] == '>':
		i = 1
		if len(s) > 1 && (s[1] == ' ' || s[1] == '\t') {
			i = 2
		}
		return i
	case s[0] == '-' || s[0] == '+' || s[0] == '*':
		i = 1
	default:
		for i < len(s) && i < 9 && s[i] >= '0' && s[i] <= '9' {
			i++
		}
		if i == 0 || i == len(s) || s[i] != '.' && s[i] != ')' {
			return 0
		}
		i++
	}
	j := i
	for j < len(s) && (s[j] == ' ' || s[j] == '\t') {
		j++
	}
	if j == i && i < len(s) && s[i] != '\n' && s[i] != '\r' {
		return 0 // no space: not a marker
	}
	return j
}

type notice struct {
	src      []byte
	o        NoticeOptions
	hosts    map[string]bool
	problems []NoticeProblem
}

func (n *notice) problem(code, what string) {
	p := NoticeProblem{Code: code, Text: what}
	if !slices.Contains(n.problems, p) {
		n.problems = append(n.problems, p)
	}
}

func (n *notice) markup(what string) {
	n.problem(NoticeMarkup, what+" cannot be used in an announcement.")
}

// blocks renders the children of a block. tight is set inside a list item whose
// paragraphs are not wrapped.
func (n *notice) blocks(parent ast.Node, tight bool) (string, string) {
	var h strings.Builder
	var texts []string
	for c := parent.FirstChild(); c != nil; c = c.NextSibling() {
		bh, bt := n.block(c, tight)
		h.WriteString(bh)
		if bt != "" {
			texts = append(texts, bt)
		}
	}
	sep := "\n\n"
	if tight {
		sep = "\n"
	}
	return h.String(), strings.Join(texts, sep)
}

func paragraph(h, t string) (string, string) {
	if t == "" && h == "" {
		return "", ""
	}
	return "<p>" + h + "</p>\n", t
}

func (n *notice) block(node ast.Node, tight bool) (string, string) {
	switch v := node.(type) {
	case *ast.Paragraph:
		h, t := n.inlines(v)
		if tight {
			return h, t
		}
		return paragraph(h, t)
	case *ast.TextBlock:
		h, t := n.inlines(v)
		return h, t
	case *ast.Heading:
		h, t := n.inlines(v)
		if v.Level > 2 {
			n.markup("A heading below the second level")
			return paragraph(h, t)
		}
		tag := "h" + strconv.Itoa(v.Level+1)
		return "<" + tag + ">" + h + "</" + tag + ">\n", t
	case *ast.List:
		return n.list(v)
	case *ast.Blockquote:
		n.markup("A quotation")
		return n.blocks(v, false)
	case *ast.FencedCodeBlock, *ast.CodeBlock:
		n.markup("A code block")
		var hs, ts []string
		lines := v.Lines()
		for i := range lines.Len() {
			line := lines.At(i)
			s := strings.TrimRight(string(line.Value(n.src)), "\r\n")
			hs, ts = append(hs, html.EscapeString(s)), append(ts, s)
		}
		return paragraph(strings.Join(hs, "<br>\n"), strings.Join(ts, "\n"))
	case *ast.HTMLBlock:
		n.markup("HTML")
	case *ast.ThematicBreak:
		n.markup("A horizontal line")
	case *extast.Table:
		n.markup("A table")
	case *extast.FootnoteList, *extast.Footnote:
		n.markup("A footnote")
	case *blockMath:
		n.markup("A formula")
	default:
		return n.blocks(v, tight)
	}
	return "", ""
}

func (n *notice) list(l *ast.List) (string, string) {
	tag, open := "ul", "<ul>\n"
	if l.IsOrdered() {
		tag, open = "ol", "<ol>\n"
		if l.Start != 1 {
			open = `<ol start="` + strconv.Itoa(l.Start) + `">` + "\n"
		}
	}
	var h strings.Builder
	var items []string
	num := l.Start
	for c := l.FirstChild(); c != nil; c = c.NextSibling() {
		ih, it := n.blocks(c, l.IsTight)
		h.WriteString("<li>" + ih + "</li>\n")
		mark := "- "
		if l.IsOrdered() {
			mark = strconv.Itoa(num) + ". "
			num++
		}
		items = append(items, mark+strings.ReplaceAll(it, "\n", "\n"+strings.Repeat(" ", len(mark))))
	}
	sep := "\n"
	if !l.IsTight {
		sep = "\n\n"
	}
	return open + h.String() + "</" + tag + ">\n", strings.Join(items, sep)
}

// inlines renders the inline children of a node.
func (n *notice) inlines(parent ast.Node) (string, string) {
	var h, t strings.Builder
	for c := parent.FirstChild(); c != nil; c = c.NextSibling() {
		n.inline(c, &h, &t)
	}
	return h.String(), t.String()
}

// escaped is the HTML of source text: backslash escapes and character
// references are read as Markdown reads them, and the rest is escaped.
func escaped(source []byte) string {
	var buf bytes.Buffer
	w := bufio.NewWriter(&buf)
	goldhtml.DefaultWriter.Write(w, source)
	_ = w.Flush()
	return buf.String()
}

func (n *notice) inline(node ast.Node, h, t *strings.Builder) {
	switch v := node.(type) {
	case *ast.Text:
		var s string
		if v.IsRaw() {
			s = html.EscapeString(string(v.Segment.Value(n.src)))
		} else {
			s = escaped(v.Segment.Value(n.src))
		}
		h.WriteString(s)
		t.WriteString(html.UnescapeString(s))
		if v.SoftLineBreak() || v.HardLineBreak() {
			h.WriteString("<br>\n")
			t.WriteByte('\n')
		}
	case *ast.String:
		s := html.UnescapeString(string(v.Value))
		h.WriteString(html.EscapeString(s))
		t.WriteString(s)
	case *ast.CodeSpan:
		var code strings.Builder
		for c := v.FirstChild(); c != nil; c = c.NextSibling() {
			if seg, ok := c.(*ast.Text); ok {
				code.WriteString(strings.ReplaceAll(string(seg.Segment.Value(n.src)), "\n", " "))
			}
		}
		h.WriteString("<code>" + html.EscapeString(code.String()) + "</code>")
		t.WriteString(code.String())
	case *ast.Emphasis:
		ih, it := n.inlines(v)
		tag := "em"
		if v.Level == 2 {
			tag = "strong"
		}
		h.WriteString("<" + tag + ">" + ih + "</" + tag + ">")
		t.WriteString(it)
	case *ast.Link:
		ih, it := n.inlines(v)
		n.link(v.Destination, ih, it, h, t)
	case *ast.AutoLink:
		label := string(v.Label(n.src))
		dest := v.URL(n.src)
		if v.AutoLinkType == ast.AutoLinkEmail && !bytes.HasPrefix(bytes.ToLower(dest), []byte("mailto:")) {
			dest = append([]byte("mailto:"), dest...)
		}
		n.link(dest, html.EscapeString(label), label, h, t)
	case *ast.Image:
		n.markup("A picture")
		ih, it := n.inlines(v)
		h.WriteString(ih)
		t.WriteString(it)
	case *ast.RawHTML:
		n.markup("HTML")
	case *inlineMath:
		n.markup("A formula")
		s := "$" + string(v.tex) + "$"
		h.WriteString(html.EscapeString(s))
		t.WriteString(s)
	case *extast.Strikethrough:
		n.markup("Struck-through text")
		ih, it := n.inlines(v)
		h.WriteString(ih)
		t.WriteString(it)
	case *extast.TaskCheckBox:
		n.markup("A task list")
	case *extast.FootnoteLink, *extast.FootnoteBacklink:
		n.markup("A footnote")
	default:
		ih, it := n.inlines(v)
		h.WriteString(ih)
		t.WriteString(it)
	}
}

// link writes a link whose text is inner (HTML) and label (plain). A link an
// announcement may not have leaves its words. A link outside the app says
// where it leads.
func (n *notice) link(destination []byte, inner, label string, h, t *strings.Builder) {
	dest, host, ok := noticeDestination(destination)
	if !ok {
		n.problem(NoticeLink, "A link must begin with https://, mailto: or a single /.")
		h.WriteString(inner)
		t.WriteString(label)
		return
	}
	if host == "" {
		dest = n.o.Base + dest
	} else {
		n.hosts[host] = true
	}
	// What the words already say is not said twice.
	bare := func(s string) string { return strings.TrimSuffix(strings.ToLower(s), "/") }
	whole := func(s string) bool { return bare(s) == bare(dest) || "mailto:"+bare(s) == bare(dest) }
	if label == "" {
		inner, label = html.EscapeString(dest), dest
	}
	h.WriteString(`<a href="` + html.EscapeString(dest) + `">` + inner + "</a>")
	if host != "" && !whole(label) && bare(label) != host {
		h.WriteString(" (" + html.EscapeString(host) + ")")
	}
	t.WriteString(label)
	if !whole(label) {
		t.WriteString(" (" + dest + ")")
	}
}

// noticeDestination is the address a link of an announcement is written with,
// and the host outside the app it leads to ("" for a path of the app); ok is
// false for an address an announcement may not link to.
func noticeDestination(raw []byte) (dest, host string, ok bool) {
	dest = string(util.URLEscape(raw, true))
	lower := strings.ToLower(dest)
	switch {
	case strings.HasPrefix(dest, "/"):
		// "//host" and "/\host" are another site to a browser, and dot
		// segments can leave such a path once they are taken out.
		return dest, "", appPath(lower)
	case strings.HasPrefix(lower, "https://"):
		u, err := url.Parse(dest)
		if err != nil || u.User != nil || strings.Contains(dest, "\\") {
			return "", "", false
		}
		host = strings.ToLower(u.Hostname())
		return dest, host, asciiHost(host)
	case strings.HasPrefix(lower, "mailto:"):
		// No parameters: cc and bcc name people nobody sees.
		if strings.Contains(dest, "?") {
			return "", "", false
		}
		address := dest[len("mailto:"):]
		if a, err := url.PathUnescape(address); err == nil {
			address = a
		}
		local, domain, found := strings.Cut(address, "@")
		domain = strings.ToLower(domain)
		return dest, domain, found && local != "" && asciiHost(domain)
	}
	return "", "", false
}

// appPath says whether dest (in lower case) is a path of the app and nothing a
// browser could read as more.
func appPath(dest string) bool {
	if strings.HasPrefix(dest, "//") || strings.HasPrefix(dest, "/%5c") || strings.HasPrefix(dest, "/.") || strings.HasPrefix(dest, "/%2e") {
		return false
	}
	path, _, _ := strings.Cut(dest, "?")
	path, _, _ = strings.Cut(path, "#")
	for seg := range strings.SplitSeq(path, "/") {
		switch strings.ReplaceAll(seg, "%2e", ".") {
		case ".", "..":
			return false
		}
	}
	return true
}

// asciiHost says whether a host is written in ASCII: a name in other letters
// could look like another one, and is written in its ASCII form (punycode).
func asciiHost(host string) bool {
	if host == "" {
		return false
	}
	for i := 0; i < len(host); i++ {
		c := host[i]
		if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '.' || c == '-' || c == '_' || c == ':') {
			return false
		}
	}
	return true
}
