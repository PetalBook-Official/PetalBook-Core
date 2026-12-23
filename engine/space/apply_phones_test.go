package space

import (
	"context"
	"errors"
	"flag"
	"fmt"
	"maps"
	"math/rand"
	"path"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"sync"
	"testing"

	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
)

var phoneSeeds = flag.Int("phones", 10, "how many runs TestTwoPhonesRandomly makes")

// Two phones and the people at the web and in the folder write, move, delete and
// make copies of files by hand, answers are lost, requests arrive a second time,
// long after their answer too, and the server goes back to an older state. The
// rule: a line that somebody wrote is in the space, in a copy of its page or not,
// or somebody who had seen it deleted it. And a change removes no page that it
// names and does not delete.
//
// Two things are no loss: a line on a phone that is not sent yet, and a line that
// only commits had which the server lost, when no phone had anything unsent of its
// page (a phone keeps those aside, which is not the server's part).
//
// In the runs with an odd number the phones send one after the other, and such a
// run is the same every time: -run 'TestTwoPhonesRandomly/^7$'. In the others
// they send at the same time.
func TestTwoPhonesRandomly(t *testing.T) {
	t.Parallel()
	for seed := 1; seed <= *phoneSeeds; seed++ {
		t.Run(fmt.Sprint(seed), func(t *testing.T) {
			t.Parallel()
			w := newPhoneWorld(t, int64(seed))
			for w.round = range 25 {
				w.play()
			}
		})
	}
}

// The shortest way in which a line was lost, when the phone went on having a
// second file where the answer had put the page: others deleted the file it had
// as the page, what it wrote there was merged into the other one, and then it
// deleted that one as the second, without saying that it is the page.
func TestAnswerPutsThePageWhereASecondFileWas(t *testing.T) {
	t.Parallel()
	const id, first, second = "N000000001", "New.md", "Sub/New.md"
	w := &phoneWorld{t: t, rnd: rand.New(rand.NewSource(1)), s: open(t), last: map[string]string{},
		alive: map[string]bool{"m1-web": true, "m2-phone0": true}, marks: 2}
	writeRaw(t, w.s, first, titled(id, "New", ""))
	writeRaw(t, w.s, second, titled(id, "New", "m1-web\n"))
	commitRaw(t, w.s, "a page and a second file with its id")
	w.s.resyncNow()
	had := func(f string) *simPage {
		text := readDisk(t, w.s, f)
		return &simPage{path: f, text: text, was: text, base: fromCommit(t, w.s, f)}
	}
	p := &simPhone{pages: map[string]*simPage{id: had(first)}, extra: map[string]*simPage{second: had(second)}}
	w.phones = []*simPhone{p}
	gitO(t, w.s.Root(), "rm", "-q", "--", first)
	gitO(t, w.s.Root(), "commit", "-qm", "deleted by hand")
	w.s.resyncNow()

	p.pages[id].text = titled(id, "New", "m2-phone0\n")
	send := func() {
		w.change(p)
		if p.on == nil {
			return
		}
		res, err := w.apply(p.on)
		if err != nil {
			t.Fatal(err)
		}
		w.answer(p, res)
		w.check("sent")
	}
	send()
	if at := p.pages[id].path; at != second {
		t.Fatalf("the page is at %s", at)
	}
	if x := p.extra[second]; x != nil {
		x.gone = true // the person deletes "the other one"
	}
	send()
}

type phoneWorld struct {
	t     *testing.T
	rnd   *rand.Rand
	s     *Space
	round int
	marks int
	made  int             // pages
	alive map[string]bool // lines that nobody took away
	// half are the lines of a second file with a page's id that a phone deleted
	// while it had the line in the page: only two who do that take it away.
	half   map[string]map[int]bool
	phones []*simPhone
	log    []string
	last   map[string]string // where each line was when it was looked for last
	repeat bool              // the phones send one after the other
}

