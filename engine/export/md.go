package export

import (
	"bytes"
	"context"
	"errors"
	"io"
	"path"
	"regexp"
	"strings"

	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/links"
)

// layout gives the files of a zip their names: the pages keep their tree (from
// the exported folder down), the attachments go under assets/. Every name is
// made safe and distinct.
type layout struct {
	n      *namer
	strip  string // the folder exported, with its slash, taken off the pages' paths
	single bool   // one page: it is at the top, named by its title
	pages  map[string]string
	assets map[string]string
}

func newLayout(folder string, single bool) *layout {
	l := &layout{n: newNamer(), single: single, pages: map[string]string{}, assets: map[string]string{}}
	if folder != "" {
		l.strip = folder + "/"
	}
	return l
}

func (l *layout) page(e entry) string {
	if v, ok := l.pages[e.path]; ok {
		return v
	}
	var v string
	if l.single {
		v = l.n.unique(SafeSegment(e.title) + ".md")
	} else {
		v = l.n.unique(strings.TrimPrefix(e.path, l.strip))
	}
	l.pages[e.path] = v
	return v
}

func (l *layout) asset(rel string) string {
	if v, ok := l.assets[rel]; ok {
		return v
	}
	v := "assets/~/" + rel
	if rest, ok := strings.CutPrefix(rel, space.AssetsDir+"/"); ok {
		v = "assets/" + rest
	}
	v = l.n.unique(v)
	l.assets[rel] = v
	return v
}

// preparePage is one page, as Markdown or as HTML.
func (x *exporter) preparePage(ctx context.Context, asHTML bool) (*Export, error) {
	e, err := x.pageEntry()
	if err != nil {
		return nil, err
	}
	if size := x.statSize(e.path); size > x.maxPageRead() {
		// Too large to be read for a request: a job, and nothing is read here.
		t := typeMD
		if asHTML {
			t = typeHTML
		}
		return &Export{Plan: Plan{Mode: ModeJob, Files: 1, Bytes: size, Type: t}, Filename: SafeSegment(e.title), lim: x.lim}, nil
	}
	if asHTML {
		return x.prepareHTML(ctx, e)
	}
	raw, err := x.readPage(e.path)
	if err != nil {
		if errors.Is(err, errPageTooLarge) {
			return &Export{Plan: Plan{Mode: ModeJob, Files: 1, Type: typeMD}, Filename: SafeSegment(e.title), lim: x.lim}, nil
		}
		return nil, err
	}
	u := newUsed()
	u.pages, x.u = int64(len(raw)), u
	for _, rel := range x.refsOf(e.path, raw, true).assets {
		u.note(ctx, x, e.path, rel)
	}
	name := SafeSegment(e.title)
	if len(u.assets) == 0 {
		ex := &Export{
			Plan:     Plan{Mode: ModeStream, Files: 1, Bytes: int64(len(raw)), Type: typeMD},
			Filename: name + ".md",
			lim:      x.lim,
			run: func(ctx context.Context, w io.Writer) error {
				// The file as it is stored, byte for byte.
				_, err := w.Write(raw)
				return err
			},
		}
		if x.over(1, ex.Bytes, 0) {
			ex.Mode = ModeJob
		}
		return ex, nil
	}
	ex := &Export{Plan: Plan{Mode: ModeStream, Files: 1 + len(u.assets), Bytes: u.bytes(), Type: typeZip}, Filename: name + ".zip", lim: x.lim}
	if x.over(ex.Files, ex.Bytes, u.fetched) {
		ex.Mode = ModeJob
		return ex, nil
	}
	ex.run = func(ctx context.Context, w io.Writer) error {
		return x.zipPages(ctx, w, []entry{e}, newLayout("", true), name)
	}
	return ex, nil
}

// writeTree is a folder or a space as a zip of Markdown.
func (x *exporter) writeTree(ctx context.Context, w io.Writer, es []entry, folder, top string) error {
	return x.zipPages(ctx, w, es, newLayout(folder, false), top)
}

