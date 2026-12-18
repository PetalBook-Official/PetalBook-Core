package locale_test

import (
	"encoding/json"
	"flag"
	"os"
	"reflect"
	"strings"
	"testing"

	"petalbook.app/core/engine/locale"
)

var updateLanguages = flag.Bool("update-languages", false, "rewrite web/src/i18n/languages.json from the registry")

// The web app lists the languages from this file, and has a test that its own
// list (web/src/i18n/languages.ts) is the same.
const languagesFile = "../../web/src/i18n/languages.json"

// TestLanguagesListIsCurrent keeps web/src/i18n/languages.json equal to the
// registry. When a language is added, this fails until the list is
// regenerated (go test ./engine/locale -run TestLanguagesListIsCurrent
// -update-languages).
func TestLanguagesListIsCurrent(t *testing.T) {
	t.Parallel()
	want, err := json.MarshalIndent(locale.All(), "", "  ")
	if err != nil {
		t.Fatal(err)
	}
	want = append(want, '\n')
	if *updateLanguages {
		if err := os.WriteFile(languagesFile, want, 0o644); err != nil {
			t.Fatal(err)
		}
		return
	}
	got, err := os.ReadFile(languagesFile)
	if err != nil || string(got) != string(want) {
		t.Fatalf("web/src/i18n/languages.json is not the registry; run: go test ./engine/locale -run TestLanguagesListIsCurrent -update-languages (%v)", err)
	}
}

func TestRegistryShape(t *testing.T) {
	t.Parallel()
	wantTags := []string{"en-US", "zh-CN", "en-GB", "zh-SG", "zh-TW", "zh-HK"}
	var tags []string
	for _, l := range locale.All() {
		tags = append(tags, l.Tag)
		if l.Name == "" || l.English == "" {
			t.Errorf("%s has no name", l.Tag)
		}
		if l.ContentOf == "" {
			if !l.Offered {
				t.Errorf("%s has content and is not offered", l.Tag)
			}
			continue
		}
		if l.Offered {
			t.Errorf("%s has contentOf and is offered", l.Tag)
		}
		c, ok := locale.Lookup(l.ContentOf)
		if !ok || c.ContentOf != "" {
			t.Errorf("%s: contentOf %q is not a tag with content", l.Tag, l.ContentOf)
		}
	}
	if !reflect.DeepEqual(tags, wantTags) {
		t.Fatalf("tags = %v", tags)
	}
	var offered []string
	for _, l := range locale.Offered() {
		offered = append(offered, l.Tag)
	}
	if !reflect.DeepEqual(offered, []string{"en-US", "zh-CN"}) {
		t.Fatalf("offered = %v", offered)
	}
	if l, _ := locale.Lookup("zh-TW"); l.Name != "繁體中文（台灣）" || l.ContentOf != "zh-CN" {
		t.Fatalf("zh-TW = %+v", l)
	}
	// Every tag is written in its canonical case, so Resolve returns what is stored.
	for _, tag := range wantTags {
		if got := locale.Resolve(tag); got != tag {
			t.Errorf("Resolve(%q) = %q", tag, got)
		}
	}
}

