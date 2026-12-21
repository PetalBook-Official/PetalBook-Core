package export

import (
	"archive/zip"
	"bytes"
	"context"
	"errors"
	"io"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/publish"
	"petalbook.app/core/engine/space"
)

var by = space.Author{Name: "Test", Email: "test@example.com"}

var fixedNow = time.Date(2026, 12, 18, 12, 0, 0, 0, time.UTC)

func openSpace(t *testing.T) *space.Space {
	t.Helper()
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	sp, err := space.Open(space.Options{Root: filepath.Join(t.TempDir(), "space"), Name: "Notes", CommitIdle: time.Hour, CommitMax: 2 * time.Hour})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { sp.Close() })
	return sp
}

func newPage(t *testing.T, sp *space.Space, folder, title, body string) *space.Page {
	t.Helper()
	p, err := sp.Create(by, space.CreateInput{Folder: folder, Meta: page.Meta{{Key: "title", Value: title}}, Body: body})
	if err != nil {
		t.Fatal(err)
	}
	return p
}

// withBody saves body as the page's text.
func withBody(t *testing.T, sp *space.Space, p *space.Page, body string) *space.Page {
	t.Helper()
	q, err := sp.Save(by, p.ID, p.Rev, p.Meta, body)
	if err != nil {
		t.Fatal(err)
	}
	return q
}

func asset(t *testing.T, sp *space.Space, p *space.Page, name string, data []byte) string {
	t.Helper()
	a, err := sp.PutAsset(by, p.ID, name, data)
	if err != nil {
		t.Fatal(err)
	}
	return a.Rel
}

func run(t *testing.T, sp *space.Space, req Request, lim Limits) (*Export, []byte) {
	t.Helper()
	req.Now = fixedNow
	if req.Name == "" {
		req.Name = "Notes"
	}
	ex, err := Prepare(context.Background(), sp, req, lim)
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	if ex.Mode == ModeStream {
		if err := ex.Write(context.Background(), &buf); err != nil {
			t.Fatal(err)
		}
	}
	return ex, buf.Bytes()
}

func unzip(t *testing.T, data []byte) (map[string]string, []string, map[string]uint16) {
	t.Helper()
	zr, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		t.Fatal(err)
	}
	files := map[string]string{}
	methods := map[string]uint16{}
	var names []string
	for _, f := range zr.File {
		rc, err := f.Open()
		if err != nil {
			t.Fatal(err)
		}
		var b bytes.Buffer
		b.ReadFrom(rc)
		rc.Close()
		files[f.Name] = b.String()
		methods[f.Name] = f.Method
		names = append(names, f.Name)
	}
	sort.Strings(names)
	return files, names, methods
}

var png = []byte("\x89PNG\r\n\x1a\n-not-really-a-picture-")

func TestPageMarkdownIsTheFileByteForByte(t *testing.T) {
	sp := openSpace(t)
	p := newPage(t, sp, "", "Plain", "Hello\r\n\r\n[web](https://example.com) and `![x](/assets/none.png)`\n")
	ex, got := run(t, sp, Request{Page: p.ID, Format: Markdown}, Limits{})
	want := readFile(t, filepath.Join(sp.Root(), p.Path))
	if !bytes.Equal(got, want) {
		t.Errorf("not byte for byte:\n%q\n%q", got, want)
	}
	if ex.Type != "text/markdown" || ex.ContentType() != "text/markdown; charset=utf-8" || ex.Filename != "Plain.md" || ex.Files != 1 {
		t.Errorf("plan = %+v %s", ex, ex.Filename)
	}
}

