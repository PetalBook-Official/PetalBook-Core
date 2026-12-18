// Package langtag is how the daily text names and matches languages: full BCP
// 47 tags with a region (zh-CN, en-US, pt-BR), the same style as the account
// languages in package locale, and a reader's language matched to the ones
// that are configured (zh-HK finds zh-TW, en-GB finds en-US).
package langtag

import (
	"sort"
	"strings"

	"golang.org/x/text/language"

	"petalbook.app/core/engine/locale"
)

// MaxLen is the longest tag taken.
const MaxLen = 35

func wellFormedChars(s string) bool {
	if s == "" || len(s) > MaxLen {
		return false
	}
	for _, r := range s {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-') {
			return false
		}
	}
	return true
}

// regionOf is the region a bare language is written with: the most common one.
// A tag that is only a language (`en`, `ja`, `zh`) is read as the language with
// this region (`en-US`, `ja-JP`, `zh-CN`). A language that is not here (`la`,
// `tlh`) is taken as written.
var regionOf = map[string]string{
	"en": "US", "zh": "CN", "ja": "JP", "ko": "KR", "fr": "FR", "de": "DE", "es": "ES", "pt": "BR",
	"ru": "RU", "it": "IT", "nl": "NL", "pl": "PL", "tr": "TR", "uk": "UA", "cs": "CZ", "sv": "SE",
	"da": "DK", "nb": "NO", "fi": "FI", "el": "GR", "he": "IL", "ar": "SA", "fa": "IR", "hi": "IN",
	"bn": "BD", "ta": "IN", "th": "TH", "vi": "VN", "id": "ID", "ms": "MY", "fil": "PH", "ro": "RO",
	"hu": "HU", "bg": "BG", "ca": "ES", "yue": "HK",
}

// regionOfScript is the region a language written in one script and no region
// is read as: `zh-Hans` is `zh-CN`, `zh-Hant` is `zh-TW`, `yue-Hant` is `yue-HK`.
var regionOfScript = map[string]string{
	"zh-Hans": "CN", "zh-Hant": "TW", "yue-Hant": "HK",
}

// Canonical is the canonical form of a well-formed language tag whose
// language subtag is in the IANA registry: `ZH-cn` is `zh-CN`, `pt-br` is
// `pt-BR`. A loose tag is read as the full one: `en` is `en-US`, `zh` and
// `zh-Hans` are `zh-CN`, `zh-Hant` is `zh-TW`, `ja` is `ja-JP`; a script that
// the region already says is left out (`zh-Hant-TW` is `zh-TW`). Any other
// valid tag is kept as written. ok is false for what is no tag (`cn`,
// `english`, `zh_CN`, `und`, a private-use tag).
func Canonical(s string) (string, bool) {
	if !wellFormedChars(s) {
		return "", false
	}
	tag, err := language.Parse(s)
	if err != nil {
		return "", false
	}
	if tag == language.Und || !hasBase(tag) {
		return "", false
	}
	out := tag.String()
	if out == "cmn" || strings.HasPrefix(out, "cmn-") {
		// Mandarin is Chinese (zh-cmn-Hans-CN is zh-CN).
		out = "zh" + out[3:]
	}
	parts := strings.Split(out, "-")
	lang := parts[0]
	switch {
	case len(parts) == 1:
		if r, ok := regionOf[lang]; ok {
			return lang + "-" + r, true
		}
	case len(parts) == 2 && len(parts[1]) == 4:
		if r, ok := regionOfScript[lang+"-"+parts[1]]; ok {
			return lang + "-" + r, true
		}
	case len(parts) == 3 && len(parts[1]) == 4 && len(parts[2]) != 4:
		// lang-Script-REGION: the script goes when the region implies it.
		if t, err := language.Parse(lang + "-" + parts[2]); err == nil {
			if sc, conf := t.Script(); conf != language.No && sc.String() == parts[1] {
				return lang + "-" + parts[2], true
			}
		}
	}
	return out, true
}

// Read is a tag as written: the canonical tag when it is one (`zh` or
// `pt-br` is read as `zh-CN` or `pt-BR`), else the text in lower case.
func Read(s string) string {
	if c, ok := Canonical(s); ok {
		return c
	}
	return strings.ToLower(s)
}

// scriptOf is the script a canonical tag is written in, by the likely
// subtags: zh-TW, zh-HK and zh-MO are Hant, zh-CN and zh-SG are Hans.
func scriptOf(tag language.Tag) string {
	sc, _ := tag.Script()
	return sc.String()
}

// rank orders tags that are equally close to the reader: the tags of the
// account registry (package locale) in its order, so the first of a script is
// the one its loose tags read as (zh-TW before zh-HK, en-US before en-GB), then
// the others as given.
func rank(have []string) []string {
	pos := map[string]int{}
	for i, l := range locale.All() {
		pos[l.Tag] = i
	}
	out := append([]string(nil), have...)
	sort.SliceStable(out, func(i, j int) bool {
		pi, oi := pos[out[i]]
		pj, oj := pos[out[j]]
		switch {
		case oi && oj:
			return pi < pj
		default:
			return oi && !oj
		}
	})
	return out
}