func TestResolve(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{
		// A registry tag, in any form.
		"en-US": "en-US", "EN-us": "en-US", "en_US": "en-US", "en_US.UTF-8": "en-US", " zh-cn ": "zh-CN",
		"zh_CN.UTF-8": "zh-CN", "zh_CN.utf8@pinyin": "zh-CN", "zh_TW.UTF-8": "zh-TW", "ZH_hk": "zh-HK",
		"en-GB": "en-GB", "en_GB": "en-GB", "zh-SG": "zh-SG",
		// The same language and script.
		"en": "en-US", "en-AU": "en-US", "en-Latn": "en-US", "en-Latn-US": "en-US", "EN": "en-US", "en-CA": "en-US",
		"zh": "zh-CN", "zh-Hans": "zh-CN", "zh-Hans-CN": "zh-CN", "zh-MY": "zh-CN", "zh_Hans": "zh-CN",
		"zh-Hans-SG": "zh-SG", "zh-Hans-HK": "zh-CN",
		"zh-Hant": "zh-TW", "zh-MO": "zh-TW", "zh-Hant-HK": "zh-HK", "zh-Hant-TW": "zh-TW", "zh-Hant-CN": "zh-TW",
		"zh_Hant_HK.UTF-8": "zh-HK",
		// No language.
		"": "", " ": "", "fr": "", "fr-FR": "", "ja-JP": "", "english": "", "und": "", "C": "", "POSIX": "",
		"*": "", "e": "", "en US": "", "en--US": "", "zh-": "", ".UTF-8": "", "12": "",
		"en-US-x-" + strings.Repeat("a", 40): "",
	} {
		if got := locale.Resolve(in); got != want {
			t.Errorf("Resolve(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestResolveAcceptLanguage(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ in, want string }{
		{"", ""},
		{"en-US", "en-US"},
		{"zh-CN,zh;q=0.9,en;q=0.8", "zh-CN"},
		{"fr-FR,fr;q=0.9,en;q=0.8", "en-US"},
		{"fr, de;q=0.9", ""},
		{"*", ""},
		{"en;q=0.5, zh-CN;q=0.9", "zh-CN"},
		{"en;q=0.5, zh-CN", "zh-CN"},
		// The first listed among equal weights.
		{"zh, en", "zh-CN"},
		{"en, zh", "en-US"},
		{"zh-TW;q=0.8, en-GB;q=0.8", "zh-TW"},
		{"en-GB;q=0.8, zh-TW;q=0.8", "en-GB"},
		// q=0 never wins, whatever the spelling.
		{"zh;q=0, en;q=0.1", "en-US"},
		{"zh;q=0.0, en;q=0.001", "en-US"},
		{"zh;q=0", ""},
		{"zh;q=0,en;q=0", ""},
		{"zh;Q=0, en", "en-US"},
		{"zh; q = 0, en", "en-US"},
		// A weight that is no number leaves the entry out.
		{"zh;q=abc, en;q=0.1", "en-US"},
		{"zh;q=, en;q=0.1", "en-US"},
		{"zh;q=NaN, en;q=0.1", "en-US"},
		{"zh;q=-1, en;q=0.1", "en-US"},
		// Only the weights of RFC 9110 count: 0, 0.xxx (three digits at most),
		// 1 and 1.000. Any other weight drops the entry.
		{"zh;q=1.5, en;q=0.1", "en-US"},
		{"zh;q=1.001, en;q=0.1", "en-US"},
		{"zh;q=0.1234, en;q=0.1", "en-US"},
		{"zh;q=1e-1, en;q=0.1", "en-US"},
		{"zh;q=+0.5, en;q=0.1", "en-US"},
		{"zh;q=.5, en;q=0.1", "en-US"},
		{"zh;q=0x1, en;q=0.1", "en-US"},
		{"zh;q=Inf, en;q=0.1", "en-US"},
		{"zh;q=2, en;q=0.1", "en-US"},
		{"zh;q=1, en", "zh-CN"},
		{"zh;q=1.0, en", "zh-CN"},
		{"zh;q=1.000, en", "zh-CN"},
		{"zh;q=1., en", "zh-CN"},
		{"zh;q=0.001, en;q=0.002", "en-US"},
		{"zh;q=0.5, en;q=0.500", "zh-CN"},
		{"zh;q=0., en;q=0.1", "en-US"},
		{"zh;q=0.000, en;q=0.1", "en-US"},
		// Other parameters are ignored; stray separators too.
		{"zh;level=1;q=0.2, en;q=0.1", "zh-CN"},
		{",, ,zh_TW ,", "zh-TW"},
		{"zh-Hant;q=0.9, zh-Hans;q=0.8", "zh-TW"},
		// A tag that is no language is skipped, the next one wins.
		{"xx-bogus-;q=1, ja;q=0.9, en;q=0.1", "en-US"},
	} {
		if got := locale.ResolveAcceptLanguage(c.in); got != c.want {
			t.Errorf("ResolveAcceptLanguage(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}

func TestContentOf(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{
		"en-US": "en-US", "zh-CN": "zh-CN", "en-GB": "en-US",
		"zh-SG": "zh-CN", "zh-TW": "zh-CN", "zh-HK": "zh-CN",
		"": "", "fr-FR": "", "en": "", "EN-us": "",
	} {
		if got := locale.ContentOf(in); got != want {
			t.Errorf("ContentOf(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestFallback(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		tag, def string
		want     []string
	}{
		{"en-US", "en-US", []string{"en-US"}},
		{"zh-CN", "en-US", []string{"zh-CN", "en-US"}},
		{"zh-TW", "en-US", []string{"zh-TW", "zh-CN", "en-US"}},
		{"en-GB", "zh-CN", []string{"en-GB", "en-US", "zh-CN"}},
		{"zh-HK", "en-GB", []string{"zh-HK", "zh-CN", "en-GB", "en-US"}},
		{"", "zh-TW", []string{"zh-TW", "zh-CN", "en-US"}},
		{"zh-CN", "zh-TW", []string{"zh-CN", "zh-TW", "en-US"}},
		{"fr-FR", "zh-SG", []string{"zh-SG", "zh-CN", "en-US"}},
		{"", "", []string{"en-US"}},
		{"xx", "yy", []string{"en-US"}},
	} {
		if got := locale.Fallback(c.tag, c.def); !reflect.DeepEqual(got, c.want) {
			t.Errorf("Fallback(%q, %q) = %v, want %v", c.tag, c.def, got, c.want)
		}
	}
}

func TestWordsFor(t *testing.T) {
	t.Parallel()
	en := locale.Words{PersonalSpace: "My notes", Inbox: "Inbox", WelcomeFolder: "Getting started", WelcomeSpace: "Welcome pages"}
	zh := locale.Words{PersonalSpace: "我的笔记", Inbox: "收件箱", WelcomeFolder: "开始使用", WelcomeSpace: "欢迎页"}
	for _, c := range []struct {
		tag, def string
		want     locale.Words
	}{
		{"en-US", "", en}, {"zh-CN", "", zh}, {"en-GB", "zh-CN", en}, {"zh-TW", "en-US", zh},
		{"", "zh-HK", zh}, {"", "", en}, {"fr-FR", "", en}, {"fr-FR", "zh-CN", zh},
	} {
		if got := locale.WordsFor(c.tag, c.def); got != c.want {
			t.Errorf("WordsFor(%q, %q) = %+v, want %+v", c.tag, c.def, got, c.want)
		}
	}
}

// The cost of a header is capped: its first 4 KiB and its first 32 entries
// are read, whatever follows is not.
func TestResolveAcceptLanguageIsCapped(t *testing.T) {
	t.Parallel()
	// 32 entries that are no language, then one that is.
	junk := strings.TrimSuffix(strings.Repeat("xx;q=0.5,", 32), ",")
	if got := locale.ResolveAcceptLanguage(junk + ",zh-CN"); got != "" {
		t.Errorf("the 33rd entry was read: %q", got)
	}
	if got := locale.ResolveAcceptLanguage(strings.TrimSuffix(strings.Repeat("xx;q=0.5,", 31), ",") + ",zh-CN"); got != "zh-CN" {
		t.Errorf("the 32nd entry was not read: %q", got)
	}
	// Empty items count as entries.
	if got := locale.ResolveAcceptLanguage(strings.Repeat(",", 32) + "zh-CN"); got != "" {
		t.Errorf("empty items did not count: %q", got)
	}
	// A language past the first 4 KiB is not read.
	pad := "xx;" + strings.Repeat("a=b;", 1100) // well over 4 KiB, one entry
	if got := locale.ResolveAcceptLanguage(pad + ",zh-CN"); got != "" {
		t.Errorf("read past 4 KiB: %q", got)
	}
	if got := locale.ResolveAcceptLanguage("zh-CN," + pad); got != "zh-CN" {
		t.Errorf("an entry before the cap was lost: %q", got)
	}
	// An entry cut by the cap is not read as what is left of it.
	cut := strings.Repeat(" ", 4090) + "zh-CN;q=0.9"
	if got := locale.ResolveAcceptLanguage(cut + ",en"); got != "" {
		t.Errorf("a cut entry was read: %q", got)
	}
}
