package export

import (
	"errors"
	"strings"
	"testing"
)

const backFolder = "HR/Plans"

func backHider() Hider { return testHider(map[string]string{"Open/Read me.md": "01JD3K8Q7Z"}) }

// back types on a page: change gets the text as it was given.
func back(t *testing.T, base string, change func(given string) string, others ...string) (string, error) {
	t.Helper()
	h := backHider()
	given, _ := h.Targets(base, backFolder)
	for _, s := range []string{"Layoffs", "01JAAAAAAA", "SECRET"} {
		if strings.Contains(given, s) {
			t.Fatalf("the text given names %s: %s", s, given)
		}
	}
	return h.Back(Typed{Body: change(given), Folder: backFolder, Base: base, Others: others,
		Uploads: func(rel string) bool { return strings.HasPrefix(rel, "assets/01JPAGE000/") }})
}

func replace(old, new string) func(string) string {
	return func(s string) string { return strings.ReplaceAll(s, old, new) }
}

const backPage = `# Plan

See [the plan](../Layoffs.md "01JAAAAAAA") and [a part](../Layoffs.md#who "01JAAAAAAA").
Also [open](<../../Open/Read me.md#a b> "01JD3K8Q7Z"), ![a](../../assets/01JX/a%20b.png) and ![p](pay.png).

> [x](../Layoffs.md
> "01JAAAAAAA") quoted

At https://app.test/s/01JD3K8Q7Z/f/SECRET now.

<!-- SECRET words -->

<a href="../Layoffs.md">x</a> <img srcset="SECRET.png 2x">

[x][r] and [gone](../SECRET.docx)

[r]: ../Layoffs.md "01JAAAAAAA"
`

func TestBackKeepsWhatWasLeftAlone(t *testing.T) {
	for name, change := range map[string]func(string) string{
		"nothing":        func(s string) string { return s },
		"a line more":    func(s string) string { return s + "\nMore.\n" },
		"the first line": replace("# Plan", "# Our plan"),
	} {
		got, err := back(t, backPage, change)
		if want := change(backPage); err != nil || got != want {
			t.Errorf("%s: %v\n%s", name, err, got)
		}
	}
}

func TestBackPutsTargetsBackWhereverTheyAreNow(t *testing.T) {
	got, err := back(t, backPage, func(s string) string {
		// Every line with something in it is another one now.
		lines := strings.Split(s, "\n")
		for i, l := range lines {
			if strings.HasPrefix(l, "See") || strings.HasPrefix(l, "Also") || strings.HasPrefix(l, "At") || strings.HasPrefix(l, "[x][r]") {
				lines[i] = "Now: " + l
			}
			if strings.HasPrefix(l, "<a href") {
				lines[i] = l + " end"
			}
			if strings.HasPrefix(l, "<!--") {
				lines[i] = l + "\nafter it"
			}
		}
		// And a link is copied.
		i := strings.Index(s, "[the plan](")
		return strings.Join(lines, "\n") + "\nAgain " + s[i:i+strings.Index(s[i:], ")")+1] + "\n"
	})
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{
		`Now: See [the plan](../Layoffs.md "01JAAAAAAA") and [a part](../Layoffs.md#who "01JAAAAAAA").`,
		`Now: Also [open](<../../Open/Read me.md#a b> "01JD3K8Q7Z"), ![a](/assets/01JX/a%20b.png) and ![p](pay.png).`,
		"Now: At https://app.test/s/01JD3K8Q7Z/f/SECRET now.",
		"<!-- SECRET words -->\nafter it",
		`<a href="../Layoffs.md">x</a> <img srcset="SECRET.png 2x"> end`,
		"Now: [x][r] and [gone](../SECRET.docx)",
		`[r]: ../Layoffs.md "01JAAAAAAA"`,
		`Again [the plan](../Layoffs.md "01JAAAAAAA")`,
	} {
		if !strings.Contains(got, want) && !strings.Contains(got, strings.Replace(want, "/assets/01JX", "../../assets/01JX", 1)) {
			t.Errorf("missing %s in\n%s", want, got)
		}
	}
	if strings.Contains(got, "hidden:") || strings.Contains(got, "/_/") {
		t.Errorf("a code is left:\n%s", got)
	}
}

