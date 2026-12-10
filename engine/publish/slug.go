package publish

import (
	"fmt"
	"net/url"
	"path"
	"strings"
	"unicode"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// reservedSlugs are the names a page may not have: they are the space's own
// routes (the server's) or files of a pushed site (GitHub Pages).
var reservedSlugs = map[string]bool{
	"assets": true, "sitemap.xml": true, StaticDir: true, "index.html": true,
	"cname": true, ".nojekyll": true, ManifestName: true,
}

// ReservedSlug says whether name is one a page may not have.
func ReservedSlug(name string) bool { return reservedSlugs[strings.ToLower(name)] }

// MakeSlug is the slug a title gives: lower case, spaces and underscores to
// "-", other scripts kept, nothing an address cannot carry, no run of "-".
func MakeSlug(title string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.TrimSpace(title) {
		switch {
		case unicode.IsSpace(r) || r == '_' || r == '-':
			dash = true
		case unicode.IsLetter(r) || unicode.IsDigit(r) || unicode.IsMark(r) || r == '.':
			if dash && b.Len() > 0 {
				b.WriteByte('-')
			}
			dash = false
			b.WriteRune(unicode.ToLower(r))
		}
	}
	out := strings.Trim(b.String(), "-.")
	if len([]rune(out)) > 80 {
		out = string([]rune(out)[:80])
	}
	return out
}

// BaseSlug is the slug a page asks for: its header's, else its title's.
func BaseSlug(meta page.Meta) string {
	if v := strings.TrimSpace(meta.String("slug")); v != "" && space.CheckPageSlug(v) == nil {
		return v
	}
	if t := MakeSlug(meta.Title()); t != "" {
		return t
	}
	return "page"
}

// AssignSlugs gives each page, in the order given, its slug: the one it asks
// for, or that with -2, -3 when an earlier page has it (or it is a reserved name).
func AssignSlugs(asks []string) []string {
	used := map[string]bool{}
	out := make([]string, len(asks))
	for i, base := range asks {
		slug := base
		for n := 2; used[strings.ToLower(slug)] || ReservedSlug(slug); n++ {
			slug = fmt.Sprintf("%s-%d", base, n)
		}
		used[strings.ToLower(slug)] = true
		out[i] = slug
	}
	return out
}

// FieldsOf are the header fields the space lists, as the page has them.
func FieldsOf(meta page.Meta, names []string) []Field {
	var out []Field
	for _, n := range names {
		v, ok := meta.Get(n)
		if !ok {
			continue
		}
		var vals []string
		switch t := v.(type) {
		case string:
			vals = []string{t}
		case bool:
			vals = []string{fmt.Sprint(t)}
		case int, int64, float64:
			vals = []string{fmt.Sprint(t)}
		case []any:
			for _, e := range t {
				switch x := e.(type) {
				case string:
					vals = append(vals, x)
				case int, int64, float64, bool:
					vals = append(vals, fmt.Sprint(x))
				}
			}
		}
		if len(vals) > 0 {
			out = append(out, Field{Name: n, Values: vals})
		}
	}
	return out
}

// CoverRel is the page's cover as a path of the space, "" for none or an outside address.
func CoverRel(meta page.Meta) string {
	c := strings.TrimSpace(meta.Cover())
	if c == "" || strings.Contains(c, "://") {
		return ""
	}
	c = strings.TrimLeft(c, "/")
	if !ServableAsset(c) {
		return ""
	}
	return path.Clean(c)
}

// escPath is a slug or a path as it is written in an address.
func escPath(p string) string { return (&url.URL{Path: p}).EscapedPath() }
