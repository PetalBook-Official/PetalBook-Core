package publish

import (
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/page"
)

func meta(title string, kv ...any) page.Meta {
	m := page.Meta{{Key: "title", Value: title}}
	for i := 0; i+1 < len(kv); i += 2 {
		m = append(m, page.Field{Key: kv[i].(string), Value: kv[i+1]})
	}
	return m
}

func fileMap(b *Built) map[string]File {
	out := map[string]File{}
	for _, f := range b.Files {
		out[f.Path] = f
	}
	return out
}

func TestBuildSiteFilesAndRelativeLinks(t *testing.T) {
	sizes := map[string]int64{"assets/01A/pic.png": 10, "docs/spec.pdf": 20}
	b := BuildSite(SiteSpec{
		Title: "Handbook", Domain: "docs.example.com", Index: true, BaseURL: "https://docs.example.com/",
		Pages: []SitePage{
			{ID: "01AAAAAAAA", Slug: "intro", Meta: meta("Intro"), Body: "see [other](other.md \"01BBBBBBBB\") and ![p](assets/01A/pic.png) and [gone](x.md \"01CCCCCCCC\")", Updated: time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)},
			{ID: "01BBBBBBBB", Slug: "other", Meta: meta("Other"), Body: "a [spec](docs/spec.pdf) and [missing](docs/none.pdf)"},
		},
		AssetSize: func(rel string) (int64, bool) { s, ok := sizes[rel]; return s, ok },
	})
	m := fileMap(b)
	for _, want := range []string{"index.html", "intro/index.html", "other/index.html", ".nojekyll", "CNAME", "sitemap.xml", "assets/01A/pic.png", "assets/~/docs/spec.pdf"} {
		if _, ok := m[want]; !ok {
			t.Errorf("missing file %s (have %v)", want, b.Files)
		}
	}
	if string(m["CNAME"].Bytes()) != "docs.example.com\n" {
		t.Errorf("CNAME = %q", m["CNAME"].Data)
	}
	intro := string(m["intro/index.html"].Bytes())
	for _, want := range []string{`href="../other/"`, `src="../assets/01A/pic.png"`, `href="../"`} {
		if !strings.Contains(intro, want) {
			t.Errorf("intro lacks %s:\n%s", want, intro)
		}
	}
	if strings.Contains(intro, "/p/") || strings.Contains(intro, `"/`) && strings.Contains(intro, `href="/`) {
		t.Errorf("absolute path in intro:\n%s", intro)
	}
	if strings.Contains(intro, "01CCCCCCCC") || !strings.Contains(intro, "gone") {
		t.Errorf("a link to a page that is not public is its text only:\n%s", intro)
	}
	other := string(m["other/index.html"].Bytes())
	if !strings.Contains(other, `href="../assets/~/docs/spec.pdf"`) || strings.Contains(other, "none.pdf") {
		t.Errorf("attachments: %s", other)
	}
	idx := string(m["index.html"].Bytes())
	if !strings.Contains(idx, `href="intro/"`) || !strings.Contains(idx, `href="other/"`) {
		t.Errorf("index: %s", idx)
	}
	if m["assets/01A/pic.png"].Asset != "assets/01A/pic.png" || m["assets/01A/pic.png"].Size != 10 || m["assets/01A/pic.png"].Data != nil {
		t.Errorf("an attachment is read when uploaded: %+v", m["assets/01A/pic.png"])
	}
	if b.Math {
		t.Error("math files without math")
	}
	for p := range m {
		if strings.HasPrefix(p, "_static/") {
			t.Errorf("static file %s without math", p)
		}
	}
	var sum int64
	for _, f := range b.Files {
		sum += f.Size
	}
	if sum != b.Bytes {
		t.Errorf("Bytes %d != %d", b.Bytes, sum)
	}
	for i := 1; i < len(b.Files); i++ {
		if b.Files[i-1].Path >= b.Files[i].Path {
			t.Fatalf("not sorted: %s, %s", b.Files[i-1].Path, b.Files[i].Path)
		}
	}
}

func TestBuildSiteMathOnlyWhenNeeded(t *testing.T) {
	b := BuildSite(SiteSpec{Title: "T", Pages: []SitePage{{ID: "01AAAAAAAA", Slug: "m", Meta: meta("M"), Body: "$x^2$"}}})
	m := fileMap(b)
	if !b.Math || m["_static/katex.js"].Data == nil || m["_static/katex.css"].Data == nil {
		t.Fatal("math pages need the KaTeX files")
	}
	if !strings.Contains(string(m["m/index.html"].Bytes()), `src="../_static/katex.js"`) {
		t.Errorf("page does not load the relative katex: %s", m["m/index.html"].Data)
	}
	if _, ok := m["CNAME"]; ok {
		t.Error("CNAME without a domain")
	}
	if _, ok := m["sitemap.xml"]; ok {
		t.Error("sitemap without index")
	}
}

func TestBuildSiteHomeAtRoot(t *testing.T) {
	b := BuildSite(SiteSpec{Title: "T", Home: "01BBBBBBBB", Pages: []SitePage{
		{ID: "01AAAAAAAA", Slug: "a", Meta: meta("A"), Body: "[b](b.md \"01BBBBBBBB\")"},
		{ID: "01BBBBBBBB", Slug: "b", Meta: meta("B home"), Body: "home body ![i](pic.png)"},
	}, AssetSize: func(string) (int64, bool) { return 1, true }})
	idx := string(fileMap(b)["index.html"].Bytes())
	if !strings.Contains(idx, "home body") || !strings.Contains(idx, `src="assets/~/pic.png"`) {
		t.Errorf("home at the root has root-relative links: %s", idx)
	}
}

func TestSlugsAndReserved(t *testing.T) {
	got := AssignSlugs([]string{"notes", "CNAME", ".nojekyll", "assets", ManifestName, "notes"})
	want := []string{"notes", "CNAME-2", ".nojekyll-2", "assets-2", ManifestName + "-2", "notes-2"}
	for i := range want {
		if got[i] != want[i] {
			t.Errorf("slug %d = %q, want %q", i, got[i], want[i])
		}
	}
}

func TestAGeneratedPageIsKnownByItsNameWithoutBeingHeld(t *testing.T) {
	b := BuildSite(SiteSpec{Title: "T", Pages: []SitePage{{ID: "01AAAAAAAA", Slug: "a", Meta: meta("A"), Body: "text"}}})
	f := fileMap(b)["a/index.html"]
	if f.Data != nil || f.Gen == nil || f.Sha == "" || f.Size == 0 {
		t.Fatalf("%+v", f)
	}
	if got := f.Gen(); BlobSHA(got) != f.Sha || int64(len(got)) != f.Size {
		t.Error("a page rendered again is not what its name says")
	}
}

func TestLangIsARegistryTag(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ title, first, want string }{
		{"Notes", "", "en-US"}, {"", "Hello", "en-US"}, {"", "", "en-US"},
		{"笔记", "Hello", "zh-CN"}, {"", "你好", "zh-CN"}, {"Notes", "你好", "en-US"},
	} {
		if got := Lang(c.title, c.first); got != c.want {
			t.Errorf("Lang(%q, %q) = %q, want %q", c.title, c.first, got, c.want)
		}
	}
}
