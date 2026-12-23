package publish

import (
	"net/url"
	"regexp"
	"slices"
	"strings"
	"testing"
)

func TestNoticeKeepsItsSmallMarkdown(t *testing.T) {
	r := Notice("# Title\n\n## Part\n\nA **bold** and *it* `x<y` line\nnext \\*not\\* &amp; more\n\n- one\n- two\n  1. deep\n\n3. c\n", NoticeOptions{})
	want := "<h2>Title</h2>\n<h3>Part</h3>\n<p>A <strong>bold</strong> and <em>it</em> <code>x&lt;y</code> line<br>\nnext *not* &amp; more</p>\n" +
		"<ul>\n<li>one</li>\n<li>two<ol>\n<li>deep</li>\n</ol>\n</li>\n</ul>\n<ol start=\"3\">\n<li>c</li>\n</ol>\n"
	if r.HTML != want {
		t.Errorf("HTML:\n%q\nwant\n%q", r.HTML, want)
	}
	text := "Title\n\nPart\n\nA bold and it x<y line\nnext *not* & more\n\n- one\n- two\n  1. deep\n\n3. c"
	if r.Text != text {
		t.Errorf("text:\n%q\nwant\n%q", r.Text, text)
	}
	if len(r.Problems) != 0 || len(r.Hosts) != 0 {
		t.Errorf("problems %v, hosts %v", r.Problems, r.Hosts)
	}
}

func TestNoticeLinks(t *testing.T) {
	r := Notice("[the notes](https://Example.com/n?a=1&b=2) [settings](/settings) [us](mailto:help@example.org) https://status.example.net/ [example.com](https://evil.test/x)", NoticeOptions{})
	for _, want := range []string{
		`<a href="https://Example.com/n?a=1&amp;b=2">the notes</a> (example.com)`,
		`<a href="/settings">settings</a> `,
		`<a href="mailto:help@example.org">us</a> (example.org)`,
		`<a href="https://status.example.net/">https://status.example.net/</a> `,
		`<a href="https://evil.test/x">example.com</a> (evil.test)`,
	} {
		if !strings.Contains(r.HTML, want) {
			t.Errorf("no %q in %q", want, r.HTML)
		}
	}
	for _, want := range []string{"the notes (https://Example.com/n?a=1&b=2)", "settings (/settings)", "us (mailto:help@example.org)", "example.com (https://evil.test/x)"} {
		if !strings.Contains(r.Text, want) {
			t.Errorf("no %q in %q", want, r.Text)
		}
	}
	if want := []string{"evil.test", "example.com", "example.org", "status.example.net"}; !slices.Equal(r.Hosts, want) {
		t.Errorf("hosts %v", r.Hosts)
	}
	if len(r.Problems) != 0 {
		t.Errorf("problems %v", r.Problems)
	}
	if r := Notice("[settings](/settings)", NoticeOptions{Base: "https://notes.test"}); r.HTML != "<p><a href=\"https://notes.test/settings\">settings</a></p>\n" || r.Text != "settings (https://notes.test/settings)" {
		t.Errorf("with a base: %q %q", r.HTML, r.Text)
	}
}

func TestNoticeNamesWhatItDrops(t *testing.T) {
	for body, code := range map[string]string{
		"<script>alert(1)</script>":            NoticeMarkup,
		"a <b>b</b>":                           NoticeMarkup,
		"![x](https://example.com/x.png)":      NoticeMarkup,
		"|a|\n|-|\n|b|":                        NoticeMarkup,
		"note[^1]\n\n[^1]: foot":               NoticeMarkup,
		"$$\nx^2\n$$":                          NoticeMarkup,
		"and $x^2$ here":                       NoticeMarkup,
		"> quoted":                             NoticeMarkup,
		"```\ncode\n```":                       NoticeMarkup,
		"### deep":                             NoticeMarkup,
		"~~gone~~":                             NoticeMarkup,
		"- [ ] task":                           NoticeMarkup,
		"---":                                  NoticeMarkup,
		"[x](javascript:alert(1))":             NoticeLink,
		"[x](http://example.com)":              NoticeLink,
		"[x](//example.com)":                   NoticeLink,
		"[x](/\\example.com)":                  NoticeLink,
		"[x](other.md)":                        NoticeLink,
		"[x](data:text/html,hi)":               NoticeLink,
		"[x](https://user@example.com/)":       NoticeLink,
		"[x](https://exаmple.com/)":            NoticeLink, // a Cyrillic а
		"[x](https://)":                        NoticeLink,
		"[x](mailto:nobody)":                   NoticeLink,
		"<javascript:alert(1)>":                NoticeLink,
		"[x](&#x6A;avascript:alert(1))":        NoticeLink,
		"see http://example.com for the notes": NoticeLink,
	} {
		r := Notice(body, NoticeOptions{})
		if !slices.ContainsFunc(r.Problems, func(p NoticeProblem) bool { return p.Code == code }) {
			t.Errorf("%q: problems %v, want %s (%q)", body, r.Problems, code, r.HTML)
		}
		onlyNoticeElements(t, body, r.HTML)
	}
	if r := Notice("It costs $5 and $6.", NoticeOptions{}); len(r.Problems) != 0 || r.Text != "It costs $5 and $6." {
		t.Errorf("money: %v %q", r.Problems, r.Text)
	}
}

