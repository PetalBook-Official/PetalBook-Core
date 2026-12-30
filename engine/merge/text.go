package merge

import (
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"

	"petalbook.app/core/engine/page"
)

// The merge of a save: a page changed while somebody typed, and what they
// typed is brought onto it without a question, or not at all. It matches lines
// as Merge does, and is stricter in what it answers: where Merge keeps ours and
// makes a conflict copy, Save says no and the person is asked.

// MaxText is the longest page (each of the three) Save merges.
const MaxText = 2 << 20

// maxDepth is the deepest nesting of lists and quotes that is compared.
const maxDepth = 32

// Save merges the page as it is now (ours) and the page as one person makes it
// (theirs), both edits of base. ok is false when a person has to look:
//
//   - both changed the same header field differently, or a header does not read;
//   - both changed the same lines, or both added something at one place;
//   - a line one side moved or added is one the other moved, added or deleted:
//     the text would be there twice, or come back after it was deleted;
//   - the result has a paragraph, list item, table row, code block, formula or
//     HTML block that neither side has as it stands and in that kind of place
//     (two edits of one paragraph, a code block opened around someone's text);
//   - a table row would stand under another head than the one it was written
//     under;
//   - a footnote or link definition would be there twice, or be gone while the
//     text still names it;
//   - finding out would take too long (work.go).
//
// The header is merged by field; its order is for the caller to settle.
func Save(base, ours, theirs *page.Doc) (meta page.Meta, body string, ok bool) {
	for _, d := range []*page.Doc{base, ours, theirs} {
		if len(d.Problems()) > 0 || len(d.Body) > MaxText || d.Meta().Newer() {
			return nil, "", false
		}
	}
	bm, om, tm := base.Meta(), ours.Meta(), theirs.Meta()
	meta, conf := mergeMeta(bm, om, tm)
	if len(conf) > 0 || splitPair(bm, om, tm, "cover", "cover_position") {
		return nil, "", false
	}
	body, ok = mergeTextIn(newWork(), base.Body, ours.Body, theirs.Body)
	return meta, body, ok
}

// splitPair reports whether two fields that belong together were changed by
// one side each.
func splitPair(b, o, t page.Meta, x, y string) bool {
	changed := func(m page.Meta, k string) bool {
		bv, bok := b.Get(k)
		v, ok := m.Get(k)
		return ok != bok || ok && !page.ValuesEqual(bv, v)
	}
	same := func(k string) bool {
		ov, ook := o.Get(k)
		tv, tok := t.Get(k)
		return ook == tok && (!ook || page.ValuesEqual(ov, tv))
	}
	return !(same(x) && same(y)) &&
		(changed(o, x) && changed(t, y) || changed(o, y) && changed(t, x))
}

// edit replaces the lines [lo, hi) of base by lines.
type edit struct {
	lo, hi int
	lines  []string
}

func (e edit) same(o edit) bool {
	return e.lo == o.lo && e.hi == o.hi && slices.Equal(e.lines, o.lines)
}

func mergeText(base, ours, theirs string) (string, bool) {
	return mergeTextIn(newWork(), base, ours, theirs)
}

func mergeTextIn(w *work, base, ours, theirs string) (string, bool) {
	switch {
	case ours == theirs, theirs == base:
		return ours, true
	case ours == base:
		return theirs, true
	}
	bl, bnl := splitLines(base)
	ol, onl := splitLines(ours)
	tl, tnl := splitLines(theirs)
	ids := make(map[string]int32, len(bl)+len(ol)+len(tl))
	b := internLines(ids, bl)
	oe := editsOf(ol, matchLinesIn(w, b, internLines(ids, ol)))
	te := editsOf(tl, matchLinesIn(w, b, internLines(ids, tl)))
	if !w.do(len(base)+len(ours)+len(theirs)) || w.late() || returns(bl, oe, te) {
		return "", false
	}

	// Both lists are in order; an edit both made is made once.
	merged := make([]string, 0, len(ol)+len(tl))
	at := 0
	apply := func(e edit) {
		merged = append(append(merged, bl[at:e.lo]...), e.lines...)
		at = e.hi
	}
	for len(oe) > 0 || len(te) > 0 {
		switch {
		case len(te) == 0:
			apply(oe[0])
			oe = oe[1:]
		case len(oe) == 0:
			apply(te[0])
			te = te[1:]
		case oe[0].same(te[0]):
			apply(oe[0])
			oe, te = oe[1:], te[1:]
		case !apart(bl, oe[0], te[0]):
			return "", false
		case before(oe[0], te[0]):
			apply(oe[0])
			oe = oe[1:]
		default:
			apply(te[0])
			te = te[1:]
		}
	}
	merged = append(merged, bl[at:]...)
	nl, _ := scalar3(bnl, onl, tnl)
	out := joinLines(merged, nl)
	return out, whole(w, out, ours, theirs) && defined(w, merged, ol, tl)
}

