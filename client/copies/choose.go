package copies

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/url"
	"path"
	"slices"
	"strings"
	"unicode/utf8"

	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/links"
)

// What of the changes goes in the next part, and what cannot go at all.
//
// A file the server would refuse stays here, so that it does not hold back the
// rest, and with it what would show a broken link on the server: a changed page
// that links to a held file that is new. A page and the place it moved from go
// together or not at all.

// Why a file is held.
const (
	HeldTooLarge = "too_large"
	// HeldKind: a link, or a file marked as a program.
	HeldKind = "not_an_ordinary_file"
	// HeldName: some systems cannot store the name.
	HeldName = "name"
	// HeldSetting: the settings of a space are changed on the server.
	HeldSetting = "copy_setting"
	// HeldPage: a page without an id that can be used, or that is not text.
	HeldPage = "not_a_page"
	// HeldRefused: the server does not take it.
	HeldRefused = "refused"
	// HeldType: the space does not take attachments of its type.
	HeldType = "type_not_allowed"
	// HeldContent: its content is not what its name says.
	HeldContent = "content_mismatch"
	// HeldMissing: it was moved here, and its content is not on this device.
	HeldMissing = "not_on_this_device"
	// HeldWith: it belongs with, or links to, something that is held.
	HeldWith = "with_a_held_file"
)

// picked is a part: the files of the change, and the same as changes of the
// tree. held is everything that is not going, now or later.
type picked struct {
	files   []sendFile
	changes []space.TreeChange
	held    []Held
	all     bool // nothing that could go is left for another part
}

// item is one changed file.
type item struct {
	space.TreeChange
	page       bool
	id, was    string // the page ids of the new content and of the old
	size       int64
	reason     string
	group      int // what it goes together with
	limit      int64
	refs       []string // keys of what a page refers to
	loose      string   // its text, for files that are neither page nor attachment
	attachment bool
}

func (p *pass) choose(ctx context.Context, changes []space.TreeChange) (picked, error) {
	items := make([]*item, len(changes))
	var ids []string
	for i, c := range changes {
		items[i] = &item{TreeChange: c, page: c.IsPage(), attachment: strings.HasPrefix(c.Path, space.AssetsDir+"/"), group: i}
		if !c.Deleted() {
			ids = append(ids, c.NewID)
			if c.OldID != "" {
				ids = append(ids, c.OldID)
			}
		}
	}
	if len(items) == 0 {
		return picked{}, nil
	}
	sizes, err := p.sp.BlobSizes(ctx, ids)
	if err != nil {
		return picked{}, err
	}
	// An attachment that only moved is not judged by its type again.
	gone := map[string]bool{}
	for _, it := range items {
		if it.Deleted() {
			gone[it.OldID] = true
		}
	}
	for _, it := range items {
		it.size = sizes[it.NewID]
		it.reason = p.unsendable(it, sizes[it.OldID])
		if it.reason == "" && it.attachment && !it.Deleted() && it.NewID != it.OldID && !gone[it.NewID] && !takes(p.r.Types, it.Path) {
			it.reason = HeldType
		}
	}
	if err := p.readPages(ctx, items, func(it *item, old bool, data []byte) {
		if old {
			it.was = page.Parse(data).Meta().ID()
			return
		}
		if utf8.Valid(data) {
			it.id = page.Parse(data).Meta().ID()
		}
	}); err != nil {
		return picked{}, err
	}
	known := map[string]bool{}
	for _, it := range items {
		if it.page && !it.Deleted() && it.reason == "" && (!page.ValidID(it.id) || known[it.id]) {
			it.reason = HeldPage
		}
		known[it.id] = true
	}
	groups(items)
	if err := p.holdWith(ctx, items); err != nil {
		return picked{}, err
	}
	return p.fit(ctx, items)
}

// neverSent says why the server takes no file at this path, "" when it does.
func neverSent(p string) string {
	switch {
	case strings.HasPrefix(p, ".petalbook/"):
		return HeldSetting
	case strings.HasPrefix(p, "."), strings.Contains(strings.TrimSuffix(p, "/.gitkeep"), "/."): // but for what keeps a folder
		return HeldName // hidden files are not a space's
	}
	return ""
}

