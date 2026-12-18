package export

import (
	"net/url"
	"path"
	"strings"

	"petalbook.app/core/engine/publish"
	"petalbook.app/core/internal/links"
)

// ref is the destination of a link, an image or a link reference definition in
// a body: body[start:end] is the text as written, with its angle brackets.
type ref struct {
	start, end int
	dest       string // without the angle brackets
	angle      bool
}

// scan finds the destinations in a Markdown body, outside fenced code and code
// spans. It reads the text, not a syntax tree: an export has to change the
// destination in place and leave every other byte as it is.
func scan(body string) []ref {
	var out []ref
	pending := false // the last line ended in "](": the destination may start the next one
	fence := byte(0)
	fenceLen := 0
	for pos := 0; pos <= len(body); {
		end := len(body)
		nl := strings.IndexByte(body[pos:], '\n')
		if nl >= 0 {
			end = pos + nl
		}
		line := body[pos:end]
		if ch, n := fenceOf(line); ch != 0 {
			switch {
			case fence == 0:
				fence, fenceLen = ch, n
				pos = end + 1
				if nl < 0 {
					return out
				}
				continue
			case ch == fence && n >= fenceLen && strings.Trim(strings.TrimSpace(line), string(ch)) == "":
				fence = 0
				pos = end + 1
				if nl < 0 {
					return out
				}
				continue
			}
		}
		if fence == 0 {
			if pending {
				if r, ok := destAt(line, 0); ok {
					r.start += pos
					r.end += pos
					out = append(out, r)
				}
			}
			out, pending = scanLine(line, pos, out)
		} else {
			pending = false
		}
		if nl < 0 {
			break
		}
		pos = end + 1
	}
	return out
}

// fenceOf says whether the line opens or closes a code fence: its character and length.
func fenceOf(line string) (byte, int) {
	i := 0
	for i < len(line) && i < 4 && line[i] == ' ' {
		i++
	}
	if i > 3 || i >= len(line) {
		return 0, 0
	}
	c := line[i]
	if c != '`' && c != '~' {
		return 0, 0
	}
	n := 0
	for i+n < len(line) && line[i+n] == c {
		n++
	}
	if n < 3 {
		return 0, 0
	}
	if c == '`' && strings.IndexByte(line[i+n:], '`') >= 0 {
		return 0, 0
	}
	return c, n
}

func scanLine(line string, base int, out []ref) ([]ref, bool) {
	// [label]: destination "title"
	if t := strings.TrimLeft(line, " "); len(line)-len(t) <= 3 && strings.HasPrefix(t, "[") {
		if i := strings.Index(t, "]:"); i > 0 {
			off := len(line) - len(t) + i + 2
			if r, ok := destAt(line, off); ok {
				r.start += base
				r.end += base
				return append(out, r), false
			}
		}
	}
	for i := 0; i < len(line); i++ {
		switch line[i] {
		case '\\':
			i++
		case '`':
			n := 0
			for i+n < len(line) && line[i+n] == '`' {
				n++
			}
			// A span closes with a run of the same length; an unclosed one is just ticks.
			j := i + n
			closed := -1
			for j < len(line) {
				k := strings.IndexByte(line[j:], '`')
				if k < 0 {
					break
				}
				m := 0
				for j+k+m < len(line) && line[j+k+m] == '`' {
					m++
				}
				if m == n {
					closed = j + k + m
					break
				}
				j += k + m
			}
			if closed >= 0 {
				i = closed - 1
			} else {
				i += n - 1
			}
		case ']':
			if i+1 < len(line) && line[i+1] == '(' {
				if r, ok := destAt(line, i+2); ok {
					r.start += base
					r.end += base
					out = append(out, r)
					i = r.end - base - 1
				} else if strings.TrimSpace(line[i+2:]) == "" {
					// A destination may begin on the next line.
					return out, true
				}
			}
		}
	}
	return out, false
}

// destAt reads a destination starting at line[i:], after blanks.
func destAt(line string, i int) (ref, bool) {
	for i < len(line) && (line[i] == ' ' || line[i] == '\t') {
		i++
	}
	if i >= len(line) {
		return ref{}, false
	}
	if line[i] == '<' {
		k := i + 1
		for k < len(line) && line[k] != '>' {
			if line[k] == '\\' {
				k++
			}
			if k < len(line) && line[k] == '<' {
				return ref{}, false
			}
			k++
		}
		if k >= len(line) {
			return ref{}, false
		}
		return ref{start: i, end: k + 1, dest: line[i+1 : k], angle: true}, true
	}
	k, depth := i, 0
	for k < len(line) {
		c := line[k]
		if c == '\\' {
			k += 2
			continue
		}
		if c == ' ' || c == '\t' || c < 0x20 {
			break
		}
		if c == '(' {
			depth++
		} else if c == ')' {
			if depth == 0 {
				break
			}
			depth--
		}
		k++
	}
	if k > len(line) {
		k = len(line)
	}
	if k == i {
		return ref{}, false
	}
	return ref{start: i, end: k, dest: line[i:k]}, true
}

// target is what a destination points at, inside the space.
type target struct {
	page   string // the page file (a path of the space), or ""
	asset  string // the attachment (a path of the space), or ""
	suffix string // "#anchor" and "?query" as written
	plain  string // the path part as written, decoded
}

// isExternal says whether dest leaves the space: it has a scheme, starts "//",
// or points inside the same page.
func isExternal(dest string) bool {
	if dest == "" || dest[0] == '#' || strings.HasPrefix(dest, "//") {
		return true
	}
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

// resolve says what dest, written in the page file from, points at.
func resolve(from, dest string) (target, bool) {
	if isExternal(dest) {
		return target{}, false
	}
	var t target
	p := dest
	if i := strings.IndexAny(p, "#?"); i >= 0 {
		t.suffix = p[i:]
		p = p[:i]
	}
	if d, err := url.PathUnescape(p); err == nil {
		p = d
	}
	t.plain = p
	if p == "" {
		return target{}, false
	}
	if strings.EqualFold(path.Ext(p), ".md") {
		to, _, _, _, ok := links.Resolve(from, dest)
		if !ok {
			return target{}, false
		}
		t.page = to
		return t, true
	}
	dir := path.Dir(from)
	if dir == "." {
		dir = ""
	}
	rel, ok := publish.ResolveFile(dir, dest)
	if !ok {
		return target{}, false
	}
	t.asset = rel
	return t, true
}

// destText writes a path as a destination: as it is when nothing in it needs
// care, else in angle brackets with the three characters that end a
// destination (%, #, ?) percent-encoded.
func destText(rel string) string {
	plain := true
	for i := 0; i < len(rel); i++ {
		c := rel[i]
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '.' || c == '_' || c == '~' || c == '/' || c == '-') {
			plain = false
			break
		}
	}
	if plain {
		return rel
	}
	var b strings.Builder
	b.WriteByte('<')
	for i := 0; i < len(rel); i++ {
		switch c := rel[i]; c {
		case '%':
			b.WriteString("%25")
		case '#':
			b.WriteString("%23")
		case '?':
			b.WriteString("%3F")
		case '<':
			b.WriteString("%3C")
		case '>':
			b.WriteString("%3E")
		default:
			b.WriteByte(c)
		}
	}
	b.WriteByte('>')
	return b.String()
}
