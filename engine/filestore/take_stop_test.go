package filestore

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"petalbook.app/core/engine/page"
)

// taking are sets that change what a stop could leave half done.
var taking = []struct {
	name   string
	folds  bool
	before func(t *testing.T, d *device)
	files  []File
	want   map[string]string
}{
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
	for _, c := range taking {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			var more []func(*Options)
			if c.folds {
				more = append(more, func(o *Options) { o.fold = page.NameKey })
			}
			d := copied(t, more...)
			if c.before != nil {
				c.before(t, d)
			}
			before, unsent := d.files(), d.unsent()
			r := d.record()
			d.receive(commit(2), commit(1), c.files...)
			d.takeIn()
			d.step("taken in")
			stops := r.end()
			d.is(c.want)
			for _, p := range stops[len(stops)-1].files.unflushed() {
				t.Errorf("taken in, and not on the disk: %s", p)
			}
			all := allOf(server(seeds, c.files))
			n := 0
			for i, s := range stops {
				for _, cu := range s.files.cuts(false) {
					if n++; raceDetector && n%4 != 0 {
						continue
					}
					where := fmt.Sprintf("%d %s, %s", i, s.name, cu.what)
					k := cu.put(t, filepath.Join(t.TempDir(), "d"))
					k.more = more
					if err := k.start(); err != nil {
						t.Fatalf("%s: %v", where, err)
					}
					files := k.files()
					if was, is := same(before, files), same(c.want, files); was != nil && is != nil && !cu.noDB {
						t.Fatalf("%s: neither before nor after: %v; %v", where, was, is)
					}
					if err := same(files, k.listed()); err != nil {
						t.Fatalf("%s: in the store: %v", where, err)
					}
					if got := k.unsent(); got != unsent {
						t.Fatalf("%s: not sent: %q, not %q", where, got, unsent)
					}
					k.finish(all, c.files)
					if err := same(c.want, k.files()); err != nil {
						t.Fatalf("%s: when it was ended: %v", where, err)
					}
					k.is(c.want)
					if got := k.unsent(); got != unsent {
						t.Fatalf("%s: not sent at the end: %q", where, got)
					}
					if es, _ := os.ReadDir(filepath.Join(k.dir, "kept")); len(es) > 0 && !cu.noDB {
						t.Fatalf("%s: moved aside: %v", where, es)
					}
					k.close()
				}
			}
			t.Logf("%d stops, %d cuts", len(stops), n)
		})
	}
}

// finish goes on from what is here, to commit 2, as an app does.
func (d *device) finish(all, set []File) {
	d.t.Helper()
	for range 4 {
		switch c := d.coming(); {
		case c == (Coming{Tip: commit(2)}):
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
	for _, c := range taking {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			for n := 0; ; n++ {
				d := copied(t, func(o *Options) {
					if c.folds {
						o.fold = page.NameKey
					}
				})
				if c.before != nil {
					c.before(t, d)
				}
				unsent := d.unsent()
				at, step := 0, ""
				d.fail = func(name string) error {
					if at++; at == n+1 {
						step = name
						return errors.New("no space left")
					}
					return nil
				}
				err := d.st.Receive(context.Background(), Part{Commit: commit(2), Since: commit(1), Read: reading(c.files, "")})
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
				d.finish(nil, c.files)
				d.is(c.want)
				if got := d.unsent(); got != unsent {
					t.Fatalf("after %s: not sent: %q", step, got)
				}
				d.close()
			}
		})
	}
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
	d := newDevice(t).open()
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
			if n++; raceDetector && n%4 != 0 {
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
	if p, err := d.st.Place(context.Background(), nil); err != nil || p.Done || len(p.Changed) != batchFiles {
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