// unsendable says why a file cannot go, by what is known without reading it.
func (p *pass) unsendable(it *item, was int64) string {
	if why := neverSent(it.Path); why != "" {
		return why
	}
	for _, h := range slices.Concat(p.refused, p.earlier()) {
		if h.Path == it.Path && h.Blob == it.NewID {
			it.limit = h.Limit
			return h.Reason
		}
	}
	if it.Deleted() {
		return ""
	}
	if it.NewMode != "100644" {
		return HeldKind
	}
	if it.OldID == "" && len(page.UnportablePaths([]string{it.Path})) > 0 {
		return HeldName
	}
	// A file already over the limit may get smaller.
	if limit := p.r.MaxFile; limit > 0 && it.size > limit && (it.OldID == "" || it.size >= was) {
		it.limit = limit
		return HeldTooLarge
	}
	return ""
}

// earlier are the files the server refused in an earlier sync, which are not
// tried again as long as they are the same; by hand they are, and when the
// limit they were over has changed.
func (p *pass) earlier() []Held {
	if p.byHand {
		return nil
	}
	var out []Held
	for _, h := range p.r.Held {
		if h.Reason == HeldRefused || contentStays(h, p.r.Types) || h.Reason == HeldTooLarge && h.Limit == p.r.MaxFile {
			out = append(out, h)
		}
	}
	return out
}

// readAtOnce bounds the page text held in memory while pages are looked at.
const readAtOnce = 500

// readPages gives the contents of the changed pages to f, new and old, a few
// hundred at a time.
func (p *pass) readPages(ctx context.Context, items []*item, f func(it *item, old bool, data []byte)) error {
	type want struct {
		it  *item
		old bool
	}
	var all []want
	for _, it := range items {
		if !it.page {
			continue
		}
		if it.OldID != "" {
			all = append(all, want{it, true})
		}
		if !it.Deleted() && it.reason != HeldTooLarge {
			all = append(all, want{it, false})
		}
	}
	for part := range slices.Chunk(all, readAtOnce) {
		ids := make([]string, len(part))
		for i, w := range part {
			if ids[i] = w.it.NewID; w.old {
				ids[i] = w.it.OldID
			}
		}
		data, err := p.sp.ReadBlobs(ctx, ids)
		if err != nil {
			return err
		}
		for i, w := range part {
			f(w.it, w.old, data[ids[i]])
		}
	}
	return nil
}

// groups joins the changes that are one: a page that moved (the new place and
// the old), two that changed places, a name that changed only its case, a file
// that became a folder or the other way round, and that file where it made way.
func groups(items []*item) {
	root := func(i int) int {
		for items[i].group != i {
			items[i].group = items[items[i].group].group
			i = items[i].group
		}
		return i
	}
	join := func(i, j int) {
		if a, b := root(i), root(j); a != b {
			items[max(a, b)].group = min(a, b)
		}
	}
	byID, byKey, gone, put := map[string]int{}, map[string]int{}, map[string]int{}, map[string]int{}
	same := func(m map[string]int, k string, i int) {
		if k == "" {
			return
		}
		if j, ok := m[k]; ok {
			join(i, j)
		} else {
			m[k] = i
		}
	}
	for i, it := range items {
		same(byID, it.id, i)
		same(byID, it.was, i)
		same(byKey, page.NameKey(it.Path), i)
		if it.Deleted() {
			gone[it.Path] = i
		} else {
			put[it.Path] = i
		}
	}
	byBlob := map[string][]int{}
	for _, i := range put {
		byBlob[items[i].NewID] = append(byBlob[items[i].NewID], i)
	}
	for _, i := range gone {
		for _, j := range byBlob[items[i].OldID] {
			if space.IsCopyOf(items[j].Path, items[i].Path, items[i].OldID) {
				join(i, j)
			}
		}
	}
	for i, it := range items {
		other := gone
		if it.Deleted() {
			other = put
		}
		for d := path.Dir(it.Path); d != "."; d = path.Dir(d) {
			if j, ok := other[d]; ok {
				join(i, j)
			}
		}
	}
	for i := range items {
		items[i].group = root(i)
	}
}