func internLines(ids map[string]int32, lines []string) []int32 {
	out := make([]int32, len(lines))
	for i, l := range lines {
		id, ok := ids[l]
		if !ok {
			id = int32(len(ids))
			ids[l] = id
		}
		out[i] = id
	}
	return out
}

// editsOf is what makes base into side, from the lines of base that match is
// about: runs of lines without a match, each with what stands there instead.
func editsOf(side []string, match []int) []edit {
	var out []edit
	lo, from := 0, 0
	add := func(hi, to int) {
		if lo < hi || from < to {
			out = append(out, edit{lo, hi, side[from:to]})
		}
	}
	for i, m := range match {
		if m >= 0 {
			add(i, m)
			lo, from = i+1, m+1
		}
	}
	add(len(match), len(side))
	return out
}

func before(a, b edit) bool { return a.hi < b.hi || a.hi == b.hi && a.lo < b.lo || a.hi <= b.lo }

// apart reports whether two edits of base can both be made, in an order nobody
// has to choose. Edits with a line between them can. Edits that touch can when
// at most one of them adds text there, and not where the other took text out:
// a paragraph added to a section someone deleted is for a person to see.
func apart(base []string, x, y edit) bool {
	if x.hi > y.lo && y.hi > x.lo || x.lo == y.lo && x.hi == y.hi {
		return false
	}
	// An addition inside what the other replaced.
	if x.lo == x.hi && y.lo < x.lo && x.lo < y.hi || y.lo == y.hi && x.lo < y.lo && y.lo < x.hi {
		return false
	}
	if x.hi != y.lo && y.hi != x.lo {
		return true
	}
	was := func(e edit) int { return filled(base[e.lo:e.hi]) }
	grows := func(e edit) bool { return filled(e.lines) > was(e) }
	empties := func(e edit) bool { return filled(e.lines) == 0 && was(e) > 0 }
	return !(grows(x) && (grows(y) || empties(y)) || grows(y) && empties(x))
}

// filled is how many of lines are not blank.
func filled(lines []string) int {
	n := 0
	for _, l := range lines {
		if strings.TrimSpace(l) != "" {
			n++
		}
	}
	return n
}

// returns reports whether making both sides' edits could double a line or
// bring one back: a line one side wrote somewhere that the other wrote
// somewhere else (both moved it), or deleted (one moved it, one deleted it).
// Where both deleted the same text, text that either adds elsewhere may be
// that text, moved and changed.
func returns(base []string, ours, theirs []edit) bool {
	// The edits of one side that the other made as well. A side has no two edits
	// at one place.
	both := map[[2]int]bool{}
	at := make(map[[2]int]edit, len(ours))
	for _, e := range ours {
		at[[2]int{e.lo, e.hi}] = e
	}
	for _, e := range theirs {
		if o, ok := at[[2]int{e.lo, e.hi}]; ok && e.same(o) {
			both[[2]int{e.lo, e.hi}] = true
		}
	}
	once := func(e edit) bool { return both[[2]int{e.lo, e.hi}] }
	type seen struct{ in, out map[string]bool }
	collect := func(es []edit) seen {
		s := seen{map[string]bool{}, map[string]bool{}}
		for _, e := range es {
			for _, l := range base[e.lo:e.hi] {
				if telling(l) {
					s.out[l] = true
				}
			}
			if once(e) {
				continue // made once
			}
			for _, l := range e.lines {
				if telling(l) {
					s.in[l] = true
				}
			}
		}
		return s
	}
	o, t := collect(ours), collect(theirs)
	for l := range o.in {
		if t.in[l] || t.out[l] {
			return true
		}
	}
	for l := range t.in {
		if o.out[l] {
			return true
		}
	}
	gone := slices.ContainsFunc(ours, func(e edit) bool {
		return filled(e.lines) == 0 && filled(base[e.lo:e.hi]) > 0 && once(e)
	})
	grew := func(es []edit) bool {
		return slices.ContainsFunc(es, func(e edit) bool {
			return filled(e.lines) > filled(base[e.lo:e.hi]) && !once(e)
		})
	}
	return gone && (grew(ours) || grew(theirs))
}