func TestBackRefusesWhatWasNotGiven(t *testing.T) {
	code := func(s string) string { return "hidden:" + backHider().Code(s) }
	add := func(more string) func(string) string { return func(s string) string { return s + "\n" + more + "\n" } }
	for name, change := range map[string]func(string) string{
		"an invented code":         add(`[x](hidden:cdeadbeef)`),
		"one of another page":      add(`[x](` + code("page\x00HR/Other.md") + `)`),
		"an invented file":         add(`![x](/_/cdeadbeef/pay.png)`),
		"a file beside the page":   add(`![x](salaries.png)`),
		"one that is not there":    add(`[x](salaries.docx)`),
		"another page's upload":    add(`![x](/assets/01JOTHER00/a.png)`),
		"one by a way around":      add(`![x](/assets/01JPAGE000/../01JOTHER00/a.png)`),
		"an invented one in HTML":  add(`<a href="hidden:cdeadbeef">x</a>`),
		"a file in HTML":           add(`<img src="/_/cdeadbeef/pay.png">`),
		"an invented comment":      add(`<!-- hidden:cdeadbeef -->`),
		"a reference definition":   add("[y]\n\n[y]: hidden:cdeadbeef"),
		"a code pasted in code":    func(s string) string { return s + "\n`" + code("page\x00HR/Layoffs.md") + "` [x](hidden:cdeadbeef)\n" },
		"an address in a link":     add(`[x](<salaries.png>)`),
		"a known one, other place": add("<p style=\"background: url(/_/cdeadbeef/pay.png)\">\n"),
	} {
		if got, err := back(t, backPage, change); !errors.Is(err, ErrReference) {
			t.Errorf("%s: %v\n%s", name, err, got)
		}
	}
}

// Whatever is typed, reading the saved page again tells nothing new: a code in
// words is words, and is not looked up.
func TestBackNeverLooksUpACodeInWords(t *testing.T) {
	code := "hidden:" + backHider().Code("page\x00HR/Layoffs.md")
	for name, more := range map[string]string{
		"code":        "`" + code + "`",
		"a block":     "```\n[x](" + code + ")\n```",
		"words":       "see " + code + " there",
		"escaped":     `\[x](` + code + `)`,
		"a comment":   "`<!-- " + code + " -->`",
		"in a title":  `[x](https://example.com "` + code + `")`,
		"link text":   "[" + code + "](https://example.com)",
		"a long line": "x](" + code + ")",
	} {
		got, err := back(t, backPage, func(s string) string { return s + "\n" + more + "\n" })
		if err != nil {
			continue
		}
		h := backHider()
		if seen, _ := h.Targets(got, backFolder); strings.Contains(seen, "Layoffs") {
			t.Errorf("%s: %s", name, seen)
		}
	}
}

func TestBackAllowsWhatAnyoneMayWrite(t *testing.T) {
	for name, more := range map[string]string{
		"outside":        `[x](https://example.com/HR/x.md) <https://x.org> [b](mailto:a@b.c) [c](#here)`,
		"an upload":      `![x](/assets/01JPAGE000/new.png)`,
		"a used file":    `![x](../../assets/01JX/a%20b.png)`,
		"a page":         `[x](../Something.md)`,
		"the app":        `https://app.test/s/01JD3K8Q7Z/p/01JBBBBBBB`,
		"a comment":      `<!-- mine -->`,
		"code":           "`[a](../x.png)`",
		"a hidden: word": "This is hidden: from view",
	} {
		got, err := back(t, backPage, func(s string) string { return s + "\n" + more + "\n" })
		if err != nil || got != backPage+"\n"+more+"\n" {
			t.Errorf("%s: %v\n%s", name, err, got)
		}
	}
}

// A fence around a link makes words of it, and words are shown: the target must
// not be among them.
func TestBackDoesNotShowATargetAsCode(t *testing.T) {
	h := backHider()
	for _, body := range []string{
		"```\n[x](../Layoffs.md)\n```\n", "[x](../Layoffs.md)\n\n```\nend\n", "```\n\n[x](../Layoffs.md)\n\nend\n", "`[x](../Layoffs.md)`\n", "    [x](../Layoffs.md)\n",
	} {
		given, _ := h.Targets("[x](../Layoffs.md)\n\nend\n", backFolder)
		code := given[:strings.Index(given, "\n")]
		got, err := back(t, "[x](../Layoffs.md)\n\nend\n", func(string) string { return strings.ReplaceAll(body, "[x](../Layoffs.md)", code) })
		seen, _ := h.Targets(got, backFolder)
		if err != nil || strings.Contains(seen, "Layoffs") {
			t.Errorf("%q: %v %q", body, err, got)
		}
	}
}

// The words of a page can look like what stands for a target.
func TestBackKeepsCodesThatAreWordsOfThePage(t *testing.T) {
	const page = "[x](hidden:cabc) and [y](../Layoffs.md)\n\nend\n"
	got, err := back(t, page, replace("end", "the end"))
	if err != nil || got != strings.Replace(page, "end", "the end", 1) {
		t.Error(err, got)
	}
	got, err = back(t, page, replace("and", "or"))
	if err != nil || got != strings.Replace(page, "and", "or", 1) {
		t.Error(err, got)
	}
}

