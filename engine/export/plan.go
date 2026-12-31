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
	"crypto/sha1" //nolint:gosec // a cache key
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path"
	"path/filepath"
	"slices"
	"sort"
	"strconv"
	"strings"
	"sync"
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
	// ErrOverPlan: the stream grew past what was planned (a file changed since):
	// it is cut rather than sent.
	ErrOverPlan = errors.New("export: more bytes than were planned")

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
	// Lang is the language of whoever asked, for the list of what is not
	// included: it is in English and Chinese, Traditional for its readers.
	Lang string
	// NoTop leaves the top folder of a folder's Markdown out: its pages and assets/
	// are at the root of the zip, for an import into a folder that is chosen.
	NoTop bool
	// Now stamps the files that have no time of their own; the zero value is
	// the time of the call.
	Now time.Time
	// Pace, when set, is called before each page is read or rendered, while the
	// export is measured and while it is written: a background job rests there
	// so that it never takes the machine. An error (the context's, say) stops
	// the export.
	Pace func(ctx context.Context) error
	// Retry is how attachments that have to be fetched are asked for; nil: as
	// suits an export that somebody waits for.
	Retry *space.Retry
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
	lim      Limits
	run      func(ctx context.Context, w io.Writer) error
	x        *exporter
}

// Missing are the attachments that Write could not include, each as "<path of
// the page>: <path of the attachment>".
func (e *Export) Missing() []string {
	if e.x == nil {
		return nil
	}
	return append(slices.Clip(e.x.missing), e.x.tooLarge...)
}

// capMargin is how many bytes more than the limit a stream may carry (the zip's
// own headers, and what a file grew by since it was measured) before it is cut.
func capMargin(max int64) int64 { return max/8 + 1<<20 }

// capWriter stops a stream that is past its cap.
type capWriter struct {
	w     io.Writer
	left  int64
	tripd bool
}

