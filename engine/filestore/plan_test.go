package filestore

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/osfile"
)

// No part of a first copy looks at more of the space the more there is of it:
// neither the planning, nor what comes after a save in between, nor the end. The
// lines of the database are counted that are gone through in one hold.
func TestNoHoldOfAFirstCopyGrowsWithTheSpace(t *testing.T) {
	t.Parallel()
	const n = 3 * sweepTexts
	most, holds := 0, 0
	d := newDevice(t)
	d.more = append(d.more, func(o *Options) { o.held = func(lines int) { most, holds = max(most, lines), holds+1 } })
	d.open()
	want := map[string]string{}
	for i := range n {
		want[fmt.Sprintf("Folder %d/Page %d.md", i%9, i)] = pageText(fmt.Sprintf("0M%08d", i), fmt.Sprint("Page ", i), "text\n")
	}
	d.receive(commit(1), "", allOf(want)...)
	p, err := d.s.Create(space.Author{}, space.CreateInput{Folder: "Mine", Body: "begun\n"})
	if err != nil {
		t.Fatal(err)
	}
	for i := range 40 { // of a part that was cut off, once
		text := fmt.Sprint("nobody's ", i)
		if err := putText(context.Background(), d.st.db, gitstore.BlobID([]byte(text)), []byte(text)); err != nil {
			t.Fatal(err)
		}
	}
	for calls := 0; ; calls++ {
		if calls == 200 {
			t.Fatal("it does not end")
		}
		d.st.Plan(context.Background())
		placed, err := d.st.Place(context.Background(), nil, looseTime/100)
		if err != nil {
			t.Fatal(err)
		}
		if placed.Done {
			break
		}
		mustUpdate(t, d, p.ID, fmt.Sprintf("save %d\n", calls))
	}
	if most > sweepTexts+looseFiles || holds < n/planLines {
		t.Fatalf("%d lines in one hold, of %d; %d holds", most, n, holds)
	}
	if c := d.coming(); c.Tip != commit(1) {
		t.Fatalf("%+v", c)
	}
	texts := 0
	if err := d.st.db.QueryRow(`SELECT COUNT(*) FROM text`).Scan(&texts); err != nil || texts != n {
		t.Fatalf("%d texts are kept, of %d files: %v", texts, n, err)
	}
	files := d.files()
	delete(files, p.Path)
	if err := same(want, files); err != nil {
		t.Fatal(err)
	}
}

// meanwhile is something a person does while it is worked out what a set changes.
type meanwhile struct {
	name string
	// had is what the server had before, nil for a first copy.
	had    map[string]string
	before func(t *testing.T, d *device)
	files  []File
	do     func(d *device) error
	// mine is a text of the change that is in one file from then on, "" for none.
	mine string
	// stops: every stop after it is tried.
	stops bool
}

// edit writes a file the way the space does, by its path.
func (d *device) edit(p, text string) error {
	ctx, data, file := context.Background(), []byte(text), filepath.Join(d.root(), filepath.FromSlash(p))
	n, err := d.st.Note(ctx, []gitstore.Noted{{Path: p, ID: gitstore.BlobID(data), Data: func() ([]byte, error) { return data, nil }}})
	if err != nil {
		return err
	}
	return errors.Join(os.WriteFile(file, data, 0o644), osfile.WriteOut(file), n.Done(ctx))
}

func moved(id, to string) func(d *device) error {
	return func(d *device) error { _, err := d.s.Move(space.Author{}, id, to); return err }
}

func made(folder, title string) func(d *device) error {
	return func(d *device) error {
		_, err := d.s.Create(space.Author{}, space.CreateInput{Folder: folder, Meta: page.Meta{{Key: "title", Value: title}}, Body: "made here\n"})
		return err
	}
}

