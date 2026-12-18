package langtag

import (
	"slices"
	"testing"

	"petalbook.app/core/engine/locale"
)

func TestCanonical(t *testing.T) {
	for in, want := range map[string]string{
		// Loose and old tags are read as the full tag.
		"zh": "zh-CN", "ZH": "zh-CN", "zh-Hans": "zh-CN", "zh-hant": "zh-TW", "zh-Hant": "zh-TW", "zh-Hant-TW": "zh-TW", "zh-hant-hk": "zh-HK",
		"zh-Hans-CN": "zh-CN", "en": "en-US", "EN": "en-US", "ja": "ja-JP", "ko": "ko-KR", "pt": "pt-BR", "uk": "uk-UA", "nb": "nb-NO",
		"yue-Hant": "yue-HK", "he": "he-IL", "ar": "ar-SA", "fa": "fa-IR", "el": "el-GR",
		// Full tags stay, in canonical case.
		"ZH-cn": "zh-CN", "zh-CN": "zh-CN", "pt-br": "pt-BR", "pt-BR": "pt-BR", "pt-PT": "pt-PT", "en-gb": "en-GB", "zh-mo": "zh-MO", "es-419": "es-419",
		// Others are accepted as written.
		"tlh": "tlh", "la": "la", "sw": "sw", "sr-Latn": "sr-Latn", "de-CH": "de-CH",
	} {
		got, ok := Canonical(in)
		if !ok || got != want {
			t.Errorf("Canonical(%q) = %q, %v; want %q", in, got, ok, want)
		}
	}
	for _, in := range []string{"", "cn", "english", "zh_CN", "xx", "und", "x-foo", "en-", "-en", "e", "zh Hans", "zh-Hans-", "中文", "en-GB-u-ca-x-y-z-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"} {
		if got, ok := Canonical(in); ok {
			t.Errorf("Canonical(%q) = %q; want a refusal", in, got)
		}
	}
}

func TestRead(t *testing.T) {
	// Values written loosely are read as their full tags; what cannot be one is left in lower case.
	for in, want := range map[string]string{"zh": "zh-CN", "zh-Hant": "zh-TW", "pt-br": "pt-BR", "en": "en-US", "": "", "Chinese!": "chinese!"} {
		if got := Read(in); got != want {
			t.Errorf("Read(%q) = %q; want %q", in, got, want)
		}
	}
}

func TestMatch(t *testing.T) {
	have := []string{"zh-CN", "zh-TW", "en-US", "pt-BR", "ja-JP"}
	for in, want := range map[string]string{
		// The same tag.
		"zh-CN": "zh-CN", "zh-TW": "zh-TW", "en-US": "en-US", "ja-JP": "ja-JP", "pt-BR": "pt-BR",
		// The same language and script.
		"zh-SG": "zh-CN", "zh-HK": "zh-TW", "zh-MO": "zh-TW", "en-GB": "en-US", "en-AU": "en-US", "zh-hant-tw": "zh-TW",
		// Loose readers.
		"zh": "zh-CN", "zh-Hans": "zh-CN", "zh-Hant": "zh-TW", "en": "en-US", "ja": "ja-JP", "pt": "pt-BR",
		// The same language, another region.
		"pt-PT": "pt-BR", "ja-XX": "ja-JP",
	} {
		got, ok := Match(in, have)
		if !ok || got != want {
			t.Errorf("Match(%q) = %q, %v; want %q", in, got, ok, want)
		}
	}
	for _, in := range []string{"fr-FR", "fr", "", "cn", "!!"} {
		if got, ok := Match(in, have); ok {
			t.Errorf("Match(%q) = %q; want none", in, got)
		}
	}
	// A script that is not there still finds its language, after the same script.
	if got, ok := Match("zh-TW", []string{"zh-CN", "en-US"}); !ok || got != "zh-CN" {
		t.Errorf("a script that is not there still finds its language: %q %v", got, ok)
	}
	if got, ok := Match("zh-HK", []string{"zh-CN", "zh-TW", "zh-HK"}); !ok || got != "zh-HK" {
		t.Errorf("the exact tag wins: %q %v", got, ok)
	}
	// The registry's first of a script is preferred whatever the order given.
	if got, ok := Match("zh-MO", []string{"zh-HK", "zh-TW"}); !ok || got != "zh-TW" {
		t.Errorf("zh-MO: %q %v", got, ok)
	}
	if _, ok := Match("en", nil); ok {
		t.Error("nothing to match")
	}
	// Old values among the configured ones are read as their tags.
	if got, ok := Match("zh-CN", []string{"zh", "en"}); !ok || got != "zh" {
		t.Errorf("%q %v", got, ok)
	}
	if got, ok := Match("en-GB", []string{"zh-Hans", "en"}); !ok || got != "en" {
		t.Errorf("%q %v", got, ok)
	}
}

func TestKnown(t *testing.T) {
	k := Known()
	if len(k) < 30 {
		t.Fatalf("%d", len(k))
	}
	seen := map[string]bool{}
	for _, l := range k {
		if c, ok := Canonical(l.Tag); !ok || c != l.Tag {
			t.Errorf("%q is not canonical", l.Tag)
		}
		if seen[l.Tag] || l.Name == "" || l.English == "" {
			t.Errorf("%+v", l)
		}
		seen[l.Tag] = true
	}
	// A tag the account registry has reads there as it reads here.
	for _, r := range locale.All() {
		if !seen[r.Tag] {
			t.Errorf("%s is not listed", r.Tag)
		}
	}
	for _, l := range k {
		if r, ok := locale.Lookup(l.Tag); ok && (r.Name != l.Name || r.English != l.English) {
			t.Errorf("%s is named %q here, %q in the registry", l.Tag, l.Name, r.Name)
		}
	}
	if k[0].Tag != "zh-CN" {
		t.Errorf("%+v", k[0])
	}
	if !slices.ContainsFunc(k, func(l Language) bool { return l.Tag == "en-US" && l.Name == "English" }) {
		t.Error("English is missing")
	}
}

// Match gives back the entry of have as it was written, so a caller can index what it stores with it.
func TestMatchReturnsTheEntryAsWritten(t *testing.T) {
	have := []string{"zh-Hans", "zh-Hant", "en", "pt-BR", "ja"}
	for in, want := range map[string]string{
		"zh-CN": "zh-Hans", "zh-SG": "zh-Hans", "zh-TW": "zh-Hant", "zh-HK": "zh-Hant", "zh-MO": "zh-Hant",
		"en-US": "en", "en-GB": "en", "ja-JP": "ja", "pt": "pt-BR", "zh-Hans": "zh-Hans",
	} {
		if got, ok := Match(in, have); !ok || got != want {
			t.Errorf("Match(%q) = %q, %v; want %q", in, got, ok, want)
		}
	}
	if got, ok := Match("zh-HK", []string{"zh", "en"}); !ok || got != "zh" {
		t.Errorf("%q %v", got, ok)
	}
}

func TestCmnIsChinese(t *testing.T) {
	if got, ok := Canonical("zh-cmn-Hans-CN"); !ok || got != "zh-CN" {
		t.Errorf("%q %v", got, ok)
	}
	if got, ok := Match("zh-cmn-Hans-CN", []string{"zh-Hans"}); !ok || got != "zh-Hans" {
		t.Errorf("%q %v", got, ok)
	}
}
