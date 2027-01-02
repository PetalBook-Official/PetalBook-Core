package publish

import (
	"bytes"
	"embed"
	"html/template"
	"io/fs"
	"sort"
	"strings"
	"time"

	"petalbook.app/core/engine/locale"
	"petalbook.app/core/engine/page"
)

// The one built-in theme ("default"): light or dark by the reader's system,
// readable at 375 px, no script of its own. The style is in the page, so that a
// public page is one request (and its attachments).

//go:embed static
var staticFS embed.FS

// StaticDir is the folder, beside the pages, the static files are served from.
const StaticDir = "_static"

// katexInit draws the formulas of the page once KaTeX is loaded: it is part of
// the same file, so a page has one script and no inline one.
const katexInit = `
;(function () {
  function draw() {
    var els = document.querySelectorAll('.math')
    for (var i = 0; i < els.length; i++) {
      var el = els[i]
      try {
        window.katex.render(el.textContent, el, { displayMode: el.classList.contains('display'), throwOnError: false })
      } catch (e) {}
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', draw)
  else draw()
})()
`

// KatexScript is the one script a public page may load.
const KatexScript = "katex.js"

// The license of KaTeX and of its fonts, beside them wherever they go.
const katexLicense = "katex-license.txt"

// Static is a file of the theme's static folder: the KaTeX script (with the
// code that draws the page's formulas), its style, its fonts and their license. ok is false
// for any other name.
func Static(name string) (data []byte, contentType string, ok bool) {
	switch {
	case name == KatexScript:
		b, err := staticFS.ReadFile("static/katex.min.js")
		if err != nil {
			return nil, "", false
		}
		return append(append([]byte(nil), b...), katexInit...), "text/javascript; charset=utf-8", true
	case name == katexLicense:
		b, err := staticFS.ReadFile("static/KATEX-LICENSE")
		return b, "text/plain; charset=utf-8", err == nil
	case name == "katex.css":
		b, err := staticFS.ReadFile("static/katex.min.css")
		return b, "text/css; charset=utf-8", err == nil
	case strings.HasPrefix(name, "fonts/") && strings.HasSuffix(name, ".woff2") && !strings.Contains(name[len("fonts/"):], "/"):
		b, err := staticFS.ReadFile("static/" + name)
		return b, "font/woff2", err == nil
	}
	return nil, "", false
}

// StaticFiles lists the names of the static files a page with math needs.
func StaticFiles() []string {
	out := []string{KatexScript, "katex.css", katexLicense}
	ents, _ := fs.ReadDir(staticFS, "static/fonts")
	for _, e := range ents {
		out = append(out, "fonts/"+e.Name())
	}
	return out
}

// Site is what every page of a space has in common.
type Site struct {
	// Title is the space's public title, Lang its language (a tag of the
	// registry; en-US when empty).
	Title, Lang string
	// Index false asks search engines not to index the pages.
	Index bool
	// ShowFolders groups the list of pages by the folder they are in.
	ShowFolders bool
	// Home is the address of the list of pages, Static the address of the
	// folder of static files (with its trailing slash).
	Home, Static string
	// Report is the address where the list of pages is reported, "" for no link.
	Report string
}

// Entry is a public page in the list of pages.
type Entry struct {
	Title, URL, Folder string
}

// View is one page to render.
type View struct {
	Title   string
	Updated time.Time
	// Cover is the address of the cover image, "" for none.
	Cover string
	// Width is the page's own width (the header key page_width): "wide" or "full", "" for the standard column. A
	// reader's own default is theirs and is not known here.
	Width string
	// Fields are the header fields the space lists, shown under the title.
	Fields []Field
	Body   Rendered
	// Report is the address where this page is reported, "" for no link (a site
	// PetalBook does not serve itself).
	Report string
}

// Field is one header field shown on the page.
type Field struct {
	Name   string
	Values []string
}