var (
	allTwo = []File{has("Alder.md", pageText(idA, "Alder", "two\n")), goneFrom("Birch.md"), goneFrom("Wood/Cedar.md"),
		has("Cedar.md", seeds["Wood/Cedar.md"]), has("New/Elm.md", pageText(idE, "Elm", "elm\n"))}
	secondComes = []File{goneFrom("Alder.md"), has("Wood/Alder.md", pageText(idA, "Alder", "two\n")), has("New/Elm.md", pageText(idE, "Elm", "elm\n"))}
	withSecond  = with(seeds, "Wood/Alder.md", secondText)
)

var inBetween = []meanwhile{
	{name: "a new page in a first copy", stops: true, files: allOf(seeds), do: made("", "Mine"), mine: "made here"},
	{name: "a new page where one of a first copy comes", stops: true, files: allOf(seeds), do: made("Wood", "Cedar"), mine: "made here"},
	{name: "a new page where a folder of a first copy comes", files: []File{has("Mine.md/Elm.md", pageText(idE, "Elm", "elm\n")), has("Alder.md", seeds["Alder.md"])}, do: made("", "Mine"), mine: "made here"},
	{name: "a save of a page that changed", stops: true, had: seeds, files: allTwo, do: func(d *device) error { return update(d, idA, body("mine\n")) }, mine: "mine"},
	{name: "a save of a page that is gone", had: seeds, files: allTwo, do: func(d *device) error { return update(d, idB, body("mine\n")) }, mine: "mine"},
	{name: "a save of a page that moved", stops: true, had: seeds, files: allTwo, do: func(d *device) error { return update(d, idC, body("mine\n")) }, mine: "mine"},
	{name: "a save of another page", had: seeds, files: allTwo, do: func(d *device) error { return update(d, idD, body("mine\n")) }, mine: "mine"},
	{name: "a move of a page that changed", had: seeds, files: allTwo, do: moved(idA, "Mine")},
	{name: "a move of a page that moved", had: seeds, files: allTwo, do: moved(idC, "Mine")},
	{name: "a move into the way", had: seeds, files: []File{has("New/Dogwood.md", pageText(idE, "Dogwood", "elm\n"))}, do: moved(idD, "New")},
	{name: "a move of a folder", had: seeds, files: allTwo, do: func(d *device) error { _, err := d.s.MoveFolder(space.Author{}, "Wood", "Mine"); return err }},
	{name: "the deletion of a page that changed", had: seeds, files: allTwo, do: func(d *device) error { return d.s.Delete(space.Author{}, idA) }},
	{name: "the deletion of a page that is gone", had: seeds, files: allTwo, do: func(d *device) error { return d.s.Delete(space.Author{}, idB) }},
	{name: "a new page where one comes", had: seeds, files: allTwo, do: made("New", "Elm"), mine: "made here"},
	{name: "a new page where one goes", had: seeds, files: allTwo, do: made("Wood", "Mine"), mine: "made here"},
	{name: "a page where a second file was deleted", stops: true, had: withSecond, before: secondDeleted, files: secondComes, do: made("Wood", "Alder"), mine: "made here"},
	{name: "a save beside a second file that was deleted", had: withSecond, before: secondDeleted, files: secondComes, do: func(d *device) error { return update(d, idD, body("mine\n")) }, mine: "mine"},
	{name: "the deletion of a second file goes", had: withSecond, before: secondDeleted, files: secondComes,
		do: func(d *device) error { return d.st.Send(context.Background(), "chg-1", []string{"Wood/Alder.md"}) }},
	{name: "an edit of a second file", had: withSecond, files: secondComes, do: func(d *device) error {
		return d.edit("Wood/Alder.md", pageText(idA, "Alder", "mine\n"))
	}, mine: "mine"},
	{name: "the deletion of a second file", had: withSecond, files: secondComes, do: func(d *device) error { return d.drop("Wood/Alder.md") }},
}

