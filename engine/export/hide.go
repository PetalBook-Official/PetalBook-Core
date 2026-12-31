package export

import (
	"net/url"
	"path"
	"regexp"
	"slices"
	"strings"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/publish"
	"petalbook.app/core/internal/links"
)

// Hider says what stands for the targets of a page's text when it is given to
// somebody who has that page and not its space (docs/api.md, "Sharing one page,
// and links").
type Hider struct {
	// Page answers for a link to the page file at p (from the root of the
	// space) that carries the id ("" for none): the id of that page when the
	// reader may open it, else "".
	Page func(p, id string) (open string)
	// Code is a short text that stands for a target: the same for the same
	// target, and saying nothing of it. Letters, digits, - and _ only.
	Code func(target string) string
	// File says whether there is a file at rel, outside assets/. A destination
	// that is no file (a folder, an address of the app, a file that is gone) is
	// hidden whole, for its last part names something else than a file of this
	// page. Without it none is taken for a file.
	File func(rel string) bool
	// Own says whether a host, as an address has it but in lower case (it can
	// have a port, or end in a dot), is one of the app. An absolute address
	// there is hidden as the relative one is, but for a link (/l/…) and a public
	// page (/p/…).
	// Without it every absolute address leads out.
	Own func(host string) bool

	// again: the body was hidden before and changed since (Back). What stands for
	// a target in it stays.
	again bool
}

// Where the files outside assets/ are, as the reader sees them.
const hiddenFiles = "_/"

const assetsDir = "assets/"

// FileAddress is how the file at rel (from the root of the space) is named to
// the reader: a path under assets/ as it is, any other without its folders.
func (h Hider) FileAddress(rel string) string {
	if strings.HasPrefix(rel, assetsDir) {
		return rel
	}
	return hiddenFiles + h.Code("file\x00"+rel) + "/" + path.Base(rel)
}

// FileLink is FileAddress as Targets writes it in the text: from the root, and
// escaped.
func (h Hider) FileLink(rel string) string { return "/" + escapePath(h.FileAddress(rel)) }

// Targets rewrites the destinations of a body, of a page in folder ("" for the
// root), so that none names a page, a folder or a file elsewhere in the space:
//
//   - a link to a page has the destination hidden:<code>, and the id of the page
//     as its title only when the reader may open it;
//   - a file is /<FileAddress>; files says which file of the space each of these
//     addresses is;
//   - an address of the app (Own) is hidden the same way, also where it is
//     only written out: there its host stays, as the text of the link;
//   - an address outside the space stays, and so do all the words;
//   - a comment, and a list of pictures (srcset), is hidden:<code>.
//
// Code is words. The parser reads the result again. A destination that could
// not be found in the text as it is written takes its whole paragraph with it:
// nothing is let through because it was written oddly. An address that is no
// link for a "<" in it is hidden too, and cells after the last column of a table,
// which nobody is shown, go when they hold what may be HTML. Of a text that is beyond a
// limit of the parser (internal/mdparse) nothing is left.
func (h Hider) Targets(body, folder string) (out string, files map[string]string) {
	m := h.hide(body, folder)
	return m.out, m.files
}

// Shown is a body with its targets hidden, as Targets gives it.
type Shown struct {
	Body  string
	Files map[string]string
	m     *hidden
	from  string
}

// Show is Targets for somebody who may change the page: Given of it is what Back
// needs when the page has lost a target they were shown.
func (h Hider) Show(body, folder string) Shown {
	m := h.hide(body, folder)
	return Shown{m.out, m.files, m, body}
}

// Whole says whether Targets gives all the words of a body: when it had to leave
// a part out, nobody can change the page from what they are shown.
func (h Hider) Whole(body, folder string) bool { return !h.hide(body, folder).cut }

// hidden is a body with its targets hidden.
type hidden struct {
	out   string
	files map[string]string
	cut   bool // a part of it is left out
	// was is what stood where something stands for it now, see edit.key; rooted
	// is the same written from the root of the space.
	was, rooted map[string]string
	// absent are the files it names that are not there, hidden as no files are.
	absent []string
}

func (m *hidden) apply(s string, edits []edit) string {
	for _, e := range edits {
		if e.absent != "" {
			m.absent = append(m.absent, e.absent)
		}
		if e.key == "" {
			continue
		}
		if _, had := m.was[e.key]; had {
			continue
		}
		m.was[e.key], m.rooted[e.key] = s[e.start:e.end], s[e.start:e.end]
		if e.rooted != "" {
			m.rooted[e.key] = e.rooted
		}
	}
	return apply(s, edits)
}

