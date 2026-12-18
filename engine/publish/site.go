package publish

import (
	"crypto/sha1" //nolint:gosec // Git's own object names
	"encoding/hex"
	"fmt"
	"sort"
	"strings"
	"time"
	"unicode"

	"petalbook.app/core/engine/locale"
	"petalbook.app/core/engine/page"
)

// ManifestName is the file a pushed site keeps in its branch, listing the paths
// the pusher wrote: only those are replaced or removed by a later push.
const ManifestName = ".petalbook-pages.json"

// SitePage is one public page of a space to put in a static site.
type SitePage struct {
	ID string
	// Slug is the page's public name (unique in the site, not a reserved one).
	Slug   string
	Folder string
	Meta   page.Meta
	Body   string
	// Load, when set, reads the body when it is rendered, and Body is left
	// empty: a site of many pages never holds them all at once.
	Load func() string
	// Updated is when the page was last changed.
	Updated time.Time
}

// SiteSpec says what a static site is made of.
type SiteSpec struct {
	// Title is the space's public title (never the space's own name, which is
	// not public); Lang its language ("" asks Lang to decide).
	Title, Lang string
	Index       bool
	ShowFolders bool
	// Fields are the header fields shown on each page.
	Fields []string
	// Home is the id of the page shown at the site's root; "" for the list.
	Home string
	// Domain is a custom domain: a CNAME file is made for it.
	Domain string
	// BaseURL is the site's absolute address (with a trailing slash), "" when
	// not known; a sitemap is made only with Index and a BaseURL.
	BaseURL string
	Pages   []SitePage
	// Known, when the caller has already found what the pages refer to, spares
	// BuildSite the rendering it would do to find out: the pages are then rendered
	// once, when they are written (their files have no Size or Sha).
	Known *KnownSite
	// Offline makes every link between the files of the site name the file
	// (slug/index.html, ../index.html), so that the site opens from a folder or a
	// zip on a disk, where a link to a folder shows a listing of it.
	Offline bool
	// AssetSize reports the size of the attachment at rel (a path from the
	// root of the space) and whether it can be read; one that cannot is
	// dropped from the pages that refer to it.
	AssetSize func(rel string) (size int64, ok bool)
}

// body is the page's text: Load's when it has one.
func (p SitePage) body() string {
	if p.Load != nil {
		return p.Load()
	}
	return p.Body
}

// KnownSite is what the pages of a site refer to: the attachments (paths from
// the root of the space, served or not: those that are served and can be read
// are put in the site) and whether any page has math.
type KnownSite struct {
	Assets []string
	Math   bool
}

// File is one file of a static site: generated (Data, or Gen for a page, which
// is rendered again when it is wanted so that the whole site is never held at
// once; Sha and Size are known from the first rendering) or an attachment of
// the space (Asset, the path from the root of the space) to be read when it is
// uploaded.
type File struct {
	Path  string
	Data  []byte
	Gen   func() []byte
	Asset string
	Size  int64
	// Sha is Git's name for the content of a generated file ("" for an attachment).
	Sha string
}

// Bytes is the content of a generated file.
func (f File) Bytes() []byte {
	if f.Gen != nil {
		return f.Gen()
	}
	return f.Data
}

// BlobSHA is Git's name for a file's content.
func BlobSHA(data []byte) string {
	h := sha1.New() //nolint:gosec // Git's own object names
	fmt.Fprintf(h, "blob %d\x00", len(data))
	h.Write(data)
	return hex.EncodeToString(h.Sum(nil))
}

// Built is the files of a static site, sorted by path.
type Built struct {
	Files []File
	// Bytes is the sum of the sizes.
	Bytes int64
	// Math says the KaTeX files are among them.
	Math bool
}

// Lang is the language of a space's pages. A space has no language of its own
// yet: it is Chinese when its public title, or else the first page's, is
// written in Han characters, and English otherwise. It is a tag of the
// registry (engine/locale).
func Lang(title, firstPageTitle string) string {
	check := title
	if check == "" {
		check = firstPageTitle
	}
	for _, r := range check {
		if unicode.Is(unicode.Han, r) {
			return locale.ZhCN
		}
	}
	return locale.EnUS
}

// assetPath is where an attachment is in the site, relative to its root.
func assetPath(rel string) string {
	if rest, ok := strings.CutPrefix(rel, "assets/"); ok {
		return "assets/" + rest
	}
	return "assets/~/" + rel
}

