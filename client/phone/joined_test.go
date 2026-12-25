package phone

import (
	"errors"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
)

// second is another device of bo's, with the space kept.
func (w *writer) second(t *testing.T) *writer {
	t.Helper()
	other := *w.world
	other.dir, other.sent = t.TempDir(), &sent{}
	b := &writer{world: &other}
	b.start(t)
	b.keep(t, b.e, w.bo.ID)
	return b
}

func (w *writer) sync(t *testing.T) {
	t.Helper()
	if err := w.e.SyncNow(t.Context()); err != nil {
		t.Fatal(err)
	}
}

// replace saves a page with other words in it.
func (w *writer) replace(t *testing.T, id, was, now string) {
	t.Helper()
	p := w.page(t, id)
	body := p["body"].(string)
	if !strings.Contains(body, was) {
		t.Fatalf("%q is not in %q", was, body)
	}
	w.ok(t, "PUT", w.at+"/pages/"+id, obj{"baseRev": p["rev"], "meta": p["meta"], "body": strings.Replace(body, was, now, 1)})
}

func (w *writer) draft(t *testing.T, id, line string) {
	t.Helper()
	d := w.with(t, id, line)
	d["prev"] = ""
	w.ok(t, "PUT", w.at+"/pages/"+id+"/draft", d)
}

// ids are the pages that the device lists, by title.
func (w *writer) ids(t *testing.T) map[string]string {
	t.Helper()
	out := map[string]string{}
	for _, it := range w.ok(t, "GET", w.at+"/pages", nil)["items"].([]any) {
		out[it.(obj)["title"].(string)] = it.(obj)["id"].(string)
	}
	return out
}

func (w *writer) settle(t *testing.T) (s Settled) {
	t.Helper()
	if code := w.do(t, "POST", "/api/copies/"+w.bo.ID+"/settle", obj{}, &s); code != 200 {
		t.Fatalf("%d", code)
	}
	return s
}

func (w *writer) unsent(t *testing.T) (u copies.Unsent) {
	t.Helper()
	if code := w.do(t, "GET", "/api/copies/"+w.bo.ID+"/unsent", nil, &u); code != 200 {
		t.Fatalf("%d", code)
	}
	return u
}

// counted waits until the number of the State is that of the items.
func (w *writer) counted(t *testing.T, n int) {
	t.Helper()
	if got := len(w.unsent(t).Items); got != n {
		t.Errorf("%d items, not %d: %+v", got, n, w.unsent(t).Items)
	}
	until(t, w.e, "counted", func(s State) bool { return len(s.Spaces) == 1 && s.Spaces[0].Unsent == n })
}

// pages are the files of a space that say something, by path.
func pages(t *testing.T, root string) map[string]string {
	t.Helper()
	out := map[string]string{}
	if err := filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			if d.Name() == ".git" {
				return filepath.SkipDir
			}
			return nil
		}
		rel, _ := filepath.Rel(root, p)
		if rel = filepath.ToSlash(rel); !strings.HasSuffix(rel, ".md") && !strings.HasSuffix(rel, ".gitkeep") {
			return nil
		}
		b, err := os.ReadFile(p)
		out[rel] = string(b)
		return err
	}); err != nil {
		t.Fatal(err)
	}
	return out
}

func (w *writer) commits(t *testing.T) int {
	t.Helper()
	w.bo.Tip()
	return len(strings.Fields(gitIn(t, w.bo.Root, "rev-list", "HEAD")))
}

// inStep says that the device has what the server has, and nothing besides.
func (w *writer) inStep(t *testing.T) {
	t.Helper()
	w.bo.Tip()
	if here, there := pages(t, w.root(t)), pages(t, w.bo.Root); !maps.Equal(here, there) {
		t.Errorf("here:\n%q\nand there:\n%q", here, there)
	}
	w.counted(t, 0)
}

