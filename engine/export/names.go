package export

import (
	"path"
	"strings"
	"unicode"
	"unicode/utf8"
)

// maxSegment is the longest name of one file or folder in an export, in bytes
// (most file systems stop at 255; the room left is for " (2)" and the like).
const maxSegment = 120

var reservedNames = map[string]bool{"CON": true, "PRN": true, "AUX": true, "NUL": true}

func reservedWindows(base string) bool {
	b := strings.ToUpper(base)
	if reservedNames[b] {
		return true
	}
	if len(b) == 4 && (strings.HasPrefix(b, "COM") || strings.HasPrefix(b, "LPT")) && b[3] >= '0' && b[3] <= '9' {
		return true
	}
	return false
}

// SafeSegment is a file or folder name that opens on every system: no path
// separator, no character Windows refuses, no control or invisible character,
// no leading or trailing dot or space, no reserved device name, and not so long
// that a file system refuses it. It is never empty and never "." or "..".
func SafeSegment(s string) string {
	s = strings.ToValidUTF8(s, "_")
	var b strings.Builder
	for _, r := range s {
		switch {
		case r < 0x20 || r == 0x7f || strings.ContainsRune(`<>:"/\|?*`, r):
			b.WriteByte('_')
		case unicode.Is(unicode.Cf, r) || unicode.Is(unicode.Cc, r):
			// Invisible and direction-changing characters are left out.
		default:
			b.WriteRune(r)
		}
	}
	out := strings.Trim(b.String(), " .")
	if out == "" {
		return "_"
	}
	base := out
	if i := strings.IndexByte(out, '.'); i > 0 {
		base = out[:i]
	}
	if reservedWindows(strings.TrimRight(base, " ")) {
		out = "_" + out
	}
	return cut(out, maxSegment)
}

// cut shortens a name to at most n bytes, at a character boundary, keeping a
// short extension.
func cut(s string, n int) string {
	if len(s) <= n {
		return s
	}
	ext := path.Ext(s)
	if len(ext) > 16 || len(ext) == len(s) {
		ext = ""
	}
	keep := n - len(ext)
	for keep > 0 && !utf8.RuneStart(s[keep]) {
		keep--
	}
	out := strings.TrimRight(s[:keep], " .")
	if out == "" {
		out = "_"
	}
	return out + ext
}

// SafePath is a path of an export: every segment made safe, never absolute,
// never leaving its root.
func SafePath(p string) string {
	var segs []string
	for _, s := range strings.Split(strings.ReplaceAll(p, "\\", "/"), "/") {
		if s == "" || s == "." {
			continue
		}
		segs = append(segs, SafeSegment(s))
	}
	return strings.Join(segs, "/")
}

// validName says whether a name may be written to a zip: relative, forward
// slashes only, no ".." or empty segment, no drive letter.
func validName(name string) bool {
	if name == "" || strings.HasPrefix(name, "/") || strings.Contains(name, "\\") || !utf8.ValidString(name) {
		return false
	}
	if len(name) >= 2 && name[1] == ':' {
		return false
	}
	for _, seg := range strings.Split(strings.TrimSuffix(name, "/"), "/") {
		if seg == "" || seg == "." || seg == ".." {
			return false
		}
	}
	return true
}

// namer gives every path of an export its own name: two that differ only by
// case, or that become the same once made safe, get " (2)", " (3)".
type namer struct {
	taken map[string]bool
}

func newNamer() *namer { return &namer{taken: map[string]bool{}} }

// unique makes p safe and distinct from every path given before.
func (n *namer) unique(p string) string {
	p = SafePath(p)
	if p == "" {
		p = "_"
	}
	cand := p
	for i := 2; n.taken[strings.ToLower(cand)]; i++ {
		ext := path.Ext(p)
		if len(ext) == len(path.Base(p)) {
			ext = ""
		}
		cand = strings.TrimSuffix(p, ext) + " (" + itoa(i) + ")" + ext
	}
	n.taken[strings.ToLower(cand)] = true
	return cand
}

func itoa(i int) string {
	if i == 0 {
		return "0"
	}
	var b [20]byte
	n := len(b)
	for ; i > 0; i /= 10 {
		n--
		b[n] = byte('0' + i%10)
	}
	return string(b[n:])
}

// asciiName is a file name for the plain filename= of a Content-Disposition
// header: what is not ASCII, or would break the quoted string, becomes "_".
func asciiName(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r < 0x20 || r > 0x7e || r == '"' || r == '\\' || r == '%' || r == ';' {
			b.WriteByte('_')
			continue
		}
		b.WriteRune(r)
	}
	return b.String()
}
