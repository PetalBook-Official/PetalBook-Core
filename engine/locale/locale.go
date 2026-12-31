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
)

// The tags with content.
const (
	EnUS = "en-US"
	ZhCN = "zh-CN"
	ZhTW = "zh-TW"
)

// Default is the default language until a setting says otherwise, and the last
// of every fallback.
const Default = EnUS

// maxTagLen is the longest tag Resolve reads, and maxInputLen the longest value
// it looks at at all: anything longer is no language, before it is trimmed or
// cut, so a hostile value costs one length check.
const (
	maxTagLen   = 35
	maxInputLen = 256
)

// The rules for text here are ASCII only, in Go and in the web app alike: a
// value with a byte above 0x7f names no language, only space and tab are
// trimmed (RFC 9110's optional whitespace), and case is folded for ASCII letters
// alone (so "ſ" and the Kelvin sign are not "s" and "k").
func isASCII(s string) bool {
	for i := 0; i < len(s); i++ {
		if s[i] >= 0x80 {
			return false
		}
	}
	return true
}

func trimOWS(s string) string { return strings.Trim(s, " \t") }

func lowerASCII(s string) string {
	b := []byte(s)
	for i, c := range b {
		if c >= 'A' && c <= 'Z' {
			b[i] = c + 'a' - 'A'
		}
	}
	return string(b)
}

func upperASCII(s string) string {
	b := []byte(s)
	for i, c := range b {
		if c >= 'a' && c <= 'z' {
			b[i] = c - ('a' - 'A')
		}
	}
	return string(b)
}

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
	// Next is the tag with content that is read where a text is missing in this
	// one: what a reader of it understands better than the default language.
	Next string `json:"next,omitempty"`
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
	{Tag: ZhTW, Name: "繁體中文", English: "Chinese (Traditional)", Next: ZhCN, Offered: true},
	{Tag: "zh-HK", Name: "繁體中文（香港）", English: "Chinese (Hong Kong)", ContentOf: ZhTW},
}

var words = map[string]Words{
	EnUS: {PersonalSpace: "My notes", Inbox: "Inbox", WelcomeFolder: "Getting started", WelcomeSpace: "Welcome pages"},
	ZhCN: {PersonalSpace: "我的笔记", Inbox: "收件箱", WelcomeFolder: "开始使用", WelcomeSpace: "欢迎页"},
	ZhTW: {PersonalSpace: "我的筆記", Inbox: "收件匣", WelcomeFolder: "開始使用", WelcomeSpace: "歡迎頁"},
}

// entry is a registry tag with the parts Resolve compares.
type entry struct {
	tag string
	tagParts
}

var (
	byTag   = map[string]Language{}
	entries []entry
)