// at gives a device on which c.do comes after so many parts of the planning, or
// before all of it; reached says that there were as many.
func (c meanwhile) at(t *testing.T, part int) (d *device, reached func() bool) {
	n, did, busy := 0, part < 0, false
	between := func() {
		if n++; n == part+1 && !busy {
			busy = true
			if err := c.do(d); err != nil {
				t.Errorf("after part %d: %v", part, err)
			}
			busy, did = false, true
			if d.step != nil {
				d.step("changed")
			}
		}
	}
	opt := func(o *Options) { o.batch, o.planned = 1, between }
	if c.had != nil {
		n = 1 << 20 // not for what the server had before
		d = copiedOf(t, c.had, opt)
		n = 0
	} else {
		d = newDevice(t)
		d.more = append(d.more, opt)
		d.open()
	}
	if c.before != nil {
		c.before(t, d)
	}
	return d, func() bool { return did }
}

func (c meanwhile) receive(d *device) {
	if c.had == nil {
		d.receive(commit(2), "", c.files...)
	} else {
		d.receive(commit(2), commit(1), c.files...)
	}
}

// state is what a person and the server's side have to agree on.
func (d *device) state() string {
	var b strings.Builder
	files := d.files()
	for _, f := range allOf(files) {
		text := string(f.Text)
		if strings.Contains(text, "made here") {
			text = "made here"
		}
		fmt.Fprintf(&b, "%s: %q\n", f.Path, text)
	}
	fmt.Fprintf(&b, "not sent %s\nwaiting %s\n", d.unsent(), d.waiting())
	return b.String()
}

// A change that comes while it is worked out what a set changes counts, at
// whatever moment: it ends as if it had been made before.
func TestAChangeWhileASetIsPlanned(t *testing.T) {
	t.Parallel()
	for _, c := range inBetween {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d, _ := c.at(t, -1)
			c.receive(d)
			if err := c.do(d); err != nil {
				t.Fatal(err)
			}
			d.takeIn()
			want := d.state()
			d.close()
			for part := 0; ; part++ {
				d, reached := c.at(t, part)
				c.receive(d)
				d.takeIn()
				if !reached() {
					if part < 3 {
						t.Fatalf("it is planned in %d parts", part)
					}
					return
				}
				if got := d.state(); got != want {
					t.Fatalf("after part %d:\n%swhen it was made before:\n%s", part, got, want)
				}
				if err := same(d.files(), d.listed()); err != nil {
					t.Fatalf("after part %d, in the store: %v", part, err)
				}
				if tip := d.coming().Tip; tip != commit(2) {
					t.Fatal(tip)
				}
				if es, _ := os.ReadDir(filepath.Join(d.dir, "kept")); len(es) > 0 {
					t.Fatalf("after part %d: moved aside: %v", part, es)
				}
				d.close()
			}
		})
	}
}

// A stop after such a change, of the process or of the power, takes nothing of
// it, and the set can be ended after.
func TestAStopAfterAChangeWhileASetIsPlanned(t *testing.T) {
	t.Parallel()
	if testing.Short() {
		t.Skip("thousands of starts")
	}
	skipWithoutADisk(t)
	for _, c := range inBetween {
		if !c.stops {
			continue
		}
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d, reached := c.at(t, 1)
			c.receive(d)
			r := d.record()
			d.takeIn()
			d.step("taken in")
			stops := r.end()
			if !reached() {
				t.Fatal("it is planned in one part")
			}
			want := d.state()
			for _, p := range stops[len(stops)-1].files.unflushed() {
				t.Errorf("taken in, and not on the disk: %s", p)
			}
			had := map[string]string{}
			maps.Copy(had, c.had)
			all, n, did := allOf(server(had, c.files)), 0, false
			for i, s := range stops {
				did = did || s.name == "changed"
				if !did {
					continue
				}
				for _, cu := range s.files.cuts(false) {
					if n++; leftOut(n) {
						continue
					}
					where := fmt.Sprintf("%d %s, %s", i, s.name, cu.what)
					p := cu.put(t, filepath.Join(t.TempDir(), "d"))
					p.more = []func(*Options){func(o *Options) { o.batch = 1 }}
					if err := p.start(); err != nil {
						t.Fatalf("%s: %v", where, err)
					}
					found := 0
					for _, text := range p.files() {
						if strings.Contains(text, c.mine) {
							found++
						}
					}
					if found != 1 {
						t.Fatalf("%s: the change is in %d files", where, found)
					}
					p.finish(all, c.files)
					if got := p.state(); got != want && !cu.noDB {
						t.Fatalf("%s: when it was ended:\n%snot\n%s", where, got, want)
					}
					p.close()
				}
			}
			t.Logf("%d stops, %d cuts", len(stops), n)
		})
	}
}

