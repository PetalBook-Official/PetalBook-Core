package index

import (
	"encoding/json"
	"net/url"
	"path"
	"slices"
	"sort"
	"strings"
	"time"
	"unicode"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/headings"
	"petalbook.app/core/internal/links"
)

// Entry is what the index keeps about one page file.
type Entry struct {
	ID, Path, Folder string
	Title, Subtitle  string   // "" when the page has none
	Sources          []string // where the text comes from, in file order
	Label            string
	Untitled         bool
	Type             string
	Tags             []string
	Created          string // as written in the header (YYYY-MM-DD), or ""
	CreatedKey       int64  // sort key: the created date, else the file's mtime
	MtimeNs          int64
	Size             int64
	Rev              string
	Excerpt          string
	Icon, Color      string // the page's own, from its header, or ""
	// Cover is the path from the root of the space of the page's cover image
	// (see coverOf), or "".
	Cover string
	// PropsJSON is the JSON object of the header's properties (see propsOf),
	// "" for none.
	PropsJSON string
	// PartialJSON is the JSON array of the keys whose copy in PropsJSON is not
	// the whole of the value (see propsOf), "" for none.
	PartialJSON string

	props []propRow
	// refs are the addresses of the body that point into assets/, checks the
	// problems of the page (see annotate).
	refs []assetRef
	// allRefs are every file under assets/ the page refers to, without the limit
	// of refs (see allAssetRefs): the rows of asset_refs.
	allRefs []string
	checks  []checkRow
	// links are the links to other pages (see internal/links), without the
	// ones to the page itself.
	links []links.Link
	// linkLines are the lines of the file the links are on (see linkLine).
	linkLines []int
	// anchors are the anchors of the page's headings, each once (see
	// internal/headings): the rows of anchors.
	anchors []string

	// Text fed to the full-text index, already tokenized.
	ftsTitle, ftsSubtitle, ftsSource, ftsBody string
}

// BuildEntry parses a page file. When the file cannot be a page (no usable
// id), it returns the first problem instead and no entry.
func BuildEntry(rel string, data []byte, mtimeNs int64) (*Entry, *page.Problem) {
	doc := page.Parse(data)
	if ps := doc.Problems(); len(ps) > 0 {
		return nil, &ps[0]
	}
	m := doc.Meta()
	title := m.Title()
	label, untitled := page.Label(title, doc.Body)
	e := &Entry{
		ID: m.ID(), Path: rel, Folder: folderOf(rel),
		Title: title, Subtitle: m.Subtitle(), Label: label, Untitled: untitled,
		Type: m.Type(), Tags: m.Tags(), Created: m.Created(),
		MtimeNs: mtimeNs, Size: int64(len(data)), Rev: page.Rev(data),
		Excerpt: page.Excerpt(doc.Body),
		Icon:    m.Icon(), Color: m.Color(),
	}
	texts := ftsTexts(title, m.Subtitle(), m.Sources(), doc.Body)
	e.ftsTitle, e.ftsSubtitle, e.ftsSource, e.ftsBody = texts[0], texts[1], texts[2], texts[3]
	if e.Tags == nil {
		e.Tags = []string{}
	}
	e.Sources = m.Sources()
	if e.Sources == nil {
		e.Sources = []string{}
	}
	var partial []string
	e.props, e.PropsJSON, partial = propsOf(m, doc.InexactKeys())
	// The sources are rows of the props table like a list property, so a
	// filter, a sort and the columns of a board work on them with no code of
	// their own; they are not in the properties of the page (props column).
	for i, s := range e.Sources {
		_, r, _, _ := scalarProp(s)
		e.props = append(e.props, propRow{key: "source", pos: i, val: r.val, skey: r.skey})
	}
	if len(partial) > 0 {
		b, _ := json.Marshal(partial)
		e.PartialJSON = string(b)
	}
	e.refs = assetRefsMax(doc.Body, e.Folder, maxRowsPerKind)
	e.allRefs = allAssetRefs(doc.Body, m.Cover(), e.Folder)
	var coverRef assetRef
	e.Cover, coverRef = coverOf(m.Cover(), e.Folder)
	if coverRef.rel != "" && !slices.ContainsFunc(e.refs, func(r assetRef) bool { return r.rel == coverRef.rel }) {
		// A cover under assets/ is checked like an image of the body, so a
		// missing one is listed in Check (missing_asset). It comes on top of
		// the body's maxRowsPerKind: it is one more at most.
		e.refs = append(e.refs, coverRef)
	}
	for _, l := range links.Extract(rel, data) {
		if (l.ID != "" && l.ID == e.ID) || (l.ID == "" && l.Path == rel) {
			continue
		}
		e.links = append(e.links, l)
	}
	if len(e.links) > 0 {
		var nl []int // the offsets of the newlines of the file
		for i, c := range data {
			if c == '\n' {
				nl = append(nl, i)
			}
		}
		e.linkLines = make([]int, len(e.links))
		for i, l := range e.links {
			e.linkLines[i] = linkLine(l, nl)
		}
	}
	for _, h := range headings.Of(doc.Body) {
		e.anchors = append(e.anchors, h.Anchor)
	}
	e.CreatedKey = mtimeNs
	if t, err := time.Parse("2006-01-02", e.Created); err == nil {
		e.CreatedKey = t.UnixNano()
	} else {
		e.Created = "" // not a date: do not show it as one
	}
	return e, nil
}

