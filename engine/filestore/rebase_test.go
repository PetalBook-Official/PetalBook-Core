package filestore

import (
	"context"
	"errors"
	"fmt"
	"os"
	"strings"
	"testing"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// copyOf is the page that has the text of another one that could not be sent, and
// where it is.
func copyOf(p, text string) (at, data string) {
	c := merge.ConflictCopy(merge.Page{Path: p, Data: []byte(text)})
	return c.Path, string(c.Data)
}

type rebaseCase struct {
	name string
	do   func(d *device) error
	now  map[string]string // the server's, in commit 2
	want map[string]string // the phone's then
	// goes is what is sent then: the path, where it is from ("" for new), and "text"
	// when one goes with it.
	goes []string
	// taken: the server made a change of it that cannot be read here any more.
	taken bool
}

var rebaseCases = func() []rebaseCase {
	alder := func(text string) string { return pageText(idA, "Alder", text) }
	mine, older := writes(idA, "mine\n"), alder("older\n")
	cp, cpText := copyOf("Alder.md", alder("mine\n"))
	return []rebaseCase{
		{name: "the same content", do: mine, now: seeds, want: with(seeds, "Alder.md", alder("mine\n")), goes: []string{"Alder.md<Alder.md text"}},
		{name: "another content", do: mine, now: with(seeds, "Alder.md", older), want: with(seeds, "Alder.md", older, cp, cpText), goes: []string{cp + "< text"}},
		{name: "another content, elsewhere", do: mine, now: with(seeds, "Alder.md", "", "Wood/Alder.md", older),
			want: with(seeds, "Alder.md", "", "Wood/Alder.md", older, cp, cpText), goes: []string{cp + "< text"}},
		{name: "the same content, elsewhere", do: mine, now: with(seeds, "Alder.md", "", "Wood/Alder.md", seeds["Alder.md"]),
			want: with(seeds, "Alder.md", "", "Wood/Alder.md", seeds["Alder.md"], cp, cpText), goes: []string{cp + "< text"}},
		{name: "the name of the new page is taken", do: mine, now: with(seeds, "Alder.md", older, cp, pageText(idE, "Other", "x\n")),
			want: with(seeds, "Alder.md", older, cp, pageText(idE, "Other", "x\n"), strings.TrimSuffix(cp, ".md")+" 2.md", cpText),
			goes: []string{strings.TrimSuffix(cp, ".md") + " 2.md< text"}},
		{name: "another content, and the text has arrived", do: mine, now: with(seeds, "Alder.md", older, "Wood/There.md", cpText), want: with(seeds, "Alder.md", older, "Wood/There.md", cpText)},
		{name: "what is here", do: mine, now: with(seeds, "Alder.md", alder("mine\n")), want: with(seeds, "Alder.md", alder("mine\n"))},
		{name: "no such page", do: mine, now: with(seeds, "Alder.md", ""), want: with(seeds, "Alder.md", alder("mine\n")), goes: []string{"Alder.md< text"}},
		{name: "a new page", do: makes("Elm.md", elm), now: seeds, want: with(seeds, "Elm.md", elm), goes: []string{"Elm.md< text"}},
		{name: "deleted, the same content", do: deletes(idA), now: seeds, want: with(seeds, "Alder.md", ""), goes: []string{"<Alder.md"}},
		{name: "deleted, another content", do: deletes(idA), now: with(seeds, "Alder.md", older), want: with(seeds, "Alder.md", older)},
		{name: "deleted, and not there", do: deletes(idA), now: with(seeds, "Alder.md", ""), want: with(seeds, "Alder.md", "")},
		{name: "moved, the same content", do: moveTo(idA, "Wood"), now: seeds, want: with(seeds, "Alder.md", "", "Wood/Alder.md", seeds["Alder.md"]), goes: []string{"Wood/Alder.md<Alder.md"}},
		{name: "moved, another content", do: moveTo(idA, "Wood"), now: with(seeds, "Alder.md", older), want: with(seeds, "Alder.md", "", "Wood/Alder.md", older), goes: []string{"Wood/Alder.md<Alder.md"}},
		{name: "moved, and not there", do: moveTo(idA, "Wood"), now: with(seeds, "Alder.md", ""), want: with(seeds, "Alder.md", "", "Wood/Alder.md", seeds["Alder.md"]), goes: []string{"Wood/Alder.md< text"}},
		{name: "a lost change that others took back", do: mine, now: seeds, want: with(seeds, cp, cpText), goes: []string{cp + "< text"}, taken: true},
		{name: "a lost change that is there", do: mine, now: with(seeds, "Alder.md", alder("mine\n")), want: with(seeds, "Alder.md", alder("mine\n")), taken: true},
	}
}()

// begun is a phone that knows what the server has now, and has not begun from that.
func (c rebaseCase) begun(t *testing.T) *device {
	t.Helper()
	d := copied(t)
	if err := c.do(d); err != nil {
		t.Fatal(err)
	}
	if c.taken {
		un, err := d.st.Unsent(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		d.sends("lost", un...)
	}
	set := allOf(c.now)
	for p := range seeds {
		if _, ok := c.now[p]; !ok {
			set = append(set, goneFrom(p))
		}
	}
	d.receive(commit(2), commit(1), set...)
	d.takeIn()
	return d
}

func (c rebaseCase) rebase(d *device) error {
	files, change := []Name{{Page: idA}, {Page: idE}}, ""
	if c.taken {
		change = "lost"
	}
	return d.s.WhileStill(context.Background(), func() error { return d.st.Rebase(context.Background(), files, change) })
}

func (c rebaseCase) ended(d *device) error {
	d.takeIn()
	if err := same(c.want, d.files()); err != nil {
		return err
	}
	if err := same(c.want, d.listed()); err != nil {
		return fmt.Errorf("in the store: %w", err)
	}
	for p, text := range c.want {
		id := page.Parse([]byte(text)).Meta().ID()
		if got, err := d.s.Get(id); err != nil || got.Path != p {
			return fmt.Errorf("in the index, %s: %v", p, err)
		}
	}
	if w := d.waiting(); w != "" {
		return fmt.Errorf("waiting: %s", w)
	}
	files, err := d.st.UnsentFiles(context.Background())
	if err != nil {
		return err
	}
	var paths, goes []string
	for _, f := range files {
		paths = append(paths, f.Path+f.From[len(f.From)*min(len(f.Path), 1):])
	}
	if len(paths) > 0 {
		for _, o := range d.sends("next", paths...).Pages {
			g := o.Path + "<" + o.From
			if o.Text != nil {
				g += " text"
			}
			if o.From != "" && (o.Commit != commit(2) || o.Base != gitstore.BlobID([]byte(c.now[o.From])) || o.BaseChange != "") {
				return fmt.Errorf("it begins from %+v", o)
			}
			goes = append(goes, g)
		}
	}
	if strings.Join(goes, ";") != strings.Join(c.goes, ";") {
		return fmt.Errorf("it sends %q, not %q", goes, c.goes)
	}
	if kept := d.kept(); len(kept) > 0 {
		return fmt.Errorf("kept: %q", kept)
	}
	return nil
}

func TestWhatIsUnsentBeginsAgain(t *testing.T) {
	t.Parallel()
	for _, c := range rebaseCases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d := c.begun(t)
			if err := c.rebase(d); err != nil {
				t.Fatal(err)
			}
			if d.onItsWay("lost").ID != "" {
				t.Fatal("the lost change is on its way still")
			}
			if err := c.ended(d); err != nil {
				t.Fatal(err)
			}
		})
	}
}

