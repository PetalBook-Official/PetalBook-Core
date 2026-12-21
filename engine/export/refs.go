package export

import (
	"bytes"
	"path"
	"strings"
	"sync/atomic"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/publish"
)

// measured counts the pages the renderer was run on for an export's plan (a
// test reads it to see that a plan is made once).
var measured atomic.Int64

const bomBytes = "\xef\xbb\xbf"

// pageRefs is what a page file refers to.
type pageRefs struct {
	// off is where the body starts in the file as it is stored (after the BOM
	// and the header, in whatever line endings the file has).
	off int
	// refs are the destinations the text scanner found, with offsets in the file.
	refs []ref
	// assets are the attachments the page uses, in order and without repeats:
	// those of the scanner, the cover, and any the renderer finds that the
	// scanner did not (so what an export carries, and what it counts, is never
	// less than what the page shows).
	assets []string
	// cover is the attachment named by the header's cover, "" for none.
	cover string
	// math says the page has a formula.
	math bool
}

// bodyOffset is where the body of the file raw starts, given the body Parse
// read from it (a suffix of the text with the line endings made "\n").
func bodyOffset(raw []byte, body string) int {
	start := 0
	if bytes.HasPrefix(raw, []byte(bomBytes)) {
		start = len(bomBytes)
	}
	norm := string(raw[start:])
	if strings.Contains(norm, "\r\n") {
		norm = strings.ReplaceAll(norm, "\r\n", "\n")
	}
	hl := len(norm) - len(body)
	if hl <= 0 {
		return start
	}
	pos := start
	for i := strings.Count(norm[:hl], "\n"); i > 0; i-- {
		j := bytes.IndexByte(raw[pos:], '\n')
		if j < 0 {
			return len(raw)
		}
		pos += j + 1
	}
	return pos
}

// rendered is what the renderer finds in a page: the attachments it shows and
// whether it has math. Rendering is the costly part of reading a page, so it is
// done once for an export (and kept with a cached plan).
type rendered struct {
	assets []string
	math   bool
}

// refsOf reads what the page file raw (the page at rel) refers to. The renderer's
// part is taken from what was found before (x.rend), or found now; when store is
// set it is kept for the stream.
func (x *exporter) refsOf(rel string, raw []byte, store bool) *pageRefs {
	doc := page.Parse(raw)
	r := &pageRefs{off: bodyOffset(raw, doc.Body)}
	seen := map[string]bool{}
	add := func(a string) {
		if a != "" && !seen[a] {
			seen[a] = true
			r.assets = append(r.assets, a)
		}
	}
	for _, d := range scan(string(raw[r.off:])) {
		d.start += r.off
		d.end += r.off
		r.refs = append(r.refs, d)
		if t, ok := resolve(rel, d.dest); ok {
			add(t.asset)
		}
	}
	r.cover = publish.CoverRel(doc.Meta())
	add(r.cover)
	rd, ok := x.rend[rel]
	if !ok {
		measured.Add(1)
		dir := path.Dir(rel)
		if dir == "." {
			dir = ""
		}
		out := publish.Body(doc.Body, publish.Options{Dir: dir, AssetURL: func(string) (string, bool) { return "x", true }})
		rd = &rendered{assets: out.Assets, math: out.HasMath}
		if store {
			x.rend[rel] = rd
		}
	}
	r.math = rd.math
	for _, a := range rd.assets {
		add(a)
	}
	return r
}