type simPhone struct {
	n     int
	pages map[string]*simPage
	extra map[string]*simPage // second files with the id of a page, by path
	on    *simChange          // sent, or about to be, and not answered
	old   []simChange         // answered
	sent  int
}

type simPage struct {
	path, text string // as the phone has it
	gone       bool
	was        string // the text at base
	base       *ApplyBase
}

func (c *simPage) moved() bool { return c.base != nil && c.path != c.base.Path }
func (c *simPage) dirty() bool { return c.base == nil || c.gone || c.text != c.was || c.moved() }

type simChange struct {
	id    string
	files []ApplyFile
	sent  map[string]simPage // pages
	res   *ApplyResult       // the first answer
}

var markRe = regexp.MustCompile(`(?m)^m\d+-\w+$`)

func marksOf(text string) []string { return markRe.FindAllString(text, -1) }

func newPhoneWorld(t *testing.T, seed int64) *phoneWorld {
	w := &phoneWorld{t: t, rnd: rand.New(rand.NewSource(seed)), s: open(t), alive: map[string]bool{}, half: map[string]map[int]bool{}, last: map[string]string{}, repeat: seed%2 == 1}
	for i := range 4 {
		w.create([]string{"", "Sub/"}[i%2], i, fmt.Sprintf("P%d", i), lines)
	}
	for n := range 2 {
		p := &simPhone{n: n, pages: map[string]*simPage{}, extra: map[string]*simPage{}}
		w.phones = append(w.phones, p)
		w.takeIn(p, 1)
	}
	return w
}

// create makes a page at the server, with an id that is the same in every run.
func (w *phoneWorld) create(folder string, n int, title, body string) {
	flushedAt(w.t, w.s)
	writeRaw(w.t, w.s, folder+title+".md", titled(fmt.Sprintf("A%09d", n), title, body))
	commitRaw(w.t, w.s, "a page")
	w.s.resyncNow()
}

func (w *phoneWorld) note(f string, a ...any) {
	w.log = append(w.log, fmt.Sprintf("%d: ", w.round)+fmt.Sprintf(f, a...))
}

func (w *phoneWorld) fail(f string, a ...any) {
	w.t.Helper()
	w.t.Fatalf("round %d: %s\n%s", w.round, fmt.Sprintf(f, a...), strings.Join(w.log, "\n"))
}

// put writes a line of who somewhere into a page.
func (w *phoneWorld) put(text, who string) string {
	w.marks++
	m := fmt.Sprintf("m%d-%s", w.marks, who)
	w.alive[m] = true
	head, body, _ := strings.Cut(text, "\n---\n")
	ls := strings.SplitAfter(body, "\n")
	i := w.rnd.Intn(len(ls))
	return head + "\n---\n" + strings.Join(ls[:i], "") + m + "\n" + strings.Join(ls[i:], "")
}

// cut takes one of the lines away that somebody sees.
func (w *phoneWorld) cut(text string) string {
	ms := marksOf(text)
	if len(ms) == 0 {
		return text
	}
	m := ms[w.rnd.Intn(len(ms))]
	delete(w.alive, m)
	w.note("%s is taken away", m)
	return strings.Replace(text, m+"\n", "", 1)
}

func (w *phoneWorld) seenGone(text string) {
	for _, m := range marksOf(text) {
		delete(w.alive, m)
	}
}

// where are the files of every page, by id, in the order of their paths.
func (w *phoneWorld) where() (map[string][]string, map[string]string) {
	at, texts := map[string][]string{}, files(w.t, w.s)
	for _, p := range slices.Sorted(maps.Keys(texts)) {
		if id := page.Parse([]byte(texts[p])).Meta().ID(); id != "" && strings.HasSuffix(p, ".md") {
			at[id] = append(at[id], p)
		}
	}
	return at, texts
}