func (h Hider) hide(body, folder string) *hidden {
	m := &hidden{files: map[string]string{}, was: map[string]string{}, rooted: map[string]string{}}
	files := m.files
	nothing := func() *hidden {
		m.out, m.files, m.cut = "", map[string]string{}, true
		return m
	}
	sh := links.Look(body)
	if !sh.Whole {
		return nothing()
	}
	out := m.apply(body, append(h.links(body, folder, sh, files), h.html(body, folder, sh)...))
	for range 4 {
		var cuts []links.Dest
		if sh = links.Look(out); !sh.Whole {
			return nothing()
		}
		for _, r := range sh.Refused {
			if !h.safe(out[r.Start+1:r.End-1], files) {
				cuts = append(cuts, links.Dest{Start: r.Start, End: r.End})
			}
		}
		for _, r := range sh.Surplus {
			if strings.ContainsAny(out[r.Start:r.End], "<\f\v") {
				cuts = append(cuts, links.Dest{Start: r.Start, End: r.End})
			}
		}
		for _, d := range sh.Dests {
			if h.safe(d.Dest, files) {
				continue
			}
			if d.Start < 0 || d.End <= d.Start || d.End > len(out) {
				return nothing()
			}
			cuts = append(cuts, d)
		}
		if len(cuts) == 0 {
			edits := h.written(out, sh, nil)
			if len(edits) == 0 {
				m.out = out
				return m
			}
			out = m.apply(out, edits)
			continue
		}
		m.cut = true
		slices.SortFunc(cuts, func(a, b links.Dest) int { return a.Start - b.Start })
		var rest strings.Builder
		at := 0
		for _, d := range cuts {
			if d.Start > at {
				rest.WriteString(out[at:d.Start])
			}
			at = max(at, d.End)
		}
		out = rest.String() + out[at:]
	}
	return nothing()
}

// edit puts text in place of the bytes [start, end).
type edit struct {
	start, end int
	text       string
	// key names what stands there now, by the kind of place and the text itself, for
	// Back; "" for what is not put back. rooted is what stood there written from the
	// root of the space, where that is another text.
	key, rooted string
	absent      string // the file it names, when there is none
}

// The kinds of places something stands for a target in.
const (
	inMarkdown = "md\x00"
	inHTML     = "html\x00"
	inStyle    = "style\x00"
	inComment  = "comment\x00"
	inText     = "text\x00"
)

// apply makes the edits; of two that overlap, the one that begins first.
func apply(s string, edits []edit) string {
	slices.SortStableFunc(edits, func(a, b edit) int { return a.start - b.start })
	var b strings.Builder
	last := 0
	for _, e := range edits {
		if e.start < last {
			continue
		}
		b.WriteString(s[last:e.start])
		b.WriteString(e.text)
		last = e.end
	}
	b.WriteString(s[last:])
	return b.String()
}

// links hides the destinations of the Markdown, and the addresses of the app
// that are written out.
func (h Hider) links(body, folder string, sh links.Shape, files map[string]string) []edit {
	var edits []edit
	var titles []links.Span
	add := func(start, end int, dest string, titleAt links.Span) {
		id := ""
		if titleAt.End > titleAt.Start {
			// The title of a link to a page is the page's id.
			if t := body[titleAt.Start+1 : titleAt.End-1]; page.ValidID(t) {
				id = t
			}
		}
		to := h.dest(dest, id, folder, files)
		if to.change {
			e := edit{start: start, end: end, text: to.out, key: inMarkdown + to.out, absent: to.absent}
			if to.key != "" {
				e.key = inMarkdown + to.key
				if to.open != "" || id != "" {
					if titleAt.End > end {
						to.rooted += body[end:titleAt.End]
						e.end = titleAt.End
					}
					titleAt = links.Span{}
				}
				if to.open != "" {
					e.text += ` "` + to.open + `"`
				}
			} else {
				e.key = inMarkdown + links.Unescape(to.out)
			}
			if to.at != "" {
				e.rooted = to.rooted
			}
			edits = append(edits, e)
		}
		if titleAt.End > titleAt.Start {
			titles = append(titles, titleAt)
		}
	}
	at := map[int]bool{}
	for _, d := range sh.Dests {
		if d.DestStart >= 0 {
			at[d.DestStart] = true
			add(d.DestStart, d.DestEnd, d.Dest, links.Span{Start: d.TitleStart, End: d.TitleEnd})
		}
	}
	written := refs(body, sh.Code)
	for _, r := range sh.Refused {
		written = append(written, ref{start: r.Start, end: r.End, dest: body[r.Start+1 : r.End-1], angle: true})
	}
	slices.SortStableFunc(written, func(a, b ref) int { return a.start - b.start })
	line, seen := 0, 0
	for _, r := range written {
		if i := strings.LastIndexByte(body[seen:r.start], '\n'); i >= 0 {
			line = seen + i + 1
		}
		seen = r.start
		if at[r.start] {
			continue
		}
		var title links.Span
		re := linkTitle
		if quoted.MatchString(body[line:r.start]) {
			re = quotedTitle
		}
		if m := re.FindStringSubmatchIndex(body[r.end:min(len(body), r.end+maxTitle)]); m != nil {
			title = links.Span{Start: r.end + m[2], End: r.end + m[3]}
		}
		add(r.start, r.end, r.dest, title)
	}
	slices.SortFunc(titles, func(a, b links.Span) int { return a.Start - b.Start })
	return append(edits, h.written(body, sh, titles)...)
}

