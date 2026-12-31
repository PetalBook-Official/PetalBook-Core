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
	"time"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

type taken struct {
	name   string
	folds  bool
	before func(t *testing.T, d *device)
	files  []File
	want   map[string]string
	// undone is a file that was deleted before the set, whose deletion ends with
	// it, and its text.
	undone, text string
	more         map[string]string // what the server had before beside seeds
}

var (
	secondText = pageText(idA, "Alder", "theirs\n")
	secondFile = map[string]string{"Wood/Alder.md": secondText}
)

// secondDeleted deletes the second file with the id of a page.
func secondDeleted(t *testing.T, d *device) {
	if err := d.drop("Wood/Alder.md"); err != nil {
		t.Fatal(err)
	}
}

// server is what the server has after the set.
func (c taken) server() map[string]string { return server(c.had(), c.files) }

func (c taken) had() map[string]string {
	had := maps.Clone(seeds)
	maps.Copy(had, c.more)
	return had
}

// kind is how a set comes: what differs or every file, and how many files are
// placed at a time, 0 for all of these.
type kind struct {
	name  string
	whole bool
	batch int
}

func (k kind) part(c taken) Part {
	if k.whole {
		return Part{Commit: commit(2), Read: reading(allOf(c.server()), "")}
	}
	return Part{Commit: commit(2), Since: commit(1), Read: reading(c.files, "")}
}

func (k kind) receive(d *device, c taken) {
	d.t.Helper()
	if err := d.st.Receive(context.Background(), k.part(c)); err != nil {
		d.t.Fatal(err)
	}
}

func eachTaking(t *testing.T, f func(t *testing.T, c taken, k kind)) {
	for _, c := range taking {
		for _, k := range []kind{{"", false, 0}, {", one at a time", false, 1}, {", of a set of every file", true, 0}, {", of a set of every file, one at a time", true, 1}} {
			t.Run(c.name+k.name, func(t *testing.T) {
				t.Parallel()
				f(t, c, k)
			})
		}
	}
}

// taking are sets that change what a stop could leave half done.
var taking = []taken{
	{name: "edits, a deletion and a new folder", files: []File{has("Alder.md", pageText(idA, "Alder", "two\n")), goneFrom("Birch.md"), has("New/Elm.md", pageText(idE, "Elm", "elm\n"))},
		want: with(seeds, "Alder.md", pageText(idA, "Alder", "two\n"), "Birch.md", "", "New/Elm.md", pageText(idE, "Elm", "elm\n"))},
	{name: "two that change places", files: []File{has("Alder.md", seeds["Birch.md"]), has("Birch.md", seeds["Alder.md"])},
		want: with(seeds, "Alder.md", seeds["Birch.md"], "Birch.md", seeds["Alder.md"])},
	{name: "a folder that moves", files: []File{goneFrom("Wood/Cedar.md"), goneFrom("Wood/Dogwood.md"), has("Forest/Cedar.md", seeds["Wood/Cedar.md"]), has("Forest/Dogwood.md", seeds["Wood/Dogwood.md"])},
		want: with(seeds, "Wood/Cedar.md", "", "Wood/Dogwood.md", "", "Forest/Cedar.md", seeds["Wood/Cedar.md"], "Forest/Dogwood.md", seeds["Wood/Dogwood.md"])},
	{name: "a folder in another case", folds: true, files: []File{goneFrom("Wood/Cedar.md"), goneFrom("Wood/Dogwood.md"), has("wood/Cedar.md", seeds["Wood/Cedar.md"]), has("wood/Dogwood.md", seeds["Wood/Dogwood.md"])},
		want: with(seeds, "Wood/Cedar.md", "", "Wood/Dogwood.md", "", "wood/Cedar.md", seeds["Wood/Cedar.md"], "wood/Dogwood.md", seeds["Wood/Dogwood.md"])},
	{name: "a folder in the place of a page", files: []File{goneFrom("Alder.md"), has("Alder.md/Elm.md", pageText(idE, "Elm", "elm\n"))},
		want: with(seeds, "Alder.md", "", "Alder.md/Elm.md", pageText(idE, "Elm", "elm\n"))},
	{name: "beside an edited page", before: edited, files: []File{has("Alder.md", pageText(idA, "Alder", "two\n")), has("Birch.md", pageText(idB, "Birch", "two\n"))},
		want: with(seeds, "Alder.md", pageText(idA, "Alder", "mine\n"), "Birch.md", pageText(idB, "Birch", "two\n"))},
	{name: "the page where a second file was deleted", before: secondDeleted, files: []File{goneFrom("Alder.md"), has("Wood/Alder.md", pageText(idA, "Alder", "two\n"))},
		want: with(seeds, "Alder.md", "", "Wood/Alder.md", pageText(idA, "Alder", "two\n")), undone: "Wood/Alder.md", text: secondText, more: secondFile},
	{name: "the page gone where a second file was deleted", before: secondDeleted, files: []File{goneFrom("Alder.md")},
		want: with(seeds, "Alder.md", "", "Wood/Alder.md", secondText), undone: "Wood/Alder.md", text: secondText, more: secondFile},
}

