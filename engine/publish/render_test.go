package publish

import (
	"slices"
	"strings"
	"testing"
	"time"
)

const idA = "01JD3K8Q7Z"

func opts() Options {
	return Options{
		Dir: "Notes",
		PageURL: func(id string) (string, bool) {
			if id == idA {
				return "/p/h/intro", true
			}
			return "", false
		},
		AssetURL: func(rel string) (string, bool) {
			if strings.HasPrefix(rel, "assets/") {
				return "/p/h/assets/" + strings.TrimPrefix(rel, "assets/"), true
			}
			return "", false
		},
	}
}

func TestRawHTMLIsDropped(t *testing.T) {
	r := Body("Hello <script>alert(1)</script> world\n\n<div onclick=x>raw</div>\n\n<iframe src=x></iframe>", opts())
	for _, bad := range []string{"<script", "<div", "<iframe", "onclick", "alert(1)</script"} {
		if strings.Contains(r.HTML, bad) {
			t.Errorf("%q survives in %q", bad, r.HTML)
		}
	}
	if !strings.Contains(r.HTML, "Hello") || !strings.Contains(r.HTML, "world") {
		t.Errorf("text lost: %q", r.HTML)
	}
}

func TestDangerousLinksAreText(t *testing.T) {
	r := Body("[x](javascript:alert(1)) [y](data:text/html;base64,AAAA) ![z](javascript:alert(1))", opts())
	if strings.Contains(r.HTML, "javascript:") || strings.Contains(r.HTML, "data:") || strings.Contains(r.HTML, "<a ") {
		t.Errorf("got %q", r.HTML)
	}
}

func TestLinksByID(t *testing.T) {
	r := Body(`[intro](../Intro.md#x "`+idA+`") [two](../Two.md "`+idA+`") [secret](../Secret.md "01JD3K8Q8Z") [nid](Other.md)`, opts())
	if !strings.Contains(r.HTML, `href="/p/h/intro"`) {
		t.Errorf("public link missing: %q", r.HTML)
	}
	if strings.Contains(r.HTML, "Secret.md") || strings.Contains(r.HTML, "01JD3K8Q8Z") || strings.Contains(r.HTML, "Other.md") {
		t.Errorf("a non-public target leaks: %q", r.HTML)
	}
	if !strings.Contains(r.HTML, "secret") || !strings.Contains(r.HTML, "nid") {
		t.Errorf("link text is gone: %q", r.HTML)
	}
}

func TestExternalLinkRel(t *testing.T) {
	r := Body("[w](https://example.com/a?b=1) and <https://example.org> and [m](mailto:a@b.c)", opts())
	if !strings.Contains(r.HTML, `href="https://example.com/a?b=1"`) || !strings.Contains(r.HTML, `rel="noopener nofollow ugc"`) {
		t.Errorf("got %q", r.HTML)
	}
}

func TestAttachmentsAreRewrittenAndCollected(t *testing.T) {
	r := Body("![pic](../assets/p1/a-1234.png) [f](../assets/p1/f.pdf) ![no](../.petalbook/space.yml) ![up](../../x.png) ![e](https://e.com/i.png)", opts())
	if !strings.Contains(r.HTML, `src="/p/h/assets/p1/a-1234.png"`) || !strings.Contains(r.HTML, `href="/p/h/assets/p1/f.pdf"`) {
		t.Errorf("got %q", r.HTML)
	}
	if strings.Contains(r.HTML, "petalbook") || strings.Contains(r.HTML, "x.png") {
		t.Errorf("hidden or outside file kept: %q", r.HTML)
	}
	if len(r.Assets) != 2 || r.Assets[0] != "assets/p1/a-1234.png" {
		t.Errorf("assets: %v", r.Assets)
	}
}

func TestMath(t *testing.T) {
	r := Body("The area is $a_1 \\{b\\}$ and costs $5 and $6.\n\n$$\n\\int_0^1 x\\,dx\n$$\n\nText $$x_1$$ more", opts())
	if !r.HasMath {
		t.Fatal("no math found")
	}
	for _, want := range []string{`<span class="math inline">a_1 \{b\}</span>`, `$5 and $6`, `<div class="math display">\int_0^1 x\,dx`, `<span class="math inline">x_1</span>`} {
		if !strings.Contains(r.HTML, want) {
			t.Errorf("missing %q in %q", want, r.HTML)
		}
	}
	if Body("only $5 and $6", opts()).HasMath {
		t.Error("prices are not math")
	}
}

