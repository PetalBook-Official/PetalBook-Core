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
		"anchor of a hidden":  {`[x](../Layoffs.md#who-goes)`, `[x](` + secret + `)`},
		"its own words":       {`[x](../Layoffs.md "words")`, `[x](` + secret + ` "words")`},
		"angle brackets":      {`[x](<../Layoffs.md>)`, `[x](` + secret + `)`},
		"encoded":             {`[x](..%2FLayoffs.md)`, `[x](` + secret + `)`},
		"one that opens":      {`[x](<../../Open/Read me.md#a b> "01JD3K8Q7Z")`, `[x](hidden:` + code("page\x00Open/Read me.md") + `#a%20b "01JD3K8Q7Z")`},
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
		"html":                {`<a href="../Layoffs.md">x</a>`, `<a href="` + secret + `">x</a>`},
	} {
		if got, _ := h.Targets(c.in, "HR/Plans"); got != c.want {
			t.Errorf("%s\n got %q\nwant %q", name, got, c.want)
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
	})
}

func links2(body string) []string {
	var out []string
	for _, d := range links.Dests(body) {
		out = append(out, d.Dest)
	}
	return out
}

// A text made to be slow is not, and one with many odd links keeps its other paragraphs.
func TestHiderBounds(t *testing.T) {
	h := testHider(nil)
	for _, unit := range []string{"[a](../x.md 'q ", "](", "`a](x.md)``b", "[a]: ../x.md\n", "<a href=../x.md>", "![a](x.png)\n\n", "[a\\](SECRET/x.md) [b](\nSECRET/x.md\n'01JAAAAAAA')\n\n"} {
		body := strings.Repeat(unit, 200_000/len(unit))
		start := time.Now()
		h.Targets(body, "F")
		if d := time.Since(start); d > 5*time.Second {
			t.Errorf("%q took %v", unit, d)
		}
	}
	out, _ := h.Targets("keep\n\n"+strings.Repeat("[a](&#x2e;./SECRET/x.md \"01JAAAAAAA\")\n\n", 30)+"and this", "F")
	if strings.Contains(out, "SECRET") || !strings.HasPrefix(out, "keep\n") || !strings.HasSuffix(out, "and this") {
		t.Fatalf("%q", out)
	}
}