func TestPageMarkdownWithAttachmentsIsAZip(t *testing.T) {
	sp := openSpace(t)
	p := newPage(t, sp, "Docs", "With a picture", "x")
	rel := asset(t, sp, p, "pic.png", png)
	p = withBody(t, sp, p, "![pic](/"+rel+")\n\nand [again](../"+rel+")\n")
	ex, data := run(t, sp, Request{Page: p.ID, Format: Markdown}, Limits{})
	if ex.Type != "application/zip" || ex.Filename != "With a picture.zip" || ex.Files != 2 {
		t.Fatalf("plan = %+v %s", ex.Plan, ex.Filename)
	}
	files, names, methods := unzip(t, data)
	vp := "assets/" + strings.TrimPrefix(rel, "assets/")
	want := []string{"With a picture/" + vp, "With a picture/With a picture.md"}
	sort.Strings(want)
	if strings.Join(names, "|") != strings.Join(want, "|") {
		t.Fatalf("names = %v, want %v", names, want)
	}
	md := files["With a picture/With a picture.md"]
	if !strings.Contains(md, "![pic]("+vp+")") || !strings.Contains(md, "[again]("+vp+")") || strings.Contains(md, "(/assets") {
		t.Errorf("links not made relative:\n%s", md)
	}
	if methods["With a picture/"+vp] != zip.Store || methods["With a picture/With a picture.md"] != zip.Deflate {
		t.Errorf("methods = %v", methods)
	}
	if files["With a picture/"+vp] != string(png) {
		t.Errorf("image changed")
	}
	// The space's own file is untouched.
	if !strings.Contains(string(readFile(t, filepath.Join(sp.Root(), p.Path))), "(/"+rel+")") {
		t.Errorf("the stored page was rewritten")
	}
}

func TestFolderZipTreeAndLinks(t *testing.T) {
	sp := openSpace(t)
	a := newPage(t, sp, "项目/Notes", "你好 hello", "x")
	b := newPage(t, sp, "项目", "Second", "x")
	out := newPage(t, sp, "Elsewhere", "Outside", "x")
	rel := asset(t, sp, a, "图.png", png)
	a = withBody(t, sp, a, "back to [second](../"+filepath.Base(b.Path)+" \""+b.ID+"\") and [outside](../../Elsewhere/"+filepath.Base(out.Path)+" \""+out.ID+"\")\n\n![](/"+rel+")\n")
	_ = withBody(t, sp, b, "to [a](Notes/"+filepath.Base(a.Path)+" \""+a.ID+"\")\n")

	ex, data := run(t, sp, Request{Folder: "项目", Format: Markdown, Name: "Notes"}, Limits{})
	if ex.Filename != "项目.zip" || ex.Files != 3 {
		t.Fatalf("plan = %+v %s", ex.Plan, ex.Filename)
	}
	files, names, _ := unzip(t, data)
	apath := "项目/Notes/" + filepath.Base(a.Path)
	bpath := "项目/" + filepath.Base(b.Path)
	wantAsset := "项目/assets/" + strings.TrimPrefix(rel, "assets/")
	want := []string{apath, bpath, wantAsset}
	sort.Strings(want)
	if strings.Join(names, "|") != strings.Join(want, "|") {
		t.Fatalf("names = %v\nwant %v", names, want)
	}
	ta := files[apath]
	if !strings.Contains(ta, "(../"+filepath.Base(b.Path)) {
		t.Errorf("link to a page inside kept as relative: %s", ta)
	}
	if !strings.Contains(ta, "](<../assets/") {
		t.Errorf("asset link: %s", ta)
	}
	if !strings.Contains(ta, "../../Elsewhere/") {
		t.Errorf("link outside the export is left as it was: %s", ta)
	}
	// Rewriting is deterministic: a second run is the same bytes.
	_, again := run(t, sp, Request{Folder: "项目", Format: Markdown, Name: "Notes"}, Limits{})
	if !bytes.Equal(data, again) {
		t.Errorf("two exports differ")
	}
}

func TestWholeSpaceUsesTheSpaceName(t *testing.T) {
	sp := openSpace(t)
	newPage(t, sp, "", "One", "x")
	ex, data := run(t, sp, Request{Format: Markdown, Name: "My: notes?"}, Limits{})
	if ex.Filename != "My_ notes_.zip" {
		t.Errorf("filename = %q", ex.Filename)
	}
	_, names, _ := unzip(t, data)
	if len(names) != 1 || !strings.HasPrefix(names[0], "My_ notes_/") {
		t.Errorf("names = %v", names)
	}
}