// What is known only from another text of the page is written from the root: the
// page may have been in another folder when the base was read.
func TestBackKnowsTheOtherTexts(t *testing.T) {
	h := backHider()
	link := "[new](../Layoffs.md \"01JAAAAAAA\")"
	given, _ := h.Targets(link, backFolder)
	if _, err := back(t, "one\n", func(s string) string { return s + "\n" + given + "\n" }); !errors.Is(err, ErrReference) {
		t.Error("not known", err)
	}
	got, err := back(t, "one\n", func(s string) string { return s + "\n" + given + "\n" }, "one\n\ntwo "+link+"\n")
	if err != nil || got != "one\n\n[new](/HR/Layoffs.md \"01JAAAAAAA\")\n" {
		t.Error(err, got)
	}
}

func TestBackNeedsTheWholeText(t *testing.T) {
	h := backHider()
	// A definition the masking cannot find is cut with its paragraph.
	const page = "one\n\n[x]: <../Lay\\\noffs.md>\n"
	if h.Whole("one [x](../a.md)\n", "") != true {
		t.Error("a plain page is whole")
	}
	if !h.Whole(page, "") {
		if _, err := h.Back(Typed{Body: "one\n", Base: page}); !errors.Is(err, ErrReference) {
			t.Error(err)
		}
	}
}

// What was shown to the person before counts when no text of the page has it any more.
func TestBackKnowsWhatWasGivenBefore(t *testing.T) {
	h := backHider()
	shown := h.Show(backPage, backFolder)
	if out, files := h.Targets(backPage, backFolder); shown.Body != out || len(shown.Files) != len(files) {
		t.Fatal("Show and Targets differ")
	}
	var none Given
	given := none.With(shown.Given())
	if again := given.With(shown.Given()); again.Size() != given.Size() || given.Size() == 0 {
		t.Error("the same given twice counts twice", again.Size(), given.Size())
	}
	typed := Typed{Body: shown.Body + "\nMore.\n", Folder: backFolder, Base: "cut\n"}
	if _, err := h.Back(typed); !errors.Is(err, ErrReference) {
		t.Error("known without having been given", err)
	}
	typed.Given = given
	got, err := h.Back(typed)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(got, "hidden:") || strings.Contains(got, "/_/") {
		t.Errorf("a code is left:\n%s", got)
	}
	if again, _ := h.Targets(got, backFolder); again != shown.Body+"\nMore.\n" {
		t.Errorf("shown again as\n%s\nwant\n%s", again, shown.Body)
	}
	typed.Body += "[x](hidden:cdeadbeef)\n"
	if _, err := h.Back(typed); !errors.Is(err, ErrReference) {
		t.Error("an invented code", err)
	}
}

// Places a page has targets in without showing them, and addresses that are no
// links: what is put back there is what was there, whatever else is changed.
func TestBackKeepsWhatIsNotShown(t *testing.T) {
	for _, base := range []string{
		"[^b]: [a]: ../Layoffs.md \"01JAAAAAAA\"\n",
		"[^b]: <!-- SECRET words -->\n",
		"x[^b]\n\n[^b]: a\n\n[^b]: [x](../Layoffs.md \"01JAAAAAAA\")\n",
		"[a](<SECRET/x<y.md>) b\n",
		"> [a](\n> <SECRET/x<y.md>\n> \"01JAAAAAAA\") b\n",
	} {
		base = "First.\n\n" + base
		for name, change := range map[string]func(string) string{
			"nothing":         func(s string) string { return s },
			"another line":    replace("First.", "Second."),
			"the same line":   replace(" b\n", " c\n"),
			"what is with it": replace("[^b]", "[^d]"),
		} {
			if got, err := back(t, base, change); err != nil || got != change(base) {
				t.Errorf("%s: %v\n%q\n%q", name, err, base, got)
			}
		}
	}
	for name, change := range map[string]func(string) string{
		"no link for a <":  func(s string) string { return s + "\n![x](<salaries<1.png>)\n" },
		"in a stray note":  func(s string) string { return s + "\n[^n]: ![x](salaries.png)\n" },
		"its definition":   func(s string) string { return s + "\n[^n]: [x]: hidden:cdeadbeef\n" },
		"beyond the limit": func(s string) string { return s + "\n" + strings.Repeat("> ", 200) + "![x](salaries.png)\n" },
	} {
		if got, err := back(t, "First.\n", change); !errors.Is(err, ErrReference) {
			t.Errorf("%s: %v\n%s", name, err, got)
		}
	}
	// A part that is left out of what is given cannot be kept: nobody changes such a page.
	if backHider().Whole("|a|\n|-|\n|x|<!-- SECRET -->|\n", backFolder) {
		t.Error("a page with cells that were taken out counts as whole")
	}
}