// Match is the one of have a reader's language is matched to, in this order:
// the same tag; else the same language in the same script (zh-HK finds zh-TW,
// zh-SG finds zh-CN, en-GB finds en-US, zh-MO finds zh-TW); else the same
// language in any region or script (zh-TW finds zh-CN when there is no
// Traditional one). The first of equals is the registry's first (see rank),
// else the first given. It returns the entry of have as it was written, so a
// caller can index what it stores with it (`zh-Hans` stays `zh-Hans`); the
// full tags are compared only. ok is false for another language, and the
// caller's answer is then "all languages". Loose tags on either side are read
// as their full tags (`zh-Hant` is `zh-TW`).
func Match(reader string, have []string) (string, bool) {
	if len(have) == 0 {
		return "", false
	}
	r, ok := Canonical(reader)
	if !ok {
		return "", false
	}
	rt := language.Make(r)
	base, _ := rt.Base()
	written := map[string]string{} // full tag -> the first entry of have that reads as it
	var same []string
	for _, h := range have {
		c, ok := Canonical(h)
		if !ok {
			continue
		}
		if _, dup := written[c]; dup {
			continue
		}
		written[c] = h
		if c == r {
			return h, true
		}
		if b, _ := language.Make(c).Base(); b == base {
			same = append(same, c)
		}
	}
	same = rank(same)
	script := scriptOf(rt)
	for _, c := range same {
		if scriptOf(language.Make(c)) == script {
			return written[c], true
		}
	}
	if len(same) > 0 {
		return written[same[0]], true
	}
	return "", false
}

// Language is a language a client offers to pick.
type Language struct {
	Tag     string `json:"tag"`
	Name    string `json:"name"`
	English string `json:"english"`
}

// The tags the account registry (package locale) has are named as it names
// them, so one language reads the same everywhere; the others are named here.
var known = []Language{
	{"zh-CN", "", ""},
	{"zh-TW", "", ""},
	{"zh-HK", "", ""},
	{"zh-SG", "", ""},
	{"en-US", "", ""},
	{"en-GB", "", ""},
	{"ja-JP", "日本語", "Japanese"},
	{"ko-KR", "한국어", "Korean"},
	{"fr-FR", "français", "French"},
	{"de-DE", "Deutsch", "German"},
	{"es-ES", "español", "Spanish"},
	{"pt-BR", "português (Brasil)", "Portuguese (Brazil)"},
	{"pt-PT", "português (Portugal)", "Portuguese (Portugal)"},
	{"ru-RU", "русский", "Russian"},
	{"it-IT", "italiano", "Italian"},
	{"nl-NL", "Nederlands", "Dutch"},
	{"pl-PL", "polski", "Polish"},
	{"tr-TR", "Türkçe", "Turkish"},
	{"uk-UA", "українська", "Ukrainian"},
	{"cs-CZ", "čeština", "Czech"},
	{"sv-SE", "svenska", "Swedish"},
	{"da-DK", "dansk", "Danish"},
	{"nb-NO", "norsk bokmål", "Norwegian Bokmål"},
	{"fi-FI", "suomi", "Finnish"},
	{"el-GR", "Ελληνικά", "Greek"},
	{"he-IL", "עברית", "Hebrew"},
	{"ar-SA", "العربية", "Arabic"},
	{"fa-IR", "فارسی", "Persian"},
	{"hi-IN", "हिन्दी", "Hindi"},
	{"bn-BD", "বাংলা", "Bengali"},
	{"ta-IN", "தமிழ்", "Tamil"},
	{"th-TH", "ไทย", "Thai"},
	{"vi-VN", "Tiếng Việt", "Vietnamese"},
	{"id-ID", "Indonesia", "Indonesian"},
	{"ms-MY", "Melayu", "Malay"},
	{"fil-PH", "Filipino", "Filipino"},
	{"ro-RO", "română", "Romanian"},
	{"hu-HU", "magyar", "Hungarian"},
	{"bg-BG", "български", "Bulgarian"},
	{"ca-ES", "català", "Catalan"},
	{"la", "Latina", "Latin"},
	{"es-419", "español (Latinoamérica)", "Spanish (Latin America)"},
	{"yue-HK", "粵語（香港）", "Cantonese (Hong Kong)"},
}

// Known are the common languages a client offers to pick from; any other
// valid tag may still be typed.
func Known() []Language {
	out := append([]Language(nil), known...)
	for i, l := range out {
		if r, ok := locale.Lookup(l.Tag); ok {
			out[i].Name, out[i].English = r.Name, r.English
		}
	}
	return out
}

// hasBase is whether the tag names a language (a private-use tag does not).
func hasBase(t language.Tag) bool {
	_, c := t.Base()
	return c != language.No
}
