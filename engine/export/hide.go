package export

import (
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
//   - an address outside the space stays, and so do all the words.
//
// The parser reads the result again. A destination that could not be found in
// the text as it is written takes its whole paragraph with it: nothing is let
// through because it was written oddly.
func (h Hider) Targets(body, folder string) (out string, files map[string]string) {
	files = map[string]string{}
	refs := scan(body)
	var b strings.Builder
	last := 0
	for _, r := range refs {
		if r.start < last {
			continue
		}
		// The title of a link to a page is the page's id.
		title, id := 0, ""
		if m := linkTitle.FindStringSubmatchIndex(body[r.end:]); m != nil {
			title = m[1]
			if t := body[r.end+m[2]+1 : r.end+m[3]-1]; page.ValidID(t) {
				id = t
			}
		}
		dest, open, change := h.dest(r.dest, id, folder, files)
		if !change {
			continue
		}
		b.WriteString(body[last:r.start])
		b.WriteString(dest)
		last = r.end
		if strings.HasPrefix(dest, "hidden:") {
			if open != "" || id != "" {
				last += title
			}
			if open != "" {
				b.WriteString(` "` + open + `"`)
			}
		}
	}
	b.WriteString(body[last:])
	out = tagAddress.ReplaceAllStringFunc(b.String(), func(m string) string {
		i := strings.IndexByte(m, '=') + 1
		for i < len(m) && (m[i] == ' ' || m[i] == '\t' || m[i] == '\n') {
			i++
		}
		value := strings.Trim(m[i:], `"'`)
		if strings.HasPrefix(strings.ToLower(strings.TrimSpace(m)), "srcset") {
			return m[:i] + `""`
		}
		// HTML is shown as text, so no file is given for it.
		dest, _, change := h.dest(value, "", folder, map[string]string{})
		if !change {
			return m
		}
		return m[:i] + `"` + dest + `"`
	})
	for range 4 {
		var cuts []links.Dest
		for _, d := range links.Dests(out) {
			if h.safe(d.Dest, files) {
				continue
			}
			if d.Start < 0 || d.End <= d.Start || d.End > len(out) {
				return "", map[string]string{}
			}
			cuts = append(cuts, d)
		}
		if len(cuts) == 0 {
			return out, files
		}
		// From the end, each up to where the one after it began.
		slices.SortFunc(cuts, func(a, b links.Dest) int { return b.Start - a.Start })
		end := len(out)
		for _, d := range cuts {
			if d.Start < end {
				out = out[:d.Start] + out[max(min(d.End, end), d.Start):]
				end = d.Start
			}
		}
	}
	return "", map[string]string{}
}

// linkTitle is the title after a destination.
var linkTitle = regexp.MustCompile(`^[ \t]*\n?[ \t]*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\((?:[^()\\]|\\.)*\))`)

// tagAddress is an attribute that holds an address, in raw HTML.
var tagAddress = regexp.MustCompile(`(?i)\b(?:href|src|srcset|poster)\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>]+)`)

// dest is what is written for a destination; change is false for one that
// stays.
func (h Hider) dest(dest, id, folder string, files map[string]string) (out, open string, change bool) {
	d := links.Unescape(dest)
	if outside(d) {
		return "", "", false
	}
	from := path.Join(folder, "page.md")
	if p, _, _, anchor, ok := links.Resolve(from, dest); ok {
		if h.Page != nil {
			open = h.Page(p, id)
		}
		out = "hidden:" + h.Code("page\x00"+p)
		if open != "" && anchor != "" {
			out += "#" + strings.NewReplacer(" ", "%20", "(", "%28", ")", "%29", "<", "%3C", ">", "%3E", `"`, "%22", "\n", "").Replace(anchor)
		}
		return out, open, true
	}
	if rel, ok := publish.ResolveFile(folder, d); ok && (strings.HasPrefix(rel, assetsDir) || h.File != nil && h.File(rel)) {
		suffix := ""
		if i := strings.IndexAny(d, "#?"); i >= 0 && plainSuffix.MatchString(d[i:]) {
			suffix = d[i:]
		}
		at := h.FileAddress(rel)
		files[at] = rel
		return "/" + escapePath(at) + suffix, "", true
	}
	return "hidden:" + h.Code("other\x00"+d), "", true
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

// safe says that a destination of the finished text tells nothing.
func (h Hider) safe(d string, files map[string]string) bool {
	if strings.HasPrefix(d, "hidden:") || outside(links.Unescape(d)) {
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
