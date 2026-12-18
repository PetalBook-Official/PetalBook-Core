package export

import (
	"context"
	"errors"
	"io"
	"path"
	"regexp"
	"strings"

	"petalbook.app/core/engine/page"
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
	if asHTML {
		return x.prepareHTML(ctx, e)
	}
	raw, err := x.readPage(e.path)
	if err != nil {
		return nil, err
	}
	u := &used{size: map[string]int64{}, pages: int64(len(raw))}
	for _, rel := range assetRefs(e.path, page.Parse(raw)) {
		u.note(x, rel)
	}
	name := SafeSegment(e.title)
	if len(u.assets) == 0 {
		// The file as it is stored, byte for byte.
		return &Export{
			Plan:     Plan{Mode: ModeStream, Files: 1, Bytes: int64(len(raw)), Type: typeMD},
			Filename: name + ".md",
			run: func(ctx context.Context, w io.Writer) error {
				_, err := w.Write(raw)
				return err
			},
		}, nil
	}
	ex := &Export{Plan: Plan{Mode: ModeStream, Files: 1 + len(u.assets), Bytes: u.bytes(), Type: typeZip}, Filename: name + ".zip"}
	if x.over(ex.Files, ex.Bytes, u.remote) {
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
		if err := ctx.Err(); err != nil {
			return err
		}
		raw, err := x.readPage(e.path)
		if err != nil {
			if errors.Is(err, space.ErrNotFound) {
				continue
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
			if err := x.zipAsset(ctx, zo, rel, lay.asset(rel)); err != nil {
				return err
			}
		}
	}
	return zo.close()
}

// zipAsset copies an attachment into the zip; one that cannot be read now is
// left out (the page refers to a file that is not there).
func (x *exporter) zipAsset(ctx context.Context, zo *zipOut, rel, name string) error {
	f, fi, _, err := x.sp.OpenFileTag(ctx, rel)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return nil
	}
	defer f.Close()
	return zo.stream(name, f, fi.ModTime())
}

var coverLine = regexp.MustCompile(`(?m)^(cover:[ \t]*)(["']?)([^"'\n]*?)(["']?)[ \t]*$`)

// rewrite makes the exported copy of a page file: the paths of the pages and
// attachments it links to are those of the zip. A file that needs no change is
// returned as it is. assets are the attachments it uses that can be exported.
func (x *exporter) rewrite(e entry, raw []byte, lay *layout) (out []byte, assets []string) {
	doc := page.Parse(raw)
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
	for _, r := range scan(doc.Body) {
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
	full := doc.Bytes()
	header := string(full[:len(full)-len(doc.Body)])
	newHeader := header
	if m := coverLine.FindStringSubmatchIndex(header); m != nil {
		val := header[m[6]:m[7]]
		if t, ok := resolve(e.path, val); ok && t.asset != "" {
			if v, ok := use(t.asset); ok {
				rel := links.Rel(from, v)
				if rel != t.plain && destText(rel) == rel {
					newHeader = header[:m[6]] + rel + t.suffix + header[m[7]:]
				}
			}
		}
	}
	if len(edits) == 0 && newHeader == header {
		return raw, assets
	}
	body := links.Apply([]byte(doc.Body), edits)
	return append([]byte(newHeader), body...), assets
}