// A stop at any moment of a set that comes, of the process or of the power,
// leaves the files as they were before it or as they are after it, and never a
// mixture; what is not sent is as it was; and the set can be ended after.
func TestAStopWhileTakingIn(t *testing.T) {
	t.Parallel()
	if testing.Short() {
		t.Skip("thousands of starts")
	}
	skipWithoutADisk(t)
	eachTaking(t, func(t *testing.T, c taken, k kind) {
		var more []func(*Options)
		if c.folds {
			more = append(more, func(o *Options) { o.fold = page.NameKey })
		}
		more = append(more, func(o *Options) { o.batch = k.batch })
		d := copiedOf(t, c.had(), more...)
		if c.before != nil {
			c.before(t, d)
		}
		before, unsent := d.files(), d.unsent()
		after, back := unsent, before // back: with the deletion undone, and no more
		if c.undone != "" {
			after, back = "", with(before, c.undone, c.text)
		}
		r := d.record()
		k.receive(d, c)
		d.takeIn()
		d.step("taken in")
		stops := r.end()
		d.is(c.want)
		for _, p := range stops[len(stops)-1].files.unflushed() {
			t.Errorf("taken in, and not on the disk: %s", p)
		}
		all := allOf(c.server())
		n := 0
		for i, s := range stops {
			for _, cu := range s.files.cuts(false) {
				if n++; leftOut(n) {
					continue
				}
				where := fmt.Sprintf("%d %s, %s", i, s.name, cu.what)
				p := cu.put(t, filepath.Join(t.TempDir(), "d"))
				p.more = more
				if err := p.start(); err != nil {
					t.Fatalf("%s: %v", where, err)
				}
				files := p.files()
				if was, is := same(before, files), same(c.want, files); was != nil && is != nil && same(back, files) != nil && !cu.noDB && (k.batch == 0 || !eachOfOne(files, back, c.want)) {
					t.Fatalf("%s: neither before nor after: %v; %v", where, was, is)
				}
				if err := same(files, p.listed()); err != nil {
					t.Fatalf("%s: in the store: %v", where, err)
				}
				if got := p.unsent(); got != unsent && got != after {
					t.Fatalf("%s: not sent: %q, not %q", where, got, unsent)
				}
				p.finish(all, c.files)
				if err := same(c.want, p.files()); err != nil {
					t.Fatalf("%s: when it was ended: %v", where, err)
				}
				p.is(c.want)
				if got := p.unsent(); got != after {
					t.Fatalf("%s: not sent at the end: %q", where, got)
				}
				if es, _ := os.ReadDir(filepath.Join(p.dir, "kept")); len(es) > 0 && !cu.noDB {
					t.Fatalf("%s: moved aside: %v", where, es)
				}
				p.close()
			}
		}
		t.Logf("%d stops, %d cuts", len(stops), n)
	})
}

// eachOfOne says whether every file is as one of the two has it: in batches that
// is what a stop leaves.
func eachOfOne(files, a, b map[string]string) bool {
	for p, text := range files {
		if a[p] != text && b[p] != text {
			return false
		}
	}
	return true
}