// takeIn has a phone take in some of what the server has, one page in so many;
// what is unsent or on its way is left alone.
func (w *phoneWorld) takeIn(p *simPhone, oneIn int) {
	tip := flushedAt(w.t, w.s)
	at, texts := w.where()
	base := func(f string) *ApplyBase { return &ApplyBase{Commit: tip, Path: f, Blob: blobOf(texts[f])} }
	ids := slices.Sorted(maps.Keys(at))
	for id := range p.pages {
		if len(at[id]) == 0 {
			ids = append(ids, id)
		}
	}
	slices.Sort(ids)
	for _, id := range ids {
		if w.rnd.Intn(oneIn) != 0 || p.busy(id) {
			continue
		}
		fs := at[id]
		for f, x := range p.extra {
			if page.Parse([]byte(x.text)).Meta().ID() == id {
				delete(p.extra, f)
			}
		}
		if len(fs) == 0 {
			delete(p.pages, id)
			continue
		}
		it := w.rnd.Intn(len(fs))
		for i, f := range fs {
			c := &simPage{path: f, text: texts[f], was: texts[f], base: base(f)}
			if i == it {
				p.pages[id] = c
			} else {
				p.extra[f] = c
			}
		}
	}
}

// busy says that a phone has something unsent, or on its way, of a page.
func (p *simPhone) busy(id string) bool {
	if c := p.pages[id]; c != nil && c.dirty() {
		return true
	}
	for _, x := range p.extra {
		if x.gone && page.Parse([]byte(x.text)).Meta().ID() == id {
			return true
		}
	}
	return p.on != nil && slices.ContainsFunc(p.on.files, func(f ApplyFile) bool { return f.Page == id })
}

// types has the person at a phone do something.
func (w *phoneWorld) types(p *simPhone) {
	who := fmt.Sprintf("phone%d", p.n)
	double := "" // a page of which this phone has just deleted a second file
	for n := w.rnd.Intn(3); n > 0 || double != ""; n-- {
		var ids []string
		for id, c := range p.pages {
			if !c.gone {
				ids = append(ids, id)
			}
		}
		slices.Sort(ids)
		if double == "" && (len(ids) == 0 || w.rnd.Intn(8) == 0) {
			w.made++
			id := fmt.Sprintf("N%09d", w.made)
			c := &simPage{path: []string{"New.md", "new.md", "Sub/P1.md"}[w.rnd.Intn(3)], text: w.put(titled(id, "New", ""), who)}
			p.pages[id] = c
			w.note("%s makes %s at %s with %v", who, id, c.path, marksOf(c.text))
			continue
		}
		id := double
		if id == "" {
			id = ids[w.rnd.Intn(len(ids))]
		}
		double = ""
		c := p.pages[id]
		if c == nil || c.gone {
			continue
		}
		do := w.rnd.Intn(9)
		if len(p.extra) > 0 && w.rnd.Intn(2) == 0 {
			do = 4
		}
		switch do {
		case 0, 1:
			c.path = []string{"", "Sub/", "Else/"}[w.rnd.Intn(3)] + path.Base(c.path)
			w.note("%s moves %s to %s", who, id, c.path)
		case 2:
			w.note("%s deletes %s with %v", who, id, marksOf(c.text))
			w.seenGone(c.text)
			if c.base == nil && !p.busySent(id) {
				delete(p.pages, id)
			} else {
				c.gone = true
			}
		case 3:
			if c.text = w.cut(c.text); c.base != nil && c.text == c.was {
				// Nothing is unsent of it any more: what else the server lost of it
				// since is kept aside, as of every page.
				has := ""
				for _, text := range files(w.t, w.s) {
					has += text + "\n"
				}
				for _, m := range marksOf(c.text) {
					if !strings.Contains(has, m+"\n") {
						delete(w.alive, m)
					}
				}
			}
		case 4:
			for _, f := range slices.Sorted(maps.Keys(p.extra)) {
				x := p.extra[f]
				if x.gone {
					continue
				}
				x.gone = true
				w.note("%s deletes %s, a second file", who, f)
				double = page.Parse([]byte(x.text)).Meta().ID()
				mine := p.pages[double]
				for _, m := range marksOf(x.text) {
					if mine == nil || mine.gone || !strings.Contains(mine.text, m+"\n") {
						delete(w.alive, m)
						continue
					}
					if w.half[m] == nil {
						w.half[m] = map[int]bool{}
					}
					if w.half[m][p.n] = true; len(w.half[m]) > 1 {
						delete(w.alive, m)
					}
				}
				break
			}
		default:
			c.text = w.put(c.text, who)
			w.note("%s writes m%d to %s", who, w.marks, id)
		}
	}
}

