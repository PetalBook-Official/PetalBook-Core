package export

import (
	"context"
	"encoding/base64"
	"errors"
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

// inlineTypes are the images that are put in a standalone file as data: addresses:
// the four every browser shows the same way. Others (SVG, which may carry
// script, AVIF, BMP, ICO) go beside the page in a zip.
var inlineTypes = map[string]string{
	".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
	".webp": "image/webp",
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
func (x *exporter) prepareHTML(ctx context.Context, e entry) (*Export, error) {
	p, err := x.sp.Get(e.id)
	if err != nil {
		return nil, err
	}
	// The first pass finds what the page refers to.
	u := newUsed()
	x.u = u
	// An image is written where it is shown, as many times as it is shown, so what a
	// standalone file holds is the size of each times how often it appears.
	shown := map[string]int64{}
	first, body := x.pageHTML(p, e, func(rel string) (string, bool) {
		u.note(ctx, x, e.path, rel)
		shown[rel]++
		return "x", u.size[rel] >= 0
	}, "")
	inline := !body.HasMath && u.fetched == 0
	var total, inlined int64
	for _, rel := range u.assets {
		size := u.size[rel]
		if _, ok := inlineTypes[strings.ToLower(path.Ext(rel))]; !ok || size > MaxInlineImage {
			inline = false
		}
		total += size
		inlined += size * max(shown[rel], 1)
		if inlined > MaxInline {
			// Decided before anything is built: the zip holds each file once.
			inline = false
		}
	}
	if total > MaxInline {
		inline = false
	}
	name := SafeSegment(e.title)
	if inline {
		// Base64 is a third larger than the file.
		est := int64(len(first)) + inlined/3*4 + 4
		ex := &Export{
			Plan:     Plan{Mode: ModeStream, Files: 1, Bytes: est, Type: typeHTML},
			Filename: name + ".html",
			lim:      x.lim,
			run: func(ctx context.Context, w io.Writer) error {
				var failed error
				html, _ := x.pageHTML(p, e, func(rel string) (string, bool) {
					u, ok, err := x.dataURI(ctx, rel)
					if err != nil && failed == nil {
						failed = err
					}
					return u, ok
				}, "")
				if failed != nil {
					return failed // one file has no place for a list of what it lacks
				}
				_, err := w.Write(html)
				return err
			},
		}
		if x.over(1, est, 0) {
			ex.Mode = ModeJob
			ex.run = nil
		}
		return ex, nil
	}
	files := 1 + len(u.assets)
	est := int64(len(first)) + total
	if body.HasMath {
		n, size := mathFiles()
		files += n
		est += size
	}
	ex := &Export{Plan: Plan{Mode: ModeStream, Files: files, Bytes: est, Type: typeZip}, Filename: name + ".zip", lim: x.lim}
	if x.over(ex.Files, ex.Bytes, u.fetched) {
		ex.Mode = ModeJob
		return ex, nil
	}
	ex.run = func(ctx context.Context, w io.Writer) error { return x.zipHTML(ctx, w, p, e, name) }
	return ex, nil
}

// dataURI is an attachment as a data: address, for an image that fits. ok is
// false for one that is not there; an image that cannot be read is an error.
func (x *exporter) dataURI(ctx context.Context, rel string) (uri string, ok bool, err error) {
	ct, ok := inlineTypes[strings.ToLower(path.Ext(rel))]
	if !ok {
		return "", false, nil
	}
	// Only the space's own files: one that has to be fetched goes beside the page.
	if size, local, ok := x.assetInfo(rel); !ok || !local || size > MaxInlineImage {
		return "", false, nil
	}
	f, _, err := x.open(ctx, rel)
	if errors.Is(err, space.ErrNotFound) {
		return "", false, nil
	}
	if err != nil {
		return "", false, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, MaxInlineImage+1))
	if err != nil {
		return "", false, err
	}
	if len(data) > MaxInlineImage {
		return "", false, ErrOverPlan
	}
	return "data:" + ct + ";base64," + base64.StdEncoding.EncodeToString(data), true, nil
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
		if err := x.zipAsset(ctx, zo, e.path, rel, lay.assets[rel]); err != nil {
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
	if err := x.writeMissing(zo); err != nil {
		return err
	}
	return zo.close()
}

// writeSite is the entries as a static site: the files publish.BuildSite makes
// for public pages, for every page here, in a zip. Every link between its files
// names the file, so that it opens from a folder on a disk. The pages are not
// held: BuildSite reads each when it renders it, once, as it is written (what
// the pages use was found for the plan).
func (x *exporter) writeSite(ctx context.Context, w io.Writer, es []entry, top string, u *used) error {
	var pages []publish.SitePage
	var asks []string
	for _, e := range es {
		if err := x.pace(ctx); err != nil {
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
		id := p.ID
		pages = append(pages, publish.SitePage{ID: id, Folder: p.Folder, Meta: p.Meta, Updated: upd, Load: func() string {
			q, err := x.sp.Get(id)
			if err != nil {
				return ""
			}
			return q.Body
		}})
	}
	for i, s := range publish.AssignSlugs(asks) {
		pages[i].Slug = s
	}
	built := publish.BuildSite(publish.SiteSpec{
		Title: x.req.Name, Index: true, ShowFolders: true, Offline: true, Pages: pages,
		// What the pages use was found for the plan: they are rendered once, as they are written.
		Known: &publish.KnownSite{Assets: u.assets, Math: u.math},
		AssetSize: func(rel string) (int64, bool) {
			size, _, ok := x.assetInfo(rel)
			if !ok {
				return 0, false
			}
			// A name that a system refuses cannot be written: the site has the names of the space.
			if !validName(rel) || !windowsSafe(rel) {
				x.leaveOut(u.page[rel], rel, nil)
				return 0, false
			}
			return max(size, 0), true
		},
	})
	zo := newZip(w, top, x.req.Now)
	for _, f := range built.Files {
		if err := x.pace(ctx); err != nil {
			return err
		}
		if !validName(f.Path) {
			continue
		}
		var err error
		if f.Asset != "" {
			err = x.zipAsset(ctx, zo, u.page[f.Asset], f.Asset, f.Path)
		} else {
			err = zo.bytes(f.Path, f.Bytes(), x.req.Now)
		}
		if err != nil {
			return err
		}
	}
	if err := x.writeMissing(zo); err != nil {
		return err
	}
	return zo.close()
}