// Files that are received while it is worked out what a set changes count too.
func TestATextThatComesWhileASetIsPlanned(t *testing.T) {
	t.Parallel()
	d := newDevice(t)
	short := allOf(seeds)
	for i := range short {
		short[i].Text = nil
	}
	n := 0
	d.more = append(d.more, func(o *Options) {
		o.batch, o.planned = 1, func() {
			if n++; n == 2 {
				if err := d.st.Receive(context.Background(), Part{Commit: commit(1), More: true, Read: reading(allOf(seeds), "")}); err != nil {
					t.Error(err)
				}
			}
		}
	})
	d.open()
	d.receive(commit(1), "", short...)
	d.takeIn()
	d.is(seeds)
	if n < 4 {
		t.Fatalf("%d parts", n)
	}
}

// What is missing is said while nothing was begun, and a stop in the middle of
// the planning leaves the set as it came.
func TestAPlanThatCannotBeMade(t *testing.T) {
	t.Parallel()
	d := copied(t, func(o *Options) { o.batch = 1 })
	f := has("New/Elm.md", pageText(idE, "Elm", "elm\n"))
	short := f
	short.Text = nil
	d.receive(commit(2), commit(1), goneFrom("Birch.md"), short)
	var need *NeedTextError
	if _, _, err := d.s.TakeIn(context.Background(), nil); !errors.As(err, &need) || len(need.Pages) != 1 {
		t.Fatal(err)
	}
	if c := d.coming(); c.Begun {
		t.Fatalf("%+v", c)
	}
	ctx, stop := context.WithCancel(context.Background())
	d.st.opt.planned = stop
	if _, _, err := d.s.TakeIn(ctx, nil); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	d.st.opt.planned = nil
	d.is(seeds)
	if err := d.st.Receive(context.Background(), Part{Commit: commit(2), More: true, Read: reading([]File{f}, "")}); err != nil {
		t.Fatal(err)
	}
	d.takeIn()
	d.is(with(seeds, "Birch.md", "", "New/Elm.md", string(f.Text)))
}

// Of a file whose content only the folder has, the size that is known stays when
// the server lists it without one.
func TestAKnownSizeStays(t *testing.T) {
	t.Parallel()
	d := newDevice(t)
	const settings = ".petalbook/space.yml"
	d.put(settings, "name: ours\n")
	d.open()
	ctx := context.Background()
	f := has(settings, "name: ours\n")
	if _, err := d.st.db.ExecContext(ctx, `DELETE FROM text WHERE blob = ?`, f.Blob); err != nil {
		t.Fatal(err)
	}
	size := f.Size
	f.Text, f.Size = nil, -1
	d.receive(commit(1), "", f)
	d.takeIn()
	r, ok, err := oneRow(ctx, d.st.db, `path = ?`, settings)
	if err != nil || !ok || r.side.Size != size || r.side.Commit != commit(1) {
		t.Fatalf("%+v %v %v", r, ok, err)
	}
}