func (p *simPhone) busySent(id string) bool {
	if p.on == nil {
		return false
	}
	_, ok := p.on.sent[id]
	return ok
}

// others write at the web, and with a program in the folder.
func (w *phoneWorld) others() {
	for range w.rnd.Intn(4) {
		at, texts := w.where()
		ids := slices.Sorted(maps.Keys(at))
		if len(ids) == 0 {
			return
		}
		id, what := ids[w.rnd.Intn(len(ids))], w.rnd.Intn(12)
		// Often just the page of which a phone is about to delete a second file.
		for _, p := range w.phones {
			for _, f := range slices.Sorted(maps.Keys(p.extra)) {
				x := page.Parse([]byte(p.extra[f].text)).Meta().ID()
				if p.extra[f].gone && len(at[x]) > 1 && w.rnd.Intn(2) == 0 {
					id, what = x, w.rnd.Intn(4)
				}
			}
		}
		pg, err := w.s.Get(id)
		if err != nil {
			w.fail("get %s: %v", id, err)
		}
		switch what {
		case 0:
			if _, err := w.s.Move(Author{}, id, []string{"", "Sub", "Srv"}[w.rnd.Intn(3)]); err != nil {
				w.fail("move: %v", err)
			}
			w.note("the web moves %s from %s", id, pg.Path)
		case 1:
			w.note("the web deletes %s at %s with %v", id, pg.Path, marksOf(texts[pg.Path]))
			w.seenGone(texts[pg.Path])
			if err := w.s.Delete(Author{}, id); err != nil {
				w.fail("delete: %v", err)
			}
		case 2, 10, 11:
			if len(at[id]) > 2 {
				continue
			}
			f := fmt.Sprintf("Copy %d of %s", w.marks, path.Base(at[id][0]))
			if exists(w.s, f) {
				continue
			}
			flushedAt(w.t, w.s)
			writeRaw(w.t, w.s, f, texts[at[id][0]])
			commitRaw(w.t, w.s, "a copy by hand")
			w.note("%s is copied by hand to %s", at[id][0], f)
		case 3:
			if len(at[id]) > 1 {
				f := at[id][w.rnd.Intn(len(at[id]))]
				w.note("%s is deleted by hand with %v", f, marksOf(texts[f]))
				w.seenGone(texts[f])
				flushedAt(w.t, w.s)
				gitO(w.t, w.s.Root(), "rm", "-q", "--", f)
				gitO(w.t, w.s.Root(), "commit", "-qm", "deleted by hand")
			}
		case 4:
			setBody(w.t, w.s, id, func(b string) string {
				_, b, _ = strings.Cut(w.cut("\n---\n"+b), "\n---\n")
				return b
			})
		default:
			setBody(w.t, w.s, id, func(b string) string {
				_, b, _ = strings.Cut(w.put("\n---\n"+b, "web"), "\n---\n")
				return b
			})
			w.note("the web writes m%d to %s", w.marks, id)
		}
		w.s.resyncNow()
	}
}