func TestHTMLStandaloneInlinesImages(t *testing.T) {
	sp := openSpace(t)
	p := newPage(t, sp, "", "Pic", "x")
	rel := asset(t, sp, p, "pic.png", png)
	p = withBody(t, sp, p, "Hi <script>x</script> ![pic](/"+rel+") [other](gone.md \"01ZZZZZZZZ\")")
	ex, data := run(t, sp, Request{Page: p.ID, Format: HTML}, Limits{})
	if ex.Type != "text/html" || ex.Filename != "Pic.html" {
		t.Fatalf("plan = %+v %s", ex.Plan, ex.Filename)
	}
	s := string(data)
	if !strings.Contains(s, `src="data:image/png;base64,`) || strings.Contains(s, "<script>x") || strings.Contains(s, "/assets/") || !strings.Contains(s, "<style>") {
		t.Errorf("not standalone:\n%s", s)
	}
}

func TestHTMLBecomesAZipPastTheCapsOrWithMath(t *testing.T) {
	sp := openSpace(t)
	big := newPage(t, sp, "", "Big", "x")
	rel := asset(t, sp, big, "big.png", append([]byte("\x89PNG"), make([]byte, MaxInlineImage+1)...))
	withBody(t, sp, big, "![](/"+rel+")")
	ex, data := run(t, sp, Request{Page: big.ID, Format: HTML}, Limits{})
	if ex.Type != "application/zip" {
		t.Fatalf("an image over the cap: %+v", ex.Plan)
	}
	files, _, _ := unzip(t, data)
	h := files["Big/Big.html"]
	if h == "" || !strings.Contains(h, `src="assets/`) || strings.Contains(h, "data:") {
		t.Errorf("zip html: %q", h)
	}

	m := newPage(t, sp, "", "Maths", "Euler: $e^{i\\pi}+1=0$\n")
	ex, data = run(t, sp, Request{Page: m.ID, Format: HTML}, Limits{})
	if ex.Type != "application/zip" {
		t.Fatalf("math: %+v", ex.Plan)
	}
	files, _, _ = unzip(t, data)
	if files["Maths/_static/katex.css"] == "" || !strings.Contains(files["Maths/Maths.html"], `href="_static/katex.css"`) {
		t.Errorf("katex files missing")
	}

	// Many small images that together pass 16 MiB.
	many := newPage(t, sp, "", "Many", "x")
	var body strings.Builder
	for i := 0; i < 9; i++ {
		r := asset(t, sp, many, "i"+string(rune('a'+i))+".png", append([]byte("\x89PNG"), make([]byte, MaxInlineImage-100+i)...))
		body.WriteString("![](/" + r + ")\n")
	}
	withBody(t, sp, many, body.String())
	ex, _ = run(t, sp, Request{Page: many.ID, Format: HTML}, Limits{})
	if ex.Type != "application/zip" {
		t.Errorf("total over 16 MiB: %+v", ex.Plan)
	}
}

func TestSiteLinksResolve(t *testing.T) {
	sp := openSpace(t)
	a := newPage(t, sp, "Docs", "Alpha", "x")
	b := newPage(t, sp, "Docs", "Beta", "x")
	out := newPage(t, sp, "", "Outside", "x")
	rel := asset(t, sp, a, "pic.png", png)
	withBody(t, sp, a, "[b]("+filepath.Base(b.Path)+" \""+b.ID+"\") [o](../"+filepath.Base(out.Path)+" \""+out.ID+"\") ![](/"+rel+")")
	withBody(t, sp, b, "[a]("+filepath.Base(a.Path)+" \""+a.ID+"\")")
	ex, data := run(t, sp, Request{Folder: "Docs", Format: Site, Name: "Docs"}, Limits{})
	if ex.Filename != "Docs-site.zip" {
		t.Fatalf("filename %q", ex.Filename)
	}
	files, _, _ := unzip(t, data)
	for _, want := range []string{"Docs/index.html", "Docs/alpha/index.html", "Docs/beta/index.html", "Docs/assets/" + strings.TrimPrefix(rel, "assets/")} {
		if _, ok := files[want]; !ok {
			t.Fatalf("missing %s", want)
		}
	}
	al := files["Docs/alpha/index.html"]
	if !strings.Contains(al, `href="../beta/index.html"`) || !strings.Contains(al, `src="../assets/`) || !strings.Contains(al, `<a href="../index.html">`) {
		t.Errorf("links: %s", al)
	}
	if strings.Contains(al, "Outside") && strings.Contains(al, "<a href=\"../outside") {
		t.Errorf("a link leaving the export stays a link")
	}
	if !strings.Contains(al, "</a> o <img") {
		t.Errorf("the link leaving the export is not its text: %s", al)
	}
	// Every relative link of the pages points at a file of the zip.
	if _, ok := files["Docs/beta/index.html"]; !ok {
		t.Errorf("beta")
	}
}

