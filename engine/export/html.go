package export

import (
	"context"
	"encoding/base64"
	"io"
	"net/url"
	"path"
	"strings"

	"petalbook.app/core/engine/publish"
	"petalbook.app/core/engine/space"
)

const (
	// MaxInlineImage is the largest image that is put in a standalone HTML
	// file, and MaxInline the most all of them may come to.
	MaxInlineImage = 2 << 20
	MaxInline      = 16 << 20
)

var imageTypes = map[string]string{
	".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
	".webp": "image/webp", ".avif": "image/avif", ".svg": "image/svg+xml", ".bmp": "image/bmp",
	".ico": "image/x-icon",
}

// pageHTML renders a page the way the public pages are, standing alone: the
// theme in the file, a link to another page as its text, and an attachment at
// the address assetURL gives it (static is where the KaTeX files are).
func (x *exporter) pageHTML(p *space.Page, e entry, assetURL func(rel string) (string, bool), static string) ([]byte, publish.Rendered) {
	body := publish.Body(p.Body, publish.Options{Dir: p.Folder, AssetURL: assetURL})
	cover := ""
	if c := publish.CoverRel(p.Meta); c != "" {
		if u, ok := assetURL(c); ok {
			cover = u
		}
	}
	upd := p.Updated
	if p.LastEditor != nil {
		upd = p.LastEditor.At
	}
	site := publish.Site{Title: x.req.Name, Lang: publish.Lang(x.req.Name, e.title), Index: true, Home: "#", Static: static}
	return publish.Page(site, publish.View{Title: e.title, Updated: upd, Cover: cover, Width: p.Meta.PageWidth(), Body: body}), body
}

// prepareHTML is one page as HTML: a standalone file when its images fit in
// it, else a zip.
func (x *exporter) prepareHTML(_ context.Context, e entry) (*Export, error) {
	p, err := x.sp.Get(e.id)
	if err != nil {
		return nil, err
	}
	// The first pass finds what the page refers to.
	u := &used{size: map[string]int64{}}
	_, body := x.pageHTML(p, e, func(rel string) (string, bool) {
		u.note(x, rel)
		return "x", u.size[rel] >= 0
	}, "")
	inline := !body.HasMath
	var total int64
	for _, rel := range u.assets {
		size := u.size[rel]
		if _, isImage := imageTypes[strings.ToLower(path.Ext(rel))]; !isImage || size > MaxInlineImage {
			inline = false
		}
		total += size
	}
	if total > MaxInline {
		inline = false
	}
	name := SafeSegment(e.title)
	est := int64(len(p.Body)) + total
	if inline {
		return &Export{
			Plan:     Plan{Mode: ModeStream, Files: 1, Bytes: est, Type: typeHTML},
			Filename: name + ".html",
			run: func(ctx context.Context, w io.Writer) error {
				html, _ := x.pageHTML(p, e, func(rel string) (string, bool) { return x.dataURI(ctx, rel) }, "")
				_, err := w.Write(html)
				return err
			},
		}, nil
	}
	files := 1 + len(u.assets)
	if body.HasMath {
		files += len(publish.StaticFiles())
	}
	ex := &Export{Plan: Plan{Mode: ModeStream, Files: files, Bytes: est, Type: typeZip}, Filename: name + ".zip"}
	if x.over(ex.Files, ex.Bytes, u.remote) {
		ex.Mode = ModeJob
		return ex, nil
	}
	ex.run = func(ctx context.Context, w io.Writer) error { return x.zipHTML(ctx, w, p, e, name) }
	return ex, nil
}

// dataURI is an attachment as a data: address, for an image that fits.
func (x *exporter) dataURI(ctx context.Context, rel string) (string, bool) {
	ct, ok := imageTypes[strings.ToLower(path.Ext(rel))]
	if !ok {
		return "", false
	}
	if size, _, ok := x.assetInfo(rel); !ok || size > MaxInlineImage {
		return "", false
	}
	f, _, _, err := x.sp.OpenFileTag(ctx, rel)
	if err != nil {
		return "", false
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, MaxInlineImage+1))
	if err != nil || len(data) > MaxInlineImage {
		return "", false
	}
	return "data:" + ct + ";base64," + base64.StdEncoding.EncodeToString(data), true
}

func escPath(p string) string { return (&url.URL{Path: p}).EscapedPath() }

// zipHTML is a page with its attachments (and the files KaTeX needs) beside it.
func (x *exporter) zipHTML(ctx context.Context, w io.Writer, p *space.Page, e entry, top string) error {
	lay := newLayout("", true)
	var order []string
	html, body := x.pageHTML(p, e, func(rel string) (string, bool) {
		if _, _, ok := x.assetInfo(rel); !ok {
			return "", false
		}
		if _, seen := lay.assets[rel]; !seen {
			order = append(order, rel)
		}
		return escPath(lay.asset(rel)), true
	}, "_static/")
	zo := newZip(w, top, x.req.Now)
	if err := zo.bytes(lay.n.unique(top+".html"), html, e.updated); err != nil {
		return err
	}
	for _, rel := range order {
		if err := x.zipAsset(ctx, zo, rel, lay.assets[rel]); err != nil {
			return err
		}
	}
	if body.HasMath {
		for _, n := range publish.StaticFiles() {
			if b, _, ok := publish.Static(n); ok {
				if err := zo.bytes(publish.StaticDir+"/"+n, b, x.req.Now); err != nil {
					return err
				}
			}
		}
	}
	return zo.close()
}

// writeSite is the entries as a static site: the files publish.BuildSite makes
// for public pages, for every page here, in a zip.
func (x *exporter) writeSite(ctx context.Context, w io.Writer, es []entry, top string) error {
	var pages []publish.SitePage
	var asks []string
	for _, e := range es {
		if err := ctx.Err(); err != nil {
			return err
		}
		p, err := x.sp.Get(e.id)
		if err != nil {
			continue
		}
		upd := p.Updated
		if p.LastEditor != nil {
			upd = p.LastEditor.At
		}
		ask := publish.BaseSlug(p.Meta)
		if reservedWindows(ask) {
			ask += "-page"
		}
		asks = append(asks, ask)
		pages = append(pages, publish.SitePage{ID: p.ID, Folder: p.Folder, Meta: p.Meta, Body: p.Body, Updated: upd})
	}
	for i, s := range publish.AssignSlugs(asks) {
		pages[i].Slug = s
	}
	built := publish.BuildSite(publish.SiteSpec{
		Title: x.req.Name, Index: true, ShowFolders: true, Pages: pages,
		AssetSize: func(rel string) (int64, bool) {
			size, _, ok := x.assetInfo(rel)
			return size, ok
		},
	})
	zo := newZip(w, top, x.req.Now)
	for _, f := range built.Files {
		if err := ctx.Err(); err != nil {
			return err
		}
		if !validName(f.Path) {
			continue
		}
		var err error
		if f.Asset != "" {
			err = x.zipAsset(ctx, zo, f.Asset, f.Path)
		} else {
			err = zo.bytes(f.Path, f.Bytes(), x.req.Now)
		}
		if err != nil {
			return err
		}
	}
	return zo.close()
}