// maxTitle is how far a title is looked for; one that is longer is words.
const maxTitle = 4096

// linkTitle is the title after a destination, and quotedTitle the same in a
// block quote, where the next line begins with its marks.
var (
	linkTitle   = regexp.MustCompile(`^[ \t]*\n?[ \t]*` + aTitle)
	quotedTitle = regexp.MustCompile(`^[ \t]*(?:\n[ \t]*(?:>[ \t]*)*)?` + aTitle)
	quoted      = regexp.MustCompile(`^[ \t]*(?:(?:[-*+]|[0-9]{1,9}[.)])[ \t]+)*>`)
)

const aTitle = `("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\))`

// refs are the destinations of the inline links in a body, where no code is,
// read from the text and not from a tree: what is not a link after all is
// words, and what is one and is not found here is cut later. Definitions are
// among them only as far as scanLine sees them.
func refs(body string, code []links.Span) []ref {
	var out []ref
	pending := false // the last line ended in "](": the destination may start the next one
	for pos := 0; pos < len(body); {
		end := len(body)
		if nl := strings.IndexByte(body[pos:], '\n'); nl >= 0 {
			end = pos + nl
		}
		if pending {
			line := body[pos:end]
			if r, ok := destAt(line, len(line)-len(strings.TrimLeft(line, " \t>"))); ok {
				r.start += pos
				r.end += pos
				out = append(out, r)
			}
			pending = false
		}
		// The parts of the line between its code.
		for from := pos; from <= end; {
			for len(code) > 0 && code[0].End <= from {
				code = code[1:]
			}
			to := end
			next := end + 1
			if len(code) > 0 && code[0].Start < end {
				to, next = max(code[0].Start, from), max(code[0].End, from+1)
			}
			out, pending = scanPart(body[from:to], from, out)
			from = next
		}
		pos = end + 1
	}
	return out
}

// scanPart finds the destinations in a line, or in a part of one, without code.
func scanPart(part string, base int, out []ref) ([]ref, bool) {
	for i := 0; i < len(part); i++ {
		switch part[i] {
		case '\\':
			i++
		case ']':
			if i+1 >= len(part) || part[i+1] != '(' {
				continue
			}
			if r, ok := destAt(part, i+2); ok {
				i = r.end - 1
				r.start += base
				r.end += base
				out = append(out, r)
			} else if strings.TrimSpace(part[i+2:]) == "" {
				return out, true
			}
		}
	}
	return out, false
}

// --- addresses that are written out ---------------------------------------------

// address begins an address that a reader's editor makes a link of.
var address = regexp.MustCompile(`(?i)https?://|\bwww\.`)

// aPage is an address of a page, which ends with the page's id.
var aPage = regexp.MustCompile(`^/s/[0-9A-Za-z]{10}/p/[0-9A-Za-z]{10}`)