func TestPlanThresholds(t *testing.T) {
	sp := openSpace(t)
	for _, title := range []string{"One", "Two", "Three"} {
		newPage(t, sp, "", title, strings.Repeat("word ", 100))
	}
	req := Request{Format: Markdown, Name: "Notes", Now: fixedNow}
	ctx := context.Background()
	ex, err := Prepare(ctx, sp, req, Limits{MaxFiles: 3, MaxBytes: 1 << 20})
	if err != nil || ex.Mode != ModeStream || ex.Files != 3 {
		t.Fatalf("at the file limit: %+v %v", ex, err)
	}
	ex, err = Prepare(ctx, sp, req, Limits{MaxFiles: 2, MaxBytes: 1 << 20})
	if err != nil || ex.Mode != ModeJob || ex.Files != 3 {
		t.Fatalf("over the file limit: %+v %v", ex, err)
	}
	if err := ex.Write(ctx, &bytes.Buffer{}); err != ErrTooLarge {
		t.Errorf("a job is not streamed: %v", err)
	}
	ex, err = Prepare(ctx, sp, req, Limits{MaxFiles: 10, MaxBytes: 100})
	if err != nil || ex.Mode != ModeJob {
		t.Fatalf("over the byte limit: %+v %v", ex, err)
	}
	ex, err = Prepare(ctx, sp, req, Limits{})
	if err != nil || ex.Mode != ModeStream {
		t.Fatalf("the engine has no limit: %+v %v", ex, err)
	}
}

func TestErrors(t *testing.T) {
	sp := openSpace(t)
	ctx := context.Background()
	for _, r := range []Request{
		{Page: "01ZZZZZZZZ", Format: Markdown},
		{Page: "nope", Format: HTML},
		{Folder: "Missing", Format: Markdown},
	} {
		if _, err := Prepare(ctx, sp, r, Limits{}); err != space.ErrNotFound {
			t.Errorf("%+v: %v", r, err)
		}
	}
	p := newPage(t, sp, "", "One", "x")
	if _, err := Prepare(ctx, sp, Request{Page: p.ID, Format: Site}, Limits{}); err != ErrFormat {
		t.Errorf("a page as a site: %v", err)
	}
	if _, err := Prepare(ctx, sp, Request{Format: HTML}, Limits{}); err != ErrFormat {
		t.Errorf("a space as html: %v", err)
	}
	if _, err := Prepare(ctx, sp, Request{Folder: "", Format: "pdf"}, Limits{}); err != ErrFormat {
		t.Errorf("pdf: %v", err)
	}
}

func TestSafeNames(t *testing.T) {
	for in, want := range map[string]string{
		"plain.md":    "plain.md",
		"你好 world.md": "你好 world.md",
		"..":          "_",
		".":           "_",
		"":            "_",
		"a/b":         "a_b",
		`a\b`:         "a_b",
		"con":         "_con",
		"CON.txt":     "_CON.txt",
		"Lpt1.md":     "_Lpt1.md",
		"com9":        "_com9",
		"console.md":  "console.md",
		"what?.md":    "what_.md",
		"trailing. ":  "trailing",
		".hidden":     "hidden",
		"a\x00b‮exe":  "a_bexe",
	} {
		if got := SafeSegment(in); got != want {
			t.Errorf("SafeSegment(%q) = %q, want %q", in, got, want)
		}
	}
	if got := SafePath("/abs/../../etc/passwd"); got != "abs/_/_/etc/passwd" {
		t.Errorf("SafePath = %q", got)
	}
	long := strings.Repeat("长", 100) + ".md"
	if got := SafeSegment(long); len(got) > maxSegment || !strings.HasSuffix(got, ".md") {
		t.Errorf("long name %d %q", len(got), got)
	}
	for _, bad := range []string{"", "/x", "../x", "a/../b", `a\b`, "C:x", "a//b"} {
		if validName(bad) {
			t.Errorf("%q is a valid zip name", bad)
		}
	}
	n := newNamer()
	if a, b, c := n.unique("A.md"), n.unique("a.md"), n.unique("A.md"); a != "A.md" || b != "a (2).md" || c != "A (3).md" {
		t.Errorf("unique: %q %q %q", a, b, c)
	}
	// Composed form, and nothing Windows refuses, even inside a name.
	if a, b := n.unique("cafe\u0301.md"), n.unique("caf\u00e9.md"); a != "caf\u00e9.md" || b != "caf\u00e9 (2).md" {
		t.Errorf("NFC: %q %q", a, b)
	}
	for _, bad := range []string{"a:b", "a*b", "a?b", `a"b`, "a<b", "a>b", "a|b", "a\x01b"} {
		if validName(bad) {
			t.Errorf("%q is a valid zip name", bad)
		}
	}
}

