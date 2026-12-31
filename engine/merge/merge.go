// Package merge is the three-way merge of two versions of a set of pages
// that both come from one base: the merge two devices on one repository need
// when each has changed pages since they last agreed.
//
// It is pure: pages in, pages out, no Git, no files. Pages are paired by the
// id in their header, not by path, so a rename on one side and an edit on the
// other meet. Each pair is merged by part: the path, the header field by
// field, the body line by line (diff3). What cannot be merged is never
// dropped: the page keeps ours, and theirs is saved as a conflict copy, a new
// page next to it that names the page in its header (page.ConflictOfKey). The
// copy is never public by itself: whether theirs was public, and its address,
// are not in it, and the page keeps its own. A change beats a deletion.
package merge

import (
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"path"
	"sort"
	"strings"

	"petalbook.app/core/engine/page"
)

// Page is one page file: where it is and what is in it.
type Page struct {
	ID   string // the id in the header; Merge fills it in
	Path string // slash-separated, relative to the space
	Data []byte // the file as it is, header and body
}

// Kind says what a conflict is about.
type Kind string

const (
	// KindBody: both sides changed the same lines differently. The page keeps
	// ours (with every part of theirs that did not overlap); a conflict copy
	// holds theirs whole, but for whether it is public and its address
	// (page.IsPublishKey).
	KindBody Kind = "body"
	// KindHeader: both sides changed one header field to different values.
	// Ours is kept; theirs is in Theirs, and the page's conflict copy (CopyID,
	// CopyPath) holds theirs as with KindBody, header included. One page gets
	// one copy, however many of its fields and its body conflict: every such
	// Conflict names the same copy.
	KindHeader Kind = "header"
	// KindPath: both sides moved the page to different paths. Ours is kept.
	KindPath Kind = "path"
	// KindName: two pages ended up at one path (compared as a file system
	// does); the later one was given a numbered name.
	KindName Kind = "name"
)

// Conflict is something both sides did that the merge could not combine.
type Conflict struct {
	Kind     Kind
	ID       string // the page
	Path     string // where the page is in the result
	Field    string // KindHeader: the field
	Ours     string // KindHeader, KindPath: our value
	Theirs   string // KindHeader, KindPath: their value
	CopyID   string // KindBody, KindHeader: the conflict copy's id
	CopyPath string // KindBody, KindHeader: the conflict copy's path
}

// Result is the merged set, sorted by path, and what could not be combined.
type Result struct {
	Pages     []Page
	Conflicts []Conflict
}

// CopySuffix follows the title of a conflict copy.
const CopySuffix = " (conflict copy)"

// Options change what Merge does where neither side is more right than the other.
type Options struct {
	// OursFirst: ours is the copy other people share, so what it has stays as
	// it is. When two pages end up at one path, a page that ours already had
	// there keeps it and the other is numbered (without it the one whose id
	// sorts first keeps it); and a version of theirs that ours already keeps
	// as a conflict copy is not kept a second time.
	OursFirst bool
	// Used reports ids that pages outside the three sets have; no conflict
	// copy gets one of them. May be nil.
	Used func(id string) bool
}

// Merge merges ours and theirs, both edits of base. The same input always
// gives the same output, conflict copy ids included.
func Merge(base, ours, theirs []Page) Result { return MergeWith(base, ours, theirs, Options{}) }

