package export

import (
	"fmt"
	"hash/fnv"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/internal/links"
)

func testHider(open map[string]string) Hider {
	return Hider{
		Page: func(p, _ string) string { return open[p] },
		Own: func(host string) bool {
			return strings.TrimSuffix(host, ".") == "app.test" || host == "www.acme.test:8443"
		},
		File: func(rel string) bool { return strings.HasSuffix(rel, ".png") },
		Code: func(s string) string { f := fnv.New32a(); f.Write([]byte(s)); return fmt.Sprintf("c%08x", f.Sum32()) },
	}
}

func TestHiderReplacesEveryTargetInTheSpace(t *testing.T) {
	h := testHider(map[string]string{"Open/Read me.md": "01JD3K8Q7Z"})
	code := func(s string) string { return h.Code(s) }
	secret := "hidden:" + code("page\x00HR/Layoffs.md")
	for name, c := range map[string]struct{ in, want string }{
		"a page":              {`See [the plan](../Layoffs.md "01JAAAAAAA") now`, `See [the plan](` + secret + `) now`},
		"rooted":              {`[x](/HR/Layoffs.md)`, `[x](` + secret + `)`},
		"anchor of a hidden":  {`[x](../Layoffs.md#who-goes)`, `[x](hidden:` + code("page\x00HR/Layoffs.md\x00who-goes") + `)`},
		"its own words":       {`[x](../Layoffs.md "words")`, `[x](` + secret + ` "words")`},
		"angle brackets":      {`[x](<../Layoffs.md>)`, `[x](` + secret + `)`},
		"encoded":             {`[x](..%2FLayoffs.md)`, `[x](` + secret + `)`},
		"one that opens":      {`[x](<../../Open/Read me.md#a b> "01JD3K8Q7Z")`, `[x](hidden:` + code("page\x00Open/Read me.md\x00a%20b") + `#a%20b "01JD3K8Q7Z")`},
		"opens, had no id":    {`[x](../../Open/Read%20me.md)`, `[x](hidden:` + code("page\x00Open/Read me.md") + ` "01JD3K8Q7Z")`},
		"a definition":        {"[x][r]\n\n[r]: ../Layoffs.md \"01JAAAAAAA\"\n", "[x][r]\n\n[r]: " + secret + "\n"},
		"an unused one":       {"text\n\n[r]: ../Layoffs.md\n", "text\n\n[r]: " + secret + "\n"},
		"an attachment":       {`![a](../../assets/01JX/a%20b.png)`, `![a](/assets/01JX/a%20b.png)`},
		"a rooted attachment": {`![a](/assets/01JX/a.pdf#page=3)`, `![a](/assets/01JX/a.pdf#page=3)`},
		"a file elsewhere":    {`![a](pay.png)`, `![a](/_/` + code("file\x00HR/Plans/pay.png") + `/pay.png)`},
		"a folder":            {`[a](../../HR/v1.Layoffs)`, `[a](hidden:` + code("other\x00../../HR/v1.Layoffs") + `)`},
		"the app's address":   {`[a](/s/01JD3K8Q7Z/p/01JAAAAAAA)`, `[a](hidden:` + code("other\x00/s/01JD3K8Q7Z/p/01JAAAAAAA") + `)`},
		"a file that is gone": {`[a](../Whom.docx)`, `[a](hidden:` + code("other\x00../Whom.docx") + `)`},
		"outside":             {`[a](https://example.com/HR/x.md) <https://x.org> [b](mailto:a@b.c) [c](#here)`, `[a](https://example.com/HR/x.md) <https://x.org> [b](mailto:a@b.c) [c](#here)`},
		"leaves the space":    {`[a](../../../../HR/x.md)`, `[a](hidden:` + code("other\x00../../../../HR/x.md") + `)`},
		"a hidden file":       {`[a](../.git/config)`, `[a](hidden:` + code("other\x00../.git/config") + `)`},
		"code stays":          {"`[a](../Layoffs.md)`\n\n```\n[a](../Layoffs.md)\n```\n", "`[a](../Layoffs.md)`\n\n```\n[a](../Layoffs.md)\n```\n"},
		"a title below":       {"> [x](../Layoffs.md\n> \"01JAAAAAAA\") on\n", "> [x](" + secret + ") on\n"},
		"a quoted definition": {"> [x][r]\n>\n> [r]: ../Layoffs.md\n> \"01JAAAAAAA\"\n", "> [x][r]\n>\n> [r]: " + secret + "\n"},
		"not a title":         {"[x][r]\n\n[r]: ../Layoffs.md\n\n> \"01JAAAAAAA\"\n", "[x][r]\n\n[r]: " + secret + "\n\n> \"01JAAAAAAA\"\n"},
		"html":                {`<a href="../Layoffs.md">x</a>`, `<a href="` + secret + `">x</a>`},
	} {
		if got, _ := h.Targets(c.in, "HR/Plans"); got != c.want {
			t.Errorf("%s\n got %q\nwant %q", name, got, c.want)
		}
	}
}