// change is what a phone has to send.
func (w *phoneWorld) change(p *simPhone) {
	if p.on != nil {
		return
	}
	p.sent++
	on := &simChange{id: fmt.Sprintf("p%d-%d", p.n, p.sent), sent: map[string]simPage{}}
	for _, id := range slices.Sorted(maps.Keys(p.pages)) {
		c := p.pages[id]
		if !c.dirty() {
			continue
		}
		f := ApplyFile{Page: id, Path: c.path, Base: c.base, Delete: c.gone}
		if !c.gone && (c.base == nil || c.text != c.was) {
			f.Data = []byte(c.text)
		}
		on.files, on.sent[id] = append(on.files, f), *c
	}
	for _, f := range slices.Sorted(maps.Keys(p.extra)) {
		if x := p.extra[f]; x.gone {
			on.files = append(on.files, ApplyFile{Path: f, Delete: true, Base: x.base})
		}
	}
	if len(on.files) > 0 {
		w.rnd.Shuffle(len(on.files), func(i, j int) { on.files[i], on.files[j] = on.files[j], on.files[i] })
		p.on = on
	}
}

func (w *phoneWorld) apply(c *simChange) (*ApplyResult, error) {
	return w.s.Apply(context.Background(), deviceBo, c.id, c.files)
}

// answer is what a phone does with an answer.
func (w *phoneWorld) answer(p *simPhone, res *ApplyResult) {
	on := p.on
	p.on = nil
	p.old = append(p.old, *on)
	for i, f := range res.Files {
		if f.Page == "" {
			delete(p.extra, on.files[i].Base.Path)
			continue
		}
		c, sent := p.pages[f.Page], on.sent[f.Page]
		if !f.Deleted {
			// A path holds one file: what was a second file there is the page now,
			// and is not deleted as the other any more (docs/api.md).
			delete(p.extra, f.Path)
		}
		if c.text == sent.text && c.path == sent.path && c.gone == sent.gone {
			if f.Deleted {
				delete(p.pages, f.Page)
				continue
			}
			text := string(f.Text)
			if f.Text == nil {
				text = sent.text
			}
			if blobOf(text) != f.Blob {
				w.fail("the answer about %s is not its text: %+v", f.Page, f)
			}
			p.pages[f.Page] = &simPage{path: f.Path, text: text, was: text, base: &ApplyBase{Commit: res.Commit, Path: f.Path, Blob: f.Blob}}
			continue
		}
		if sent.gone {
			w.fail("%s changed after it was deleted", f.Page)
		}
		c.base = &ApplyBase{Change: on.id, Commit: res.Commit, Path: sent.path, Content: []byte(sent.text)}
		c.was = sent.text
	}
}

var headIDRe = regexp.MustCompile(`(?m)^id: .*\n(conflict_of: .*\n)?|^conflict_of: .*\n`)

// lost is what a phone does when the server cannot use some of its bases: the
// change is dropped, and what these pages come from is said anew from what the
// server has now.
func (w *phoneWorld) lost(p *simPhone, named []ApplyFile) {
	p.on = nil
	for id, c := range p.pages {
		if c.gone && c.base == nil {
			delete(p.pages, id) // it never got there
		}
	}
	tip := flushedAt(w.t, w.s)
	at, texts := w.where()
	for _, f := range named {
		if f.Page == "" {
			delete(p.extra, f.Path)
			continue
		}
		id := f.Page
		c := p.pages[id]
		if c == nil {
			continue
		}
		fs := at[id]
		if len(fs) == 0 {
			if c.gone {
				delete(p.pages, id)
			} else {
				c.base, c.was = nil, ""
			}
			continue
		}
		now := fs[0]
		for _, f := range fs {
			if texts[f] == c.was {
				now = f
				break
			}
		}
		delete(p.extra, now) // as in answer
		base := &ApplyBase{Commit: tip, Path: now, Blob: blobOf(texts[now])}
		if texts[now] == c.was {
			if !c.moved() {
				c.path = now
			}
			c.base = base
			continue
		}
		if !c.gone && c.text == c.was {
			c.text, c.was, c.base = texts[now], texts[now], base
			continue
		}
		if !c.gone {
			copied := merge.CopyID(merge.Page{Path: c.path, Data: []byte(c.text)})
			// The list of the server decides, not that the phone has such a page: it
			// may have it from before the server went back.
			if own := p.pages[copied]; len(at[copied]) == 0 && own != nil && !own.gone && own.text != own.was {
				own.base, own.was = nil, ""
			} else if len(at[copied]) == 0 {
				head, body, _ := strings.Cut(c.text, "\n---\n")
				head = headIDRe.ReplaceAllString(head+"\n", "")
				head = strings.Replace(head, "---\n", fmt.Sprintf("---\nid: %s\nconflict_of: %s\n", copied, id), 1)
				p.pages[copied] = &simPage{path: c.path, text: strings.TrimSuffix(head, "\n") + "\n---\n" + body}
			}
			w.note("phone%d sends its %s as %s", p.n, id, copied)
		}
		p.pages[id] = &simPage{path: now, text: texts[now], was: texts[now], base: base}
	}
}

