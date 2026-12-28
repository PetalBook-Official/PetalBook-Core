// Package filetypes says which types of file may be attached to a page, and
// which of them a page can show (docs/api.md, "Which types may be attached").
// The lists are in types.json, which the web app reads too.
//
// A rule is a list: ["*"] for every type, or extensions, among them "@shown"
// for all a page can show. No list at all is no rule.
package filetypes

import (
	_ "embed"
	"encoding/json"
	"errors"
	"slices"
	"strings"
)

//go:embed types.json
var source []byte

// All allows every type, and AtShown stands for every type a page can show.
const (
	All     = "*"
	AtShown = "@shown"
	// MaxEntries is the most entries a list of one's own may have.
	MaxEntries = 100
)

var (
	shown []string
	types = map[string]string{}
	known = map[string]bool{} // the shown ones, and the others we have a name for
)

func init() {
	var f struct {
		Shown, Known []struct{ Ext, Type string }
	}
	if err := json.Unmarshal(source, &f); err != nil {
		panic(err)
	}
	for _, t := range f.Shown {
		shown = append(shown, t.Ext)
		types[t.Ext] = t.Type
	}
	for _, t := range append(f.Shown, f.Known...) {
		known[t.Ext] = true
	}
}

// Ext is the extension of the name a file would be stored under: what follows
// the last dot of the last path segment, in lower case, when that is 1 to 10
// letters and digits, and "" otherwise.
func Ext(name string) string {
	base := strings.ToValidUTF8(name, "-")
	if i := strings.LastIndexAny(base, `/\`); i >= 0 {
		base = base[i+1:]
	}
	i := strings.LastIndexByte(base, '.')
	if i < 0 {
		return ""
	}
	e := strings.ToLower(base[i+1:])
	if !valid(e) {
		return ""
	}
	return e
}

func valid(ext string) bool {
	if len(ext) < 1 || len(ext) > 10 {
		return false
	}
	for _, c := range []byte(ext) {
		if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9') {
			return false
		}
	}
	return true
}

// ContentType is the media type a file with this extension (without the dot, in
// lower case) is sent with to be shown, "" for one that is downloaded.
func ContentType(ext string) string { return types[ext] }

// Expand is a rule with "@shown" written out, as a client is told it: the types
// a page can show first, then the others.
func Expand(rule []string) []string {
	if len(rule) == 0 {
		return nil
	}
	if slices.Contains(rule, All) {
		return []string{All}
	}
	var out []string
	if slices.Contains(rule, AtShown) {
		out = slices.Clone(shown)
	}
	for _, e := range rule {
		if e != AtShown && !slices.Contains(out, e) {
			out = append(out, e)
		}
	}
	return out
}

// Allows says whether a rule, written out or not, takes a file of the type ext.
func Allows(rule []string, ext string) bool {
	if len(rule) == 0 {
		return true
	}
	for _, e := range rule {
		if e == All || e == ext && ext != "" || e == AtShown && types[ext] != "" {
			return true
		}
	}
	return false
}

// Normalize checks a rule somebody wrote and gives it as it is stored: "*" alone,
// or "@shown" first and then the extensions, sorted, each once, without those
// that "@shown" holds.
func Normalize(list []string) ([]string, error) {
	if len(list) == 0 {
		return nil, errors.New("the list of types is empty")
	}
	if len(list) > MaxEntries {
		return nil, errors.New("the list has more than 100 types")
	}
	var exts []string
	var all, atShown bool
	for _, e := range list {
		switch e {
		case All:
			all = true
			continue
		case AtShown:
			atShown = true
			continue
		}
		x := strings.ToLower(strings.TrimPrefix(e, "."))
		if !valid(x) {
			return nil, errors.New("\"" + e + "\" is not an extension of 1 to 10 letters and digits")
		}
		exts = append(exts, x)
	}
	if all {
		return []string{All}, nil
	}
	slices.Sort(exts)
	exts = slices.Compact(exts)
	if !atShown {
		return exts, nil
	}
	return append([]string{AtShown}, slices.DeleteFunc(exts, func(e string) bool { return types[e] != "" })...), nil
}

// NotAllowedError is a file of a type that may not be attached: the API answers
// it 415 file_type_not_allowed.
type NotAllowedError struct {
	Name, Type string
	// Allowed is the rule, written out.
	Allowed []string
}

func (e *NotAllowedError) Error() string {
	what := "Files of the type ." + e.Type
	if e.Type == "" {
		what = "Files without an extension"
	}
	return what + " cannot be attached here. Allowed types: " + strings.Join(e.Allowed, ", ") + "."
}

// Check judges a file by its name: nil, or a *NotAllowedError.
func Check(rule []string, name string) error {
	ext := Ext(name)
	if Allows(rule, ext) {
		return nil
	}
	return &NotAllowedError{Name: name, Type: ext, Allowed: Expand(rule)}
}