func (c *capWriter) Write(p []byte) (int, error) {
	if int64(len(p)) > c.left {
		c.tripd = true
		return 0, ErrOverPlan
	}
	n, err := c.w.Write(p)
	c.left -= int64(n)
	return n, err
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
	if e.lim.MaxBytes > 0 {
		// A hard cap, whatever the estimate said: the plan is made of the files as they
		// were then.
		w = &capWriter{w: w, left: e.lim.MaxBytes + capMargin(e.lim.MaxBytes)}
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
	size                    int64
}

type exporter struct {
	sp  *space.Space
	req Request
	lim Limits
	// rend is what the renderer found in each page (by path): made once for an
	// export, kept with its plan, never written while a stream runs.
	rend map[string]*rendered
	// u is what the pages were found to use, read by the stream.
	u *used
	// The attachments that are not in the export (missing.go).
	retry             *space.Retry
	missing, tooLarge []string
	// grown is the size of the export with the files whose size was not known.
	grown int64
	// How many sizes were asked for, and for how long.
	asked    int
	askedFor time.Duration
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
	x := &exporter{sp: sp, req: req, lim: lim, rend: map[string]*rendered{}, retry: req.Retry}
	if x.retry == nil {
		x.retry = defaultRetry()
	}
	ex, err := x.prepare(ctx)
	if ex != nil {
		ex.x, x.grown = x, ex.Bytes
	}
	return ex, err
}

func (x *exporter) prepare(ctx context.Context) (*Export, error) {
	req := x.req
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

// pace rests, if the request says a rest is due; the error ends the export.
func (x *exporter) pace(ctx context.Context) error {
	if x.req.Pace != nil {
		return x.req.Pace(ctx)
	}
	return ctx.Err()
}

// over reports whether an export is beyond the limits; fetched counts its
// attachments that are not files of the space itself.
func (x *exporter) over(files int, bytes int64, fetched int) bool {
	if x.lim.MaxFiles > 0 && files > x.lim.MaxFiles {
		return true
	}
	if x.lim.MaxBytes > 0 && bytes > x.lim.MaxBytes {
		return true
	}
	// Each of these may have to be fetched, one after the other: a request does
	// that for some, not for thousands.
	return fetched > maxFetched && (x.lim.MaxFiles > 0 || x.lim.MaxBytes > 0)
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

// entries are the pages of the folder, in the order of their paths, the folder
// as the space spells it, and how many pages there are. Past the limit on files
// the pages are only counted: the export is a job and nothing reads them.
func (x *exporter) entries(ctx context.Context) ([]entry, string, int, error) {
	folder := strings.Trim(x.req.Folder, "/")
	if folder != "" {
		canon, ok, err := x.sp.CanonicalFolder(folder)
		if err != nil {
			return nil, "", 0, err
		}
		if !ok {
			return nil, "", 0, space.ErrNotFound
		}
		folder = canon
	}
	var out []entry
	total := 0
	cursor := ""
	for {
		if err := ctx.Err(); err != nil {
			return nil, "", 0, err
		}
		res, err := x.sp.List(index.Query{Folder: &folder, Recursive: true, Limit: 200, Cursor: cursor, Sort: "created"})
		if err != nil {
			return nil, "", 0, err
		}
		for _, it := range res.Items {
			total++
			if x.lim.MaxFiles > 0 && total > x.lim.MaxFiles {
				out = nil
				continue
			}
			out = append(out, entry{id: it.ID, path: it.Path, folder: it.Folder, title: titleOf(it.Title, it.Path), updated: it.Updated})
		}
		if res.Next == "" {
			break
		}
		cursor = res.Next
	}
	sort.Slice(out, func(i, j int) bool { return out[i].path < out[j].path })
	return out, folder, total, nil
}

// maxPageRead is the most of a page file that is read: the limit of the stream,
// else a size no page has.
func (x *exporter) maxPageRead() int64 {
	if x.lim.MaxBytes > 0 {
		return x.lim.MaxBytes
	}
	return 256 << 20
}

// errPageTooLarge: a page file is larger than an export may hold.
var errPageTooLarge = errors.New("export: page file too large")

// statSize is the size of a file of the space without reading it; -1 when it
// is not a regular file.
func (x *exporter) statSize(rel string) int64 {
	fi, err := os.Lstat(filepath.Join(x.sp.Root(), filepath.FromSlash(rel)))
	if err != nil || !fi.Mode().IsRegular() {
		return -1
	}
	return fi.Size()
}

// statStamp is the size and the modification time of a page file, for knowing
// whether it changed, without reading it.
func (x *exporter) statStamp(rel string) (size, mtime int64) {
	fi, err := os.Lstat(filepath.Join(x.sp.Root(), filepath.FromSlash(rel)))
	if err != nil || !fi.Mode().IsRegular() {
		return -1, 0
	}
	return fi.Size(), fi.ModTime().UnixNano()
}

// readPage reads a page file as the space has it on disk.
func (x *exporter) readPage(rel string) ([]byte, error) {
	f, _, err := space.OpenFileIn(x.sp.Root(), rel)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	lim := x.maxPageRead()
	b, err := io.ReadAll(io.LimitReader(f, lim+1))
	if err != nil {
		return nil, err
	}
	if int64(len(b)) > lim {
		return nil, errPageTooLarge
	}
	return b, nil
}

// assetInfo says whether the attachment at rel can be exported, how large it
// is (-1 when that is not known) and whether it is a file of the space itself.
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
				return info.Size, false, true
			}
			// It may be there all the same: opening it finds out.
			if u, may := b.(space.AssetUnknowner); may && u.Unknown(below) {
				return -1, false, true
			}
		}
	}
	return 0, false, false
}

// used is what the pages of an export refer to.
type used struct {
	assets []string
	size   map[string]int64
	page   map[string]string // the first page that uses each
	// fetched counts those that are not files of the space itself, and unsized
	// has those whose size is not known (0 in size).
	fetched int
	unsized map[string]bool
	// math says a page has a formula.
	math bool
	// pages is the size of the page files.
	pages int64
}

func newUsed() *used {
	return &used{size: map[string]int64{}, page: map[string]string{}, unsized: map[string]bool{}}
}