// back puts the server back to an older state.
func (w *phoneWorld) back() {
	t, s := w.t, w.s
	flushedAt(t, s)
	all := strings.Fields(git(t, s.Root(), "rev-list", "--first-parent", "-n", "12", "HEAD"))
	if len(all) < 3 {
		return
	}
	to := all[1+w.rnd.Intn(len(all)-1)]
	root := s.Root()
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	git(t, root, "reset", "-q", "--hard", to)
	w.s = openAt(t, root)
	w.note("the server goes back %d commits", slices.Index(all, to))
	// A line that no phone has unsent went with the commits.
	has := w.unsent()
	for _, text := range files(t, w.s) {
		has += text + "\n"
	}
	for m := range w.alive {
		if !strings.Contains(has, m+"\n") {
			delete(w.alive, m)
		}
	}
	// Somebody writes, so that no commit is made a second time.
	w.create("", 100+w.round, fmt.Sprintf("After %d", w.round), "x\n")
	flushedAt(t, w.s)
}

// unsent are the texts that only phones have.
func (w *phoneWorld) unsent() string {
	var b strings.Builder
	for _, p := range w.phones {
		for _, c := range p.pages {
			if !c.gone && (c.base == nil || c.text != c.was) {
				b.WriteString(c.text + "\n")
			}
		}
	}
	return b.String()
}

func (w *phoneWorld) check(when string) {
	w.t.Helper()
	has, now := w.unsent(), files(w.t, w.s)
	for _, text := range now {
		has += text + "\n"
	}
	at := map[string][]string{}
	for _, p := range slices.Sorted(maps.Keys(now)) {
		for _, m := range marksOf(now[p]) {
			at[m] = append(at[m], fmt.Sprintf("%s (%s)", p, page.Parse([]byte(now[p])).Meta().ID()))
		}
	}
	for n := 1; n <= w.marks; n++ {
		for _, who := range []string{"phone0", "phone1", "web"} {
			m := fmt.Sprintf("m%d-%s", n, who)
			if is := strings.Join(at[m], ", "); is != w.last[m] {
				w.note("%s: %s is at [%s]", when, m, is)
				w.last[m] = is
			}
		}
	}
	for _, m := range slices.Sorted(maps.Keys(w.alive)) {
		if !strings.Contains(has, m+"\n") {
			w.fail("%s: %s is lost", when, m)
		}
	}
}

// kept has every page be there that a change names and does not delete, when it
// was there before: that somebody deleted one of its two files is no reason for
// the other to go with a deletion that does not name the page.
func (w *phoneWorld) kept(p *simPhone, res *ApplyResult, had map[string][]string, other *simChange) {
	for i, f := range p.on.files {
		if f.Page == "" || f.Delete || !res.Files[i].Deleted || len(had[f.Page]) == 0 {
			continue
		}
		if other != nil && slices.ContainsFunc(other.files, func(o ApplyFile) bool { return o.Delete }) {
			continue // that may have been the other phone, at the same time
		}
		w.fail("phone%d keeps %s, which was at %q, and it is gone", p.n, f.Page, had[f.Page])
	}
}