// Two phones and a server, through everything a person does: written, moved and
// deleted without a network, started again, sent, with the answer lost, while the
// other wrote the same line; and then the space goes back to the server.
func TestTwoPhones(t *testing.T) {
	t.Parallel()
	a := newWriter(t)
	b := a.second(t)
	one, was := a.page1(), a.ids(t)

	a.sent.off.Store(true)
	a.replace(t, one, "grows", "withers here")
	made := a.ok(t, "POST", a.at+"/pages", obj{"meta": obj{"title": "Made"}, "body": "made here\n"})["id"].(string)
	a.ok(t, "POST", a.at+"/folders", obj{"path": "Empty"})
	a.ok(t, "POST", a.at+"/folders", obj{"path": "Drawer"})
	a.ok(t, "POST", a.at+"/pages/"+was["Two"]+"/move", obj{"folder": "Drawer"})
	a.ok(t, "POST", a.at+"/folders/move", obj{"from": "Drawer", "to": "Chest"})
	a.ok(t, "DELETE", a.at+"/pages/"+was["Three"], nil)
	a.draft(t, made, "drafted here\n")
	a.counted(t, 6) // One, Made, Two, Three and the two folders

	b.replace(t, one, "grows", "blooms there")
	b.sync(t)
	b.inStep(t)

	a.restart(t)
	a.counted(t, 6)
	if s := a.e.State().Spaces[0]; s.State == copies.StateOK {
		t.Errorf("%+v", s)
	}
	if got := a.page(t, one)["body"].(string); !strings.Contains(got, "withers here") {
		t.Errorf("%q", got)
	}
	if s := a.settle(t); s.Settled || s.Reason != ReasonOffline || s.Unsent != 6 {
		t.Errorf("without a network: %+v", s)
	}

	commits := a.commits(t)
	a.srv.Next(copiestest.Apply, copiestest.Fault{Drop: "after"})
	a.sent.off.Store(false)
	if err := a.e.SyncNow(t.Context()); err == nil {
		t.Fatal("the answer was not lost")
	}
	a.restart(t)
	if s := a.settle(t); !s.Settled || s.Reason != "" || s.Unsent != 0 {
		t.Errorf("%+v, with %+v", s, a.unsent(t).Items)
	}
	a.inStep(t)
	if n := a.commits(t); n != commits+1 {
		t.Errorf("%d commits for one change", n-commits)
	}
	for _, p := range []*writer{a, b} {
		p.sync(t)
		p.inStep(t)
		ids := p.ids(t)
		if ids["Three"] != "" || ids["Two"] != was["Two"] {
			t.Errorf("%q", ids)
		}
		if got := p.page(t, one)["body"].(string); !strings.Contains(got, "blooms there") {
			t.Errorf("%q", got)
		}
		if got := p.page(t, made)["body"].(string); got != "made here\ndrafted here\n" {
			t.Errorf("%q", got)
		}
		if got := p.file(t, "Chest/Two.md"); !strings.Contains(got, "(../One.md") {
			t.Errorf("%q", got)
		}
		if _, err := os.Stat(filepath.Join(p.root(t), "Empty")); err != nil {
			t.Error(err)
		}
	}
	// Only the version of the one that came second is a page of its own, and both
	// have it.
	copied := ""
	for _, p := range pages(t, a.bo.Root) {
		if strings.Contains(p, "conflict_of: "+one) && strings.Contains(p, "withers here") {
			copied = p
		}
	}
	if copied == "" {
		t.Fatalf("what was written here is gone: %q", pages(t, a.bo.Root))
	}
	if !slices.Contains(slices.Collect(maps.Values(pages(t, b.root(t)))), copied) {
		t.Error("the other phone does not have it")
	}
	// The space is told to have had one, by the phone whose text it is.
	if u := b.unsent(t); len(u.Conflicts) != 0 {
		t.Errorf("%+v", u)
	}
}

// The conflict of a change is listed with the page that has the text, which can
// be opened, and that needs no network.
func TestAConflictIsListed(t *testing.T) {
	t.Parallel()
	a := newWriter(t)
	b := a.second(t)
	a.sent.off.Store(true)
	a.replace(t, a.page1(), "grows", "withers here")
	b.replace(t, a.page1(), "grows", "blooms there")
	b.sync(t)
	a.sent.off.Store(false)
	if s := a.settle(t); !s.Settled {
		t.Fatalf("%+v", s)
	}
	a.sent.off.Store(true)
	u := a.unsent(t)
	if len(u.Items) != 0 || len(u.Conflicts) != 1 || u.Conflicts[0].Page != a.page1() || u.Conflicts[0].CopyPage == "" {
		t.Fatalf("%+v", u)
	}
	if n := a.e.State().Spaces[0].Conflicts; n != 1 {
		t.Errorf("%d conflicts", n)
	}
	c := u.Conflicts[0]
	if got := a.page(t, c.CopyPage)["body"].(string); !strings.Contains(got, "withers here") {
		t.Errorf("%q", got)
	}
	if got := a.file(t, c.CopyPath); !strings.Contains(got, "withers here") {
		t.Errorf("%q", got)
	}
	if !slices.Contains(slices.Collect(maps.Values(a.ids(t))), c.CopyPage) {
		t.Errorf("not in the list: %q", a.ids(t))
	}
}