// BuildSite renders the pages to the files of a static site with relative
// links: index.html, {slug}/index.html, the attachments the pages refer to,
// the KaTeX files when a page has math, CNAME and .nojekyll. The pages given
// are the public ones: nothing else is written.
func BuildSite(spec SiteSpec) *Built {
	lang := spec.Lang
	if lang == "" {
		first := ""
		if len(spec.Pages) > 0 {
			first = spec.Pages[0].Meta.Title()
		}
		lang = Lang(spec.Title, first)
	}
	byID := map[string]string{}
	for _, p := range spec.Pages {
		byID[p.ID] = p.Slug
	}
	var files []File
	assets := map[string]int64{}
	missing := map[string]bool{}
	math := false
	if spec.Known != nil {
		math = spec.Known.Math
		for _, rel := range spec.Known.Assets {
			if _, have := assets[rel]; have || missing[rel] || !ServableAsset(rel) {
				continue
			}
			size, ok := int64(0), false
			if spec.AssetSize != nil {
				size, ok = spec.AssetSize(rel)
			}
			if ok {
				assets[rel] = size
			} else {
				missing[rel] = true
			}
		}
	}

	// prefix is what a path of the site is reached from: "" at the root, "../" in a page's folder.
	render := func(p SitePage, prefix string) []byte {
		o := Options{
			Dir: folderOf(p),
			PageURL: func(id string) (string, bool) {
				slug, ok := byID[id]
				if !ok {
					return "", false
				}
				return prefix + escPath(slug) + spec.pageTail(), true
			},
			AssetURL: func(rel string) (string, bool) {
				if !ServableAsset(rel) {
					return "", false
				}
				if missing[rel] {
					return "", false
				}
				if _, ok := assets[rel]; !ok {
					var size int64
					ok := spec.AssetSize != nil
					if ok {
						size, ok = spec.AssetSize(rel)
					}
					if !ok {
						missing[rel] = true
						return "", false
					}
					assets[rel] = size
				}
				return prefix + escPath(assetPath(rel)), true
			},
		}
		body := Body(p.body(), o)
		v := View{Title: p.Meta.Title(), Updated: p.Updated, Fields: FieldsOf(p.Meta, spec.Fields), Width: p.Meta.PageWidth(), Body: body}
		if c := CoverRel(p.Meta); c != "" {
			if u, ok := o.AssetURL(c); ok {
				v.Cover = u
			}
		}
		if body.HasMath {
			math = true
		}
		home := prefix
		if spec.Offline {
			home += "index.html"
		} else if home == "" {
			home = "./"
		}
		return Page(spec.theme(lang, home, prefix+StaticDir+"/"), v)
	}

	for _, p := range spec.Pages {
		p := p
		if spec.Known != nil {
			files = append(files, File{Path: p.Slug + "/index.html", Gen: func() []byte { return render(p, "../") }})
			continue
		}
		html := render(p, "../")
		files = append(files, File{Path: p.Slug + "/index.html", Sha: BlobSHA(html), Size: int64(len(html)), Gen: func() []byte { return render(p, "../") }})
	}
	var index func() []byte
	var home *SitePage
	for i := range spec.Pages {
		if spec.Home != "" && spec.Pages[i].ID == spec.Home {
			home = &spec.Pages[i]
		}
	}
	if home != nil {
		h := *home
		index = func() []byte { return render(h, "") }
	} else {
		entries := make([]Entry, 0, len(spec.Pages))
		for _, p := range spec.Pages {
			entries = append(entries, Entry{Title: p.Meta.Title(), URL: escPath(p.Slug) + spec.pageTail(), Folder: p.Folder})
		}
		homeURL := "./"
		if spec.Offline {
			homeURL = "index.html"
		}
		index = func() []byte { return Index(spec.theme(lang, homeURL, StaticDir+"/"), entries) }
	}
	if spec.Known != nil {
		files = append(files, File{Path: "index.html", Gen: index})
	} else {
		first := index()
		files = append(files, File{Path: "index.html", Sha: BlobSHA(first), Size: int64(len(first)), Gen: index})
	}
	files = append(files, File{Path: ".nojekyll", Data: []byte{}})
	if spec.Domain != "" {
		files = append(files, File{Path: "CNAME", Data: []byte(spec.Domain + "\n")})
	}
	if spec.Index && spec.BaseURL != "" {
		base := strings.TrimRight(spec.BaseURL, "/") + "/"
		urls := []string{base}
		for _, p := range spec.Pages {
			urls = append(urls, base+escPath(p.Slug)+"/")
		}
		files = append(files, File{Path: "sitemap.xml", Data: SitemapXML(urls)})
	}
	if math {
		for _, n := range StaticFiles() {
			if b, _, ok := Static(n); ok {
				files = append(files, File{Path: StaticDir + "/" + n, Data: b})
			}
		}
	}
	for rel, size := range assets {
		files = append(files, File{Path: assetPath(rel), Asset: rel, Size: size})
	}
	out := &Built{Math: math}
	for i := range files {
		if files[i].Asset == "" && files[i].Gen == nil {
			files[i].Size = int64(len(files[i].Data))
			files[i].Sha = BlobSHA(files[i].Data)
		}
		out.Bytes += files[i].Size
	}
	sort.Slice(files, func(i, j int) bool { return files[i].Path < files[j].Path })
	out.Files = files
	return out
}

// pageTail is what follows a page's slug in a link to it.
func (spec SiteSpec) pageTail() string {
	if spec.Offline {
		return "/index.html"
	}
	return "/"
}

// theme is the Site a page is rendered in, with its own addresses of the home and the static folder.
func (spec SiteSpec) theme(lang, home, static string) Site {
	return Site{Title: spec.Title, Lang: lang, Index: spec.Index, ShowFolders: spec.ShowFolders, Home: home, Static: static}
}

func folderOf(p SitePage) string { return p.Folder }

// SitemapXML is a sitemap of the addresses.
func SitemapXML(urls []string) []byte {
	var b strings.Builder
	b.WriteString(`<?xml version="1.0" encoding="UTF-8"?>` + "\n" + `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">` + "\n")
	for _, u := range urls {
		b.WriteString("<url><loc>")
		xmlEscape(&b, u)
		b.WriteString("</loc></url>\n")
	}
	b.WriteString("</urlset>\n")
	return []byte(b.String())
}

func xmlEscape(b *strings.Builder, s string) {
	for _, r := range s {
		switch r {
		case '&':
			b.WriteString("&amp;")
		case '<':
			b.WriteString("&lt;")
		case '>':
			b.WriteString("&gt;")
		case '"':
			b.WriteString("&quot;")
		case '\'':
			b.WriteString("&apos;")
		default:
			b.WriteRune(r)
		}
	}
}