// MergeWith is Merge with options.
func MergeWith(base, ours, theirs []Page, opt Options) Result {
	bm, om, tm := index(base), index(ours), index(theirs)
	keys := make(map[string]struct{}, len(bm)+len(om)+len(tm))
	for _, m := range []map[string]*entry{bm, om, tm} {
		for k := range m {
			keys[k] = struct{}{}
		}
	}
	sorted := make([]string, 0, len(keys))
	for k := range keys {
		sorted = append(sorted, k)
	}
	sort.Strings(sorted)

	used := map[string]bool{}
	for _, m := range []map[string]*entry{bm, om, tm} {
		for _, e := range m {
			used[e.id] = true
		}
	}

	var res Result
	type copyJob struct {
		theirs *entry
		at     int   // index into out
		confs  []int // indexes into res.Conflicts that name the copy
	}
	var out []Page
	stays := map[int]bool{} // indexes into out: pages at the path ours has them at
	var copies []copyJob
	for _, k := range sorted {
		b, o, t := bm[k], om[k], tm[k]
		n := len(out)
		switch {
		case o == nil && t == nil:
			// deleted on both sides, or never there
		case o == nil:
			if b == nil || !b.same(t) {
				out = append(out, t.page())
			}
		case t == nil:
			if b == nil || !b.same(o) {
				out = append(out, o.page())
			}
		case o.same(t):
			out = append(out, o.page())
		case b != nil && b.same(t):
			out = append(out, o.page())
		case b != nil && b.same(o):
			out = append(out, t.page())
		default:
			p, conf, bodyConflict := mergeOne(b, o, t)
			out = append(out, p)
			if bodyConflict {
				conf = append(conf, Conflict{Kind: KindBody, ID: p.ID, Path: p.Path})
			}
			// Any conflict that drops a value of theirs from the page (a body
			// or a header field) saves theirs whole as one copy.
			var confs []int
			for _, c := range conf {
				if c.Kind == KindBody || c.Kind == KindHeader {
					confs = append(confs, len(res.Conflicts))
				}
				res.Conflicts = append(res.Conflicts, c)
			}
			if len(confs) > 0 {
				copies = append(copies, copyJob{t, len(out) - 1, confs})
			}
		}
		if o != nil && len(out) > n && out[n].Path == o.path {
			stays[n] = true
		}
	}

	// Two pages at one path: the later one is numbered.
	taken := map[string]bool{}
	order := make([]int, 0, len(out))
	for i := range out {
		if opt.OursFirst && stays[i] {
			order = append(order, i)
		}
	}
	for i := range out {
		if !opt.OursFirst || !stays[i] {
			order = append(order, i)
		}
	}
	for _, i := range order {
		out[i].Path = freePath(out[i].Path, taken, func(from, to string) {
			res.Conflicts = append(res.Conflicts, Conflict{Kind: KindName, ID: out[i].ID, Path: to, Ours: from, Theirs: to})
		})
	}
	// Conflict copies come after, so they never take a name a page has.
	pathOf := func(id string) (string, bool) {
		for _, p := range out {
			if p.ID == id {
				return p.Path, true
			}
		}
		return "", false
	}
	for _, c := range copies {
		if opt.OursFirst {
			id := copyID(c.theirs, func(string) bool { return false })
			if e := om[id]; e != nil && c.theirs.id != "" && e.doc.Meta().String(page.ConflictOfKey) == c.theirs.id {
				if at, ok := pathOf(id); ok {
					for _, i := range c.confs {
						res.Conflicts[i].CopyID, res.Conflicts[i].CopyPath = id, at
					}
					continue
				}
			}
		}
		cp := conflictCopy(c.theirs, out[c.at], func(id string) bool {
			if used[id] || (opt.Used != nil && opt.Used(id)) {
				return true
			}
			used[id] = true
			return false
		})
		cp.Path = freePath(cp.Path, taken, nil)
		out = append(out, cp)
		for _, i := range c.confs {
			res.Conflicts[i].CopyID = cp.ID
			res.Conflicts[i].CopyPath = cp.Path
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	res.Pages = out
	return res
}

// entry is a page parsed once.
type entry struct {
	id   string
	path string
	data []byte
	doc  *page.Doc
	norm string // data with LF line ends
}

func (e *entry) page() Page { return Page{ID: e.id, Path: e.path, Data: e.data} }

// same: the same path and the same text (line ends aside).
func (e *entry) same(o *entry) bool { return e.path == o.path && e.norm == o.norm }

// index pairs pages by id; a page without one, or one whose id was already
// seen, is paired by its path, so no file is ever left out.
func index(pages []Page) map[string]*entry {
	ps := append([]Page(nil), pages...)
	sort.SliceStable(ps, func(i, j int) bool { return ps[i].Path < ps[j].Path })
	m := make(map[string]*entry, len(ps))
	for _, p := range ps {
		doc := page.Parse(p.Data)
		e := &entry{id: doc.Meta().ID(), path: p.Path, data: p.Data, doc: doc,
			norm: strings.ReplaceAll(string(p.Data), "\r\n", "\n")}
		key := e.id
		if key == "" || m[key] != nil {
			key = "path:" + p.Path
		}
		if m[key] != nil {
			continue // the same path twice in one set: keep the first
		}
		m[key] = e
	}
	return m
}

// mergeOne merges a page present on both sides and changed on at least one,
// in a way the shortcuts do not cover. b may be nil (created on both sides).
func mergeOne(b, o, t *entry) (Page, []Conflict, bool) {
	var conf []Conflict
	if b == nil {
		b = &entry{doc: page.Parse(nil)}
	}

	pth := o.path
	switch {
	case o.path == b.path:
		pth = t.path
	case t.path == b.path || t.path == o.path:
	default:
		conf = append(conf, Conflict{Kind: KindPath, ID: o.id, Path: o.path, Ours: o.path, Theirs: t.path})
	}

	if o.doc.Meta().Newer() || t.doc.Meta().Newer() || b.doc.Meta().Newer() {
		// The text of a format this version does not know is taken whole or kept
		// beside the other, never put together.
		data := o.data
		if b.norm == o.norm {
			data = t.data
		}
		return Page{ID: o.id, Path: pth, Data: data}, conf, b.norm != o.norm && b.norm != t.norm && o.norm != t.norm
	}

	meta, hc := mergeMeta(b.doc.Meta(), o.doc.Meta(), t.doc.Meta())
	for i := range hc {
		hc[i].ID, hc[i].Path = o.id, pth
	}
	conf = append(conf, hc...)

	bl, bnl := splitLines(b.doc.Body)
	ol, onl := splitLines(o.doc.Body)
	tl, tnl := splitLines(t.doc.Body)
	lines, bodyConflict := merge3(bl, ol, tl)
	nl, _ := scalar3(bnl, onl, tnl)

	doc := page.Parse(o.data)
	doc.SetBody(joinLines(lines, nl))
	if len(meta) > 0 || doc.HasHeader() {
		if err := doc.SetMeta(meta); err != nil {
			// Cannot happen for values that were read from a header; if it
			// does, ours is the page and theirs a copy.
			doc = page.Parse(o.data)
			doc.SetBody(joinLines(lines, nl))
			bodyConflict = true
		}
	}
	data := doc.Bytes()
	if strings.Contains(string(o.data), "\r\n") {
		data = []byte(strings.ReplaceAll(string(data), "\n", "\r\n"))
	}
	return Page{ID: o.id, Path: pth, Data: data}, conf, bodyConflict
}

func scalar3(b, o, t bool) (bool, bool) {
	switch {
	case o == t, t == b:
		return o, false
	case o == b:
		return t, false
	}
	return o, true
}

// splitLines cuts a body into lines without their ends; nl says whether the
// last one had an end, so a missing final newline is a flag and not a
// difference in a line.
func splitLines(body string) ([]string, bool) {
	if body == "" {
		return nil, false
	}
	nl := strings.HasSuffix(body, "\n")
	if nl {
		body = body[:len(body)-1]
	}
	return strings.Split(body, "\n"), nl
}

func joinLines(lines []string, nl bool) string {
	s := strings.Join(lines, "\n")
	if nl && len(lines) > 0 {
		s += "\n"
	}
	return s
}

// mergeMeta merges headers field by field. The order is ours, then fields
// only theirs has. A field changed on one side takes that change; the same
// change on both is one; different changes keep ours and report theirs.
func mergeMeta(b, o, t page.Meta) (page.Meta, []Conflict) {
	type val struct {
		v  any
		ok bool
	}
	get := func(m page.Meta, k string) val { v, ok := m.Get(k); return val{v, ok} }
	eq := func(x, y val) bool { return x.ok == y.ok && (!x.ok || page.ValuesEqual(x.v, y.v)) }
	show := func(x val) string {
		if !x.ok {
			return "(removed)"
		}
		if j, err := json.Marshal(x.v); err == nil {
			return string(j)
		}
		return fmt.Sprint(x.v)
	}
	var keys []string
	for _, f := range o {
		keys = append(keys, f.Key)
	}
	for _, f := range t {
		if o.Index(f.Key) < 0 {
			keys = append(keys, f.Key)
		}
	}
	var out page.Meta
	var conf []Conflict
	for _, k := range keys {
		bv, ov, tv := get(b, k), get(o, k), get(t, k)
		pick := ov
		switch {
		case eq(ov, tv), eq(tv, bv), k == "id":
		case eq(ov, bv):
			pick = tv
		default:
			conf = append(conf, Conflict{Kind: KindHeader, Field: k, Ours: show(ov), Theirs: show(tv)})
		}
		if pick.ok {
			out = append(out, page.Field{Key: k, Value: pick.v})
		}
	}
	return out, conf
}

// freePath returns p, or p with a number if a file system would see it as a
// path in taken; the result is added to taken. renamed is told of a change.
func freePath(p string, taken map[string]bool, renamed func(from, to string)) string {
	dir, file := path.Split(p)
	ext := path.Ext(file)
	stem := strings.TrimSuffix(file, ext)
	q := p
	for n := 2; taken[page.NameKey(q)]; n++ {
		q = dir + page.NumberedStem(stem, n) + ext
	}
	taken[page.NameKey(q)] = true
	if q != p && renamed != nil {
		renamed(p, q)
	}
	return q
}

// conflictCopy is theirs as a new page next to merged: all of it but the
// fields that would make the copy public.
func conflictCopy(t *entry, merged Page, used func(id string) bool) Page {
	doc := page.Parse(t.data)
	meta := doc.Meta().Clone()
	title := meta.Title()
	if title == "" {
		title = strings.TrimSuffix(path.Base(merged.Path), path.Ext(merged.Path))
	}
	title += CopySuffix
	id := copyID(t, used)
	set := func(k string, v any) {
		if i := meta.Index(k); i >= 0 {
			meta[i].Value = v
		} else {
			meta = append(meta, page.Field{Key: k, Value: v})
		}
	}
	set("id", id)
	set("title", title)
	// Which page it is a copy of; what a copy of a copy said of its own
	// original does not hold for this one.
	if t.id != "" {
		set(page.ConflictOfKey, t.id)
	} else if i := meta.Index(page.ConflictOfKey); i >= 0 {
		meta = append(meta[:i], meta[i+1:]...)
	}
	// Publishing the copy is for the person to decide, and the address is the page's.
	meta = meta.WithoutPublish()
	// The id first, as in every page.
	sort.SliceStable(meta, func(i, j int) bool { return meta[i].Key == "id" && meta[j].Key != "id" })
	newer := meta.Newer()
	_ = doc.SetMeta(meta)
	data := doc.Bytes()
	if newer {
		data, _ = page.WithMeta(t.data, meta)
	} else if strings.Contains(string(merged.Data), "\r\n") {
		data = []byte(strings.ReplaceAll(string(data), "\n", "\r\n"))
	}
	ext := path.Ext(merged.Path)
	stem := page.FileStem(title)
	if stem == "" {
		stem = "conflict copy"
	}
	return Page{ID: id, Path: path.Join(path.Dir(merged.Path), stem+ext), Data: data}
}

// ConflictCopy is the text of p as a page of its own beside it, as a merge keeps
// what it cannot combine: with the id CopyID, and in the header the page it is of.
// The path may be taken.
func ConflictCopy(p Page) Page {
	t := &entry{id: page.Parse(p.Data).Meta().ID(), data: p.Data}
	return conflictCopy(t, p, func(string) bool { return false })
}

const idAlphabet = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"

// CopyID is the id the conflict copy of this version of a page gets when
// nothing else has it.
func CopyID(p Page) string {
	return copyID(&entry{id: page.Parse(p.Data).Meta().ID(), data: p.Data}, func(string) bool { return false })
}

// copyID derives an id from the page it copies, so the same merge always
// makes the same copy; the ids used reports are skipped.
func copyID(t *entry, used func(id string) bool) string {
	for n := 0; ; n++ {
		sum := sha256.Sum256([]byte(fmt.Sprintf("%s\x00%d\x00%s", t.id, n, t.data)))
		var b [10]byte
		for i := range b {
			b[i] = idAlphabet[sum[i]&31]
		}
		id := string(b[:])
		if !used(id) {
			return id
		}
	}
}