// imageExt are the extensions of the images a client shows (the list of the
// web app's page files).
var imageExt = map[string]bool{".png": true, ".jpg": true, ".jpeg": true, ".gif": true, ".webp": true, ".avif": true, ".svg": true, ".bmp": true, ".ico": true}

// ftsTexts is what a full-text table is given of a page, in the order of its
// columns (ftsColumns): the index and a Matcher make their rows with it. body
// is Markdown.
func ftsTexts(title, subtitle string, sources []string, body string) [4]string {
	return [4]string{Fold(title), Fold(subtitle), Fold(strings.Join(sources, " ")), Fold(page.PlainText(body))}
}

// coverOf is the cover a listing shows for the address a header names in a
// page of folder: the path of an image of the space, resolved like an image
// of the body, or "". An external address is never one: a listing would
// otherwise make every reader who browses it fetch from the hosts behind the
// cards on screen. When the path is under assets/, the address is also
// returned as a reference for the missing-attachment check.
func coverOf(address, folder string) (string, assetRef) {
	// Longer than a write takes (written by hand): not kept, as it would be in
	// every listing row that carries the page.
	if len(address) > page.MaxCoverBytes {
		return "", assetRef{}
	}
	rel, ok := resolveSpacePath(address, folder)
	if !ok || !imageExt[strings.ToLower(path.Ext(rel))] {
		return "", assetRef{}
	}
	var ref assetRef
	if strings.HasPrefix(rel, "assets/") {
		ref = assetRef{written: address, rel: rel}
	}
	return rel, ref
}

func folderOf(rel string) string {
	d := path.Dir(rel)
	if d == "." {
		return ""
	}
	return d
}

func sourcesJSON(sources []string) string { return tagsJSON(sources) }

func tagsJSON(tags []string) string {
	b, _ := json.Marshal(tags)
	return string(b)
}

// sepToken stands for punctuation in the full-text index. It is a private-use
// character, which SQLite's tokenizer treats as part of a word, so it becomes
// a token of its own and a phrase query cannot match across it.
const sepToken = ""

func isCJK(r rune) bool {
	return unicode.Is(unicode.Han, r) || unicode.Is(unicode.Hiragana, r) ||
		unicode.Is(unicode.Katakana, r) || unicode.Is(unicode.Hangul, r)
}

// Fold prepares text for the full-text index, and is also applied to search
// terms so both sides agree:
//
//   - every CJK character becomes a word of its own, so one- and two-character
//     Chinese words can be found with a phrase query;
//   - punctuation and symbols become sepToken (once per run), so "栀子花" does
//     not match "栀子，花开了";
//   - a blank line, or a line break after CJK text (a line of verse), counts as
//     punctuation too, while a line break inside Latin text does not.
func Fold(s string) string {
	var b strings.Builder
	b.Grow(len(s) * 4 / 3)
	started, pending, prevCJK := false, false, false
	newlines := 0
	space := func() {
		if n := b.Len(); n > 0 && b.String()[n-1] != ' ' {
			b.WriteByte(' ')
		}
	}
	for _, r := range s {
		switch {
		case r == '\n':
			newlines++
			if newlines >= 2 || prevCJK {
				pending = true
			}
			space()
		case unicode.IsSpace(r):
			space()
		case unicode.IsPunct(r) || unicode.IsSymbol(r):
			newlines = 0
			pending = true
			space()
		default:
			newlines = 0
			if pending && started {
				b.WriteString(sepToken)
				b.WriteByte(' ')
			}
			pending = false
			started = true
			if isCJK(r) {
				space()
				b.WriteRune(r)
				b.WriteByte(' ')
				prevCJK = true
			} else {
				b.WriteRune(r)
				prevCJK = false
			}
		}
	}
	return b.String()
}

// MatchQuery turns what a person typed into an FTS5 expression: each
// whitespace-separated term becomes a phrase and all of them must match. ok is
// false when the text holds nothing searchable (empty, or only punctuation).
func MatchQuery(q string) (match string, ok bool) {
	var parts []string
	for _, term := range strings.Fields(q) {
		if f := strings.TrimSpace(Fold(term)); f != "" {
			parts = append(parts, `"`+f+`"`)
		}
	}
	if len(parts) == 0 {
		return "", false
	}
	return strings.Join(parts, " AND "), true
}

// linkLine is the line of the file (from 1) a link is on, given the offsets of
// the newlines of the file: where its destination is written, or, for a link
// whose destination is in a reference definition, where its paragraph starts.
// It is 0 when the link could not be located.
func linkLine(l links.Link, newlines []int) int {
	at := l.DestStart
	if l.Def || at < 0 {
		at = l.BlockStart
	}
	if at < 0 {
		at = l.DestStart
	}
	if at < 0 {
		return 0
	}
	return sort.SearchInts(newlines, at) + 1
}

// anchorKey is the anchor of a link as the anchors table has it: percent-encoding
// undone (a link may write 小节 as %E5%B0%8F%E8%8A%82), nothing else changed.
func anchorKey(a string) string {
	if strings.IndexByte(a, '%') < 0 {
		return a
	}
	if d, err := url.PathUnescape(a); err == nil {
		return d
	}
	return a
}