// same has a change be answered as the first time, as long as its commit is
// there.
func (w *phoneWorld) same(c *simChange, res *ApplyResult) {
	if c.res == nil || c.res.Commit != res.Commit {
		c.res = res
	} else if !reflect.DeepEqual(c.res.Files, res.Files) {
		w.fail("%s is answered\n%+v\nand was\n%+v", c.id, res.Files, c.res.Files)
	}
}

func (w *phoneWorld) play() {
	for _, p := range w.phones {
		w.types(p)
	}
	w.others()
	w.check("others wrote")
	if w.round > 3 && w.rnd.Intn(5) == 0 {
		w.back()
		w.check("the server went back")
	}
	// Both send, at the same time, or one after the other: then a seed repeats.
	had, _ := w.where()
	var wg sync.WaitGroup
	res, errs := make([]*ApplyResult, len(w.phones)), make([]error, len(w.phones))
	for i, p := range w.phones {
		if w.change(p); p.on != nil && w.rnd.Intn(4) > 0 {
			wg.Add(1)
			go func() { defer wg.Done(); res[i], errs[i] = w.apply(p.on) }()
			if w.repeat {
				wg.Wait()
			}
		}
	}
	wg.Wait()
	together := []*simChange{w.phones[0].on, w.phones[1].on}
	for i, p := range w.phones {
		var be *BasesError
		if errors.As(errs[i], &be) {
			w.note("phone%d: %d bases of %s are not there", p.n, len(be.Files), p.on.id)
			w.lost(p, be.Files)
			continue
		} else if errs[i] != nil {
			w.fail("phone%d: %v\n%+v", p.n, errs[i], p.on.files)
		}
		if res[i] == nil {
			continue
		}
		for _, f := range p.on.files {
			w.note("phone%d sent %s: %s %q delete=%v base=%+v %v", p.n, p.on.id, f.Page, f.Path, f.Delete, f.Base != nil, marksOf(string(f.Data)))
		}
		w.note("phone%d: %d written, %d conflicts, repeated %v", p.n, res[i].Written, len(res[i].Conflicts), res[i].Repeated)
		checkAnswer(w.t, w.s, res[i])
		w.same(p.on, res[i])
		if !res[i].Repeated {
			w.kept(p, res[i], had, together[1-i])
		}
		w.types(p) // while the answer is on its way
		if w.rnd.Intn(3) > 0 {
			w.answer(p, res[i])
		} else {
			w.note("phone%d is not answered", p.n)
		}
	}
	w.check("the phones sent")
	// A request that was answered arrives once more.
	for _, p := range w.phones {
		if len(p.old) == 0 || w.rnd.Intn(3) != 0 {
			continue
		}
		c := p.old[w.rnd.Intn(len(p.old))]
		before := flushedAt(w.t, w.s)
		there := strings.Contains(git(w.t, w.s.Root(), "log", "--format=%B"), OfflineTrailer+": "+c.id+"\n")
		again, err := w.apply(&c)
		w.note("%s arrives again: %v", c.id, err)
		switch {
		case there && (err != nil || !again.Repeated || flushedAt(w.t, w.s) != before):
			w.fail("%s sent again: %+v %v", c.id, again, err)
		case there:
			w.same(&c, again)
		case err != nil && !errors.Is(err, ErrBaseUnknown):
			w.fail("%s sent again to a server that lost it: %v", c.id, err)
		}
	}
	w.check("a request came again")
	for _, p := range w.phones {
		w.takeIn(p, 2)
	}
	w.check("the phones took in")
	if w.t.Failed() {
		w.fail("see above")
	}
}
