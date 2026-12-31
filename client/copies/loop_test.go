package copies_test

import (
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// Nothing to do costs one small request a minute for all the copies of a
// sign-in: no space is opened, no Git runs.
func TestIdle(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	d := newDevice(t)
	tok := srv.Token("bo")
	for i := range 3 {
		d.keep(srv, tok, srv.AddSpace(fmt.Sprintf("SPACE%05d", i), "Work", "bo", false).ID)
	}
	d.restart()
	d.svc.Poll()
	srv.Reset()
	start := time.Now()
	var at time.Duration
	for at < time.Hour {
		d.svc.Poll()
		wait := d.svc.Poll().Sub(d.now()) // now that the answer is there
		if wait < 50*time.Second {
			t.Fatalf("after %v it wants to be called in %v", at, wait)
		}
		d.pass(wait)
		at += wait
	}
	if n := srv.Count(copiestest.Heads); n < 58 || n > 62 || srv.Count("") != n {
		t.Errorf("%d heads of %d requests in an hour", n, srv.Count(""))
	}
	if len(d.mgr.OpenIDs()) != 0 {
		t.Error("a space was opened")
	}
	in, out := srv.Bytes()
	t.Logf("an hour of 3 idle copies: %d requests, %d bytes sent, %d received, %v", srv.Count(""), in, out, time.Since(start))
}

// With no account nothing is asked and nothing runs.
func TestNoAccount(t *testing.T) {
	t.Parallel()
	d := newDevice(t)
	if wait := d.svc.Poll().Sub(d.now()); wait < time.Hour {
		t.Errorf("called again in %v", wait)
	}
	if len(d.svc.List()) != 0 || len(d.svc.Accounts()) != 0 {
		t.Error("there is something")
	}
}

// By itself: what is written here goes a moment after it is committed, and what
// was written there comes when the window comes back.
func TestByItself(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	sp := srv.AddSpace("PERSONAL01", "Mine", "bo", false)
	page := create(t, sp.Sp(), "Page", text)
	d := newDevice(t)
	d.close()
	d.live, d.gone = true, false
	d.open()
	until := func(what string, ok func() bool) {
		t.Helper()
		for end := time.Now().Add(60 * time.Second); !ok(); time.Sleep(20 * time.Millisecond) {
			if time.Now().After(end) {
				t.Fatalf("%s: %+v", what, d.svc.List())
			}
		}
	}
	// Only the page: elsewhere a file may be half written, which Windows lets nobody read.
	holds := func(root, line string) bool {
		b, _ := os.ReadFile(filepath.Join(root, "Page.md"))
		return strings.Contains(string(b), line)
	}
	if err := d.svc.ChoosePersonal(t.Context(), d.connect(srv, srv.Token("bo")), true); err != nil {
		t.Fatal(err)
	}
	until("the first copy", func() bool { l := d.svc.List(); return len(l) == 1 && l[0].State == copies.StateOK })
	id := d.svc.List()[0].ID
	d.edit(id, page, add("typed here\n"))
	d.in(id, func(dev *space.Space) { dev.Flush() })
	until("sending", func() bool { return holds(sp.Root, "typed here") })
	until("settling", func() bool { return d.status(id).State == copies.StateOK && !d.svc.Pending(id) })
	edit(t, sp.Sp(), page, add("written there\n"))
	d.svc.Hint(copies.WindowSwitched)
	until("receiving", func() bool { return holds(d.svc.Root(id), "written there") })
	// Closing sends what is left.
	d.edit(id, page, add("at the end\n"))
	d.close()
	has(t, sp.Root, "at the end")
}

// Two devices and people on the web write at random, with requests that fail
// and devices that are killed. Nobody ever takes a typed line away, so in the
// end everybody has all of them, and the same files. More seeds with
// PETALBOOK_COPIES_SEEDS=n.
func TestRandom(t *testing.T) {
	t.Parallel()
	seeds, first := 4, 1
	if v := os.Getenv("PETALBOOK_COPIES_SEEDS"); v != "" {
		a, b, _ := strings.Cut(v, ",")
		seeds, _ = strconv.Atoi(a)
		if b != "" {
			first, _ = strconv.Atoi(b)
		}
	}
	for seed := first; seed < first+seeds; seed++ {
		t.Run(strconv.Itoa(seed), func(t *testing.T) {
			t.Parallel()
			random(t, uint64(seed))
		})
	}
}

func random(t *testing.T, seed uint64) {
	r := rand.New(rand.NewPCG(seed, 1))
	p := newPair(t, func(sp *space.Space) {
		for i := range 6 {
			create(t, sp, fmt.Sprintf("Page %d", i), text)
		}
	})
	var typed, log []string
	defer func() {
		if t.Failed() {
			t.Logf("what was done:\n%s", strings.Join(log, "\n"))
		}
	}()
	change := func(who string, sp *space.Space) {
		list, err := sp.List(index.Query{Limit: 200, Sort: "title"})
		if err != nil {
			t.Fatal(err)
		}
		var pages []string
		for _, i := range list.Items {
			pages = append(pages, i.ID)
		}
		pick := func() *space.Page {
			g, err := sp.Get(pages[r.IntN(len(pages))])
			if err != nil {
				t.Fatal(err)
			}
			return g
		}
		// save writes a page as its editor does: when an apply that the server is
		// still at got there first, on what the page is now.
		save := func(g *space.Page, f func(*space.Page) (page.Meta, string)) {
			for {
				m, body := f(g)
				_, err := sp.Save(space.Author{}, g.ID, g.Rev, m, body)
				var ce *space.ConflictError
				if err == nil {
					return
				} else if !errors.As(err, &ce) {
					t.Fatal(err)
				}
				if g, err = sp.Get(g.ID); err != nil {
					t.Fatal(err)
				}
			}
		}
		tok := fmt.Sprintf("tok-%d-%s.", len(typed), who)
		switch k := r.IntN(10); {
		case k < 5 && len(pages) > 0:
			g := pick()
			at := r.IntN(len(strings.SplitAfter(g.Body, "\n")))
			save(g, func(g *space.Page) (page.Meta, string) {
				lines := strings.SplitAfter(g.Body, "\n")
				i := min(at, len(lines)-1)
				lines[i] = tok + "\n" + lines[i]
				return g.Meta, strings.Join(lines, "")
			})
			typed, log = append(typed, tok), append(log, who+" types "+tok+" in "+g.Path)
		case k < 7:
			title := []string{"Plan", "Notes", "List"}[r.IntN(3)]
			create(t, sp, title, tok+"\n")
			typed, log = append(typed, tok), append(log, who+" makes "+title+" with "+tok)
		case k < 8 && len(pages) > 0:
			g, to := pick(), []string{"", "A", "B/C"}[r.IntN(3)]
			if _, err := sp.Move(space.Author{}, g.ID, to); err != nil {
				log = append(log, who+" cannot move "+g.Path+": "+err.Error())
				return
			}
			log = append(log, who+" moves "+g.Path+" to "+to)
		case k < 9 && len(pages) > 0:
			g := pick()
			name := fmt.Sprintf("Name %d", r.IntN(4))
			save(g, func(g *space.Page) (page.Meta, string) {
				m := g.Meta.Clone()
				m[m.Index("title")].Value = name
				return m, g.Body
			})
			log = append(log, who+" renames "+g.Path)
		case len(pages) > 0:
			if g := pick(); !strings.Contains(g.Body, "tok-") {
				if err := sp.Delete(space.Author{}, g.ID); err != nil {
					t.Fatal(err)
				}
				log = append(log, who+" deletes "+g.Path)
			}
		}
	}
	routes := []string{copiestest.Heads, copiestest.Refs, copiestest.Pack, copiestest.Apply, copiestest.Apply}
	faults := []copiestest.Fault{{Drop: "before"}, {Drop: "after"}, {Status: 500}, {Cut: true}, {HTML: true}, {Status: 409, Code: "base_unknown"}}
	for range 40 {
		d, id, who := &p.a, p.ia, "a"
		if r.IntN(2) == 0 {
			d, id, who = &p.b, p.ib, "b"
		}
		switch k := r.IntN(20); {
		case k < 8:
			(*d).in(id, func(sp *space.Space) { change(who, sp) })
		case k < 11:
			change("web", p.sp.Sp())
		case k < 13:
			route, f := routes[r.IntN(len(routes))], faults[r.IntN(len(faults))]
			if f.Status != 409 || route == copiestest.Apply {
				p.srv.Next(route, f)
				log = append(log, fmt.Sprintf("the next %s meets %+v", route, f))
			}
		case k < 14:
			p.srv.ForgetApplies()
			log = append(log, "the server forgets its applies")
		case k < 15:
			(*d).restart()
			log = append(log, who+" restarts")
		case k < 17:
			step, nth := syncSteps[r.IntN(len(syncSteps))], 1+r.IntN(2)
			if next := (*d).killAt(step, nth, func() { (*d).svc.SyncNow(t.Context(), id) }); next != nil {
				*d = next
				log = append(log, fmt.Sprintf("%s is killed at %q, %d", who, step, nth))
			} else {
				log = append(log, who+" syncs")
			}
		default:
			(*d).pass(time.Hour)
			err := (*d).svc.SyncNow(t.Context(), id)
			log = append(log, fmt.Sprintf("%s syncs: %v", who, err))
		}
	}
	// The faults that are left are met.
	for range 12 {
		p.a.pass(time.Hour)
		p.a.svc.SyncNow(t.Context(), p.ia)
		p.b.pass(time.Hour)
		p.b.svc.SyncNow(t.Context(), p.ib)
	}
	p.settle(t)
	all := fmt.Sprint(files(t, p.sp.Root))
	for _, tok := range typed {
		if !strings.Contains(all, tok) {
			t.Errorf("%s is lost; it came and went on the server in\n%s", tok,
				git(t, p.sp.Root, "log", "--all", "--reflog", "-m", "-S"+tok, "--format=%n%h (%p) %an: %B", "--name-status"))
		}
	}
}

// The loop passes over a copy that somebody syncs by hand, and may sleep for long
// then. When that fails it is woken, or nobody would come back to a first copy.
func TestTheLoopIsWokenAfterASyncByHand(t *testing.T) {
	t.Parallel()
	k := newKept(t, 2, 100).noted(t)
	k.srv.Next(copiestest.Changes, copiestest.Fault{Status: 503, Code: "unavailable"})
	k.d.svc.Woken()
	if err := k.d.svc.SyncNow(t.Context(), k.id); err == nil {
		t.Fatal("it did not fail")
	}
	if !k.d.svc.Woken() {
		t.Error("the loop sleeps on")
	}
	if wait := k.d.svc.Poll().Sub(k.d.now()); wait > 2*time.Minute {
		t.Errorf("tried again in %v", wait)
	}
	k.d.pass(2 * time.Minute)
	k.d.svc.Poll()
	k.whole(t, k.d)
}
