package filestore

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"maps"
	"math/rand"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// The two halves of a phone's copy together, without a network: two spaces kept
// here and one with Git, which is the server. What Changes says is received and
// taken in; what is not sent is written down by Send, goes to Apply, and its
// answer is taken in by Answered.

const joinedEnv = "PB_TEST_JOINED"

var (
	pathBefore  string // PATH, before TestMain put its own git there
	joinedSeeds = flag.Int("joined", 6, "how many runs TestTwoPhonesAndAServer makes")
	joinedFirst = flag.Int64("joinedfirst", 1, "the first of them")
)

// withGit has the test run in a process of its own, which has a git, and says
// whether this is that one. Else it has run when withGit returns.
func withGit(t *testing.T) bool {
	t.Helper()
	if os.Getenv(joinedEnv) != "" {
		return true
	}
	t.Parallel()
	self, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	cmd := exec.Command(self, "-test.run", "^"+t.Name()+"$", "-joined", fmt.Sprint(*joinedSeeds), "-joinedfirst", fmt.Sprint(*joinedFirst))
	cmd.Env = append(cmd.Environ(), joinedEnv+"=1")
	if pathBefore != "" {
		cmd.Env = append(cmd.Env, "PATH="+pathBefore)
	}
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("%v\n%s", err, out)
	}
	return false
}

// Two phones, the web and somebody in the server's folder write, move, delete and
// copy pages; answers are lost, requests arrive again, and phones stop. A line
// that somebody wrote is at the server, or not sent yet, or somebody who had seen
// it took it away; and once all is sent and taken in, the phones have exactly the
// server's files.
func TestTwoPhonesAndAServer(t *testing.T) {
	if !withGit(t) {
		return
	}
	for i := range *joinedSeeds {
		seed := *joinedFirst + int64(i)
		t.Run(fmt.Sprint(seed), func(t *testing.T) {
			t.Parallel()
			w := newJoined(t, seed)
			w.stops = seed%2 == 0
			for w.round = range 12 {
				w.play()
			}
			w.settleAll()
		})
	}
}

// Somebody types while a change goes, the server merges the change with an edit of
// others, who took a line away, and more is typed after the answer. That line does
// not come back, and nothing else goes: also when the phone starts anew between the
// answer and the next edit, and when its database is lost there.
func TestALineOthersRemovedStaysAway(t *testing.T) {
	if !withGit(t) {
		return
	}
	for _, between := range []string{"nothing", "a start", "the database lost"} {
		for _, typed := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s, typed while it went: %v", between, typed), func(t *testing.T) {
				t.Parallel()
				w := newJoined(t, 1)
				p := w.phones[0]
				const id = "0A00000000"
				add := func(line string) {
					w.must(edit(p.s, id, func(b string) string { return b + line + "\n" }), "an edit")
				}
				add("mine")
				w.send(p)
				w.must(edit(w.srv, id, func(b string) string { return strings.Replace(b, "two\n", "", 1) }), "the web")
				res, err := w.apply(w.change(p))
				w.must(err, "apply")
				if typed {
					add("while it went")
				}
				c := w.change(p)
				w.must(p.st.Answered(context.Background(), c.id, w.said(p, c, res)), "the answer")
				if between != "nothing" {
					p.close()
					if between == "the database lost" {
						w.must(os.RemoveAll(filepath.Join(p.dir, "copy")), "the database")
					}
					p.open()
				}
				want := "one\nthree\nfour\nfive\nmine\n"
				if typed || between != "the database lost" { // else what was sent is nobody's edit, and every file is compared
					add("after it")
					w.send(p)
					c = w.change(p)
					if c.files[0].Base.Change == "" {
						t.Fatalf("%+v", c.files[0].Base)
					}
					res, err = w.apply(c)
					w.must(err, "apply")
					if len(res.Conflicts) > 0 {
						t.Fatalf("%+v", res.Conflicts)
					}
					w.must(p.st.Answered(context.Background(), c.id, w.said(p, c, res)), "the answer")
					if typed {
						want += "while it went\n"
					}
					want += "after it\n"
				}
				w.takeIn(p)
				pg, err := w.srv.Get(id)
				w.must(err, "get")
				if pg.Body != want {
					t.Fatalf("the server has %q", pg.Body)
				}
				if pg, err = p.s.Get(id); err != nil || pg.Body != want {
					t.Fatalf("the phone has %q: %v", pg.Body, err)
				}
			})
		}
	}
}