// An absolute address of the app says as much as the relative one.
func TestHiderHidesTheAppsOwnAddresses(t *testing.T) {
	h := testHider(nil)
	const at = "https://app.test/s/01JD3K8Q7Z/f/Personnel/Layoffs"
	code := func(d string) string { return "hidden:" + h.Code("other\x00"+d) }
	host := func(d string) string { return "[https://app.test/…](" + code(d) + ")" }
	pg := "https://app.test/s/01JD3K8Q7Z/p/01JAAAAAAA"
	for name, c := range map[string]struct{ in, want string }{
		"a link":              {`[x](` + at + `)`, `[x](` + code(at) + `)`},
		"in brackets":         {`[x](<` + at + `> "t")`, `[x](` + code(at) + ` "t")`},
		"an image":            {`![x](` + at + `)`, `![x](` + code(at) + `)`},
		"a definition":        {"[x]\n\n[x]: " + at + "\n", "[x]\n\n[x]: " + code(at) + "\n"},
		"no scheme":           {`[x](//app.test/s/1/f/HR)`, `[x](` + code("//app.test/s/1/f/HR") + `)`},
		"one slash":           {`[x](https:/s/1/f/HR)`, `[x](` + code("https:/s/1/f/HR") + `)`},
		"written oddly":       {`[x](HTTPS://me@APP.test./s/1/f/HR)`, `[x](` + code("HTTPS://me@APP.test./s/1/f/HR") + `)`},
		"escaped":             {`[x](https&#58;//app.test/s/1/f/H\_R)`, `[x](` + code("https://app.test/s/1/f/H_R") + `)`},
		"an organization's":   {`[x](https://www.acme.test:8443/s/1/f/HR)`, `[x](` + code("https://www.acme.test:8443/s/1/f/HR") + `)`},
		"an autolink":         {`a <` + at + `> b`, `a ` + host(at) + ` b`},
		"bare":                {`See ` + at + `.`, `See ` + host(at) + `.`},
		"bare, bold":          {`**` + at + `** and`, `**` + host(at) + `** and`},
		"bare, in brackets":   {`(` + at + `) and`, `(` + host(at) + `) and`},
		"bare, escaped":       {`https\://app.test/s/1/f/H\_R b`, host("https://app.test/s/1/f/H_R") + ` b`},
		"bare www":            {`www.acme.test:8443/s/1/f/HR b`, `[http://www.acme.test:8443/…](` + code("http://www.acme.test:8443/s/1/f/HR") + `) b`},
		"a page, then words":  {`见` + pg + `，然后`, `见` + host(pg) + `，然后`},
		"a table":             {"| a | b |\n|---|---|\n|" + at + "|b|\n", "| a | b |\n|---|---|\n|" + host(at) + "|b|\n"},
		"the text of a link":  {`[` + at + `](https://example.com)`, `[https://app.test/…](https://example.com)`},
		"text and address":    {`[` + at + `](` + at + `)`, `[https://app.test/…](` + code(at) + `)`},
		"a title":             {`[x](https://example.com "` + at + `")`, `[x](https://example.com "https://app.test/…")`},
		"html":                {`<a href="` + at + `">x</a>`, `<a href="` + code(at) + `">x</a>`},
		"text in html":        {"<div>\n" + at + "\n</div>\n", "<div>\nhttps://app.test/…\n</div>\n"},
		"code stays":          {"`" + at + "`\n\n    " + at + "\n", "`" + at + "`\n\n    " + at + "\n"},
		"a link to a page":    {`[x](https://app.test/l/01JD3K8Q7Z#key) https://app.test/l/01JD3K8Q7Z#key`, `[x](https://app.test/l/01JD3K8Q7Z#key) https://app.test/l/01JD3K8Q7Z#key`},
		"a public page":       {`<https://app.test/p/acme/intro>`, `<https://app.test/p/acme/intro>`},
		"out of a link again": {`[x](https://app.test/l/../s/1/f/HR)`, `[x](` + code("https://app.test/l/../s/1/f/HR") + `)`},
		"the app itself":      {`https://app.test and https://app.test/`, `https://app.test and https://app.test/`},
		"another host":        {`https://app.test.example.com/s/1/f/x [x](https://app.test:81/s/1)`, `https://app.test.example.com/s/1/f/x [x](https://app.test:81/s/1)`},
	} {
		if got, _ := h.Targets(c.in, "HR/Plans"); got != c.want {
			t.Errorf("%s\n got %q\nwant %q", name, got, c.want)
		}
	}
	h.Own = nil
	if got, _ := h.Targets(at, ""); got != at {
		t.Error("without a host of its own", got)
	}
}