// written are the edits that hide the addresses of the app in the text, in
// angle brackets or bare. In a title, in the text of a link and in HTML, where
// no link can be, only the host stays.
func (h Hider) written(body string, sh links.Shape, titles []links.Span) []edit {
	if h.Own == nil {
		return nil
	}
	var html []links.Span
	for _, l := range sh.HTML {
		html = append(html, l...)
	}
	slices.SortFunc(html, func(a, b links.Span) int { return a.Start - b.Start })
	var edits []edit
	var auto []links.Span
	put := func(start, end int, d string, link bool) {
		text := hostOf(d) + "/…"
		if link {
			text = "[" + text + "](hidden:" + h.Code("other\x00"+d) + ")"
		}
		e := edit{start: start, end: end, text: text}
		if link {
			e.key = inText + text
		}
		edits = append(edits, e)
	}
	for _, d := range sh.Dests {
		if d.Auto && d.Start >= 0 {
			auto = append(auto, links.Span{Start: d.Start, End: d.End})
			if h.Inside(d.Dest) {
				put(d.Start, d.End, d.Dest, !within(sh.Inner, d.Start) && !within(html, d.Start))
			}
		}
	}
	slices.SortFunc(auto, func(a, b links.Span) int { return a.Start - b.Start })
	plain, at := links.Plain(body)
	src := func(i int) int {
		if at == nil {
			return i
		}
		return at[i]
	}
	foreign := 0 // where the last address that is not the app's ends
	run := 0     // where the characters without a blank end
	for i := 0; i < len(plain); {
		m := address.FindStringIndex(plain[i:])
		if m == nil {
			break
		}
		start := i + m[0]
		i += m[1]
		from := src(start)
		if within(sh.Code, from) || within(auto, from) {
			continue
		}
		if start >= run {
			for run = start; run < len(plain) && strings.IndexByte(" \t\r\n<`", plain[run]) < 0; run++ {
			}
		}
		// The start of it says whose it is: a text of nothing but addresses is not read again for each.
		if !h.Inside(withScheme(plain[start:min(run, start+maxHost)])) {
			foreign = run
			continue
		}
		end := run
		if c := spanAt(sh.Cells, from); c != nil {
			for end > i && src(end) > c.End {
				end--
			}
		}
		d := plain[start:end]
		if k := strings.Index(d, "]("); k > 0 {
			d = d[:k]
		}
		inText := !within(html, from) && !within(titles, from)
		if !inText {
			if k := strings.IndexAny(d, `"'>`); k > 0 {
				d = d[:k]
			}
		}
		p := len(hostOf(withScheme(d))) - (len(withScheme(d)) - len(d))
		if m := aPage.FindString(d[p:]); m != "" && len(d) > p+len(m) && d[p+len(m)] >= 0x80 {
			d = d[:p+len(m)] // words that follow the address with no space between
		}
		d = trimAddress(d)
		if !h.Inside(withScheme(d)) {
			continue
		}
		end = start + len(d)
		i = max(i, end)
		put(from, src(end), withScheme(d), inText && start >= foreign && !within(sh.Inner, from))
	}
	return edits
}

// maxHost is how much of an address is read to find its host.
const maxHost = 512

func withScheme(d string) string {
	if strings.Contains(d, "://") {
		return d
	}
	return "http://" + d
}

// hostOf is an address up to the end of its host.
func hostOf(d string) string {
	i := strings.Index(d, "://") + 3
	if j := strings.IndexAny(d[i:], `/\?#`); j >= 0 {
		return d[:i+j]
	}
	return d
}

// trimAddress leaves out the marks that end a sentence, as GFM does.
func trimAddress(d string) string {
	round, square := strings.Count(d, ")")-strings.Count(d, "("), strings.Count(d, "]")-strings.Count(d, "[")
	for d != "" {
		c := d[len(d)-1]
		switch {
		case strings.IndexByte("?!.,:;*_~'\"", c) >= 0:
		case c == ')' && round > 0:
			round--
		case c == ']' && square > 0:
			square--
		default:
			return d
		}
		d = d[:len(d)-1]
	}
	return d
}

// spanAt is the span the place is in, of spans in order; nil for none.
func spanAt(l []links.Span, at int) *links.Span {
	i, _ := slices.BinarySearchFunc(l, at, func(s links.Span, at int) int { return s.Start - at - 1 })
	// i is the first that begins after the place. Few spans contain others.
	for i--; i >= 0; i-- {
		if at < l[i].End {
			return &l[i]
		}
		if l[i].Start < at {
			break
		}
	}
	return nil
}

func within(l []links.Span, at int) bool { return spanAt(l, at) != nil }

// --- HTML -------------------------------------------------------------------------