type joined struct {
	t      *testing.T
	rnd    *rand.Rand
	srv    *space.Space
	round  int
	marks  int
	made   int
	alive  map[string]bool         // lines that nobody took away
	stops  bool                    // the phones are stopped while they take an answer in
	half   map[string]map[int]bool // see TestTwoPhonesRandomly in engine/space
	phones []*phone
	log    []string
}

// phone is a device, and what a caller of the store has to remember.
type phone struct {
	*device
	n, sent int
	old     []sentChange // answered
}

type sentChange struct {
	id    string
	files []space.ApplyFile
}

func newJoined(t *testing.T, seed int64) *joined {
	w := &joined{t: t, rnd: rand.New(rand.NewSource(seed)), alive: map[string]bool{}, half: map[string]map[int]bool{}}
	dir := t.TempDir()
	srv, err := space.Open(space.Options{Root: filepath.Join(dir, "space"), StateDir: filepath.Join(dir, "state"), Committer: "Service <svc@example.test>",
		CommitIdle: time.Hour, CommitMax: time.Hour, ResyncInterval: time.Nanosecond})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { srv.Close() })
	w.srv = srv
	for i := range 4 {
		w.write(path.Join([]string{"", "Sub"}[i%2], fmt.Sprintf("P%d.md", i)), pageText(fmt.Sprintf("0A0000000%d", i), fmt.Sprintf("P%d", i), "one\ntwo\nthree\nfour\nfive\n"))
	}
	for n := range 2 {
		p := &phone{device: newDevice(t).open(), n: n}
		w.phones = append(w.phones, p)
		w.takeIn(p)
	}
	return w
}

func (w *joined) note(f string, a ...any) {
	w.log = append(w.log, fmt.Sprintf("%d: ", w.round)+fmt.Sprintf(f, a...))
}

func (w *joined) fail(f string, a ...any) {
	w.t.Helper()
	w.t.Fatalf("round %d: %s\n%s", w.round, fmt.Sprintf(f, a...), strings.Join(w.log, "\n"))
}

func (w *joined) must(err error, what string) {
	w.t.Helper()
	if err != nil {
		w.fail("%s: %v", what, err)
	}
}

// --- the server ---------------------------------------------------------------

func (w *joined) git(args ...string) {
	w.t.Helper()
	cmd := exec.Command("git", append([]string{"-C", w.srv.Root(), "-c", "user.name=T", "-c", "user.email=t@example.test", "-c", "maintenance.auto=false"}, args...)...)
	if out, err := cmd.CombinedOutput(); err != nil {
		w.fail("git %v: %v: %s", args, err, out)
	}
}

// write puts a file into the server's folder by hand.
func (w *joined) write(p, text string) {
	w.must(w.srv.Flush(), "flush")
	file := filepath.Join(w.srv.Root(), filepath.FromSlash(p))
	w.must(os.MkdirAll(filepath.Dir(file), 0o755), "folder")
	w.must(os.WriteFile(file, []byte(text), 0o644), "write")
	w.git("add", "-A")
	w.git("commit", "-qm", "by hand")
}

func (w *joined) serverFiles() map[string]string {
	out := map[string]string{}
	for p, text := range filesIn(w.t, w.srv.Root()) {
		if isPage(p) && !strings.HasPrefix(p, ".git/") {
			out[p] = text
		}
	}
	return out
}

// --- taking in ----------------------------------------------------------------