// Raw HTML names a place in more than its links.
func TestHiderReadsTheWholeOfRawHTML(t *testing.T) {
	h := testHider(nil)
	for name, in := range map[string]string{
		"an object":       `<object data="SECRET/x.pdf"></object>`,
		"unquoted":        `a <object data=SECRET/x.pdf> b`,
		"a form":          `<form action='SECRET/x.md'>`,
		"a style":         `<p style="background: url(SECRET/x.png)">hi</p>`,
		"a quoted style":  `<p style="background: url('SECRET/x.png')">hi</p>`,
		"a style sheet":   "<style>\np { background: url( \"SECRET/x.png\" ) }\n</style>\n",
		"a comment":       "a <!-- SECRET/x.md --> b",
		"a comment block": "<!-- see\n\nSECRET -->\n\nafter\n",
		"a quoted one":    "> <!-- see\n> SECRET\n> -->\n>\n> after\n",
		"an open one":     "before\n\n<!-- SECRET\n\nSECRET",
	} {
		got, files := h.Targets(in, "SECRET")
		if strings.Contains(got, "SECRET") || len(files) != 0 || got == "" {
			t.Errorf("%s: %q %v", name, got, files)
		}
		for _, w := range []string{"before", "after"} {
			if strings.Contains(in, w) != strings.Contains(got, w) {
				t.Errorf("%s: %q is lost: %q", name, w, got)
			}
		}
	}
	// Words that look like it, and samples of it, are words.
	for _, in := range []string{"the data = SECRET is, url(x)", "`<!-- a -->`", "```html\n<!-- a --> <a href=\"../x.md\">\n```\n"} {
		if got, _ := h.Targets(in, "F"); got != in {
			t.Errorf("%q became %q", in, got)
		}
	}
}

// Where code begins and ends is for the parser to say: no text around it is lost, and its pictures are found.
func TestHiderKeepsTheTextAroundCode(t *testing.T) {
	h := testHider(nil)
	hid := "hidden:" + h.Code("page\x00x.md")
	for name, c := range map[string]struct{ in, want string }{
		"a fence in an item":  {"- ```\n  [c](../x.md)\n  ```\n\nSee [a](../x.md).\n\n![p](/assets/1/p.png)\n", "- ```\n  [c](../x.md)\n  ```\n\nSee [a](" + hid + ").\n\n![p](/assets/1/p.png)\n"},
		"in a quote":          {"> ~~~\n> [c](../x.md)\n> ~~~\n\nSee [a](../x.md).\n", "> ~~~\n> [c](../x.md)\n> ~~~\n\nSee [a](" + hid + ").\n"},
		"a span on two lines": {"a `b [c](../x.md)\nd` e [a](../x.md) f `g` [b](../x.md)\n", "a `b [c](../x.md)\nd` e [a](" + hid + ") f `g` [b](" + hid + ")\n"},
		"ticks alone":         {"a ` b [a](../x.md)\n\nc ` [b](../x.md)\n", "a ` b [a](" + hid + ")\n\nc ` [b](" + hid + ")\n"},
		"an open fence":       {"[a](../x.md)\n\n```\n[c](../x.md)", "[a](" + hid + ")\n\n```\n[c](../x.md)"},
		"a long fence":        {"````\n```\n[c](../x.md)\n````\n[a](../x.md)", "````\n```\n[c](../x.md)\n````\n[a](" + hid + ")"},
		"on the next line":    {"> [a](\n> ../x.md) b", "> [a](\n> " + hid + ") b"},
		"a definition there":  {"- [a]\n\n  [a]:\n    ../x.md\n", "- [a]\n\n  [a]:\n    " + hid + "\n"},
	} {
		got, files := h.Targets(c.in, "F")
		if got != c.want {
			t.Errorf("%s\n got %q\nwant %q", name, got, c.want)
		}
		if strings.Contains(c.in, "![p]") && files["assets/1/p.png"] == "" {
			t.Errorf("%s: the picture is not among the files", name)
		}
	}
}