func TestScan(t *testing.T) {
	body := "![a](/assets/x.png) [b](<my file.md> \"id\") `[c](/assets/no.png)`\n```\n[d](/assets/no.png)\n```\n[e]: ../x.md \"id\"\n[f](dir/(paren).png)\n"
	var got []string
	for _, r := range scan(body) {
		got = append(got, r.dest)
		if body[r.start:r.end] != map[bool]string{true: "<" + r.dest + ">", false: r.dest}[r.angle] {
			t.Errorf("range %q for %q", body[r.start:r.end], r.dest)
		}
	}
	want := "/assets/x.png|my file.md|../x.md|dir/(paren).png"
	if strings.Join(got, "|") != want {
		t.Errorf("scan = %v", got)
	}
}

func readFile(t *testing.T, p string) []byte {
	t.Helper()
	b, err := os.ReadFile(p)
	if err != nil {
		t.Fatal(err)
	}
	return b
}

var hrefRE = regexp.MustCompile(`(?:href|src)="([^"]*)"`)

// Opened from a folder (file://), a link to a directory shows a listing, so every
// link of the site names a file, and that file is in the zip.
func TestSiteEveryLinkResolvesToAFileOfTheZip(t *testing.T) {
	sp := openSpace(t)
	a := newPage(t, sp, "Docs", "Alpha", "x")
	b := newPage(t, sp, "Docs/Deep", "Beta", "x")
	c := newPage(t, sp, "", "Gamma", "math $x^2$ here")
	rel := asset(t, sp, a, "pic.png", png)
	withBody(t, sp, a, "[b]("+"Deep/"+filepath.Base(b.Path)+" \""+b.ID+"\") [g](../"+filepath.Base(c.Path)+" \""+c.ID+"\") ![](/"+rel+") [top](#top)")
	withBody(t, sp, b, "[a](../"+filepath.Base(a.Path)+" \""+a.ID+"\")")
	_, data := run(t, sp, Request{Folder: "", Format: Site, Name: "All"}, Limits{})
	files, names, _ := unzip(t, data)
	checked := 0
	for _, n := range names {
		if !strings.HasSuffix(n, ".html") {
			continue
		}
		for _, m := range hrefRE.FindAllStringSubmatch(files[n], -1) {
			u := m[1]
			if u == "" || strings.HasPrefix(u, "#") || strings.Contains(u, "://") || strings.HasPrefix(u, "mailto:") || strings.HasPrefix(u, "data:") {
				continue
			}
			if i := strings.IndexAny(u, "#?"); i >= 0 {
				u = u[:i]
			}
			target := path.Join(path.Dir(n), u)
			if strings.HasSuffix(u, "/") || u == "" || u == "." {
				t.Errorf("%s: %q is a folder link", n, m[1])
				continue
			}
			if _, ok := files[target]; !ok {
				t.Errorf("%s: %q does not name a file of the zip (%s)", n, m[1], target)
			}
			checked++
		}
	}
	if checked < 8 {
		t.Errorf("only %d links checked", checked)
	}
}