type changesAnswer struct {
	start space.ChangesStart
	files []File
	end   space.ChangesEnd
}

// ask reads an answer of the server as a phone does.
func (w *joined) ask(req space.ChangesRequest) (a changesAnswer) {
	w.t.Helper()
	w.must(w.srv.Flush(), "flush")
	var b bytes.Buffer
	w.must(w.srv.Changes(context.Background(), req, &b), "changes")
	r := bufio.NewReader(&b)
	line := func(v any) []byte {
		l, err := r.ReadBytes('\n')
		w.must(err, "a line")
		w.must(json.Unmarshal(l, v), "a line")
		return l
	}
	line(&a.start)
	for {
		var f space.ChangedFile
		if l := line(&f); bytes.HasPrefix(l, []byte(`{"end"`)) {
			w.must(json.Unmarshal(l, &a.end), "the end")
			return a
		}
		g := File{Path: f.Path, Page: f.Page, Mode: f.Mode, Blob: f.Blob, Size: f.Size, Deleted: f.Deleted}
		if f.Text {
			g.Text = make([]byte, f.Size)
			_, err := io.ReadFull(r, g.Text)
			w.must(err, "a text")
		}
		a.files = append(a.files, g)
	}
}

func (w *joined) takeIn(p *phone) {
	w.t.Helper()
	c := p.coming()
	if c.Commit == "" {
		req := space.ChangesRequest{Since: c.Tip}
		if c.Unsure {
			req.Since = ""
		}
		req.Also = c.Also
		a := w.ask(req)
		if req.Since != "" && !a.start.Follows || a.end.After != "" {
			w.fail("%+v %+v", a.start, a.end)
		}
		p.receive(a.start.Tip, req.Since, a.files...)
	}
	p.takeIn()
	w.sound(p)
}

// sound has the folder of a phone be what its store says, with each path once.
func (w *joined) sound(p *phone) {
	w.t.Helper()
	if err := same(p.files(), p.listed()); err != nil {
		w.fail("phone%d: in the store: %v", p.n, err)
	}
}

// --- sending ------------------------------------------------------------------

// send writes down everything a phone has not sent, as one change.
func (w *joined) send(p *phone) {
	w.t.Helper()
	ctx := context.Background()
	on, err := p.st.Sent(ctx)
	w.must(err, "sent")
	if len(on) > 0 {
		return
	}
	un, err := p.st.Unsent(ctx)
	w.must(err, "unsent")
	if un = slices.Compact(un); len(un) == 0 {
		return
	}
	p.sent++
	w.must(p.st.Send(ctx, fmt.Sprintf("p%d-%d", p.n, p.sent), un), "send")
}

// change is what goes to the server of what Send wrote down.
func (w *joined) change(p *phone) (c sentChange) {
	w.t.Helper()
	on, err := p.st.Sent(context.Background())
	w.must(err, "sent")
	if len(on) == 0 {
		return c
	}
	c.id = on[0].ID
	for _, o := range on[0].Pages {
		f := space.ApplyFile{Page: o.Page, Path: o.Path, Delete: o.Path == "", Data: o.Text}
		if o.BaseChange != "" {
			f.Base = &space.ApplyBase{Change: o.BaseChange, Commit: o.Commit, Path: o.From, Content: o.BaseText}
		} else if o.From != "" {
			f.Base = &space.ApplyBase{Commit: o.Commit, Path: o.From, Blob: o.Base}
		}
		if f.Delete {
			f.Path = o.From
		}
		c.files = append(c.files, f)
	}
	return c
}

func (w *joined) apply(c sentChange) (*space.ApplyResult, error) {
	return w.srv.Apply(context.Background(), space.Author{Name: "Bo", Email: "bo@example.test"}, c.id, c.files)
}