func TestHiderSaysWhichFilesThePageUses(t *testing.T) {
	h := testHider(nil)
	_, files := h.Targets("![a](/assets/01JX/a.png) ![b](<my pay.png>) `![c](/assets/01JX/c.png)`", "HR")
	pay := h.FileAddress("HR/my pay.png")
	if len(files) != 2 || files["assets/01JX/a.png"] != "assets/01JX/a.png" || files[pay] != "HR/my pay.png" || strings.Contains(pay, "HR") {
		t.Fatalf("%v", files)
	}
}

// Whatever the text is, no destination in it names the folder.
func FuzzHiderLeavesNoTarget(f *testing.F) {
	for _, s := range []string{
		"[a](SECRET/x.md)", "[a](\nSECRET/x.md\n'01JAAAAAAA')", "> [a](\n> SECRET/x.md)", "[a](<SECRET/x y.md> \"t\")", "![a [b](SECRET/x.md)](SECRET/y.png)",
		"[a]: <SECRET/x.md>\n'01JAAAAAAA'", "[a]:\n  SECRET/x.md\n\n[a]", "- [a]:\n  SECRET/x.md", "| a |\n|---|\n| [a](SECRET/x.md) |", "[a`](SECRET/x.md)`", "[^1]: [a](SECRET/x.md)\n\nx[^1]",
		"[a](&#83;ECRET/x.md)", "\\[a](SECRET/x.md) [b\\](SECRET/x.md)](SECRET/z.md)", "~~~\n[a](SECRET/x.md)", "\t[a](SECRET/x.md)\n- \t[a](SECRET/x.md)", "[SECRET:a](SECRET:/x.md)",
		"<https://app.test/SECRET>", "https://app.test/SECRET/x", "[https://app.test/SECRET](https://app.test/SECRET 'https://app.test/SECRET')", "- ```\n  a\n  ```\n[a](SECRET/x.md)", "`a\nb` [a](SECRET/x.md)",
		"<!-- a\n[a](SECRET/x.md) --> [b](SECRET/x.md)", "|a|\n|-|\n|https://app.test/SECRET|", "[^a]: [b]: SECRET/x.md", "[a](<SECRET/x<y> 't')", "|a|\n|-|\n|b|<!-- c -->|", "&#104;ttps://app.test/SECRET",
	} {
		f.Add(s)
	}
	h := testHider(nil)
	f.Fuzz(func(t *testing.T, body string) {
		if len(body) > 4096 {
			return
		}
		out, files := h.Targets(body, "SECRET/Deep")
		for _, d := range links2(out) {
			if !h.safe(d, files) {
				t.Fatalf("%q\n-> %q\nhas %q", body, out, d)
			}
		}
		if e := h.written(out, links.Look(out), nil); len(e) != 0 {
			t.Fatalf("%q\n-> %q\nhas %v", body, out, e)
		}
	})
}

// Where a limit of the parser makes text of what the reader's editor takes for a
// definition or a comment, nothing of the text is given.
func TestHiderGivesNothingItCannotRead(t *testing.T) {
	h := testHider(nil)
	deep := strings.Repeat("> ", 200)
	for name, in := range map[string]string{
		"a definition": deep + "[a]: SECRET/x.md",
		"a comment":    deep + "<!-- SECRET -->",
		"a deep note":  deep + "[^b]: [a]: SECRET/x.md",
		"definitions":  strings.Repeat("[a]: SECRET/x.md\n", 6000),
		"footnotes":    strings.Repeat("[^a]: x\n\n", 2500) + "[^b]:\n    [a]: SECRET/x.md",
		"a table":      strings.Repeat("|a", 2000) + "\n" + strings.Repeat("|-", 2000) + "\n" + strings.Repeat("|[a](SECRET/x.md)\n", 2000),
	} {
		if out, files := h.Targets("words\n\n"+in, "F"); strings.Contains(out, "SECRET") || len(files) != 0 {
			t.Errorf("%s: %d bytes with the target", name, len(out))
		}
	}
}