// finish goes on from what is here, to commit 2, as an app does.
func (d *device) finish(all, set []File) {
	d.t.Helper()
	for range 4 {
		switch c := d.coming(); {
		case reflect.DeepEqual(c, (Coming{Tip: commit(2)})):
			d.takeIn() // nothing
			return
		case c.Whole:
		case c.Unsure || c.Tip == "":
			d.receive(commit(2), "", all...)
		default:
			d.receive(commit(2), commit(1), set...)
		}
		d.takeIn()
	}
	d.t.Fatalf("%+v", d.coming())
}

// A step that fails, for want of room or whatever else, leaves nothing half done
// for the next change: the space can be written, and the set is ended by the
// next try.
func TestAFailureWhileTakingIn(t *testing.T) {
	t.Parallel()
	eachTaking(t, func(t *testing.T, c taken, k kind) {
		for n := 0; ; n++ {
			d := copiedOf(t, c.had(), func(o *Options) {
				o.batch = k.batch
				if c.folds {
					o.fold = page.NameKey
				}
			})
			if c.before != nil {
				c.before(t, d)
			}
			unsent := d.unsent()
			if c.undone != "" {
				unsent = ""
			}
			at, step := 0, ""
			d.fail = func(name string) error {
				if at++; at == n+1 {
					step = name
					return errors.New("no space left")
				}
				return nil
			}
			err := d.st.Receive(context.Background(), k.part(c))
			if err == nil {
				_, _, err = d.s.TakeIn(context.Background(), nil)
			}
			d.fail = nil
			if err == nil {
				if step == "" {
					return // there are no more steps
				}
				t.Fatalf("%s failed, and nobody said so", step)
			}
			if err := update(d, idD, body("saved after\n")); err != nil {
				t.Fatalf("after %s: %v", step, err)
			}
			mustUpdate(t, d, idD, "dogwood\n")
			d.finish(allOf(c.server()), c.files)
			d.is(c.want)
			if got := d.unsent(); got != unsent {
				t.Fatalf("after %s: not sent: %q", step, got)
			}
			d.close()
		}
	})
}

// A first copy in parts goes on after a stop where it was, with nothing asked for
// twice but the part that was cut off, and is not said to be there before all of
// it is on the disk.
func TestAStopInAFirstCopy(t *testing.T) {
	t.Parallel()
	if testing.Short() {
		t.Skip("thousands of starts")
	}
	skipWithoutADisk(t)
	want := map[string]string{}
	for i := range 6 {
		p := fmt.Sprintf("Folder %d/Page %d.md", i%2, i)
		want[p] = pageText(fmt.Sprintf("0P%08d", i), fmt.Sprint("Page ", i), fmt.Sprintf("text %d\n", i))
	}
	files := allOf(want)
	parts := map[string]Part{}
	for i, after := 0, ""; i < len(files); i += 2 {
		next := ""
		if i+2 < len(files) {
			next = files[i+1].Path
		}
		parts[after] = Part{Commit: commit(1), After: after, Read: reading(files[i:i+2], next)}
		after = next
	}
	copyAll := func(d *device) (asked int) {
		for {
			c := d.coming()
			if c.Tip != "" {
				return asked
			}
			if c.Whole {
				d.takeIn()
				continue
			}
			asked++
			if err := d.st.Receive(context.Background(), parts[c.After]); err != nil {
				d.t.Fatal(err)
			}
		}
	}
	d := newDevice(t)
	d.more = append(d.more, func(o *Options) { o.batch = 4 }) // two batches, and flushed in two parts
	d.open()
	r := d.record()
	if n := copyAll(d); n != 3 {
		t.Fatal(n)
	}
	d.step("copied")
	stops := r.end()
	d.is(want)
	for _, p := range stops[len(stops)-1].files.unflushed() {
		t.Errorf("copied, and not on the disk: %s", p)
	}
	had, n := 0, 0
	for i, s := range stops {
		if s.name == "part received" {
			had++
		}
		for _, cu := range s.files.cuts(false) {
			if n++; leftOut(n) {
				continue
			}
			where := fmt.Sprintf("%d %s, %s", i, s.name, cu.what)
			k := cu.put(t, filepath.Join(t.TempDir(), "d"))
			if err := k.start(); err != nil {
				t.Fatalf("%s: %v", where, err)
			}
			c := k.coming()
			if c.Tip != "" {
				if err := same(want, k.files()); err != nil {
					t.Fatalf("%s: it is said to be whole: %v", where, err)
				}
			}
			if asked := copyAll(k); asked > 3-had && !cu.noDB {
				t.Fatalf("%s: %d parts were asked for, with %d here", where, asked, had)
			}
			k.is(want)
			if got := k.unsent(); got != "" {
				t.Fatalf("%s: not sent: %q", where, got)
			}
			k.close()
		}
	}
	t.Logf("%d stops, %d cuts", len(stops), n)
}