// answer has a phone take in what the server says about a change. Now and then it
// is stopped on the way, and other things come before it is answered again.
func (w *joined) answer(p *phone, c sentChange, res *space.ApplyResult) {
	w.t.Helper()
	ctx := context.Background()
	stops := false
	if left := w.rnd.Intn(15); w.stops {
		p.fail = func(string) error {
			if left--; left < 0 {
				stops = true
				return errStop
			}
			return nil
		}
	}
	err := p.st.Answered(ctx, c.id, w.said(p, c, res))
	p.fail = nil
	if stops {
		if err == nil {
			w.fail("phone%d: a step failed, and nobody said so", p.n)
		}
		w.note("phone%d is stopped while it takes %s in", p.n, c.id)
		if w.rnd.Intn(2) == 0 {
			p.close()
			p.open()
		}
		w.check("a phone was stopped")
		if w.rnd.Intn(2) == 0 {
			w.types(p)
		}
		if w.rnd.Intn(2) == 0 {
			w.takeIn(p)
		}
		on, err := p.st.Sent(ctx)
		w.must(err, "sent")
		if len(on) > 0 {
			if res, err = w.apply(c); err != nil || !res.Repeated {
				w.fail("sent again: %+v %v", res, err)
			}
			w.must(p.st.Answered(ctx, c.id, w.said(p, c, res)), "the answer again")
		}
	} else {
		w.must(err, "the answer")
	}
	p.old = append(p.old, c)
	p.takeIn()
	w.sound(p)
}

var errStop = errors.New("stopped")

// said is an answer as a phone has it. A set that was received since the change
// was sent may be of a later commit: that is asked.
func (w *joined) said(p *phone, c sentChange, res *space.ApplyResult) Answer {
	w.t.Helper()
	a := Answer{Commit: res.Commit}
	for _, f := range res.Files {
		a.Files = append(a.Files, AnsweredFile{Page: f.Page, Path: f.Path, Blob: f.Blob, Deleted: f.Deleted, Text: f.Text})
	}
	if tip := p.coming().Tip; tip != p.onItsWay(c.id).Tip {
		a.Old = len(w.ask(space.ChangesRequest{Since: tip, At: tip, Ask: []string{res.Commit}}).start.Asked) > 0
	}
	return a
}

// --- what people do -----------------------------------------------------------

func (w *joined) put(text, who string) string {
	w.marks++
	m := fmt.Sprintf("m%d-%s", w.marks, who)
	w.alive[m] = true
	ls := strings.SplitAfter(text, "\n")
	i := w.rnd.Intn(len(ls))
	return strings.Join(ls[:i], "") + m + "\n" + strings.Join(ls[i:], "")
}

var lineRe = regexp.MustCompile(`(?m)^m\d+-\w+$`)

func (w *joined) seenGone(text string) {
	for _, m := range lineRe.FindAllString(text, -1) {
		delete(w.alive, m)
	}
}

// pagesOf are the paths of the files with each id, in their order.
func pagesOf(files map[string]string) map[string][]string {
	at := map[string][]string{}
	for _, p := range slices.Sorted(maps.Keys(files)) {
		if id := page.Parse([]byte(files[p])).Meta().ID(); isPage(p) && id != "" {
			at[id] = append(at[id], p)
		}
	}
	return at
}

func edit(s *space.Space, id string, f func(string) string) error {
	p, err := s.Get(id)
	if err != nil {
		return err
	}
	_, err = s.Update(space.Author{}, id, p.Rev, func(m page.Meta, b string) (page.Meta, string, error) { return m, f(b), nil })
	return err
}