// What the page does not show is in the file all the same.
func TestHiderReadsWhatIsNotShown(t *testing.T) {
	h := testHider(nil)
	page, odd := "hidden:"+h.Code("page\x00F/SECRET/x.md"), "hidden:"+h.Code("page\x00F/SECRET/x<y.md")
	comment := "hidden:" + h.Code("comment\x00SECRET")
	table := "|a|\n|-|\n|x|"
	for _, c := range []struct{ in, want string }{
		// Footnotes that no mark leads to.
		{"[^b]: [a]: SECRET/x.md", "[^b]: [a]: " + page},
		{"[^b]:\n    [a]: SECRET/x.md", "[^b]:\n    [a]: " + page},
		{"[^b]: [a]\n\n    [a]: SECRET/x.md \"01JAAAAAAA\"", "[^b]: [a]\n\n    [a]: " + page},
		{"[^b]: <!-- SECRET -->", "[^b]: <!-- " + comment + " -->"},
		{"x[^b]\n\n[^b]: a\n\n[^b]: <!-- SECRET -->", "x[^b]\n\n[^b]: a\n\n[^b]: <!-- " + comment + " -->"},
		{"x[^b]\n\n[^b]: [^c]: <!-- SECRET -->", "x[^b]\n\n[^b]: [^c]: <!-- " + comment + " -->"},
		// Addresses that are none for the "<" in them.
		{"[a](<SECRET/x<y.md>)", "[a](" + odd + ")"},
		{"![a](<SECRET/x<y.md>) b", "![a](" + odd + ") b"},
		{"> [a](\n> <SECRET/x<y.md>\n> \"01JAAAAAAA\") b", "> [a](\n> " + odd + ") b"},
		{"[a](<SECRET/x<y.md>)\n\n[a]: SECRET/x.md", "[a](" + odd + ")\n\n[a]: " + page},
		{"[a](<SECRET/`x<y`.md>)", "[a](hidden:" + h.Code("page\x00F/SECRET/`x<y`.md") + ")"},
		{"[a](<https://example.com/x<y>) and a < b", "[a](<https://example.com/x<y>) and a < b"},
		// Cells after the last column.
		{table + "<!-- SECRET -->|\n|y|", "|a|\n|-|\n|x\n|y|"},
		{table + "<object data=SECRET/x>|\n|y|", "|a|\n|-|\n|x\n|y|"},
		{table + "words|\n|y|", table + "words|\n|y|"},
	} {
		if got, files := h.Targets(c.in, "F"); got != c.want || len(files) != 0 {
			t.Errorf("%q\n got %q\nwant %q", c.in, got, c.want)
		}
	}
}

func links2(body string) []string {
	var out []string
	for _, d := range links.Look(body).Dests {
		out = append(out, d.Dest)
	}
	return out
}

// A text made to be slow is not, and one with many odd links keeps its other paragraphs.
func TestHiderBounds(t *testing.T) {
	h := testHider(nil)
	for _, unit := range []string{"[a](../x.md 'q ", "](", "`a](x.md)``b", "[a]: ../x.md\n", "<a href=../x.md>", "![a](x.png)\n\n", "https://", "https://app.test/s/x", "https://app.test/s/x)", "https://app.test/s/01JD3K8Q7Z/p/01JAAAAAAA。", ")", "https://app.test/f ", "&amp;https://app.test/f ",
		"<!-- ", "<!-- -->", "`a\n", "- ```\n", "url(", "> [a](\n> x.md)\n", "| https://app.test/f |\n|---|\n", "[a\\](SECRET/x.md) [b](\nSECRET/x.md\n'01JAAAAAAA')\n\n"} {
		body := strings.Repeat(unit, 100_000/len(unit))
		start := time.Now()
		h.Targets(body, "F")
		if d := time.Since(start); d > slower*5*time.Second {
			t.Errorf("%q took %v", unit, d)
		}
	}
	for _, in := range []string{strings.Repeat("[a]: b\n", 4999) + strings.Repeat("a\n", 200_000), "[a]: b\n'" + strings.Repeat("a\n", 200_000) + "'",
		"|a|\n|-|\n" + strings.Repeat("|a|<b>|\n", 50_000)} {
		start := time.Now()
		h.Targets(in, "F")
		if d := time.Since(start); d > slower*3*time.Second {
			t.Errorf("%.30q took %v", in, d)
		}
	}
	out, _ := h.Targets("keep\n\n"+strings.Repeat("[a](&#x2e;./SECRET/x.md \"01JAAAAAAA\")\n\n", 30)+"and this", "F")
	if strings.Contains(out, "SECRET") || !strings.HasPrefix(out, "keep\n") || !strings.HasSuffix(out, "and this") {
		t.Fatalf("%q", out)
	}
}