// Signing out with something unsent: refused without a word, and without a
// network when it is to be sent; exported, it is all there; sent, the server has
// it, a draft too, and nothing is left on the device.
func TestSigningOutOfAPhone(t *testing.T) {
	t.Parallel()
	a := newWriter(t)
	a.sent.off.Store(true)
	a.ok(t, "PUT", a.at+"/pages/"+a.page1(), a.with(t, a.page1(), "saved "+mine+"\n"))
	made := a.ok(t, "POST", a.at+"/pages", obj{"meta": obj{"title": "Made"}, "body": "x\n"})["id"].(string)
	a.draft(t, made, "drafted "+mine+"\n")
	for _, how := range []copies.Leaving{copies.NotAsked, copies.SendFirst} {
		if err := a.e.SignOut(t.Context(), how, ""); err == nil || how == copies.NotAsked && !errors.Is(err, copies.ErrUnsent) {
			t.Fatalf("%d: %v", how, err)
		}
	}
	a.ok(t, "PUT", a.at+"/pages/"+a.page1(), a.with(t, a.page1(), "and more\n")) // it goes on
	to := filepath.Join(t.TempDir(), "export")
	if err := a.e.Export(t.Context(), a.bo.ID, to); err != nil {
		t.Fatal(err)
	}
	if got := holding(t, to, "saved "+mine, "drafted "+mine); len(got) != 2 {
		t.Errorf("exported: %q", got)
	}
	a.counted(t, 2)

	a.sent.off.Store(false)
	a.draft(t, a.page1(), "last "+mine+"\n")
	if err := a.e.SignOut(t.Context(), copies.SendFirst, ""); err != nil {
		t.Fatal(err)
	}
	if got := holding(t, a.dir, ""); len(got) != 0 {
		t.Errorf("left: %q", got)
	}
	a.bo.Tip()
	all := strings.Join(slices.Collect(maps.Values(pages(t, a.bo.Root))), "")
	for _, text := range []string{"saved ", "drafted ", "last "} {
		if strings.Count(all, text+mine) != 1 {
			t.Errorf("%q is not at the server once:\n%s", text, all)
		}
	}
}

// A folder without a page goes, moves and is deleted on both phones.
func TestAFolderWithoutAPage(t *testing.T) {
	t.Parallel()
	a := newWriter(t)
	b := a.second(t)
	there := func(p *writer) (out []string) {
		for _, f := range p.ok(t, "GET", p.at+"/tree", nil)["folders"].([]any) {
			if f := f.(obj)["path"].(string); f != "" && !strings.HasPrefix(f, "assets") {
				out = append(out, f)
			}
		}
		return out
	}
	for _, step := range []struct {
		do   func()
		want []string
	}{
		{func() { a.ok(t, "POST", a.at+"/folders", obj{"path": "Shelf"}) }, []string{"Shelf"}},
		{func() { a.ok(t, "POST", a.at+"/folders/move", obj{"from": "Shelf", "to": "Box"}) }, []string{"Box"}},
		{func() { a.ok(t, "DELETE", a.at+"/folders?path=Box", nil) }, nil},
	} {
		step.do()
		if s := a.settle(t); !s.Settled {
			t.Fatalf("%+v %+v", s, a.unsent(t).Items)
		}
		b.sync(t)
		for name, p := range map[string]*writer{"here": a, "there": b} {
			if got := there(p); !slices.Equal(got, step.want) {
				t.Errorf("%s: %q, not %q", name, got, step.want)
			}
			p.inStep(t)
		}
		tree, err := a.bo.Sp().Tree()
		if err != nil {
			t.Fatal(err)
		}
		var at []string
		for _, f := range tree {
			if f.Path != "" && !strings.HasPrefix(f.Path, "assets") {
				at = append(at, f.Path)
			}
		}
		if !slices.Equal(at, step.want) {
			t.Errorf("at the server: %q, not %q", at, step.want)
		}
	}
}