func TestExtensions(t *testing.T) {
	r := Body("| a | b |\n|---|---|\n| 1 | 2 |\n\n- [x] done\n\nnote[^1]\n\n[^1]: the note\n\n~~gone~~ 中文**强调**中文\n\n## Hello World", opts())
	for _, want := range []string{"<table>", `type="checkbox"`, "footnote", "<del>", "<strong>强调</strong>", `id="hello-world"`} {
		if !strings.Contains(r.HTML, want) {
			t.Errorf("missing %q in %q", want, r.HTML)
		}
	}
}

func TestPageTheme(t *testing.T) {
	s := Site{Title: "Team <handbook>", Lang: "zh-CN", Home: "/p/h/", Static: "/p/_static/"}
	b := string(Page(s, View{Title: "A & B", Updated: time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC), Fields: []Field{{"tags", []string{"x", "y"}}}, Body: Body("hi $x$", opts())}))
	for _, want := range []string{`<html lang="zh-CN">`, `name="robots" content="noindex"`, "A &amp; B", "Team &lt;handbook&gt;", "2026-12-01", "tags: x, y", "使用 PetalBook 制作", `src="/p/_static/katex.js"`, "prefers-color-scheme:dark", "width=device-width"} {
		if !strings.Contains(b, want) {
			t.Errorf("missing %q", want)
		}
	}
	if strings.Contains(string(Page(s, View{Title: "t", Body: Body("plain", opts())})), "katex") {
		t.Error("katex loaded without math")
	}
	idx := string(Index(Site{Title: "T", ShowFolders: true, Index: true}, []Entry{{"B", "/b", "F"}, {"A", "/a", ""}}))
	if strings.Contains(idx, "noindex") || !strings.Contains(idx, `href="/a"`) || !strings.Contains(idx, `>F<`) {
		t.Errorf("index: %s", idx)
	}
}

// The footer is in the page's language, and links to the report page only where the server gives its address.
func TestFooterLinksToTheReportPage(t *testing.T) {
	const at = "https://notes.example.com/report?page=%2Fp%2Fh%2Fa"
	for lang, want := range map[string][2]string{
		"":      {"<footer>Made with PetalBook", ">Report this page</a>"},
		"en-US": {"<footer>Made with PetalBook", ">Report this page</a>"},
		"zh-CN": {"<footer>使用 PetalBook 制作", ">举报此页面</a>"},
	} {
		s := Site{Title: "T", Lang: lang, Report: at}
		for name, b := range map[string]string{
			"page": string(Page(s, View{Title: "t", Report: at, Body: Body("x", opts())})),
			"list": string(Index(s, nil)),
		} {
			for _, w := range append(want[:], `href="`+at+`"`) {
				if !strings.Contains(b, w) {
					t.Errorf("%s in %q: no %q", name, lang, w)
				}
			}
		}
		if b := string(Page(Site{Lang: lang}, View{Body: Body("x", opts())})); !strings.Contains(b, want[0]+"</footer>") {
			t.Errorf("%q: a page with no report address has more than the plain footer", lang)
		}
	}
}

// A page's own width is a class of the body; the standard column has none.
func TestPageWidthIsAClassOfTheBody(t *testing.T) {
	s := Site{Title: "T", Lang: "en-US"}
	for width, want := range map[string]string{"wide": `<body class="wide">`, "full": `<body class="full">`, "standard": "<body>", "": "<body>", "huge": "<body>"} {
		if b := string(Page(s, View{Title: "t", Width: width, Body: Body("x", opts())})); !strings.Contains(b, want) {
			t.Errorf("width %q: no %q", width, want)
		}
	}
}

func TestStatic(t *testing.T) {
	js, ct, ok := Static("katex.js")
	if !ok || !strings.HasPrefix(ct, "text/javascript") || !strings.Contains(string(js), "katex.render") {
		t.Fatal("katex.js")
	}
	if _, _, ok := Static("../x"); ok {
		t.Error("traversal")
	}
	if _, _, ok := Static("fonts/../katex.min.js"); ok {
		t.Error("traversal in fonts")
	}
	if len(StaticFiles()) < 10 {
		t.Error("fonts missing")
	}
	for _, n := range StaticFiles() {
		if _, _, ok := Static(n); !ok {
			t.Errorf("%s not served", n)
		}
	}
}