// types has the person at a phone do something, in pages the phone knows by
// their ids.
func (w *joined) types(p *phone) {
	w.t.Helper()
	who := fmt.Sprintf("phone%d", p.n)
	for range w.rnd.Intn(3) {
		files := p.files()
		at := pagesOf(files)
		ids := slices.Sorted(maps.Keys(at))
		if len(ids) == 0 || w.rnd.Intn(8) == 0 {
			w.made++
			title := []string{"New", "P1"}[w.rnd.Intn(2)]
			pg, err := p.s.Create(space.Author{}, space.CreateInput{Folder: []string{"", "Sub"}[w.rnd.Intn(2)], Meta: page.Meta{{Key: "title", Value: title}}, Body: w.put("", who)})
			w.must(err, "create")
			w.note("%s makes %s at %s with m%d", who, pg.ID, pg.Path, w.marks)
			continue
		}
		id := ids[w.rnd.Intn(len(ids))]
		for _, x := range ids {
			if len(at[x]) > 1 && w.rnd.Intn(2) == 0 {
				id = x
			}
		}
		pg, err := p.s.Get(id)
		w.must(err, "get")
		if len(at[id]) > 1 && w.rnd.Intn(2) == 0 {
			// The other one of two goes.
			second := ""
			for _, f := range at[id] {
				if k, ok, err := p.st.lookup(context.Background(), f); err == nil && ok && k.key.page() == "" {
					second = f
				}
			}
			if second == "" {
				w.fail("%s: %v are all the page", who, at[id])
			}
			w.note("%s deletes %s, a second file, with %v", who, second, lineRe.FindAllString(files[second], -1))
			for _, m := range lineRe.FindAllString(files[second], -1) {
				other := false
				for _, f := range at[id] {
					other = other || f != second && strings.Contains(files[f], m+"\n")
				}
				if w.half[m] == nil {
					w.half[m] = map[int]bool{}
				}
				if w.half[m][p.n] = true; !other || len(w.half[m]) > 1 {
					delete(w.alive, m)
				}
			}
			w.must(p.drop(second), "drop")
			p.close()
			p.open()
			continue
		}
		if k, ok, err := p.st.lookup(context.Background(), pg.Path); err != nil || !ok {
			w.fail("%s: %s: %v", who, pg.Path, err)
		} else if k.key.page() == "" {
			continue
		}
		switch w.rnd.Intn(7) {
		case 0, 1:
			_, err = p.s.Move(space.Author{}, id, []string{"", "Sub", "Else"}[w.rnd.Intn(3)])
			w.note("%s moves %s from %s", who, id, pg.Path)
		case 2:
			w.note("%s deletes %s at %s with %v", who, id, pg.Path, lineRe.FindAllString(pg.Body, -1))
			w.seenGone(pg.Body)
			err = p.s.Delete(space.Author{}, id)
		default:
			err = edit(p.s, id, func(b string) string { return w.put(b, who) })
			w.note("%s writes m%d to %s at %s", who, w.marks, id, pg.Path)
		}
		w.must(err, who)
	}
}

// others write at the web, and with a program in the server's folder.
func (w *joined) others() {
	w.t.Helper()
	for range w.rnd.Intn(3) {
		files := w.serverFiles()
		at := pagesOf(files)
		ids := slices.Sorted(maps.Keys(at))
		if len(ids) == 0 {
			return
		}
		id := ids[w.rnd.Intn(len(ids))]
		for _, x := range ids {
			if len(at[x]) > 1 && w.rnd.Intn(2) == 0 {
				id = x
			}
		}
		pg, err := w.srv.Get(id)
		w.must(err, "get")
		switch w.rnd.Intn(8) {
		case 0:
			_, err = w.srv.Move(space.Author{}, id, []string{"", "Sub", "Srv"}[w.rnd.Intn(3)])
			w.note("the web moves %s from %s", id, pg.Path)
		case 1:
			w.note("the web deletes %s at %s", id, pg.Path)
			w.seenGone(files[pg.Path])
			err = w.srv.Delete(space.Author{}, id)
		case 2, 3:
			f := fmt.Sprintf("Copy %d.md", w.marks)
			if _, there := files[f]; there || len(at[id]) > 2 {
				continue
			}
			w.write(f, files[at[id][0]])
			w.note("%s is copied by hand to %s", at[id][0], f)
		case 4:
			if len(at[id]) > 1 {
				f := at[id][w.rnd.Intn(len(at[id]))]
				w.note("%s is deleted by hand with %v", f, lineRe.FindAllString(files[f], -1))
				w.seenGone(files[f])
				w.must(w.srv.Flush(), "flush")
				w.git("rm", "-q", "--", f)
				w.git("commit", "-qm", "deleted by hand")
			}
		default:
			err = edit(w.srv, id, func(b string) string { return w.put(b, "web") })
			w.note("the web writes m%d to %s", w.marks, id)
		}
		w.must(err, "the web")
	}
}