// A page that comes back to where it was moved away from, or deleted, goes with
// its folder from then on, and is known by its id.
func TestAPageThatCameBackGoesWithItsFolder(t *testing.T) {
	t.Parallel()
	for name, back := range map[string]func(t *testing.T, a, b *writer, id string){
		"deleted here and edited there": func(t *testing.T, a, b *writer, id string) {
			b.replace(t, id, "first", "first\nby b")
			b.sync(t)
			a.ok(t, "DELETE", a.at+"/pages/"+id, nil)
			a.sync(t)
		},
		"moved here and moved back there": func(t *testing.T, a, b *writer, id string) {
			a.ok(t, "POST", a.at+"/pages/"+id+"/move", obj{"folder": "K"})
			a.sync(t)
			b.sync(t)
			b.ok(t, "POST", b.at+"/pages/"+id+"/move", obj{"folder": "G/H"})
			b.sync(t)
			a.sync(t)
		},
		"edited here and there": func(t *testing.T, a, b *writer, id string) {
			a.replace(t, id, "first", "first\nby a")
			a.sync(t)
			b.sync(t)
			b.replace(t, id, "first", "zero\nfirst")
			b.sync(t)
			a.sync(t)
		},
	} {
		for then, do := range map[string]func(t *testing.T, a *writer, id string){
			"moved":             func(*testing.T, *writer, string) {},
			"moved and edited":  func(t *testing.T, a *writer, id string) { a.replace(t, id, "first", "first\n"+mine) },
			"moved and deleted": func(t *testing.T, a *writer, id string) { a.ok(t, "DELETE", a.at+"/pages/"+id, nil) },
		} {
			t.Run(name+", "+then, func(t *testing.T) {
				t.Parallel()
				a := newWriter(t)
				id := a.ok(t, "POST", a.at+"/pages", obj{"meta": obj{"title": "P"}, "folder": "G/H", "body": "first\n"})["id"].(string)
				a.sync(t)
				b := a.second(t)
				back(t, a, b, id)
				if got := a.page(t, id)["path"]; got != "G/H/P.md" {
					t.Fatalf("it is at %q", got)
				}
				a.ok(t, "POST", a.at+"/folders/move", obj{"from": "G", "to": "L"})
				if got := a.items(t)["L/H/P.md"]; got != copies.ItemMoved {
					t.Errorf("not sent: %q", a.items(t))
				}
				do(t, a, id)
				a.sync(t)
				a.inStep(t)
				at := ""
				for p, text := range pages(t, a.bo.Root) {
					if strings.Contains(text, "id: "+id) {
						at += p
					}
				}
				if want := map[bool]string{true: "", false: "L/H/P.md"}[then == "moved and deleted"]; at != want {
					t.Errorf("at the server in %q, not %q", at, want)
				}
				b.sync(t)
				b.inStep(t)
			})
		}
	}
}

// Somebody has committed the file that keeps a folder with a text in it: the
// phone has the folder as any other, and its text stays what it is.
func TestAFolderKeptByATextIsAFolder(t *testing.T) {
	t.Parallel()
	const text = "keep this folder\n"
	a := &writer{world: newWorld(t)}
	a.writes = true
	commit(t, a.bo, map[string]string{"Docs/.gitkeep": text, "Later/.gitkeep": ""})
	a.start(t)
	a.keep(t, a.e, a.bo.ID)
	b := a.second(t)
	a.inStep(t)
	a.refused(t, "POST", a.at+"/folders", obj{"path": "Docs"}, 409, "exists")

	// The text comes to a folder that is here, and to one that is made here.
	a.ok(t, "POST", a.at+"/folders", obj{"path": "Both"})
	commit(t, a.bo, map[string]string{"Later/.gitkeep": text, "Both/.gitkeep": text})
	a.replace(t, a.page1(), "grows", mine)
	a.sync(t)
	a.inStep(t)
	if u := a.unsent(t); len(u.Conflicts) != 0 {
		t.Errorf("%+v", u)
	}

	a.ok(t, "POST", a.at+"/folders/move", obj{"from": "Docs", "to": "Papers"})
	a.ok(t, "DELETE", a.at+"/folders?path=Later", nil)
	a.ok(t, "DELETE", a.at+"/folders?path=Both", nil)
	a.ok(t, "POST", a.at+"/folders", obj{"path": "Both"})
	a.sync(t)
	a.inStep(t)
	b.sync(t)
	b.inStep(t)
	got := pages(t, a.bo.Root)
	if got["Papers/.gitkeep"] != text {
		t.Errorf("%q", got)
	}
	for _, p := range []string{"Docs/.gitkeep", "Later/.gitkeep"} {
		if _, ok := got[p]; ok {
			t.Errorf("%s is there still", p)
		}
	}
	if len(holding(t, a.bo.Root, mine)) == 0 {
		t.Error("the edit of a page is not at the server")
	}

	// A folder is moved to where somebody has just made one: the text is kept, and
	// nothing waits behind it.
	b.ok(t, "POST", b.at+"/folders", obj{"path": "Shelf"})
	b.sync(t)
	a.ok(t, "POST", a.at+"/folders/move", obj{"from": "Papers", "to": "Shelf"})
	a.sync(t)
	b.sync(t)
	if u := a.unsent(t); len(u.Items) != 0 {
		t.Errorf("%+v", u)
	}
	if len(holding(t, a.bo.Root, "keep this folder")) != 1 {
		t.Errorf("%q", pages(t, a.bo.Root))
	}
	a.replace(t, a.page1(), mine, mine+" too")
	a.sync(t)
	if len(holding(t, a.bo.Root, mine+" too")) == 0 {
		t.Error("the next edit is not at the server")
	}
}
