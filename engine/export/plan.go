// Package export makes the downloads of a space: a page as Markdown or HTML, a
// folder or a whole space as a zip of Markdown or as a static HTML site
// (docs/api.md, "Exports and downloads").
//
// An export reads the files the space has saved, never a draft, and writes them
// to a stream as they are read: nothing is built in memory beyond one page and
// nothing is written to disk. Prepare decides what the export is (how many
// files, how many bytes, which kind of file comes out) and whether it may be
// streamed within the limits the host gives; Export.Write then runs it. The
// links of an exported copy are rewritten to the layout of the export; the
// files of the space are never touched.
package export

import (
	"context"
	"errors"
	"io"
	"os"
	"path"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/publish"
	"petalbook.app/core/engine/space"
)

// Format is what an export is made into.
type Format string

const (
	// Markdown: the page files as they are, with the attachments they use.
	Markdown Format = "md"
	// HTML: one standalone file for a page.
	HTML Format = "html"
	// Site: a static site (a folder or a space), as the public pages are built.
	Site Format = "site"
)

// Modes of a Plan.
const (
	ModeStream = "stream"
	ModeJob    = "job"
)

// Errors of Prepare and Write; the others are the space's own (space.ErrNotFound).
var (
	// ErrFormat: the format is not one this export can have.
	ErrFormat = errors.New("export: that format is not available for this export")
	// ErrTooLarge: the export is over the limits and is not streamed.
	ErrTooLarge = errors.New("export: too large to stream")
	// ErrEmpty: there is nothing in the folder to export.
	ErrEmpty = errors.New("export: no pages")

	errUnsafeName = errors.New("export: unsafe file name")
)

// Request says what to export. A page is named by its id; otherwise Folder is
// the folder (and everything below it), "" for the whole space.
type Request struct {
	Page   string
	Folder string
	Format Format
	// Name is the space's name: the title of a site and the name of a zip's
	// top folder (a folder's own name is used for a folder).
	Name string
	// Now stamps the files that have no time of their own; the zero value is
	// the time of the call.
	Now time.Time
}

// Limits are what a host allows to be streamed; a zero field is no limit. The
// engine has none.
type Limits struct {
	MaxFiles int
	MaxBytes int64
}

// Plan is what an export will be, known before a byte of it is sent.
type Plan struct {
	// Mode is "stream", or "job" when the export is over the limits.
	Mode string `json:"mode"`
	// Files is the number of files in the export (the pages and the
	// attachments); Bytes the size they have in the space.
	Files int   `json:"files"`
	Bytes int64 `json:"bytes"`
	// Type is the media type of the download.
	Type string `json:"type"`
}

// Export is a prepared export.
type Export struct {
	Plan
	// Filename is the name the download is saved as, UTF-8.
	Filename string
	run      func(ctx context.Context, w io.Writer) error
}

// ContentType is the Content-Type header of the download.
func (e *Export) ContentType() string {
	if strings.HasPrefix(e.Type, "text/") {
		return e.Type + "; charset=utf-8"
	}
	return e.Type
}

// Write streams the export to w. It is ErrTooLarge for an export whose mode is
// "job".
func (e *Export) Write(ctx context.Context, w io.Writer) error {
	if e.Mode != ModeStream || e.run == nil {
		return ErrTooLarge
	}
	return e.run(ctx, w)
}

const (
	typeMD   = "text/markdown"
	typeHTML = "text/html"
	typeZip  = "application/zip"
)

// entry is one page of an export.
type entry struct {
	id, path, folder, title string
	updated                 time.Time
}

type exporter struct {
	sp  *space.Space
	req Request
	lim Limits
}

// Prepare decides what the request makes. It reads the pages it exports (to
// know what they refer to) but writes nothing.
func Prepare(ctx context.Context, sp *space.Space, req Request, lim Limits) (*Export, error) {
	if req.Now.IsZero() {
		req.Now = time.Now()
	}
	if strings.TrimSpace(req.Name) == "" {
		req.Name = "export"
	}
	x := &exporter{sp: sp, req: req, lim: lim}
	if req.Page != "" {
		switch req.Format {
		case Markdown:
			return x.preparePage(ctx, false)
		case HTML:
			return x.preparePage(ctx, true)
		}
		return nil, ErrFormat
	}
	switch req.Format {
	case Markdown, Site:
		return x.prepareTree(ctx)
	}
	return nil, ErrFormat
}

func (x *exporter) over(files int, bytes int64, remote bool) bool {
	if x.lim.MaxFiles > 0 && files > x.lim.MaxFiles {
		return true
	}
	if x.lim.MaxBytes > 0 && bytes > x.lim.MaxBytes {
		return true
	}
	// An attachment that is not in the space's own files is fetched from the
	// attachment repository: not something a request does for a stranger's
	// download.
	return remote && (x.lim.MaxFiles > 0 || x.lim.MaxBytes > 0)
}

// pageEntry is the page with this id.
func (x *exporter) pageEntry() (entry, error) {
	if !page.ValidID(x.req.Page) {
		return entry{}, space.ErrNotFound
	}
	p, err := x.sp.Get(x.req.Page)
	if err != nil {
		return entry{}, err
	}
	return entry{id: p.ID, path: p.Path, folder: p.Folder, title: titleOf(p.Meta.Title(), p.Path), updated: p.Updated}, nil
}