func init() {
	for _, l := range registry {
		byTag[l.Tag] = l
		p, ok := parseTag(l.Tag)
		if !ok {
			panic("locale: registry tag " + l.Tag + " is not well formed")
		}
		entries = append(entries, entry{tag: l.Tag, tagParts: p})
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

func next(tag string) string { return byTag[ContentOf(tag)].Next }

// Fallback returns the tags a text is looked for in, first to last: tag, its
// content and what is read next to it (zh-CN for zh-TW), the same of the default
// language def, and en-US. What is not a
// registry tag is left out, and no tag is listed twice. The first that has the
// text wins.
func Fallback(tag, def string) []string {
	var out []string
	for _, t := range []string{tag, ContentOf(tag), next(tag), def, ContentOf(def), next(def), Default} {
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
	if len(s) > maxInputLen {
		return ""
	}
	s = trimOWS(s)
	if !isASCII(s) {
		return ""
	}
	if i := strings.IndexAny(s, ".@"); i >= 0 {
		s = s[:i]
	}
	s = strings.ReplaceAll(s, "_", "-")
	if s == "" || len(s) > maxTagLen {
		return ""
	}
	for _, l := range registry {
		if lowerASCII(l.Tag) == lowerASCII(s) {
			return l.Tag
		}
	}
	p, ok := parseTag(s)
	if !ok {
		return ""
	}
	first := ""
	for _, e := range entries {
		if e.lang != p.lang || e.script != p.script {
			continue
		}
		if e.region == p.region {
			return e.tag
		}
		if first == "" {
			first = e.tag
		}
	}
	return first
}

// tagParts are the parts of a well-formed BCP 47 tag that Resolve compares: the
// language in lower case, the script (as written, else the language's usual
// one) in title case, and the region in upper case ("" when not written).
type tagParts struct {
	lang, script, region string
}

// defaultScript is the script a language is written in when a tag names none;
// Chinese is below. Add the language of a new registry entry here.
var defaultScript = map[string]string{"en": "Latn"}

// grandfathered are the tags of RFC 5646's grandfathered list, which are not
// read as any language (the irregular ones are not well formed, the regular
// ones are well formed but name another language than they spell).
var grandfathered = map[string]bool{
	"art-lojban": true, "cel-gaulish": true, "en-gb-oed": true, "i-ami": true, "i-bnn": true,
	"i-default": true, "i-enochian": true, "i-hak": true, "i-klingon": true, "i-lux": true,
	"i-mingo": true, "i-navajo": true, "i-pwn": true, "i-tao": true, "i-tay": true, "i-tsu": true,
	"no-bok": true, "no-nyn": true, "sgn-be-fr": true, "sgn-be-nl": true, "sgn-ch-de": true,
	"zh-guoyu": true, "zh-hakka": true, "zh-min": true, "zh-min-nan": true, "zh-xiang": true,
}

func isAlpha(s string) bool {
	for _, r := range s {
		if (r < 'a' || r > 'z') && (r < 'A' || r > 'Z') {
			return false
		}
	}
	return s != ""
}

func isDigits(s string) bool {
	for _, r := range s {
		if r < '0' || r > '9' {
			return false
		}
	}
	return s != ""
}

func isAlnum(s string) bool {
	for _, r := range s {
		if (r < 'a' || r > 'z') && (r < 'A' || r > 'Z') && (r < '0' || r > '9') {
			return false
		}
	}
	return s != ""
}

// parseTag reads a tag by the grammar of RFC 5646 (language, script, region,
// variants, extensions such as -u- and -t-, private use), without looking any
// subtag up in a table, so a well-formed tag the tables do not know (en-123)
// is read like any other. It is false for what is not well formed, for a
// grandfathered tag, and for one with an extended language subtag (zh-cmn),
// which names a language of its own.
func parseTag(s string) (tagParts, bool) {
	var p tagParts
	if grandfathered[lowerASCII(s)] {
		return p, false
	}
	subs := strings.Split(s, "-")
	for _, x := range subs {
		if len(x) > 8 || !isAlnum(x) {
			return p, false
		}
	}
	i := 0
	if l := len(subs[0]); l < 2 || !isAlpha(subs[0]) {
		return p, false
	}
	p.lang = lowerASCII(subs[0])
	i++
	if i < len(subs) && len(subs[i]) == 3 && isAlpha(subs[i]) {
		return p, false // an extended language subtag
	}
	if i < len(subs) && len(subs[i]) == 4 && isAlpha(subs[i]) {
		p.script = upperASCII(subs[i][:1]) + lowerASCII(subs[i][1:])
		i++
	}
	if i < len(subs) && ((len(subs[i]) == 2 && isAlpha(subs[i])) || (len(subs[i]) == 3 && isDigits(subs[i]))) {
		p.region = upperASCII(subs[i])
		i++
	}
	for i < len(subs) && ((len(subs[i]) >= 5) || (len(subs[i]) == 4 && subs[i][0] >= '0' && subs[i][0] <= '9')) {
		i++ // a variant
	}
	for i < len(subs) && len(subs[i]) == 1 && lowerASCII(subs[i]) != "x" {
		i++
		n := 0
		for i < len(subs) && len(subs[i]) >= 2 {
			i++
			n++
		}
		if n == 0 {
			return p, false
		}
	}
	if i < len(subs) {
		if lowerASCII(subs[i]) != "x" || i+1 == len(subs) {
			return p, false
		}
	}
	if p.script == "" {
		// Chinese is Traditional in Taiwan, Hong Kong and Macao and Simplified
		// anywhere else, as CLDR has it (so zh-MY is Hans).
		switch {
		case p.lang == "zh" && (p.region == "TW" || p.region == "HK" || p.region == "MO"):
			p.script = "Hant"
		case p.lang == "zh":
			p.script = "Hans"
		default:
			p.script = defaultScript[p.lang]
		}
	}
	return p, true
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
		if !isASCII(part) {
			continue // a value with a non-ASCII byte is no language, whichever part of the item it is in
		}
		fields := strings.Split(part, ";")
		tag := trimOWS(fields[0])
		if tag == "" {
			continue
		}
		q, ok := 1.0, true
		for _, p := range fields[1:] {
			k, v, found := strings.Cut(trimOWS(p), "=")
			if !found || lowerASCII(trimOWS(k)) != "q" {
				continue
			}
			f, valid := qvalue(trimOWS(v))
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