// html hides the addresses in attributes and styles of the raw HTML, and
// empties its comments. HTML is shown as text, so no file is given for it.
func (h Hider) html(body, folder string, sh links.Shape) []edit {
	var edits []edit
	value := func(start, end int, quote, place string) {
		v := body[start:end]
		to := h.dest(strings.Trim(v, `"'`), "", folder, map[string]string{})
		if to.change {
			e := edit{start: start, end: end, text: quote + to.out + quote, key: place + to.out}
			if to.key != "" {
				e.key = place + to.key
			}
			if to.at != "" {
				e.rooted = quote + to.rooted + quote
			}
			edits = append(edits, e)
		}
	}
	comment := func(start, end int, after string) {
		words := body[start:end]
		if h.again && stands.MatchString(strings.TrimSpace(words)) && after == "" {
			return
		}
		code := "hidden:" + h.Code("comment\x00"+strings.TrimSpace(words))
		edits = append(edits, edit{start: start, end: end, text: " " + code + " " + after, key: inComment + code})
	}
	for _, l := range sh.HTML {
		if len(l) == 0 {
			continue
		}
		start, end := l[0].Start, l[len(l)-1].End
		piece := body[start:end]
		for i := 0; ; {
			k := strings.Index(piece[i:], "<!--")
			if k < 0 {
				break
			}
			from := i + k + len("<!--")
			i = len(piece)
			if k = strings.Index(piece[from:], "-->"); k >= 0 {
				i = from + k
				comment(start+from, start+i, "")
			} else {
				comment(start+from, end, "-->\n")
			}
		}
		for _, m := range moreAddress.FindAllStringSubmatchIndex(piece, -1) {
			value(start+m[2], start+m[3], `"`, inHTML)
		}
		for _, m := range styleAddress.FindAllStringSubmatchIndex(piece, -1) {
			value(start+m[2], start+m[3], "", inStyle)
		}
	}
	for _, m := range tagAddress.FindAllStringSubmatchIndex(body, -1) {
		if within(sh.Code, m[0]) {
			continue
		}
		if name := strings.ToLower(body[m[2]:m[3]]); strings.HasSuffix(name, "srcset") {
			v := strings.Trim(body[m[4]:m[5]], `"'`)
			if v == "" || h.again && stands.MatchString(v) {
				continue
			}
			code := "hidden:" + h.Code("srcset\x00"+v)
			edits = append(edits, edit{start: m[4], end: m[5], text: `"` + code + `"`, key: inHTML + code})
			continue
		}
		value(m[4], m[5], `"`, inHTML)
	}
	return edits
}

// stands is what stands for a target.
var stands = regexp.MustCompile(`^hidden:[A-Za-z0-9_-]+$`)

const attrValue = `\s*=\s*("[^"]*"|'[^']*'|[^\s"'<>]+)`

var (
	// tagAddress is an attribute that holds an address, wherever it is written.
	tagAddress = regexp.MustCompile(`(?i)\b(href|src|srcset|imagesrcset|poster)` + attrValue)
	// moreAddress are those whose names are words too, for raw HTML only.
	moreAddress = regexp.MustCompile(`(?i)[\s"'/](?:data|action|formaction|cite|background|longdesc|ping|manifest)` + attrValue)
	// styleAddress is an address in a style.
	styleAddress = regexp.MustCompile(`(?i)\burl\(\s*("[^"]*"|'[^']*'|[^)"']*?)\s*\)`)
)

// place is what is written for a destination.
type place struct {
	out    string
	open   string // the id of the page there, when the reader may open it
	change bool   // else the destination stays
	key    string // out, for one that is hidden, without the anchor
	at     string // the file it is, from the root of the space
	rooted string // the destination written from the root of the space
	absent string // the file it would be, when there is none
}