func (u *used) note(ctx context.Context, x *exporter, page, rel string) {
	if _, seen := u.size[rel]; seen {
		return
	}
	size, local, ok := x.assetInfo(rel)
	if !ok {
		u.size[rel] = -1
		return
	}
	if !local {
		u.fetched++
		if size < 0 {
			size = x.askSize(ctx, rel)
		}
	}
	if size < 0 {
		size, u.unsized[rel] = 0, true
	}
	u.size[rel], u.page[rel] = size, page
	u.assets = append(u.assets, rel)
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

// measure reads the pages one at a time and finds what they use. It stops as
// soon as the export is over the limits (over): what is left is a job, and a
// job reads nothing here.
func (x *exporter) measure(ctx context.Context, es []entry) (u *used, over bool, err error) {
	u = newUsed()
	for _, e := range es {
		if err := x.pace(ctx); err != nil {
			return nil, false, err
		}
		raw, err := x.readPage(e.path)
		if err != nil {
			if errors.Is(err, space.ErrNotFound) {
				continue
			}
			if errors.Is(err, errPageTooLarge) {
				return u, true, nil
			}
			return nil, false, err
		}
		u.pages += int64(len(raw))
		refs := x.refsOf(e.path, raw, true)
		u.math = u.math || refs.math
		for _, rel := range refs.assets {
			u.note(ctx, x, e.path, rel)
		}
		if x.over(len(es)+len(u.assets), u.bytes(), u.fetched) {
			return u, true, nil
		}
	}
	return u, false, nil
}

// topName is the name of the top folder of a zip and the base of its file name.
func (x *exporter) topName(folder string) string {
	if folder != "" {
		return SafeSegment(path.Base(folder))
	}
	return SafeSegment(x.req.Name)
}

// mathFiles is how many files, and how many bytes, the KaTeX files add.
func mathFiles() (n int, size int64) {
	for _, name := range publish.StaticFiles() {
		if b, _, ok := publish.Static(name); ok {
			n++
			size += int64(len(b))
		}
	}
	return n, size
}

// prepareTree is a folder or a space, as Markdown or as a site.
func (x *exporter) prepareTree(ctx context.Context) (*Export, error) {
	es, folder, total, err := x.entries(ctx)
	if err != nil {
		return nil, err
	}
	if total == 0 {
		return nil, ErrEmpty
	}
	suffix := ""
	if x.req.Format == Site {
		suffix = "-site"
	}
	ex := &Export{Filename: x.topName(folder) + suffix + ".zip", lim: x.lim}
	ex.Type = typeZip
	ex.Files = total
	if x.over(total, 0, 0) {
		ex.Mode = ModeJob
		return ex, nil
	}
	// The sizes of the files are known without reading them.
	var pages int64
	h := sha1.New() //nolint:gosec // a cache key, not a secret
	for i := range es {
		size, mtime := x.statStamp(es[i].path)
		es[i].size = max(size, 0)
		pages += es[i].size
		fmt.Fprintf(h, "%s\x00%d\x00%d\n", es[i].path, size, mtime)
	}
	ex.Bytes = pages
	if x.over(total, pages, 0) {
		ex.Mode = ModeJob
		return ex, nil
	}
	// The measurement reads and renders every page, so the same export asked for again,
	// with no page changed, takes the one made before.
	key := strings.Join([]string{x.sp.Root(), string(x.req.Format), folder, strconv.Itoa(x.lim.MaxFiles), strconv.FormatInt(x.lim.MaxBytes, 10), hex.EncodeToString(h.Sum(nil))}, "\x00")
	m, ok := plans.get(key, time.Now())
	if !ok {
		u, over, err := x.measure(ctx, es)
		if err != nil {
			return nil, err
		}
		m = &measurement{u: u, over: over, rend: x.rend}
		plans.put(key, m, time.Now())
	}
	x.rend = m.rend
	u := m.u
	x.u = u
	ex.Files, ex.Bytes = len(es)+len(u.assets), u.bytes()
	if x.req.Format == Site && u.math {
		n, size := mathFiles()
		ex.Files += n
		ex.Bytes += size
	}
	ex.Mode = ModeStream
	if m.over || x.over(ex.Files, ex.Bytes, u.fetched) {
		ex.Mode = ModeJob
		return ex, nil
	}
	if x.req.Format == Site {
		ex.run = func(ctx context.Context, w io.Writer) error { return x.writeSite(ctx, w, es, x.topName(folder), u) }
	} else {
		ex.run = func(ctx context.Context, w io.Writer) error {
			top := x.topName(folder)
			if x.req.NoTop {
				top = ""
			}
			return x.writeTree(ctx, w, es, folder, top)
		}
	}
	return ex, nil
}

// measurement is what reading the pages of an export found.
type measurement struct {
	u    *used
	over bool
	rend map[string]*rendered
}

// planCache keeps the last measurements, so that asking again costs a stat of
// the pages and nothing else; an entry is dropped after planTTL (the attachments
// are not part of the key) or when the cache is full.
type planCache struct {
	mu    sync.Mutex
	max   int
	items map[string]planItem
	order []string
}

type planItem struct {
	m  *measurement
	at time.Time
}

const planTTL = 2 * time.Minute

var plans = &planCache{max: 64, items: map[string]planItem{}}

func (c *planCache) get(key string, now time.Time) (*measurement, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	it, ok := c.items[key]
	if !ok || now.Sub(it.at) > planTTL {
		return nil, false
	}
	return it.m, true
}

func (c *planCache) put(key string, m *measurement, now time.Time) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if _, ok := c.items[key]; !ok {
		c.order = append(c.order, key)
		for len(c.order) > c.max {
			delete(c.items, c.order[0])
			c.order = c.order[1:]
		}
	}
	c.items[key] = planItem{m, now}
}