const pageCSS = `:root{color-scheme:light dark;--bg:#fff;--fg:#1c1c1e;--mute:#666;--line:#e3e3e6;--link:#0b5fd1;--code:#f4f4f6}
@media (prefers-color-scheme:dark){:root{--bg:#161618;--fg:#ececee;--mute:#9a9aa0;--line:#2c2c30;--link:#7fb2ff;--code:#222226}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:17px/1.7 system-ui,-apple-system,"Segoe UI","PingFang SC","Noto Sans CJK SC",sans-serif;overflow-wrap:anywhere}
a{color:var(--link)}header,main,footer{max-width:39rem;margin:0 auto;padding:0 16px}
header{padding-top:20px;padding-bottom:8px;border-bottom:1px solid var(--line)}header a{color:var(--fg);font-weight:600;text-decoration:none}
main{padding-top:24px;padding-bottom:32px}h1{font-size:1.9rem;line-height:1.25;margin:.2em 0 .3em}h2{margin-top:1.8em}
.meta{color:var(--mute);font-size:.9rem;margin:0 0 1.2em}.meta span+span:before{content:" · "}
img{max-width:100%;height:auto}.cover{width:100%;max-height:18rem;object-fit:cover;border-radius:8px;margin-bottom:12px}
pre,code{font:.9em ui-monospace,SFMono-Regular,Menlo,monospace;background:var(--code);border-radius:4px}code{padding:.1em .3em}code.gap{margin-inline-end:.25em}pre{padding:12px;overflow-x:auto}pre code{padding:0;background:none}
table{border-collapse:collapse;display:block;overflow-x:auto;max-width:100%}th,td{border:1px solid var(--line);padding:6px 10px}
blockquote{margin:1em 0;padding:0 1em;border-left:3px solid var(--line);color:var(--mute)}
.math.display{overflow-x:auto;margin:1em 0}ul.pages{list-style:none;padding:0}ul.pages li{padding:6px 0;border-bottom:1px solid var(--line)}
h2.folder{font-size:1rem;color:var(--mute);margin:1.6em 0 .4em}
footer{padding-top:12px;padding-bottom:32px;color:var(--mute);font-size:.85rem}footer a{color:var(--mute)}
@media (pointer:coarse){footer a{position:relative}footer a:after{content:"";position:absolute;left:0;right:0;top:50%;height:44px;transform:translateY(-50%)}}
input[type=checkbox]{margin-right:.4em}
body.wide header,body.wide main,body.wide footer{max-width:52rem}body.full header,body.full main,body.full footer{max-width:none}`

// alertCSS is for the pages that have a callout: every page carries its style with it.
const alertCSS = `
.alert{border-left-color:var(--a);color:inherit}.alert:before{display:block;color:var(--a);font-size:.9em;font-weight:600}
.alert.note{--a:#0b5fd1}.alert.note:before{content:"Note"}:lang(zh) .alert.note:before{content:"说明"}:lang(zh-TW) .alert.note:before{content:"說明"}
.alert.tip{--a:#1a7f37}.alert.tip:before{content:"Tip"}:lang(zh) .alert.tip:before{content:"提示"}
.alert.important{--a:#8250df}.alert.important:before{content:"Important"}:lang(zh) .alert.important:before{content:"重要"}
.alert.warning{--a:#8a5a00}.alert.warning:before{content:"Warning"}:lang(zh) .alert.warning:before{content:"警告"}
.alert.caution{--a:#c62828}.alert.caution:before{content:"Caution"}:lang(zh) .alert.caution:before{content:"注意"}
@media (prefers-color-scheme:dark){.alert.note{--a:#7fb2ff}.alert.tip{--a:#5fd07f}.alert.important{--a:#b794ff}.alert.warning{--a:#e3b341}.alert.caution{--a:#ff8a80}}`

var pageTmpl = template.Must(template.New("page").Parse(`<!doctype html>
<html lang="{{.Lang}}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
{{if not .Index}}<meta name="robots" content="noindex">
{{end}}<title>{{.DocTitle}}</title>
<style>{{.CSS}}</style>
{{if .Math}}<link rel="stylesheet" href="{{.Static}}katex.css">
<script src="{{.Static}}katex.js" defer></script>
{{end}}</head>
<body{{if .Width}} class="{{.Width}}"{{end}}>
<header><a href="{{.Home}}">{{.SiteTitle}}</a></header>
<main>
{{if .Title}}<h1>{{.Title}}</h1>
{{end}}{{if .Cover}}<img class="cover" src="{{.Cover}}" alt="">
{{end}}{{if or .Date .Fields}}<p class="meta">{{if .Date}}<span><time datetime="{{.Date}}">{{.Date}}</time></span>{{end}}{{range .Fields}}<span>{{.Name}}: {{.Joined}}</span>{{end}}</p>
{{end}}{{.Content}}
{{if .Pages}}<ul class="pages">
{{range .Pages}}{{if .Heading}}<li class="folder-row"><h2 class="folder">{{.Heading}}</h2></li>
{{end}}<li><a href="{{.URL}}">{{.Title}}</a></li>
{{end}}</ul>{{end}}
</main>
<footer>{{.Made}}{{if .Report}} · <a href="{{.Report}}" rel="nofollow">{{.ReportText}}</a>{{end}}</footer>
</body>
</html>
`))