func (h Hider) dest(dest, id, folder string, files map[string]string) place {
	d := links.Unescape(dest)
	if h.outside(d) || h.again && strings.HasPrefix(d, "/"+hiddenFiles) {
		return place{}
	}
	from := path.Join(folder, "page.md")
	if p, _, _, anchor, ok := links.Resolve(from, dest); ok {
		t := place{change: true, at: p, rooted: "/" + escapePath(p)}
		target := "page\x00" + p
		if anchor != "" {
			// The code is of the anchor as rooted has it: both ways to write it are one target.
			anchor = "#" + strings.NewReplacer(" ", "%20", "(", "%28", ")", "%29", "<", "%3C", ">", "%3E", `"`, "%22", "\n", "").Replace(anchor)
			t.rooted += anchor
			target += "\x00" + anchor[1:]
		}
		if h.Page != nil {
			t.open = h.Page(p, id)
		}
		t.key = "hidden:" + h.Code(target)
		t.out = t.key
		if t.open != "" {
			t.out += anchor
		}
		return t
	}
	rel, ok := publish.ResolveFile(folder, d)
	if ok && (strings.HasPrefix(rel, assetsDir) || h.File != nil && h.File(rel)) {
		suffix := ""
		if i := strings.IndexAny(d, "#?"); i >= 0 && plainSuffix.MatchString(d[i:]) {
			suffix = d[i:]
		}
		at := h.FileAddress(rel)
		files[at] = rel
		return place{out: "/" + escapePath(at) + suffix, change: true, at: rel, rooted: "/" + escapePath(rel) + suffix}
	}
	code := "hidden:" + h.Code("other\x00"+d)
	return place{out: code, change: true, key: code, absent: rel}
}

var plainSuffix = regexp.MustCompile(`^[A-Za-z0-9#?=&._~-]*$`)

// outside says that a destination leads out of the space, or to a place in the
// same page. A page file whose first folder ends in a colon looks like it has a
// scheme: it is not outside.
func outside(d string) bool {
	if !isExternal(d) {
		return false
	}
	p, _, _ := strings.Cut(d, "#")
	p, _, _ = strings.Cut(p, "?")
	return d == "" || strings.HasPrefix(d, "//") || strings.Contains(p, "://") || !strings.EqualFold(path.Ext(p), ".md")
}

// outside is the same for this app: an absolute address of its own is inside.
func (h Hider) outside(d string) bool { return outside(d) && !h.Inside(d) }

var aLink = regexp.MustCompile(`^/l/[0-9A-Za-z]+/?$`)

// Inside says that an absolute address is one of the app and names something
// in it, read as a browser does.
func (h Hider) Inside(d string) bool {
	if h.Own == nil {
		return false
	}
	d = strings.Map(func(r rune) rune {
		switch r {
		case '\t', '\r', '\n':
			return -1
		case '\\':
			return '/'
		}
		return r
	}, strings.TrimSpace(d))
	web := false
	for _, scheme := range []string{"https:", "http:"} {
		if len(d) >= len(scheme) && strings.EqualFold(d[:len(scheme)], scheme) {
			d, web = d[len(scheme):], true
			break
		}
	}
	rest := strings.TrimLeft(d, "/")
	if len(d)-len(rest) < 2 {
		return web // https:/s/…, which is read from the app's own address
	}
	host, tail := rest, ""
	if i := strings.IndexAny(rest, "/?#"); i >= 0 {
		host, tail = rest[:i], rest[i:]
	}
	host = host[strings.LastIndexByte(host, '@')+1:]
	if p, err := url.PathUnescape(host); err == nil {
		host = p
	}
	if !h.Own(strings.ToLower(host)) || tail == "" || tail == "/" || tail == "/…" {
		return false
	}
	at := tail
	if i := strings.IndexAny(at, "?#"); i >= 0 {
		at = at[:i]
	}
	if p, err := url.PathUnescape(at); err == nil {
		at = p
	}
	for _, seg := range strings.Split(at, "/") {
		if seg == ".." {
			return true
		}
	}
	return !aLink.MatchString(at) && !strings.HasPrefix(at, "/p/")
}

// safe says that a destination of the finished text tells nothing.
func (h Hider) safe(d string, files map[string]string) bool {
	if strings.HasPrefix(d, "hidden:") || h.outside(links.Unescape(d)) || h.again && strings.HasPrefix(d, "/"+hiddenFiles) {
		return true
	}
	rel, ok := publish.ResolveFile("", links.Unescape(d))
	return ok && strings.HasPrefix(d, "/") && files[rel] != ""
}

// escapePath writes a path as a destination that needs no angle brackets.
func escapePath(p string) string {
	const hex = "0123456789ABCDEF"
	var b strings.Builder
	for i := 0; i < len(p); i++ {
		c := p[i]
		if c <= ' ' || c == 0x7f || strings.IndexByte(`%#?\<>()[]"&'*_~`+"`", c) >= 0 {
			if c == '_' || c == '~' {
				b.WriteByte(c)
				continue
			}
			b.WriteByte('%')
			b.WriteByte(hex[c>>4])
			b.WriteByte(hex[c&15])
			continue
		}
		b.WriteByte(c)
	}
	return b.String()
}