// While a set has come only in part, and a page waits, a TakeIn ends all the same,
// also with more texts than are looked through in one part. The rest of the set,
// when it comes in the middle of that, does not wait for another TakeIn.
func TestTakingInEndsWhileASetIsReceived(t *testing.T) {
	t.Parallel()
	want := maps.Clone(seeds)
	for i := range sweepTexts + 100 {
		want[fmt.Sprintf("Folder/Page %d.md", i)] = pageText(fmt.Sprintf("0M%08d", i), fmt.Sprint("Page ", i), fmt.Sprintf("text %d\n", i))
	}
	d := copiedOf(t, want)
	a2, e := pageText(idA, "Alder", "alder two\n"), pageText(idE, "Elm", "elm\n")
	d.receive(commit(2), commit(1), has("Alder.md", a2))
	d.takeIn(idA)
	part := Part{Commit: commit(3), Since: commit(2), Read: reading([]File{goneFrom("Birch.md")}, "next")}
	if err := d.st.Receive(context.Background(), part); err != nil {
		t.Fatal(err)
	}

	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	asked := 0
	leave := func(id string) bool {
		if asked++; asked == 20 {
			stop()
		}
		return id == idA
	}
	if _, _, err := d.s.TakeIn(ctx, leave); err != nil {
		t.Fatalf("after it asked %d times: %v", asked, err)
	}
	d.is(want)
	if c := d.coming(); d.waiting() != "Alder.md" || c.Tip != commit(2) || c.Commit != commit(3) || c.Whole {
		t.Fatalf("waiting: %s, %+v", d.waiting(), c)
	}

	ctx = context.Background()
	for calls := 0; ; calls++ {
		if calls == 100 {
			t.Fatal("it does not end")
		}
		d.st.Plan(ctx)
		p, err := d.st.Place(ctx, leave, looseTime)
		if err != nil {
			t.Fatal(err)
		}
		if calls == 0 {
			if p.Done {
				t.Fatal("the texts are looked through in one part")
			}
			rest := Part{Commit: commit(3), Since: commit(2), After: "next", Read: reading([]File{has("New/Elm.md", e)}, "")}
			if err := d.st.Receive(ctx, rest); err != nil {
				t.Fatal(err)
			}
		}
		if p.Done {
			break
		}
	}
	if err := same(with(want, "Birch.md", "", "New/Elm.md", e), d.files()); err != nil {
		t.Fatal(err)
	}
	if c := d.coming(); d.waiting() != "Alder.md" || !reflect.DeepEqual(c, (Coming{Tip: commit(3)})) {
		t.Fatalf("waiting: %s, %+v", d.waiting(), c)
	}
}

// Of two that take in at once, the one whose plan the other has used, or is still
// making, does not go through the whole space in one hold: it plans again first.
func TestTwoTakeInsPlanInParts(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	lines := 0
	d := copied(t, func(o *Options) { o.batch, o.held = 1, func(n int) { lines = n } })
	d.receive(commit(2), commit(1), has("Alder.md", pageText(idA, "Alder", "alder two\n")))
	d.takeIn(idA)
	place := func(done bool) {
		t.Helper()
		p, err := d.st.Place(ctx, func(id string) bool { return id == idA }, 0)
		if err != nil || p.Done != done {
			t.Fatalf("done %v, not %v: %v", p.Done, done, err)
		}
		if !done && lines > 0 {
			t.Fatalf("%d lines in one hold", lines)
		}
	}
	d.st.Plan(ctx)
	d.st.Plan(ctx) // the other's, which finds one
	place(true)
	place(false)
	d.st.Plan(ctx)
	place(true)

	did := false
	d.st.opt.planned = func() {
		if !did {
			did = true
			place(false)
		}
	}
	d.st.Plan(ctx)
	d.st.opt.planned = nil
	place(true) // with the plan that was being made

	// Without a plan each time it ends too.
	for range planTries - 1 {
		place(false)
	}
	place(true)
	if got := d.waiting(); got != "Alder.md" {
		t.Fatal(got)
	}
}

// What has become free since a plan was made is not left for the TakeIn after.
func TestWhatIsFreeAfterThePlanComes(t *testing.T) {
	t.Parallel()
	d := copied(t)
	mustUpdate(t, d, idB, "edited\n")
	d.receive(commit(2), commit(1), goneFrom("Birch.md"))
	d.takeIn()
	if got := d.waiting(); got != "-Birch.md" {
		t.Fatal(got)
	}
	d.st.Plan(context.Background())
	mustUpdate(t, d, idB, "birch\n") // as it was: nothing is unsent
	if got := d.unsent(); got != "" {
		t.Fatal(got)
	}
	d.takeIn()
	d.is(with(seeds, "Birch.md", ""))
	if got := d.waiting(); got != "" {
		t.Fatal(got)
	}
}