// What the pages are read from for the plan is the stat and the index, not the
// pages: an export over the limits is answered without opening a file.
func TestPlanOverTheLimitsReadsNoPage(t *testing.T) {
	sp := openSpace(t)
	var paths []string
	for _, title := range []string{"One", "Two", "Three"} {
		p := newPage(t, sp, "", title, strings.Repeat("word ", 400))
		paths = append(paths, filepath.Join(sp.Root(), p.Path))
	}
	for _, f := range paths {
		if err := os.Chmod(f, 0); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { os.Chmod(f, 0o644) })
	}
	if f, err := os.Open(paths[0]); err == nil {
		f.Close()
		t.Skip("files are readable whatever their mode here")
	}
	for name, lim := range map[string]Limits{"files": {MaxFiles: 2}, "bytes": {MaxBytes: 1000}} {
		ex, err := Prepare(context.Background(), sp, Request{Format: Markdown, Name: "N"}, lim)
		if err != nil {
			t.Fatalf("%s: %v (a page was read)", name, err)
		}
		if ex.Mode != ModeJob || ex.Files != 3 {
			t.Errorf("%s: %+v", name, ex.Plan)
		}
	}
}

// A destination on the line after "](" is a destination, and is counted: the plan
// cannot be made smaller than the export by how a link is written.
func TestAMultiLineImageIsCounted(t *testing.T) {
	sp := openSpace(t)
	p := newPage(t, sp, "", "Wide", "x")
	big := bytes.Repeat([]byte{7}, 300<<10)
	rel := asset(t, sp, p, "big.png", big)
	withBody(t, sp, p, "![a](\n/"+rel+")\ntext\n")
	for _, req := range []Request{{Page: p.ID, Format: Markdown}, {Folder: "", Format: Markdown}, {Folder: "", Format: Site}, {Page: p.ID, Format: HTML}} {
		req.Name = "N"
		ex, err := Prepare(context.Background(), sp, req, Limits{MaxBytes: 100 << 10})
		if err != nil {
			t.Fatal(err)
		}
		if ex.Mode != ModeJob {
			t.Errorf("%+v: %+v is streamed past the limit", req, ex.Plan)
		}
		ex, _ = run(t, sp, req, Limits{})
		if ex.Bytes < int64(len(big)) {
			t.Errorf("%+v: plan says %d bytes for %d", req, ex.Bytes, len(big))
		}
	}
}

// A file that grew after it was measured cannot make a stream larger than its limit.
func TestAStreamIsCapped(t *testing.T) {
	sp := openSpace(t)
	p := newPage(t, sp, "", "Grows", "x")
	rel := asset(t, sp, p, "g.png", png)
	withBody(t, sp, p, "![a](/"+rel+")")
	lim := Limits{MaxBytes: 100 << 10}
	ex, err := Prepare(context.Background(), sp, Request{Page: p.ID, Format: Markdown, Name: "N"}, lim)
	if err != nil || ex.Mode != ModeStream {
		t.Fatalf("%v %+v", err, ex)
	}
	if err := os.WriteFile(filepath.Join(sp.Root(), filepath.FromSlash(rel)), bytes.Repeat([]byte{9}, 3<<20), 0o644); err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	err = ex.Write(context.Background(), &out)
	if !errors.Is(err, ErrOverPlan) {
		t.Fatalf("err = %v", err)
	}
	if int64(out.Len()) > lim.MaxBytes+capMargin(lim.MaxBytes) {
		t.Errorf("%d bytes were sent", out.Len())
	}
}

// Only the destinations change; the BOM, the line endings and the rest are kept.
func TestMarkdownRewriteKeepsEveryOtherByte(t *testing.T) {
	sp := openSpace(t)
	p := newPage(t, sp, "Notes", "Crlf", "x")
	q := newPage(t, sp, "Notes", "Other", "x")
	rel := asset(t, sp, p, "pic.png", png)
	full := filepath.Join(sp.Root(), p.Path)
	raw := string(readFile(t, full))
	hdr := raw[:strings.Index(raw, "\n---\n")+5]
	body := "Text\n\n![](/" + rel + ")  \n[o](" + filepath.Base(q.Path) + " \"" + q.ID + "\")\n\ntail"
	orig := "\xef\xbb\xbf" + strings.ReplaceAll(hdr+body, "\n", "\r\n")
	if err := os.WriteFile(full, []byte(orig), 0o644); err != nil {
		t.Fatal(err)
	}
	_, data := run(t, sp, Request{Folder: "Notes", Format: Markdown, Name: "N"}, Limits{})
	files, names, _ := unzip(t, data)
	var got string
	for _, n := range names {
		if strings.HasSuffix(n, "/"+path.Base(p.Path)) {
			got = files[n]
		}
	}
	if got == "" {
		t.Fatalf("page not in %v", names)
	}
	if !strings.HasPrefix(got, "\xef\xbb\xbf") || strings.Contains(strings.ReplaceAll(got, "\r\n", ""), "\n") {
		t.Errorf("BOM or CRLF lost: %q", got)
	}
	want := strings.Replace(orig, "(/"+rel+")", "(<../assets/"+strings.TrimPrefix(rel, "assets/")+">)", 1)
	if got == orig {
		t.Fatalf("the link was not rewritten")
	}
	// Whatever the new spelling of the destination, nothing else differs.
	i := strings.Index(orig, "(/"+rel+")")
	if !strings.HasPrefix(got, orig[:i]) || !strings.HasSuffix(got, orig[i+len("(/"+rel+")"):]) {
		t.Errorf("more than the destination changed:\n%q\n%q", got, want)
	}
}

