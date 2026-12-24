package export

import (
	"errors"
	"regexp"
	"strings"

	"petalbook.app/core/engine/merge"
	"petalbook.app/core/internal/links"
)

// ErrReference: a text names something its writer was not given: a code that
// stands for nothing in the page, or a file the page does not use.
var ErrReference = errors.New("the text refers to something that is not in this page")

// Typed is a body written by somebody who was given the page as Targets hides
// it.
type Typed struct {
	Body   string
	Folder string // the page's, "" for the root
	// Base is the page as it was given to them, and Others are the other texts of
	// the page they may have seen: as the file is now, their own draft.
	Base   string
	Others []string
	// Uploads says that a file which none of these texts names may be named: one
	// of the page's own uploads.
	Uploads func(rel string) bool
}

// Back is a typed body with every target it was given put back, so that it can be
// saved.
// A passage that was left alone is as the base has it, byte for byte; elsewhere
// a link that was moved or copied has its target again. Targets of the result is
// what was typed, or the answer is ErrReference: nothing that was hidden can
// come out by way of a text that is saved, and no file is named that the page
// did not give.
func (h Hider) Back(t Typed) (string, error) {
	base := h.hide(t.Base, t.Folder)
	if base.cut {
		return "", ErrReference
	}
	was := base.was
	keepOwnCodes(was, t.Base)
	// A file is taken as there is one unless it is known: whether a file is there is
	// not to be found out by naming it.
	h.Page = nil
	every := h
	every.File = func(string) bool { return true }
	named := map[string]bool{}
	note := func(body string) {
		for _, rel := range every.hide(body, t.Folder).files {
			named[rel] = true
		}
	}
	note(t.Base)
	for _, o := range t.Others {
		if o == t.Base {
			continue
		}
		m := h.hide(o, t.Folder)
		for k, v := range m.rooted {
			if _, ok := was[k]; !ok {
				was[k] = v
			}
		}
		keepOwnCodes(was, o)
		note(o)
	}

	there := h.File
	h.File = func(rel string) bool { return !named[rel] || there != nil && there(rel) }
	again := h
	again.again = true
	typed := again.hide(t.Body, t.Folder)
	if typed.cut {
		return "", ErrReference
	}
	want := plainCodes(typed.out)
	// A line the base has can be another thing now, as words in a code block that
	// was made around it: then it is taken as it was typed.
	for _, body := range []string{merge.Onto(base.out, t.Body, t.Base), t.Body} {
		out, known := putBack(body, was)
		if !known {
			return "", ErrReference
		}
		given := h.hide(out, t.Folder)
		if given.cut || plainCodes(given.out) != want {
			continue
		}
		for _, rel := range given.files {
			if !named[rel] && (t.Uploads == nil || !t.Uploads(rel)) {
				return "", ErrReference
			}
		}
		return out, nil
	}
	return "", ErrReference
}

// A page can have words that look like what stands for a target, pasted from
// somebody who was given another page: they are what they are.
var ownCode = regexp.MustCompile(`hidden:[A-Za-z0-9_-]+`)

func keepOwnCodes(was map[string]string, body string) {
	if !strings.Contains(body, "hidden:") {
		return
	}
	for _, d := range links.Look(body).Dests {
		if c := ownCode.FindString(d.Dest); c != "" && strings.HasPrefix(d.Dest, c) {
			if _, ok := was[inMarkdown+c]; !ok {
				was[inMarkdown+c] = d.Dest
			}
		}
	}
}

// openTitle is what follows a code that is not part of it: an anchor, and the id
// of a page the reader may open.
var openTitle = regexp.MustCompile(`(hidden:[A-Za-z0-9_-]+)(?:#[^\s)"'<>]*)?(?:[ \t]*\n?[ \t]*"[0-9A-Z]{10}")?`)

func plainCodes(s string) string { return openTitle.ReplaceAllString(s, "$1") }

var (
	hiddenAddress = regexp.MustCompile(`\[https?://[^\]\s]*/…\]\(hidden:[A-Za-z0-9_-]+\)`)
	hiddenComment = regexp.MustCompile(`<!--(\s*(hidden:[A-Za-z0-9_-]+)\s*)-->`)
	hiddenStyle   = regexp.MustCompile(`(?i)\burl\(\s*(hidden:[A-Za-z0-9_-]+|/_/[^\s)]*)\s*\)`)
	hiddenValue   = regexp.MustCompile(`=\s*("(hidden:[A-Za-z0-9_-]+|/_/[^"]*)")`)
)

// putBack puts what was hidden where something stands for it, and says whether
// it knew all of it. Code is words.
func putBack(body string, was map[string]string) (out string, known bool) {
	if !strings.Contains(body, "hidden:") && !strings.Contains(body, "/"+hiddenFiles) {
		return body, true
	}
	known = true
	sh := links.Look(body)
	var edits []edit
	var whole []links.Span
	for _, m := range hiddenAddress.FindAllStringIndex(body, -1) {
		if v, ok := was[inText+body[m[0]:m[1]]]; ok && !within(sh.Code, m[0]) {
			edits = append(edits, edit{start: m[0], end: m[1], text: v})
			whole = append(whole, links.Span{Start: m[0], End: m[1]})
		}
	}
	html := func(re *regexp.Regexp, place string, at, name int) {
		for _, m := range re.FindAllStringSubmatchIndex(body, -1) {
			if within(sh.Code, m[0]) {
				continue
			}
			v, ok := was[place+body[m[name]:m[name+1]]]
			if !ok {
				known = false
				continue
			}
			edits = append(edits, edit{start: m[at], end: m[at+1], text: v})
		}
	}
	html(hiddenComment, inComment, 2, 4)
	html(hiddenStyle, inStyle, 2, 2)
	html(hiddenValue, inHTML, 2, 4)
	md := func(start, end int, dest string) {
		if within(whole, start) {
			return
		}
		d := links.Unescape(dest)
		key := d
		if c := ownCode.FindString(d); c != "" && strings.HasPrefix(d, c) {
			key = c
		}
		v, ok := was[inMarkdown+key]
		if !ok {
			known = known && key == d && !strings.HasPrefix(d, "hidden:") && !strings.HasPrefix(d, "/"+hiddenFiles)
			return
		}
		if key != d || strings.HasPrefix(d, "hidden:") {
			// Its title was the id of the page, which v has.
			if m := idTitle.FindStringIndex(body[end:]); m != nil {
				end += m[1]
			}
		}
		edits = append(edits, edit{start: start, end: end, text: v})
	}
	for _, d := range sh.Dests {
		if d.DestStart >= 0 {
			md(d.DestStart, d.DestEnd, d.Dest)
		}
	}
	for _, r := range refs(body, sh.Code) {
		md(r.start, r.end, r.dest)
	}
	return apply(body, edits), known
}

var idTitle = regexp.MustCompile(`^[ \t]*\n?[ \t]*"[0-9A-Z]{10}"`)
