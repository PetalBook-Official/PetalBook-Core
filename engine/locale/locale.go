// Package locale is the one list of the languages PetalBook knows, and the way
// a language a client, a header or an old stored value names is read into one
// of them (docs/api.md, "Languages").
//
// Every language is a full BCP 47 tag with its region (en-US, zh-CN). A tag
// with content has texts of its own; a tag with ContentOf is a language of its
// own whose texts are those of another tag. The web app's list of languages is
// generated from this registry (web/src/i18n/languages.json).
package locale

import (
	"sort"
	"strconv"
	"strings"

	"golang.org/x/text/language"
)

// The tags with content.
const (
	EnUS = "en-US"
	ZhCN = "zh-CN"
)

// Default is the default language until a setting says otherwise, and the last
// of every fallback.
const Default = EnUS

// maxTagLen is the longest value Resolve reads.
const maxTagLen = 35

// Language is one entry of the registry.
type Language struct {
	// Tag is the full BCP 47 tag, as it is stored and returned.
	Tag string `json:"tag"`
	// Name is the language in itself, so it can be found by someone who cannot
	// read the current one.
	Name string `json:"name"`
	// English is the language's name in English.
	English string `json:"english"`
	// ContentOf is the tag with content whose texts this language reads; empty
	// for a tag with content. It is one step, never a chain.
	ContentOf string `json:"contentOf,omitempty"`
	// Offered says whether a language picker lists it: the tags with content.
	Offered bool `json:"offered"`
}

// Words are the server's few words of its own in one language with content.
type Words struct {
	// PersonalSpace is the name of a new personal space.
	PersonalSpace string
	// Inbox is the folder quick notes go to.
	Inbox string
	// WelcomeFolder is the folder of a space's welcome pages.
	WelcomeFolder string
	// WelcomeSpace is the name of the built-in welcome space.
	WelcomeSpace string
}

// registry is the table of the contract, in its order: the first tag of a
// script is the one a loose tag of that script reads as.
var registry = []Language{
	{Tag: EnUS, Name: "English", English: "English", Offered: true},
	{Tag: ZhCN, Name: "简体中文", English: "Chinese (Simplified)", Offered: true},
	{Tag: "en-GB", Name: "English (UK)", English: "English (UK)", ContentOf: EnUS},
	{Tag: "zh-SG", Name: "简体中文（新加坡）", English: "Chinese (Singapore)", ContentOf: ZhCN},
	{Tag: "zh-TW", Name: "繁體中文（台灣）", English: "Chinese (Taiwan)", ContentOf: ZhCN},
	{Tag: "zh-HK", Name: "繁體中文（香港）", English: "Chinese (Hong Kong)", ContentOf: ZhCN},
}

var words = map[string]Words{
	EnUS: {PersonalSpace: "My notes", Inbox: "Inbox", WelcomeFolder: "Getting started", WelcomeSpace: "Welcome pages"},
	ZhCN: {PersonalSpace: "我的笔记", Inbox: "收件箱", WelcomeFolder: "开始使用", WelcomeSpace: "欢迎页"},
}

// entry is a registry tag with the parts Resolve compares.
type entry struct {
	tag, lang, script, region string
}

var (
	byTag   = map[string]Language{}
	entries []entry
)

func init() {
	for _, l := range registry {
		byTag[l.Tag] = l
		t := language.MustParse(l.Tag)
		b, _ := t.Base()
		r, _ := t.Region()
		entries = append(entries, entry{tag: l.Tag, lang: b.String(), script: scriptOf(t, b.String(), r.String()), region: r.String()})
	}
}

// All returns the registry in its order. The caller may change the slice.
func All() []Language { return append([]Language(nil), registry...) }

// Offered returns the languages a picker lists: the tags with content.
func Offered() []Language {
	var out []Language
	for _, l := range registry {
		if l.Offered {
			out = append(out, l)
		}
	}
	return out
}

// Lookup returns the entry of a tag written exactly as in the registry.
func Lookup(tag string) (Language, bool) {
	l, ok := byTag[tag]
	return l, ok
}

// Known says whether tag is a registry tag, written exactly as in the table.
func Known(tag string) bool { _, ok := byTag[tag]; return ok }

// ContentOf returns the tag with content whose texts tag reads: tag itself for
// a tag with content, its ContentOf otherwise, and "" for what is not a
// registry tag.
func ContentOf(tag string) string {
	l, ok := byTag[tag]
	switch {
	case !ok:
		return ""
	case l.ContentOf != "":
		return l.ContentOf
	}
	return l.Tag
}

// Fallback returns the tags a text is looked for in, first to last: tag, its
// content, the default language def and its content, and en-US. What is not a
// registry tag is left out, and no tag is listed twice. The first that has the
// text wins.
func Fallback(tag, def string) []string {
	var out []string
	for _, t := range []string{tag, ContentOf(tag), def, ContentOf(def), Default} {
		if !Known(t) {
			continue
		}
		dup := false
		for _, o := range out {
			dup = dup || o == t
		}
		if !dup {
			out = append(out, t)
		}
	}
	return out
}