func TestOnlyFourImageTypesAreInlined(t *testing.T) {
	sp := openSpace(t)
	p := newPage(t, sp, "", "Pics", "x")
	svg := asset(t, sp, p, "a.svg", []byte("<svg xmlns='http://www.w3.org/2000/svg'/>"))
	withBody(t, sp, p, "![](/"+svg+")")
	ex, _ := run(t, sp, Request{Page: p.ID, Format: HTML}, Limits{})
	if ex.Type != "application/zip" {
		t.Errorf("svg: %+v", ex.Plan)
	}
	q := newPage(t, sp, "", "Pngs", "x")
	pn := asset(t, sp, q, "a.png", png)
	withBody(t, sp, q, "![](/"+pn+")")
	if ex, _ := run(t, sp, Request{Page: q.ID, Format: HTML}, Limits{}); ex.Type != "text/html" {
		t.Errorf("png: %+v", ex.Plan)
	}
}

func TestSitePlanCountsTheMathFiles(t *testing.T) {
	sp := openSpace(t)
	newPage(t, sp, "", "Maths", "a $x^2$ b")
	ex, _ := run(t, sp, Request{Folder: "", Format: Site}, Limits{})
	if want := 1 + len(publish.StaticFiles()); ex.Files != want {
		t.Errorf("files = %d, want %d", ex.Files, want)
	}
}

// An image shown many times is written where it is shown, so the plan counts it
// that many times and gives a zip, which holds the file once.
func TestAnImageShownManyTimesPlansAsAZip(t *testing.T) {
	sp := openSpace(t)
	p := newPage(t, sp, "", "Again", "x")
	rel := asset(t, sp, p, "two.png", append([]byte("\x89PNG"), make([]byte, MaxInlineImage-100)...))
	withBody(t, sp, p, strings.Repeat("![](/"+rel+")\n", 400))
	var before, after runtime.MemStats
	runtime.GC()
	runtime.ReadMemStats(&before)
	ex, data := run(t, sp, Request{Page: p.ID, Format: HTML}, Limits{})
	runtime.ReadMemStats(&after)
	if ex.Type != "application/zip" || ex.Mode != ModeStream {
		t.Fatalf("plan = %+v", ex.Plan)
	}
	if ex.Bytes > 4<<20 {
		t.Errorf("the zip is planned as %d bytes", ex.Bytes)
	}
	if after.TotalAlloc-before.TotalAlloc > 64<<20 {
		t.Errorf("%d bytes were allocated for a 2 MiB image", after.TotalAlloc-before.TotalAlloc)
	}
	files, _, _ := unzip(t, data)
	if strings.Contains(files["Again/Again.html"], "data:") {
		t.Errorf("the zip inlines an image")
	}
}