// The files a page with math carries go out with the license of KaTeX and of
// its fonts, on a public site and in an export alike.
func TestStaticCarriesTheLicense(t *testing.T) {
	b, ct, ok := Static("katex-license.txt")
	if !ok || !strings.HasPrefix(ct, "text/plain") {
		t.Fatal("no license file")
	}
	for _, want := range []string{"Khan Academy and other contributors", "Design Science", "SIL OPEN FONT LICENSE Version 1.1"} {
		if !strings.Contains(string(b), want) {
			t.Errorf("no %q", want)
		}
	}
	if !slices.Contains(StaticFiles(), "katex-license.txt") {
		t.Error("not among the files a page needs")
	}
}

// On a touch screen the report link is a target of 44 px, as every control of the app is.
func TestFooterLinkIsEasyToTap(t *testing.T) {
	html := string(Page(Site{Title: "T", Lang: "en-US"}, View{Title: "t", Report: "/report", Body: Body("x", opts())}))
	if !strings.Contains(html, "@media (pointer:coarse){footer a{position:relative}footer a:after{") {
		t.Error("the footer's link has no larger tap area on a coarse pointer")
	}
}

func TestCodeThatTouchesHasAGap(t *testing.T) {
	for body, want := range map[string]string{
		"*~~**`a`**~~`b`*":                    `<em><del><strong><code class="gap">a</code></strong></del><code>b</code></em>`,
		"[`a`](https://e.com)`b`":             `<code class="gap">a</code></a><code>b</code>`,
		"[`a`](x.md)**`b`**":                  `<code class="gap">a</code><strong><code>b</code></strong>`,
		"***~~`a`~~**` b`*":                   `<em><strong><del><code class="gap">a</code></del></strong><code> b</code></em>`,
		"**`a`** `b`":                         `<strong><code>a</code></strong> <code>b</code>`,
		"**`a`**，`b`":                         `<strong><code>a</code></strong>，<code>b</code>`,
		"**`a`**\n`b`":                        "<strong><code>a</code></strong><br>\n<code>b</code>",
		"**`a`**\n\n`b`":                      "<p><strong><code>a</code></strong></p>\n<p><code>b</code></p>",
		"**`a`**$x$`b`":                       `<strong><code>a</code></strong><`,
		"**`a`**![i](https://e.com/i.png)`b`": `<strong><code>a</code></strong><img`,
		"| **`a`** | `b` |\n| --- | --- |\n":  "<th><strong><code>a</code></strong></th>\n<th><code>b</code></th>",
		"**`a`**[^1]`b`\n\n[^1]: `c`":         `<strong><code>a</code></strong><sup`,
	} {
		if got := Body(body, opts()).HTML; !strings.Contains(got, want) {
			t.Errorf("%q: got %q, want %q in it", body, got, want)
		}
	}
}

func TestCalloutsOfGitHub(t *testing.T) {
	for _, c := range []struct{ body, want string }{
		{"> [!NOTE]\n> Read **this**.", `<blockquote class="alert note">` + "<p>Read <strong>this</strong>.</p>\n</blockquote>"},
		{"> [!warning]\n>\n> a", `<blockquote class="alert warning">` + "<p>a</p>\n</blockquote>"},
		{"> [!TIP]\n> - a", `<blockquote class="alert tip">` + "<ul>\n<li>a</li>\n</ul>\n</blockquote>"},
		{"> [!NOTE] a", "<blockquote>\n<p>[!NOTE] a</p>\n</blockquote>"},
		{"> [!INFO]\n> a", "<blockquote>\n<p>[!INFO]<br>\na</p>\n</blockquote>"},
		{"> \\[!NOTE]\n> a", "<blockquote>\n<p>[!NOTE]<br>\na</p>\n</blockquote>"},
		{"[!NOTE]\na", "<p>[!NOTE]<br>\na</p>"},
	} {
		if got := strings.TrimSpace(Body(c.body, opts()).HTML); got != c.want {
			t.Errorf("%q:\n%s\nwant\n%s", c.body, got, c.want)
		}
	}
}

// A page carries its style with it, so that of the callouts is only in a page that has one.
func TestOnlyAPageWithACalloutHasTheStyleForIt(t *testing.T) {
	page := func(body string) string { return string(Page(Site{}, View{Body: Body(body, opts())})) }
	if got := page("> [!NOTE]\n> a"); !strings.Contains(got, ".alert.note") {
		t.Error("a callout without its style")
	}
	if got := page("> a\n\n[!NOTE]"); strings.Contains(got, ".alert") {
		t.Error("the style of callouts in a page without one")
	}
}