// WordsFor returns the server's words in the language of tag, by the fallback
// order with def as the default language in effect.
func WordsFor(tag, def string) Words {
	for _, t := range Fallback(tag, def) {
		if w, ok := words[t]; ok {
			return w
		}
	}
	return words[Default]
}

// Resolve reads what a client, a header or an old stored value says as a
// registry tag, or "" when it names no language of the registry. It trims the
// value, reads _ as -, drops a POSIX encoding or modifier (zh_CN.UTF-8) and
// ignores case. A registry tag is itself; otherwise the registry tag of the
// same language and script is taken, the one of the same region first, else
// the first of that script in the registry (en is en-US, zh-Hant is zh-TW).
func Resolve(s string) string {
	s = strings.TrimSpace(s)
	if i := strings.IndexAny(s, ".@"); i >= 0 {
		s = s[:i]
	}
	s = strings.ReplaceAll(s, "_", "-")
	if s == "" || len(s) > maxTagLen {
		return ""
	}
	for _, l := range registry {
		if strings.EqualFold(l.Tag, s) {
			return l.Tag
		}
	}
	t, err := language.Parse(s)
	if err != nil {
		return ""
	}
	b, bc := t.Base()
	if bc != language.Exact {
		return "" // und, or a tag with no language of its own
	}
	rg, _ := t.Region()
	script := scriptOf(t, b.String(), rg.String())
	first := ""
	for _, e := range entries {
		if e.lang != b.String() || e.script != script {
			continue
		}
		if e.region == rg.String() {
			return e.tag
		}
		if first == "" {
			first = e.tag
		}
	}
	return first
}

// scriptOf is the script of a tag: the one written, else the language's
// likely one. Chinese is Traditional in Taiwan, Hong Kong and Macao and
// Simplified anywhere else (as CLDR has it; the Go tables take other regions
// for Traditional), so zh-MY is zh-Hans and the web app, whose Intl does the
// same, reads it alike.
func scriptOf(t language.Tag, lang, region string) string {
	sc, c := t.Script()
	if c == language.Exact {
		return sc.String()
	}
	if lang == "zh" {
		switch region {
		case "TW", "HK", "MO":
			return "Hant"
		}
		return "Hans"
	}
	return sc.String()
}

// The cost caps of an Accept-Language header: its first 4 KiB and its first 32
// comma-separated items are read.
const (
	maxHeaderLen     = 4096
	maxHeaderEntries = 32
)

// qvalue reads a weight as RFC 9110 writes it: 0, 0.xxx (up to three digits),
// 1 or 1.000 (up to three zeros). Anything else is not a weight.
func qvalue(s string) (float64, bool) {
	whole, frac, _ := strings.Cut(s, ".")
	if (whole != "0" && whole != "1") || len(frac) > 3 {
		return 0, false
	}
	for _, r := range frac {
		if r < '0' || r > '9' || (whole == "1" && r != '0') {
			return 0, false
		}
	}
	f, err := strconv.ParseFloat(s, 64)
	return f, err == nil
}

// ResolveAcceptLanguage reads an Accept-Language header: at most its first 4
// KiB (an entry the cap cuts is left out) and its first 32 items. An entry
// whose weight is not an RFC qvalue (0, 0.xxx with up to three digits, 1,
// 1.000; so not 1.5) or is 0 is left out; the rest are taken by q, highest
// first and the first listed among equal ones; the first that Resolve reads
// as a language wins. "" when none does.
func ResolveAcceptLanguage(header string) string {
	if len(header) > maxHeaderLen {
		h := header[:maxHeaderLen]
		if header[maxHeaderLen] != ',' {
			i := strings.LastIndexByte(h, ',')
			if i < 0 {
				return ""
			}
			h = h[:i]
		}
		header = h
	}
	type item struct {
		tag string
		q   float64
	}
	var items []item
	parts := strings.SplitN(header, ",", maxHeaderEntries+1)
	if len(parts) > maxHeaderEntries {
		parts = parts[:maxHeaderEntries]
	}
	for _, part := range parts {
		fields := strings.Split(part, ";")
		tag := strings.TrimSpace(fields[0])
		if tag == "" {
			continue
		}
		q, ok := 1.0, true
		for _, p := range fields[1:] {
			k, v, found := strings.Cut(strings.TrimSpace(p), "=")
			if !found || !strings.EqualFold(strings.TrimSpace(k), "q") {
				continue
			}
			f, valid := qvalue(strings.TrimSpace(v))
			if !valid {
				ok = false
				break
			}
			q = f
		}
		if ok && q > 0 {
			items = append(items, item{tag, q})
		}
	}
	sort.SliceStable(items, func(i, j int) bool { return items[i].q > items[j].q })
	for _, it := range items {
		if t := Resolve(it.tag); t != "" {
			return t
		}
	}
	return ""
}