// zipPages writes the pages, each followed by the attachments it is the first
// to use, and links them to each other and to those by relative paths.
func (x *exporter) zipPages(ctx context.Context, w io.Writer, es []entry, lay *layout, top string) error {
	zo := newZip(w, top, x.req.Now)
	for _, e := range es {
		lay.page(e)
	}
	written := map[string]bool{}
	for _, e := range es {
		if err := x.pace(ctx); err != nil {
			return err
		}
		raw, err := x.readPage(e.path)
		if err != nil {
			if errors.Is(err, space.ErrNotFound) {
				continue
			}
			if errors.Is(err, errPageTooLarge) {
				return ErrOverPlan
			}
			return err
		}
		out, assets := x.rewrite(e, raw, lay)
		if err := zo.bytes(lay.page(e), out, e.updated); err != nil {
			return err
		}
		for _, rel := range assets {
			if written[rel] {
				continue
			}
			written[rel] = true
			if err := x.zipAsset(ctx, zo, e.path, rel, lay.asset(rel)); err != nil {
				return err
			}
		}
	}
	if err := x.writeMissing(zo); err != nil {
		return err
	}
	return zo.close()
}

// zipAsset copies an attachment that the page at page uses into the zip. One
// that cannot be read, asked for a few times, is left out and listed (the page
// refers to a file that is not there); one that is gone since is a link to
// nothing, as in the space.
func (x *exporter) zipAsset(ctx context.Context, zo *zipOut, page, rel, name string) error {
	f, fi, err := x.open(ctx, rel)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if !errors.Is(err, space.ErrNotFound) {
			x.leaveOut(page, rel, err)
		}
		return nil
	}
	defer f.Close()
	return zo.stream(name, f, fi.ModTime())
}

var coverLine = regexp.MustCompile(`(?m)^(cover:[ \t]*)(["']?)([^"'\r\n]*?)(["']?)[ \t]*\r?$`)

// rewrite makes the exported copy of a page file: the paths of the pages and
// attachments it links to are those of the zip. Only the destinations change:
// every other byte of the file (its line endings and BOM included) is kept. A
// file that needs no change is returned as it is. assets are the attachments it
// uses that can be exported.
func (x *exporter) rewrite(e entry, raw []byte, lay *layout) (out []byte, assets []string) {
	refs := x.refsOf(e.path, raw, false)
	from := lay.page(e)
	var edits []links.Edit
	seen := map[string]bool{}
	use := func(rel string) (string, bool) {
		if _, _, ok := x.assetInfo(rel); !ok {
			return "", false
		}
		if !seen[rel] {
			seen[rel] = true
			assets = append(assets, rel)
		}
		return lay.asset(rel), true
	}
	for _, r := range refs.refs {
		t, ok := resolve(e.path, r.dest)
		if !ok {
			continue
		}
		to := ""
		switch {
		case t.page != "":
			v, ok := lay.pages[t.page]
			if !ok {
				continue // a page outside the export keeps its link as it is
			}
			to = v
		default:
			v, ok := use(t.asset)
			if !ok {
				continue
			}
			to = v
		}
		rel := links.Rel(from, to)
		if t.plain == rel || path.Clean(t.plain) == rel {
			continue
		}
		edits = append(edits, links.Edit{Start: r.start, End: r.end, Text: destText(rel) + t.suffix})
	}
	// The header's cover.
	hs := 0
	if bytes.HasPrefix(raw, []byte(bomBytes)) {
		hs = len(bomBytes)
	}
	if hs < refs.off && refs.cover != "" {
		if m := coverLine.FindSubmatchIndex(raw[hs:refs.off]); m != nil {
			// The cover is a path from the root of the space, and so it is from the root of the zip.
			if v, ok := use(refs.cover); ok && v != refs.cover {
				edits = append(edits, links.Edit{Start: hs + m[4], End: hs + m[9], Text: coverText(v)})
			}
		}
	}
	// Whatever else the page uses goes along, with its link as it is.
	for _, rel := range refs.assets {
		use(rel)
	}
	return links.Apply(raw, edits), assets
}

// coverText is a path as the value of the header's cover: a plain path (the
// cover is not an address, so nothing in it is percent-encoded), in double quotes
// because a name may hold what YAML would read otherwise. Names in a zip hold
// neither a double quote nor a backslash.
func coverText(p string) string { return `"` + p + `"` }