// telling reports whether a line says enough to be known again elsewhere: not
// a blank one, a rule, the line under a table's header, or a code fence.
func telling(l string) bool {
	l = strings.TrimSpace(l)
	if strings.HasPrefix(l, "```") || strings.HasPrefix(l, "~~~") {
		return false
	}
	return strings.ContainsFunc(l, func(r rune) bool {
		return r >= utf8.RuneSelf || unicode.IsLetter(r) || unicode.IsDigit(r)
	})
}

// whole reports whether every block of merged stands in ours or theirs with
// the same words and in the same kind of place, a row of a table as often as
// that: one that is there twice may be one more, written under another head.
func whole(w *work, merged, ours, theirs string) bool {
	has := map[string]int{}
	for _, s := range []string{ours, theirs} {
		blocks, ok := blocksOf(s, w)
		if !ok {
			return false
		}
		here := make(map[string]int, len(blocks))
		for _, b := range blocks {
			here[b.key]++
		}
		for k, n := range here {
			has[k] = max(has[k], n)
		}
	}
	blocks, ok := blocksOf(merged, w)
	if !ok {
		return false
	}
	here := map[string]int{}
	for _, b := range blocks {
		if b.row {
			here[b.key]++
		}
		if has[b.key] < max(1, here[b.key]) {
			return false
		}
	}
	return true
}

var definition = regexp.MustCompile(`^ {0,3}\[([^\[\]]+)\]:`)

// labels are the definitions of a text ([^1]: …, [name]: …), how often each is
// there, and everything it has in brackets, which may name one.
type labels struct {
	defs  map[string]int
	names map[string]bool
}

func labelsOf(w *work, lines []string) labels {
	s := labels{map[string]int{}, map[string]bool{}}
	for _, l := range lines {
		if !w.do(2 * (len(l) + 1)) {
			break
		}
		if strings.IndexByte(l, '[') < 0 {
			continue
		}
		if m := definition.FindStringSubmatch(l); m != nil {
			s.defs[strings.ToLower(m[1])]++
		}
		l = strings.ToLower(l)
		open := -1
		for i := 0; i < len(l); i++ {
			switch l[i] {
			case '[':
				open = i + 1
			case ']':
				if open >= 0 {
					s.names[l[open:i]] = true
				}
				open = -1
			}
		}
	}
	return s
}

// defined reports whether the definitions of merged are in order as far as they
// are in ours and theirs: none is there more often than in either, and none is
// gone that the text still names.
func defined(w *work, merged, ours, theirs []string) bool {
	m, o, t := labelsOf(w, merged), labelsOf(w, ours), labelsOf(w, theirs)
	if w.late() {
		return false
	}
	for label, n := range m.defs {
		if n > max(o.defs[label], t.defs[label]) {
			return false
		}
	}
	for _, side := range []labels{o, t} {
		for label := range side.defs {
			if m.defs[label] > 0 || !m.names[label] {
				continue
			}
			// The side that took it out may have left the name standing itself.
			if o.defs[label] == 0 && o.names[label] || t.defs[label] == 0 && t.names[label] {
				continue
			}
			return false
		}
	}
	return true
}