// Stopped at any step, or its power cut there, it comes to the same when it is done
// again.
func TestAStopWhileUnsentBeginsAgain(t *testing.T) {
	t.Parallel()
	skipWithoutADisk(t)
	for _, c := range rebaseCases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d := c.begun(t)
			r := d.record()
			d.step("begun")
			if err := c.rebase(d); err != nil {
				t.Fatal(err)
			}
			d.step("over")
			n := 0
			for i, s := range r.end() {
				for _, cu := range s.files.cuts(false) {
					if n++; leftOut(n) || cu.noDB {
						continue
					}
					where := fmt.Sprintf("%d %s, %s", i, s.name, cu.what)
					p := cu.put(t, t.TempDir()+"/d")
					if err := p.start(); err != nil {
						t.Fatalf("%s: %v", where, err)
					}
					if p.coming().Unsure {
						p.close()
						continue // the database is lost, and the list comes first
					}
					if err := c.rebase(p); err != nil {
						t.Fatalf("%s: %v", where, err)
					}
					if err := c.ended(p); err != nil {
						t.Fatalf("%s: %v", where, err)
					}
					p.close()
				}
			}
		})
	}
}

// It needs to know what the server has.
func TestNothingBeginsAgainFromWhatIsNotKnown(t *testing.T) {
	t.Parallel()
	d := copied(t)
	mustUpdate(t, d, idA, "mine\n")
	mustUpdate(t, d, idB, "mine\n")
	d.receive(commit(2), commit(1), has("Birch.md", pageText(idB, "Birch", "x\n")))
	if err := d.st.Rebase(context.Background(), nil, ""); !errors.Is(err, ErrUnsure) {
		t.Errorf("%v", err)
	}
	d.takeIn()
	d.sends("change-1", "Alder.md")
	if err := d.st.Rebase(context.Background(), nil, ""); !errors.Is(err, ErrOnItsWay) {
		t.Errorf("%v", err)
	}
}