// A first copy never holds the space for long, however large it is: a batch has as
// many files as the time of the one before allows, few of them when they are
// large, and they are put on the disk in parts as well. What is saved and moved
// in between is there in the end.
func TestALargeFirstCopyIsPlacedInShortParts(t *testing.T) {
	t.Parallel()
	d := newDevice(t).open()
	want := map[string]string{}
	for i := range 700 {
		want[fmt.Sprintf("Folder %d/Page %d.md", i%5, i)] = pageText(fmt.Sprintf("0M%08d", i), fmt.Sprint("Page ", i), "text\n")
	}
	for i := range 10 {
		want[fmt.Sprintf("Large/Page %d.md", i)] = pageText(fmt.Sprintf("0N%08d", i), fmt.Sprint("Large ", i), strings.Repeat("a line\n", 40_000))
	}
	d.receive(commit(1), "", allOf(want)...)
	flushes := 0
	d.step = func(name string) {
		if name == "copy flushed" {
			flushes++
		}
	}
	limit, placed, took := batchFiles, 0, time.Duration(0)
	for calls := 0; ; calls++ {
		if calls == 100 {
			t.Fatal("it does not end")
		}
		was := flushes
		d.st.Plan(context.Background())
		p, err := d.st.Place(context.Background(), nil, took)
		if err != nil {
			t.Fatal(err)
		}
		size := 0
		for _, c := range p.Changed {
			size += len(want[c.New])
		}
		if len(p.Changed) > limit || size > batchBytes || flushes > was+1 {
			t.Fatalf("part %d has %d files with %d bytes, not at most %d with %d; %d flushes", calls, len(p.Changed), size, limit, batchBytes, flushes-was)
		}
		if placed += len(p.Changed); p.Done {
			break
		}
		// Quick ones at first, then slow ones.
		if took = looseTime / 100; calls < 4 {
			limit = min(2*limit, looseFiles)
		} else if placed == len(want) {
			took, limit = time.Hour, batchFiles
			if flushes == 1 {
				p := "Folder 0/Page 0.md" // flushed already, or not
				mustUpdate(t, d, "0M00000000", "in between\n")
				want[p] = pageText("0M00000000", "Page 0", "in between\n")
			}
		}
	}
	if placed != len(want) || flushes < 5 {
		t.Fatalf("%d files placed, flushed in %d parts", placed, flushes)
	}
	if c := d.coming(); c.Tip != commit(1) {
		t.Fatalf("%+v", c)
	}
	if err := same(want, d.files()); err != nil {
		t.Fatal(err)
	}
}