// Measuring reads and renders every page, so asking for the same export again
// does it once; a changed page is measured again.
func TestAPlanIsMeasuredOnce(t *testing.T) {
	sp := openSpace(t)
	p := newPage(t, sp, "Notes", "One", "x")
	rel := asset(t, sp, p, "a.png", png)
	p = withBody(t, sp, p, "![](/"+rel+")")
	newPage(t, sp, "Notes", "Two", "text")
	req := Request{Folder: "Notes", Format: Site, Name: "N", Now: fixedNow}
	before := measured.Load()
	for i := 0; i < 3; i++ {
		ex, err := Prepare(context.Background(), sp, req, Limits{})
		if err != nil || ex.Mode != ModeStream {
			t.Fatalf("%v %+v", err, ex)
		}
		if i == 0 {
			var buf bytes.Buffer
			if err := ex.Write(context.Background(), &buf); err != nil {
				t.Fatal(err)
			}
		}
	}
	if n := measured.Load() - before; n != 2 {
		t.Errorf("%d pages were rendered for three plans of two pages; want 2", n)
	}
	withBody(t, sp, p, "changed ![](/"+rel+")")
	before = measured.Load()
	if _, err := Prepare(context.Background(), sp, req, Limits{}); err != nil {
		t.Fatal(err)
	}
	if n := measured.Load() - before; n == 0 {
		t.Errorf("a changed page was not measured again")
	}
}

// A cover is a path, not an address: it names the file's place in the zip even
// when the name has a space or a percent sign in it.
func TestACoverWithAnAwkwardNameIsRewritten(t *testing.T) {
	sp := openSpace(t)
	p := newPage(t, sp, "Notes", "Cov", "x")
	rel := asset(t, sp, p, "my 100%.png", png)
	full := filepath.Join(sp.Root(), p.Path)
	raw := string(readFile(t, full))
	raw = strings.Replace(raw, "title:", "cover: /"+rel+"\ntitle:", 1)
	if err := os.WriteFile(full, []byte(raw), 0o644); err != nil {
		t.Fatal(err)
	}
	_, data := run(t, sp, Request{Folder: "Notes", Format: Markdown}, Limits{})
	files, names, _ := unzip(t, data)
	var md, img string
	for _, n := range names {
		if strings.HasSuffix(n, ".md") {
			md = files[n]
		}
		if strings.HasSuffix(n, ".png") {
			img = n
		}
	}
	line := ""
	for _, l := range strings.Split(md, "\n") {
		if strings.HasPrefix(l, "cover:") {
			line = l
		}
	}
	got := strings.Trim(strings.TrimSpace(strings.TrimPrefix(line, "cover:")), `"'`)
	got = "Notes/" + strings.TrimPrefix(got, "/")
	if line == "" || got != img {
		t.Errorf("cover line %q, file %q", line, img)
	}
}

// A request's Pace is called before each page is read, while the export is measured
// and again while it is written, with no limits (a background job); an error from
// it stops the export in either.
func TestPaceIsCalledForEachPageAndStopsTheExport(t *testing.T) {
	t.Parallel()
	sp := openSpace(t)
	for _, n := range []string{"one", "two", "three"} {
		newPage(t, sp, "", n, n+"\n")
	}
	for _, format := range []Format{Markdown, Site} {
		var calls int
		req := Request{Format: format, Name: "Notes", Now: fixedNow, Pace: func(ctx context.Context) error { calls++; return ctx.Err() }}
		ex, err := Prepare(context.Background(), sp, req, Limits{})
		if err != nil {
			t.Fatal(err)
		}
		measured := calls
		if measured < 3 {
			t.Fatalf("%s: measuring paced %d times for 3 pages", format, measured)
		}
		var buf bytes.Buffer
		if err := ex.Write(context.Background(), &buf); err != nil {
			t.Fatal(err)
		}
		if calls-measured < 3 {
			t.Fatalf("%s: writing paced %d times for 3 pages", format, calls-measured)
		}
		// An error ends the plan, and the writing, at once.
		stop := errors.New("stop")
		req.Pace = func(context.Context) error { return stop }
		fresh := openSpace(t) // a plan already measured is kept, and measures nothing again
		for _, n := range []string{"one", "two", "three"} {
			newPage(t, fresh, "", n, n+"\n")
		}
		if _, err := Prepare(context.Background(), fresh, req, Limits{}); !errors.Is(err, stop) {
			t.Fatalf("%s: a pacer that stops ends the plan: %v", format, err)
		}
		req.Pace = func(ctx context.Context) error { return ctx.Err() }
		ex, err = Prepare(context.Background(), sp, req, Limits{})
		if err != nil {
			t.Fatal(err)
		}
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		if err := ex.Write(ctx, io.Discard); !errors.Is(err, context.Canceled) {
			t.Fatalf("%s: a canceled write: %v", format, err)
		}
	}
}