func (w *joined) check(when string) {
	w.t.Helper()
	var has strings.Builder
	for _, text := range w.serverFiles() {
		has.WriteString(text + "\n")
	}
	for _, p := range w.phones {
		for k := range p.st.recs {
			r, err := p.st.readRecord(k)
			w.must(err, "a record")
			has.Write(append(r.to, '\n'))
		}
	}
	for _, m := range slices.Sorted(maps.Keys(w.alive)) {
		if !strings.Contains(has.String(), m+"\n") {
			w.fail("%s: %s is lost", when, m)
		}
	}
}

// goes sends what a phone has, and has it take the answer in unless that is
// lost.
func (w *joined) goes(p *phone, lost bool) {
	w.t.Helper()
	w.send(p)
	c := w.change(p)
	if len(c.files) == 0 {
		return
	}
	for _, f := range c.files {
		w.note("phone%d sends %s: %q %s delete=%v %v base=%+v", p.n, c.id, f.Page, f.Path, f.Delete, lineRe.FindAllString(string(f.Data), -1), f.Base != nil)
	}
	res, err := w.apply(c)
	w.must(err, "apply")
	for _, f := range res.Files {
		w.note("phone%d: %q is at %s, deleted=%v", p.n, f.Page, f.Path, f.Deleted)
	}
	w.check("a phone sent")
	if !lost {
		w.types(p) // while the answer is on its way
		w.answer(p, c, res)
	} else {
		w.note("phone%d is not answered", p.n)
	}
	w.check("a phone was answered")
}

func (w *joined) play() {
	for _, p := range w.phones {
		w.types(p)
	}
	w.others()
	w.check("they wrote")
	for _, p := range w.phones {
		if w.rnd.Intn(4) > 0 {
			w.goes(p, w.rnd.Intn(3) == 0)
		}
		if len(p.old) > 0 && w.rnd.Intn(3) == 0 {
			res, err := w.apply(p.old[w.rnd.Intn(len(p.old))])
			if err != nil || !res.Repeated {
				w.fail("sent again: %+v %v", res, err)
			}
		}
		if w.rnd.Intn(5) == 0 {
			p.close()
			p.open()
		}
		if w.rnd.Intn(2) == 0 {
			w.takeIn(p)
			w.note("phone%d took in: %v", p.n, slices.Sorted(maps.Keys(p.files())))
		}
	}
	w.check("they took in")
}

// settleAll has everything be sent and taken in: then all have the same.
func (w *joined) settleAll() {
	w.t.Helper()
	w.stops = false // which has more written
	for range 3 {
		for _, p := range w.phones {
			w.send(p)
			if c := w.change(p); len(c.files) > 0 {
				res, err := w.apply(c)
				w.must(err, "apply")
				w.answer(p, c, res)
			}
			w.takeIn(p)
		}
	}
	w.check("all is sent")
	want := w.serverFiles()
	has := func(p *phone) map[string]string {
		files := p.files()
		maps.DeleteFunc(files, func(f, _ string) bool { return !isPage(f) })
		return files
	}
	for _, p := range w.phones {
		if got := p.unsent(); got != "" {
			w.fail("phone%d: not sent: %s", p.n, got)
		}
		if got := p.waiting(); got != "" {
			w.fail("phone%d: waiting: %s", p.n, got)
		}
		if err := same(want, has(p)); err != nil {
			w.fail("phone%d has not what the server has: %v", p.n, err)
		}
	}
}