type fieldView struct {
	Name   string
	Values []string
}

func (f fieldView) Joined() string { return strings.Join(f.Values, ", ") }

type pageRow struct {
	Heading string
	Title   string
	URL     string
}

func rows(s Site, entries []Entry) []pageRow {
	es := append([]Entry(nil), entries...)
	if s.ShowFolders {
		sort.SliceStable(es, func(i, j int) bool { return es[i].Folder < es[j].Folder })
	}
	var out []pageRow
	last := "\x00"
	for _, e := range es {
		r := pageRow{Title: e.Title, URL: e.URL}
		if s.ShowFolders && e.Folder != last {
			last = e.Folder
			r.Heading = e.Folder
			if r.Heading == "" {
				r.Heading = "/"
			}
		}
		if r.Title == "" {
			r.Title = e.URL
		}
		out = append(out, r)
	}
	return out
}

// footers are the words of the footer, by the tag whose texts a language has.
var footers = map[string]struct{ made, report string }{
	locale.EnUS: {"Made with PetalBook", "Report this page"},
	locale.ZhCN: {"使用 PetalBook 制作", "举报此页面"},
	locale.ZhTW: {"使用 PetalBook 製作", "檢舉此頁面"},
}

type pageData struct {
	Lang, DocTitle, SiteTitle, Title, Static, Home, Cover, Date, Width string
	CSS                                                                template.CSS
	Index, Math                                                        bool
	Fields                                                             []fieldView
	Content                                                            template.HTML
	Pages                                                              []pageRow
	Made, Report, ReportText                                           string
}

func render(d pageData) []byte {
	var b bytes.Buffer
	if err := pageTmpl.Execute(&b, d); err != nil {
		return []byte("<!doctype html><title>Error</title>")
	}
	return b.Bytes()
}

func (s Site) common() pageData {
	lang := s.Lang
	if lang == "" {
		lang = locale.EnUS
	}
	words, ok := footers[locale.ContentOf(lang)]
	if !ok {
		words = footers[locale.EnUS]
	}
	return pageData{Lang: lang, SiteTitle: s.Title, CSS: template.CSS(pageCSS), Static: s.Static, Home: s.Home, Index: s.Index,
		Made: words.made, ReportText: words.report}
}

// Page renders one page. The body's HTML was made by Body: it is the only part
// that is not escaped here.
func Page(s Site, v View) []byte {
	d := s.common()
	d.Title = v.Title
	d.DocTitle = v.Title
	if s.Title != "" && v.Title != "" {
		d.DocTitle = v.Title + " – " + s.Title
	} else if v.Title == "" {
		d.DocTitle = s.Title
	}
	d.Cover = v.Cover
	d.Report = v.Report
	if v.Width == page.WidthWide || v.Width == page.WidthFull {
		d.Width = v.Width
	}
	if !v.Updated.IsZero() {
		d.Date = v.Updated.UTC().Format("2006-01-02")
	}
	for _, f := range v.Fields {
		if len(f.Values) > 0 {
			d.Fields = append(d.Fields, fieldView{f.Name, f.Values})
		}
	}
	d.Math = v.Body.HasMath
	if v.Body.HasAlert {
		d.CSS += alertCSS
	}
	d.Content = template.HTML(v.Body.HTML) //nolint:gosec // rendered by Body: raw HTML is dropped
	return render(d)
}

// Index renders the list of a space's public pages (its home when it names none).
func Index(s Site, entries []Entry) []byte {
	d := s.common()
	d.DocTitle = s.Title
	d.Title = s.Title
	d.Report = s.Report
	d.Pages = rows(s, entries)
	return render(d)
}
