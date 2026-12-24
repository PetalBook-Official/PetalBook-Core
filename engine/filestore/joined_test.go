package filestore

import (
	"bufio"
	"bytes"
	"context"
	"database/sql"
	"encoding/json"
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

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// The two halves of a phone's copy together, without a network: two spaces kept
// here and one with Git, which is the server. What Changes says is received and
// taken in; what is not sent is written down by Send, goes to Apply, and its
// answer ends in Settled. Between Send and Settled stands what no package has
// yet, and what is here only as far as this test needs it: the change made from
// what Send wrote down, and the answer put into the database and the records.

const joinedEnv = "PB_TEST_JOINED"

var (
	pathBefore  string // PATH, before TestMain put its own git there
	joinedSeeds = flag.Int("joined", 6, "how many runs TestTwoPhonesAndAServer makes")
	joinedFirst = flag.Int64("joinedfirst", 1, "the first of them")
)

// Two phones, the web and somebody in the server's folder write, move, delete and
// copy pages; answers are lost, requests arrive again, and phones stop. A line
// that somebody wrote is at the server, or not sent yet, or somebody who had seen
// it took it away; and once all is sent and taken in, the phones have exactly the
// server's files.
//
// The runs are in a process of their own, which has a git.
func TestTwoPhonesAndAServer(t *testing.T) {
	if os.Getenv(joinedEnv) == "" {
		t.Parallel()
		self, err := os.Executable()
		if err != nil {
			t.Fatal(err)
		}
		cmd := exec.Command(self, "-test.run", "^TestTwoPhonesAndAServer$", "-joined", fmt.Sprint(*joinedSeeds), "-joinedfirst", fmt.Sprint(*joinedFirst))
		cmd.Env = append(cmd.Environ(), joinedEnv+"=1")
		if pathBefore != "" {
			cmd.Env = append(cmd.Env, "PATH="+pathBefore)
		}
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("%v\n%s", err, out)
		}
		return
	}
	for i := range *joinedSeeds {
		seed := *joinedFirst + int64(i)
		t.Run(fmt.Sprint(seed), func(t *testing.T) {
			t.Parallel()
			w := newJoined(t, seed)
			for w.round = range 12 {
				w.play()
			}
			w.settleAll()
		})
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
	half   map[string]map[int]bool // see TestTwoPhonesRandomly in engine/space
	phones []*phone
	log    []string
}

// phone is a device, and what a caller of the store has to remember.
type phone struct {
	*device
	n, sent int
	based   map[key]basedOn // pages whose base is a change
	ahead   map[key]bool    // what an answer says, that is of a later commit than the copy
	old     []sentChange    // answered
}

type basedOn struct {
	change, commit, path string
	text                 []byte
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
		p := &phone{device: newDevice(t).open(), n: n, based: map[key]basedOn{}, ahead: map[key]bool{}}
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
		// A set since the copy's commit says nothing of what an answer has moved
		// ahead of that, and may have gone back or gone away since: the pages are
		// asked for by their ids, and where they are no more is said here. A second
		// file cannot be asked for: then every file is compared.
		for k := range p.ahead {
			if k.page() == "" {
				req.Since = ""
			}
			req.Also = append(req.Also, k.page())
		}
		if req.Since == "" {
			req.Also = nil
		}
		a := w.ask(req)
		if len(req.Also) > 0 {
			had, err := rows(context.Background(), p.st.db, ``)
			w.must(err, "rows")
			waiting, err := allTheirs(context.Background(), p.st.db)
			w.must(err, "what waits")
			known, named := lastKnown(had, waiting), map[string]bool{}
			for _, f := range a.files {
				named[f.Path] = true
			}
			for k := range p.ahead {
				if at := known[k]; at != "" && !named[at] {
					a.files = append(a.files, goneFrom(at))
				}
			}
		}
		clear(p.ahead)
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
func (w *joined) change(p *phone) (c sentChange, pages []OnItsWay) {
	w.t.Helper()
	on, err := p.st.Sent(context.Background())
	w.must(err, "sent")
	if len(on) == 0 {
		return c, nil
	}
	c.id = on[0].ID
	for _, o := range on[0].Pages {
		f := space.ApplyFile{Page: o.Page, Path: o.Path, Delete: o.Path == "", Data: o.Text}
		switch b, ok := p.based[wayKey(o)]; {
		case ok:
			f.Base = &space.ApplyBase{Change: b.change, Commit: b.commit, Path: b.path, Content: b.text}
		case o.From != "":
			f.Base = &space.ApplyBase{Commit: o.Commit, Path: o.From, Blob: o.Base}
		}
		if f.Delete {
			f.Path = o.From
		}
		c.files = append(c.files, f)
	}
	return c, on[0].Pages
}

func wayKey(o OnItsWay) key {
	switch {
	case o.Page != "":
		return pageKey(o.Page)
	case o.Path != "":
		return fileKey(o.Path)
	}
	return fileKey(o.From)
}

func (w *joined) apply(c sentChange) (*space.ApplyResult, error) {
	return w.srv.Apply(context.Background(), space.Author{Name: "Bo", Email: "bo@example.test"}, c.id, c.files)
}

// answer takes in what the server says about a change. The server's side of each
// page becomes what was sent, which is what is in the folder but for what was
// written since; and what the server made of it waits, as what comes with a set
// does, for Place to put it there. So nothing here touches a file.
func (w *joined) answer(p *phone, c sentChange, pages []OnItsWay, res *space.ApplyResult) {
	w.t.Helper()
	ctx, s := context.Background(), p.st
	// A set that was received since may be of a later commit than the answer: then
	// it has said all there is to say, and the answer is old.
	tip := p.coming().Tip
	late := tip == res.Commit || len(w.ask(space.ChangesRequest{Since: tip, At: tip, Ask: []string{res.Commit}}).start.Asked) > 0
	err := func() error {
		s.mu.Lock()
		defer s.mu.Unlock()
		s.folds() // finds out, for unused
		waiting, err := allTheirs(ctx, s.db)
		if err != nil {
			return err
		}
		all, err := rows(ctx, s.db, ``)
		if err != nil {
			return err
		}
		had := map[key]row{}
		for _, r := range all {
			had[r.key] = r
		}
		now := map[key]*theirs{} // what the server has, nil for nothing
		texts := map[string][]byte{}
		var undo []row
		taken := map[string]key{} // where the answer puts pages
		for i, o := range pages {
			k, f := wayKey(o), res.Files[i]
			switch t, ok := waiting[k]; {
			case late && ok && !t.gone:
				now[k] = &t
			case late && !ok && had[k].key != "":
				now[k] = &theirs{side: had[k].side}
			case !late && !f.Deleted && f.Page == "" && f.Blob != o.Base:
				// Others changed the second file that was deleted here, and the answer
				// has no text of what is no page: it stays as it was here until it comes
				// with a set.
				now[k] = &theirs{side: had[k].side}
				if ok {
					now[k] = &t
				}
			case !late && !f.Deleted:
				text := f.Text
				if text == nil {
					text = o.Text
				}
				if text == nil {
					if text, _, err = getText(ctx, s.db, f.Blob); err != nil {
						return err
					}
				}
				if gitstore.BlobID(text) != f.Blob {
					return fmt.Errorf("the answer about %s is not its text: %+v", k, f)
				}
				texts[f.Blob] = text
				now[k] = &theirs{side: side{Commit: res.Commit, Path: f.Path, Blob: f.Blob, Mode: modeFile, Size: int64(len(text))}}
			}
			if n := now[k]; n != nil && k.page() != "" {
				taken[n.side.Path] = k
			}
		}
		// A path holds one file (docs/api.md): where the answer puts a page, there is
		// no second file any more, and no deletion of one.
		drop := map[key]bool{}
		forget := map[key]bool{} // of these, those whose path is another page's here
		for i, o := range pages {
			if res.Files[i].Deleted && o.Page == "" {
				delete(taken, o.From)
			}
		}
		for at := range taken {
			fk := fileKey(at)
			if had[fk].key != "" {
				drop[fk] = true
			}
			if r := s.recs[fk]; r != nil && r.To.none() {
				drop[fk] = true
				if forget[fk] = !s.unused(s.unsent(), at, fk, all); !forget[fk] {
					undo = append(undo, row{key: fk, side: had[fk].side, here: had[fk].here})
				}
			} else if r != nil {
				drop[fk] = false // an edit: it stays what it is
			}
		}
		if err := inTx(ctx, s.db, func(tx *sql.Tx) error {
			for blob, text := range texts {
				if err := putText(ctx, tx, blob, text); err != nil {
					return err
				}
			}
			for _, o := range pages {
				k := wayKey(o)
				if !late {
					p.ahead[k] = true
					if t, ok := waiting[k]; ok && now[k] != nil && t.side.Path != now[k].side.Path {
						// The page is another file than the one that waited, which may be a
						// second one now: the answer does not say.
						p.ahead[fileKey(t.side.Path)] = true
					}
				}
				if drop[k] {
					continue
				}
				r, err := s.readRecord(k)
				if err != nil {
					return err
				}
				// What was sent is what the server had, from now on.
				sent := side{Commit: res.Commit, Path: o.Path, Mode: modeFile, Blob: gitstore.BlobID(o.Text), Size: int64(len(o.Text))}
				text := o.Text
				if o.Path != "" && o.Text == nil { // it only moved
					if text, _, err = getText(ctx, tx, o.Base); err != nil {
						return err
					}
					sent.Blob, sent.Size = o.Base, int64(len(text))
				}
				delete(p.based, k)
				if o.Path == "" {
					sent = side{}
					_, err = tx.ExecContext(ctx, `DELETE FROM file WHERE key = ?`, k)
				} else {
					if n := now[k]; n != nil && n.side.same(sent) {
						sent.Commit = n.side.Commit // which may be a later one's
					} else {
						p.based[k] = basedOn{change: c.id, commit: res.Commit, path: o.Path, text: text}
					}
					if err = putText(ctx, tx, sent.Blob, text); err == nil {
						err = putRow(ctx, tx, row{key: k, side: sent, here: true})
					}
				}
				if err != nil {
					return err
				}
				switch n := now[k]; {
				case n != nil && !n.side.same(sent):
					err = putTheirs(ctx, tx, k, *n)
				case n == nil && !sent.none():
					err = putTheirs(ctx, tx, k, theirs{side: side{Path: sent.Path}, gone: true})
				default:
					err = dropTheirs(ctx, tx, k)
				}
				if err != nil {
					return err
				}
				if r.From, r.from, r.FromText = sent, text, !sent.none(); r.From.none() {
					r.from = nil
				}
				if err := s.writeAll([]key{k}, map[key]*record{k: r}); err != nil {
					return err
				}
				if err := os.Rename(s.recordPath(k)+newExt, s.recordPath(k)); err != nil {
					return err
				}
				s.remember(r)
			}
			for fk, is := range drop {
				if forget[fk] {
					if _, err := tx.ExecContext(ctx, `DELETE FROM file WHERE key = ?`, fk); err != nil {
						return err
					}
					if err := dropTheirs(ctx, tx, fk); err != nil {
						return err
					}
					if err := os.Remove(s.recordPath(fk)); err != nil {
						return err
					}
					s.forget(fk)
				} else if is {
					if err := putTheirs(ctx, tx, fk, theirs{side: side{Path: strings.TrimPrefix(string(fk), "f:")}, gone: true}); err != nil {
						return err
					}
				}
			}
			return nil
		}); err != nil {
			return err
		}
		return s.undelete(ctx, undo)
	}()
	w.must(err, "the answer")
	w.must(s.Settled(ctx, c.id), "settled")
	p.old = append(p.old, c)
	p.takeIn()
	for k, b := range p.based {
		// Also of a page with nothing unsent, while what the server has waits for
		// its name.
		if r, ok, err := oneRow(ctx, s.db, `key = ?`, k); err != nil || !ok || !r.side.same(side{Path: b.path, Blob: gitstore.BlobID(b.text)}) || r.side.Commit != b.commit {
			delete(p.based, k)
		}
	}
	w.sound(p)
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
	c, pages := w.change(p)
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
		w.answer(p, c, pages, res)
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
	for range 3 {
		for _, p := range w.phones {
			w.send(p)
			if c, pages := w.change(p); len(c.files) > 0 {
				res, err := w.apply(c)
				w.must(err, "apply")
				w.answer(p, c, pages, res)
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