// holdWith holds what goes together with a held file, and the pages that link
// to a held one the server does not have.
func (p *pass) holdWith(ctx context.Context, items []*item) error {
	any := false
	for _, it := range items {
		any = any || it.reason != ""
	}
	if !any {
		return nil
	}
	if err := p.readPages(ctx, items, func(it *item, old bool, data []byte) {
		if old || it.reason != "" {
			return
		}
		doc := page.Parse(data)
		for _, l := range links.Extract(it.Path, data) {
			it.refs = append(it.refs, "path:"+page.NameKey(l.Path))
			if l.ID != "" {
				it.refs = append(it.refs, "id:"+l.ID)
			}
		}
		for _, a := range index.AssetRefs(doc.Body, doc.Meta().Cover(), path.Dir(it.Path)) {
			it.refs = append(it.refs, "path:"+index.RefKey(a))
		}
		it.loose = doc.Body
	}); err != nil {
		return err
	}
	byRef, byGroup := map[string][]*item{}, map[int][]*item{}
	for _, it := range items {
		byGroup[it.group] = append(byGroup[it.group], it)
		for _, r := range it.refs {
			byRef[r] = append(byRef[r], it)
		}
	}
	var next []*item
	for _, it := range items {
		if it.reason != "" {
			next = append(next, it)
		}
	}
	hold := func(it *item) {
		if it.reason == "" {
			it.reason = HeldWith
			next = append(next, it)
		}
	}
	for len(next) > 0 {
		it := next[len(next)-1]
		next = next[:len(next)-1]
		for _, o := range byGroup[it.group] {
			hold(o)
		}
		if it.Deleted() || it.OldID != "" && it.id == it.was {
			continue // the server has something at that place
		}
		for _, o := range byRef["path:"+page.NameKey(it.Path)] {
			hold(o)
		}
		// A page that only moved is found there by its id.
		if it.page && it.id != "" && !slices.ContainsFunc(byGroup[it.group], func(o *item) bool { return o.was == it.id }) {
			for _, o := range byRef["id:"+it.id] {
				hold(o)
			}
		}
		if !it.page && !it.attachment {
			name := path.Base(it.Path)
			for _, o := range items {
				if o.loose != "" && (strings.Contains(o.loose, name) || strings.Contains(o.loose, (&url.URL{Path: name}).EscapedPath())) {
					hold(o)
				}
			}
		}
	}
	return nil
}

// fit takes as much of what can go as fits in one change, in an order in which
// nothing refers to what comes later where that can be: attachments, new pages,
// changed ones, what is gone.
func (p *pass) fit(ctx context.Context, items []*item) (picked, error) {
	var out picked
	byGroup := map[int][]*item{}
	for _, it := range items {
		if it.reason != "" {
			out.held = append(out.held, Held{Path: it.Path, Reason: it.reason, Blob: it.NewID, Limit: it.limit})
			continue
		}
		byGroup[it.group] = append(byGroup[it.group], it)
	}
	rank := func(it *item) int {
		switch {
		case it.Deleted():
			return 3
		case it.OldID != "":
			return 2
		case it.page:
			return 1
		}
		return 0
	}
	order := make([][]*item, 0, len(byGroup))
	first := map[int]int{}
	for _, it := range items {
		if g := byGroup[it.group]; g != nil && it.reason == "" && it == g[0] {
			order = append(order, g)
			first[it.group] = 3
			for _, o := range g {
				first[it.group] = min(first[it.group], rank(o))
			}
		}
	}
	slices.SortStableFunc(order, func(a, b []*item) int { return first[a[0].group] - first[b[0].group] })
	var text int64
	out.all = true
	for _, g := range order {
		var add int64
		for _, it := range g {
			if it.page && !it.Deleted() {
				add += it.size
			}
		}
		if n := len(out.files); n > 0 && (n+len(g) > p.files || text+add > p.text) {
			out.all = false
			break
		}
		text += add
		for _, it := range g {
			f := sendFile{Path: it.Path, Was: it.was, BaseBlob: it.OldID, Delete: it.Deleted(), Blob: it.NewID, Size: it.size}
			switch {
			case it.Deleted():
			case it.page:
				f.ID = it.id
			default:
				h := sha256.New()
				if err := p.sp.CopyBlob(ctx, it.NewID, h); err != nil {
					return picked{}, err
				}
				f.SHA256 = hex.EncodeToString(h.Sum(nil))
			}
			out.files = append(out.files, f)
			out.changes = append(out.changes, it.TreeChange)
		}
	}
	return out, nil
}