// The server went back: what it replaces, takes away or has waited for is kept, once,
// and nothing else is; also when a stop comes in between.
func TestTheServerWentBack(t *testing.T) {
	t.Parallel()
	older := pageText(idA, "Alder", "older\n")
	now := with(seeds, "Alder.md", older, "Birch.md", "", "Wood/Cedar.md", "", "Cedar.md", seeds["Wood/Cedar.md"], "Wood/Dogwood.md", pageText(idD, "Dogwood", "older\n"))
	want := map[string]string{"Alder.md": seeds["Alder.md"], "Birch.md": seeds["Birch.md"], "Wood/Dogwood.md": seeds["Wood/Dogwood.md"]}
	check := func(d *device) {
		t.Helper()
		got := map[string]string{}
		for p, text := range d.kept() {
			parts := strings.SplitN(p, "/", 3)
			got[parts[2]] = text
			if parts[1] != "1" {
				t.Errorf("kept more than once: %s", p)
			}
		}
		if err := same(want, got); err != nil {
			t.Fatal(err)
		}
	}
	d := copied(t)
	// One has a draft: it waits, and is kept all the same.
	back := Part{Commit: commit(9), Back: true, Read: reading(allOf(now), "")}
	if err := d.st.Receive(context.Background(), back); err != nil {
		t.Fatal(err)
	}
	n := 0
	d.fail = func(name string) error {
		if name == "last texts kept" && n == 0 {
			n++
			return errors.New("stopped")
		}
		return nil
	}
	leave := func(id string) bool { return id == idD }
	if _, _, err := d.s.TakeIn(context.Background(), leave); err == nil {
		t.Fatal("not stopped")
	}
	d.close()
	d.fail = nil
	d.open()
	d.takeIn(idD)
	check(d)
	d.takeIn()
	d.is(now)
	check(d)
	// The next one is none that went back.
	d.receive(commit(10), commit(9), has("Alder.md", pageText(idA, "Alder", "newer\n")))
	d.takeIn()
	check(d)
}

// A folder made or taken away here is compared without every file being asked for.
func TestAFolderSentDoesNotAskForEverything(t *testing.T) {
	t.Parallel()
	const keep = "Empty/.gitkeep"
	d := copied(t)
	if _, err := d.s.CreateFolder(space.Author{}, "Empty"); err != nil {
		t.Fatal(err)
	}
	d.sends("change-1", keep)
	d.answered("change-1", Answer{Commit: commit(2), Files: []AnsweredFile{{Path: keep, Blob: emptyBlob}}})
	c := d.coming()
	if c.Unsure || len(c.Also) != 0 || len(c.Answers) != 1 {
		t.Fatalf("%+v", c)
	}
	// It is there: the set names it.
	d.receive(commit(2), commit(1), File{Path: keep, Mode: modeFile, Blob: emptyBlob})
	d.takeIn()
	if _, err := os.Stat(d.st.abs(keep)); err != nil {
		t.Fatal(err)
	}
	if c := d.coming(); len(c.Answers) != 0 {
		t.Fatalf("%+v", c)
	}
	// It goes, and others make it again: nothing differs then, and it comes back.
	if err := d.drop(keep); err != nil {
		t.Fatal(err)
	}
	d.sends("change-2", keep)
	d.answered("change-2", Answer{Commit: commit(3), Files: []AnsweredFile{{Deleted: true}}})
	if c := d.coming(); c.Unsure {
		t.Fatalf("%+v", c)
	}
	d.receive(commit(4), commit(2))
	d.takeIn()
	if _, err := os.Stat(d.st.abs(keep)); err != nil {
		t.Fatal(err)
	}
	// A new one that others took away again goes.
	if _, err := d.s.CreateFolder(space.Author{}, "Other"); err != nil {
		t.Fatal(err)
	}
	d.sends("change-3", "Other/.gitkeep")
	d.answered("change-3", Answer{Commit: commit(5), Files: []AnsweredFile{{Path: "Other/.gitkeep", Blob: emptyBlob}}})
	d.receive(commit(6), commit(4))
	d.takeIn()
	if _, err := os.Stat(d.st.abs("Other/.gitkeep")); !os.IsNotExist(err) {
		t.Fatal(err)
	}
	// Under another name it is one of which the answer says too little.
	if _, err := d.s.CreateFolder(space.Author{}, "Third"); err != nil {
		t.Fatal(err)
	}
	d.sends("change-4", "Third/.gitkeep")
	d.answered("change-4", Answer{Commit: commit(7), Files: []AnsweredFile{{Path: "Third/.gitkeep", Deleted: true}}})
	if c := d.coming(); !c.Unsure {
		t.Fatalf("%+v", c)
	}
}
