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
	if !reflect.DeepEqual(offered, []string{"en-US", "zh-CN", "zh-TW"}) {
		t.Fatalf("offered = %v", offered)
	}
	if l, _ := locale.Lookup("zh-TW"); l.Name != "繁體中文" || l.ContentOf != "" || l.Next != "zh-CN" {
		t.Fatalf("zh-TW = %+v", l)
	}
	// Every tag is written in its canonical case, so Resolve returns what is stored.
	for _, tag := range wantTags {
		if got := locale.Resolve(tag); got != tag {
			t.Errorf("Resolve(%q) = %q", tag, got)
		}
	}
}

// The cases of Resolve, ResolveAcceptLanguage, ContentOf and Fallback are one
// file, which the web app's own implementation (web/src/i18n/languages.ts) runs
// too, so the two read a language the same way.
const casesFile = "../../web/src/i18n/languages.cases.json"

type cases struct {
	Resolve        [][2]string `json:"resolve"`
	AcceptLanguage [][2]string `json:"acceptLanguage"`
	ContentOf      [][2]string `json:"contentOf"`
	Fallback       []struct {
		Tag     string   `json:"tag"`
		Default string   `json:"default"`
		Want    []string `json:"want"`
	} `json:"fallback"`
}

func loadCases(t *testing.T) cases {
	t.Helper()
	data, err := os.ReadFile(casesFile)
	if err != nil {
		t.Fatal(err)
	}
	var c cases
	if err := json.Unmarshal(data, &c); err != nil {
		t.Fatal(err)
	}
	return c
}

func TestResolve(t *testing.T) {
	t.Parallel()
	c := loadCases(t)
	if len(c.Resolve) < 40 {
		t.Fatalf("only %d cases", len(c.Resolve))
	}
	for _, k := range c.Resolve {
		if got := locale.Resolve(k[0]); got != k[1] {
			t.Errorf("Resolve(%q) = %q, want %q", k[0], got, k[1])
		}
	}
}

func TestResolveAcceptLanguage(t *testing.T) {
	t.Parallel()
	c := loadCases(t)
	if len(c.AcceptLanguage) < 40 {
		t.Fatalf("only %d cases", len(c.AcceptLanguage))
	}
	for _, k := range c.AcceptLanguage {
		if got := locale.ResolveAcceptLanguage(k[0]); got != k[1] {
			t.Errorf("ResolveAcceptLanguage(%q) = %q, want %q", k[0], got, k[1])
		}
	}
}

func TestContentOf(t *testing.T) {
	t.Parallel()
	for _, k := range loadCases(t).ContentOf {
		if got := locale.ContentOf(k[0]); got != k[1] {
			t.Errorf("ContentOf(%q) = %q, want %q", k[0], got, k[1])
		}
	}
}

func TestFallback(t *testing.T) {
	t.Parallel()
	for _, k := range loadCases(t).Fallback {
		if got := locale.Fallback(k.Tag, k.Default); !reflect.DeepEqual(got, k.Want) {
			t.Errorf("Fallback(%q, %q) = %v, want %v", k.Tag, k.Default, got, k.Want)
		}
	}
}

func TestWordsFor(t *testing.T) {
	t.Parallel()
	en := locale.Words{PersonalSpace: "My notes", Inbox: "Inbox", WelcomeFolder: "Getting started", WelcomeSpace: "Welcome pages"}
	zh := locale.Words{PersonalSpace: "我的笔记", Inbox: "收件箱", WelcomeFolder: "开始使用", WelcomeSpace: "欢迎页"}
	tw := locale.Words{PersonalSpace: "我的筆記", Inbox: "收件匣", WelcomeFolder: "開始使用", WelcomeSpace: "歡迎頁"}
	for _, c := range []struct {
		tag, def string
		want     locale.Words
	}{
		{"en-US", "", en}, {"zh-CN", "", zh}, {"en-GB", "zh-CN", en}, {"zh-TW", "en-US", tw},
		{"", "zh-HK", tw}, {"", "", en}, {"fr-FR", "", en}, {"fr-FR", "zh-CN", zh},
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