// What a first copy has flushed is known by the file: one that was away when its
// turn came, or that took the place of another one, is flushed before the copy is
// said to be there, although the same text is at the same place.
func TestAFirstCopyFlushesWhatMovedInBetween(t *testing.T) {
	t.Parallel()
	skipWithoutADisk(t)
	const idZ = "0PZZZZZZZZ"
	move := func(from, to string) func(d *device) error {
		return func(d *device) error { _, err := d.s.MoveFolder(space.Author{}, from, to); return err }
	}
	alder, birch, zinnia := pageText(idA, "Alder", "alder\n"), pageText(idB, "Birch", "birch\n"), pageText(idZ, "Zinnia", "zinnia\n")
	for _, c := range []struct {
		name    string
		files   map[string]string
		changes map[int]func(d *device) error // after so many files were flushed
	}{
		{"a page that goes and comes back", map[string]string{"Alder.md": alder, "Birch.md": birch, "F/Zinnia.md": zinnia},
			map[int]func(d *device) error{
				1: func(d *device) error { _, err := d.s.Move(space.Author{}, idZ, "G"); return err },
				3: func(d *device) error { _, err := d.s.Move(space.Author{}, idZ, "F"); return err },
			}},
		{"a folder that goes and comes back", map[string]string{"Alder.md": alder, "Birch.md": birch, "F/Zinnia.md": zinnia},
			map[int]func(d *device) error{1: move("F", "G"), 3: move("G", "F")}},
		{"a page without an id in the place of one like it", map[string]string{"A/List.md": "a list\n", "B/List.md": "a list\n", "Zinnia.md": zinnia},
			map[int]func(d *device) error{1: func(d *device) error { return errors.Join(move("A", "C")(d), move("B", "A")(d)) }}},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d := newDevice(t)
			d.more = append(d.more, func(o *Options) { o.batch = 1 })
			d.open()
			d.receive(commit(1), "", allOf(c.files)...)
			r := d.record()
			flushes, add := 0, d.step
			d.step = func(name string) {
				if name == "copy flushed" {
					flushes++
				}
				add(name)
			}
			for calls, done := 0, false; !done; calls++ {
				if calls == 50 {
					t.Fatal("it does not end")
				}
				was := flushes
				d.st.Plan(context.Background())
				p, err := d.st.Place(context.Background(), nil, 0)
				if err != nil {
					t.Fatal(err)
				}
				if done = p.Done; done && flushes < len(c.files) {
					t.Fatalf("it is over after %d parts", flushes)
				}
				if f := c.changes[flushes]; f != nil && flushes > was {
					if err := f(d); err != nil {
						t.Fatal(err)
					}
				}
			}
			d.step("copied")
			if tip := d.coming().Tip; tip != commit(1) {
				t.Fatal(tip)
			}
			stops := r.end()
			for _, p := range stops[len(stops)-1].files.unflushed() {
				t.Errorf("copied, and not on the disk: %s", p)
			}
		})
	}
}

// A file that something else took away does not keep a first copy from ending.
func TestAFirstCopyEndsWithoutAFile(t *testing.T) {
	t.Parallel()
	d := newDevice(t)
	d.more = append(d.more, func(o *Options) { o.batch = 1 })
	d.open()
	d.receive(commit(1), "", allOf(seeds)...)
	for calls, placed := 0, 0; ; calls++ {
		if calls == 50 {
			t.Fatal("it does not end")
		}
		d.st.Plan(context.Background())
		p, err := d.st.Place(context.Background(), nil, 0)
		if err != nil {
			t.Fatal(err)
		}
		if p.Done {
			break
		}
		if placed += len(p.Changed); placed == len(seeds) && len(p.Changed) > 0 {
			if err := os.Remove(filepath.Join(d.root(), "Wood", "Dogwood.md")); err != nil {
				t.Fatal(err)
			}
		}
	}
	if tip := d.coming().Tip; tip != commit(1) {
		t.Fatal(tip)
	}
}

// A set of more files than are placed at a time comes in parts, and saves come in
// between; stopped there, it is ended without the server.
func TestALargeSetInParts(t *testing.T) {
	t.Parallel()
	d := copied(t)
	want := with(seeds)
	for i := range 2*batchFiles + 10 {
		want[fmt.Sprintf("Many/Page %d.md", i)] = pageText(fmt.Sprintf("0M%08d", i), fmt.Sprint("Page ", i), "text\n")
	}
	var set []File
	for _, f := range allOf(want) {
		if strings.HasPrefix(f.Path, "Many/") {
			set = append(set, f)
		}
	}
	d.receive(commit(2), commit(1), set...)
	d.st.Plan(context.Background())
	if p, err := d.st.Place(context.Background(), nil, 0); err != nil || p.Done || len(p.Changed) != batchFiles {
		t.Fatal(len(p.Changed), p.Done, err)
	}
	if err := d.st.Receive(context.Background(), Part{Commit: commit(3), Read: reading(nil, "")}); !errors.Is(err, ErrPlacing) {
		t.Fatal(err)
	}
	mustUpdate(t, d, idA, "in between\n")
	want["Alder.md"] = pageText(idA, "Alder", "in between\n")
	d.close()
	d.open()
	if c := d.coming(); !c.Begun || c.Tip != commit(1) {
		t.Fatalf("%+v", c)
	}
	d.takeIn()
	d.is(want)
}