var noticeTag = regexp.MustCompile(`^<(/?(p|h2|h3|strong|em|ul|ol|li|code|a)>|br>|ol start="[0-9]+">|a href="([^"<>]*)">)`)

// onlyNoticeElements holds the HTML to the elements an announcement has, and
// its links to the addresses it may lead to.
func onlyNoticeElements(t *testing.T, body, out string) {
	t.Helper()
	for i := 0; i < len(out); i++ {
		switch out[i] {
		case '<':
			m := noticeTag.FindStringSubmatch(out[i:])
			if m == nil {
				t.Fatalf("%q: an element that is not allowed at %q", body, out[i:min(len(out), i+60)])
			}
			if strings.HasPrefix(m[0], "<a href=") {
				href := strings.ReplaceAll(m[3], "&amp;", "&")
				lower := strings.ToLower(href)
				switch {
				case strings.HasPrefix(href, "/") && !strings.HasPrefix(href, "//") && !strings.HasPrefix(href, "/\\"):
				case strings.HasPrefix(lower, "mailto:"):
				case strings.HasPrefix(lower, "https://"):
					if u, err := url.Parse(href); err != nil || u.User != nil || u.Host == "" {
						t.Fatalf("%q: a link to %q", body, href)
					}
				default:
					t.Fatalf("%q: a link to %q", body, href)
				}
			}
			i += len(m[0]) - 1
		case '>', '"':
			// Text is escaped: these only close what was matched above.
			if out[i] == '>' {
				t.Fatalf("%q: a bare > in %q", body, out)
			}
		}
	}
}

func FuzzNotice(f *testing.F) {
	for _, s := range []string{
		"# a\n\n**b** [c](https://d.test) <e> ![f](g) `h`", "[x](javascript:alert(1))", "<a href=x onclick=y>", "[\"><script>](https://a.test/\"><script>)",
		"- [ ] a\n\n|b|\n|-|\n\n$$\nc\n$$\n\n[^1]: d[^1]", "<http://a.test> <a@b.test> www.a.test", "\\<b> &lt;i&gt; &#60;u>", "> ```\n> <x>\n",
	} {
		f.Add(s)
	}
	f.Fuzz(func(t *testing.T, body string) {
		r := Notice(body, NoticeOptions{Base: "https://notes.test"})
		onlyNoticeElements(t, body, r.HTML)
	})
}

// A mail link's parameters can name people nobody sees (cc, bcc), and a path
// with dot segments can be read as another site's once it is normalized.
func TestNoticeRefusesHiddenRecipientsAndDotPaths(t *testing.T) {
	for _, dest := range []string{
		"mailto:a@example.org?cc=x@evil.test", "mailto:a@example.org?bcc=x@evil.test", "mailto:a@example.org?subject=hi",
		"/.//evil.test", "/./x", "//evil.test", "/a/..//evil.test", "/%2e//evil.test", "/a/%2E%2e//evil.test",
	} {
		r := Notice("[x]("+dest+")", NoticeOptions{})
		if len(r.Problems) != 1 || r.Problems[0].Code != NoticeLink || strings.Contains(r.HTML, "<a") {
			t.Errorf("%q: %v %q", dest, r.Problems, r.HTML)
		}
	}
	for _, dest := range []string{"/a.b/c", "/search?q=../x", "/x#./y"} {
		if r := Notice("[x]("+dest+")", NoticeOptions{}); len(r.Problems) != 0 {
			t.Errorf("%q: %v", dest, r.Problems)
		}
	}
}

// Deeply nested lists cost more than their length to read: the depth is capped
// before they are parsed.
func TestNoticeCapsTheDepthOfLists(t *testing.T) {
	var indented strings.Builder
	for i := range 90 {
		indented.WriteString(strings.Repeat(" ", 2*i) + "- a\n")
	}
	for name, body := range map[string]string{
		"on one line": strings.Repeat("- ", 2500) + "a",
		"by indent":   indented.String(),
		"quotations":  strings.Repeat(">", 5000) + " a",
		"ordered":     strings.Repeat("1. ", 1600) + "a",
	} {
		r := Notice(body, NoticeOptions{})
		depth, most := 0, 0
		for _, tag := range regexp.MustCompile(`</?[uo]l`).FindAllString(r.HTML, -1) {
			if strings.HasPrefix(tag, "</") {
				depth--
			} else {
				depth++
				most = max(most, depth)
			}
		}
		if most > 12 || !slices.ContainsFunc(r.Problems, func(p NoticeProblem) bool { return p.Code == NoticeMarkup }) {
			t.Errorf("%s: %d levels, problems %v", name, most, r.Problems)
		}
	}
	if r := Notice("- a\n  - b\n    - c\n      - d\n", NoticeOptions{}); len(r.Problems) != 0 {
		t.Errorf("four levels: %v", r.Problems)
	}
}