func titleOf(title, rel string) string {
	if title = strings.TrimSpace(title); title != "" {
		return title
	}
	return strings.TrimSuffix(path.Base(rel), path.Ext(rel))
}

// entries are the pages of the folder, in the order of their paths, and the
// folder as the space spells it.
func (x *exporter) entries(ctx context.Context) ([]entry, string, error) {
	folder := strings.Trim(x.req.Folder, "/")
	if folder != "" {
		canon, ok, err := x.sp.CanonicalFolder(folder)
		if err != nil {
			return nil, "", err
		}
		if !ok {
			return nil, "", space.ErrNotFound
		}
		folder = canon
	}
	var out []entry
	cursor := ""
	for {
		if err := ctx.Err(); err != nil {
			return nil, "", err
		}
		res, err := x.sp.List(index.Query{Folder: &folder, Recursive: true, Limit: 200, Cursor: cursor, Sort: "created"})
		if err != nil {
			return nil, "", err
		}
		for _, it := range res.Items {
			out = append(out, entry{id: it.ID, path: it.Path, folder: it.Folder, title: titleOf(it.Title, it.Path), updated: it.Updated})
		}
		if res.Next == "" {
			break
		}
		cursor = res.Next
	}
	sort.Slice(out, func(i, j int) bool { return out[i].path < out[j].path })
	return out, folder, nil
}

// readPage reads a page file as the space has it on disk.
func (x *exporter) readPage(rel string) ([]byte, error) {
	f, _, err := space.OpenFileIn(x.sp.Root(), rel)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return io.ReadAll(io.LimitReader(f, 256<<20))
}

// assetInfo says whether the attachment at rel can be exported, how large it
// is and whether it is a file of the space itself.
func (x *exporter) assetInfo(rel string) (size int64, local, ok bool) {
	fi, err := os.Lstat(filepath.Join(x.sp.Root(), filepath.FromSlash(rel)))
	if err == nil {
		if fi.Mode().IsRegular() {
			return fi.Size(), true, true
		}
		return 0, false, false
	}
	if b := x.sp.Assets(); b != nil {
		if below, found := strings.CutPrefix(rel, space.AssetsDir+"/"); found {
			if info, found := b.Lookup(below); found {
				return max(info.Size, 0), false, true
			}
		}
	}
	return 0, false, false
}

// used is what the pages of an export refer to.
type used struct {
	assets []string
	size   map[string]int64
	remote bool
	// pages is the size of the page files.
	pages int64
}

func (u *used) note(x *exporter, rel string) {
	if _, seen := u.size[rel]; seen {
		return
	}
	size, local, ok := x.assetInfo(rel)
	if !ok {
		u.size[rel] = -1
		return
	}
	u.size[rel] = size
	u.assets = append(u.assets, rel)
	if !local {
		u.remote = true
	}
}

func (u *used) bytes() int64 {
	n := u.pages
	for _, s := range u.size {
		if s > 0 {
			n += s
		}
	}
	return n
}

// assetRefs are the attachments a page file refers to (in its text and as its
// cover), in order, with repeats.
func assetRefs(rel string, doc *page.Doc) []string {
	var out []string
	for _, r := range scan(doc.Body) {
		if t, ok := resolve(rel, r.dest); ok && t.asset != "" {
			out = append(out, t.asset)
		}
	}
	if c := publish.CoverRel(doc.Meta()); c != "" {
		out = append(out, c)
	}
	return out
}

// measure reads the pages and finds what they use.
func (x *exporter) measure(ctx context.Context, es []entry) (*used, error) {
	u := &used{size: map[string]int64{}}
	for _, e := range es {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		raw, err := x.readPage(e.path)
		if err != nil {
			if errors.Is(err, space.ErrNotFound) {
				continue
			}
			return nil, err
		}
		u.pages += int64(len(raw))
		for _, rel := range assetRefs(e.path, page.Parse(raw)) {
			u.note(x, rel)
		}
	}
	return u, nil
}

// topName is the name of the top folder of a zip and the base of its file name.
func (x *exporter) topName(folder string) string {
	if folder != "" {
		return SafeSegment(path.Base(folder))
	}
	return SafeSegment(x.req.Name)
}

// prepareTree is a folder or a space, as Markdown or as a site.
func (x *exporter) prepareTree(ctx context.Context) (*Export, error) {
	es, folder, err := x.entries(ctx)
	if err != nil {
		return nil, err
	}
	if len(es) == 0 {
		return nil, ErrEmpty
	}
	suffix := ""
	if x.req.Format == Site {
		suffix = "-site"
	}
	ex := &Export{Filename: x.topName(folder) + suffix + ".zip"}
	ex.Type = typeZip
	if x.over(len(es), 0, false) {
		ex.Mode, ex.Files = ModeJob, len(es)
		return ex, nil
	}
	u, err := x.measure(ctx, es)
	if err != nil {
		return nil, err
	}
	ex.Files, ex.Bytes = len(es)+len(u.assets), u.bytes()
	ex.Mode = ModeStream
	if x.over(ex.Files, ex.Bytes, u.remote) {
		ex.Mode = ModeJob
		return ex, nil
	}
	if x.req.Format == Site {
		ex.run = func(ctx context.Context, w io.Writer) error { return x.writeSite(ctx, w, es, x.topName(folder)) }
	} else {
		ex.run = func(ctx context.Context, w io.Writer) error {
			return x.writeTree(ctx, w, es, folder, x.topName(folder))
		}
	}
	return ex, nil
}
