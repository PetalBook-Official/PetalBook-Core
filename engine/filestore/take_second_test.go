package filestore

import (
	"context"
	"errors"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"testing"

	"petalbook.app/core/engine/gitstore"
)

// drop deletes a file the way the space does, by its path.
func (d *device) drop(p string) error {
	ctx := context.Background()
	n, err := d.st.Note(ctx, []gitstore.Noted{{Path: p}})
	if err != nil {
		return err
	}
	if err := os.Remove(filepath.Join(d.root(), filepath.FromSlash(p))); err != nil {
		return err
	}
	return n.Done(ctx)
}

// note takes a file that lies in the folder into what is not sent.
func (d *device) note(p string) error {
	ctx := context.Background()
	data, err := os.ReadFile(filepath.Join(d.root(), filepath.FromSlash(p)))
	if err != nil {
		return err
	}
	n, err := d.st.Note(ctx, []gitstore.Noted{{Path: p, ID: gitstore.BlobID(data), Data: func() ([]byte, error) { return data, nil }}})
	if err != nil {
		return err
	}
	return n.Done(ctx)
}

// A path holds one file. A set that puts a page where a second file with its id
// was makes that file the page, and a deletion of the second one that is not
// sent yet goes: sent, it would be of the page.
func TestThePageComesWhereASecondFileWas(t *testing.T) {
	t.Parallel()
	const first, second = "Alder.md", "Wood/Alder.md"
	was := pageText(idA, "Alder", "theirs\n")
	now, mine := pageText(idA, "Alder", "theirs\nand more\n"), pageText(idA, "Alder", "mine\n")
	moved := []File{goneFrom(first), has(second, now)}
	for _, c := range []struct {
		name            string
		before          func(t *testing.T, d *device)
		after           func(t *testing.T, d *device)
		sent            bool // the deletion is on its way
		files           []File
		want            map[string]string
		unsent, waiting string
	}{
		{name: "the page moved there", files: moved, want: with(seeds, first, "", second, now)},
		{name: "as the second one was", files: []File{goneFrom(first), has(second, was)}, want: with(seeds, first, "", second, was)},
		{name: "the page is gone, and nothing is said of the second", files: moved[:1], want: with(seeds, first, "", second, was)},
		{name: "another page is where it was", files: []File{has(first, pageText(idE, "Elm", "elm\n")), has(second, now)},
			want: with(seeds, first, pageText(idE, "Elm", "elm\n"), second, now)},
		{name: "the page has an edit of its own", before: edited, files: moved,
			want: with(seeds, first, mine), unsent: first, waiting: second},
		{name: "the page is still where it was", files: []File{has(second, now)}, want: seeds, unsent: second, waiting: second},
		{name: "the deletion is on its way", sent: true, files: moved, want: with(seeds, first, ""), unsent: second, waiting: second},
		{name: "something else was made there", after: func(t *testing.T, d *device) {
			d.put(second, pageText(idF, "Fir", "fir\n"))
			if err := d.note(second); err != nil {
				t.Fatal(err)
			}
		}, files: moved, want: with(seeds, first, "", second, pageText(idF, "Fir", "fir\n")), unsent: second + " " + second, waiting: second},
		{name: "a third one is there too", files: append([]File{has("A/Alder.md", mine)}, moved...),
			want: with(seeds, first, "", "A/Alder.md", mine), unsent: second, waiting: second},
	} {
		for _, whole := range []bool{false, true} {
			t.Run(c.name+map[bool]string{true: ", a whole set"}[whole], func(t *testing.T) {
				t.Parallel()
				d := copied(t)
				d.receive(commit(2), commit(1), has(second, was))
				d.takeIn()
				if c.before != nil {
					c.before(t, d)
				}
				if err := d.drop(second); err != nil {
					t.Fatal(err)
				}
				if c.after != nil {
					c.after(t, d)
				}
				if c.sent {
					if err := d.st.Send(context.Background(), "chg-1", []string{second}); err != nil {
						t.Fatal(err)
					}
				}
				if whole {
					d.receive(commit(3), "", allOf(server(with(seeds, second, was), c.files))...)
				} else {
					d.receive(commit(3), commit(2), c.files...)
				}
				d.takeIn()
				for range 2 {
					d.is(c.want)
					if got := d.unsent(); got != c.unsent {
						t.Errorf("not sent: %q, not %q", got, c.unsent)
					}
					if got := d.waiting(); got != c.waiting {
						t.Errorf("waiting: %q, not %q", got, c.waiting)
					}
					d.close()
					d.open()
				}
			})
		}
	}
}

// What another program put where a second file was deleted is kept: a file goes
// aside when the page comes there, also when the app is stopped just then; a
// folder with something in it stays, and the page waits for its place while the
// rest of the set is placed.
func TestThePageComesWhereSomethingUnknownIs(t *testing.T) {
	t.Parallel()
	const first, second = "Alder.md", "Wood/Deep/Alder.md"
	was, now := pageText(idA, "Alder", "theirs\n"), pageText(idA, "Alder", "theirs\nand more\n")
	birch := pageText(idB, "Birch", "two\n")
	for _, c := range []struct {
		name, there string
		stop        string
		folder      bool
	}{
		{name: "a file", there: second},
		{name: "a file, and a stop before the deletion is undone", there: second, stop: "stranger moved"},
		{name: "a file, and a stop after it", there: second, stop: "deletion undone"},
		{name: "a file where its folder was", there: "Wood/Deep"},
		{name: "a folder", there: second + "/x.txt", folder: true},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d := copied(t)
			d.receive(commit(2), commit(1), has(second, was))
			d.takeIn()
			if err := d.drop(second); err != nil {
				t.Fatal(err)
			}
			if c.there == "Wood/Deep" {
				if err := os.RemoveAll(filepath.Join(d.root(), "Wood", "Deep")); err != nil {
					t.Fatal(err)
				}
			}
			d.put(c.there, "of nobody\n")
			d.receive(commit(3), commit(2), goneFrom(first), has(second, now), has("Birch.md", birch))
			if c.stop != "" {
				stopped := errors.New("stopped")
				d.fail = func(step string) error {
					if step == c.stop {
						return stopped
					}
					return nil
				}
				d.st.Plan(context.Background())
				if _, err := d.st.Place(context.Background(), nil, 0); !errors.Is(err, stopped) {
					t.Fatal(err)
				}
				d.fail = nil
				d.close()
				d.open()
			}
			for i := 0; ; i++ {
				d.st.Plan(context.Background())
				p, err := d.st.Place(context.Background(), nil, 0)
				if err != nil {
					t.Fatal(err)
				}
				if p.Done {
					break
				}
				if i > 20 {
					t.Fatal("the set is never placed")
				}
			}
			files := d.files()
			if files["Birch.md"] != birch {
				t.Error("the rest of the set is not there")
			}
			if c.folder {
				if files[c.there] != "of nobody\n" || d.unsent() != second || d.waiting() != second {
					t.Errorf("%v, not sent %q, waiting %q", files, d.unsent(), d.waiting())
				}
				return
			}
			d.close()
			d.open()
			d.is(with(seeds, first, "", "Birch.md", birch, second, now))
			if kept := slices.Collect(maps.Values(filesIn(t, filepath.Join(d.dir, "kept")))); !slices.Equal(kept, []string{"of nobody\n"}) {
				t.Errorf("kept aside: %q", kept)
			}
			if d.unsent() != "" || d.waiting() != "" {
				t.Errorf("not sent %q, waiting %q", d.unsent(), d.waiting())
			}
		})
	}
}

// The second file with an id is the page once the first is gone, also when the
// set has no word about it, because it did not change: an edit of it is sent as
// one of the page.
func TestASecondFileThatIsLeftIsThePage(t *testing.T) {
	t.Parallel()
	const first, second = "Alder.md", "Wood/Alder.md"
	was := pageText(idA, "Alder", "theirs\n")
	for name, c := range map[string]struct {
		files []File
		want  map[string]string
	}{
		"the first is deleted":           {files: []File{goneFrom(first)}, want: with(seeds, first, "", second, was)},
		"another page has its place":     {files: []File{has(first, pageText(idE, "Elm", "elm\n"))}, want: with(seeds, first, pageText(idE, "Elm", "elm\n"), second, was)},
		"the page is said to be nowhere": {files: []File{goneFrom(first), {Page: idA, Deleted: true}, goneFrom(second)}, want: with(seeds, first, "")},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			d := copied(t)
			d.receive(commit(2), commit(1), has(second, was))
			d.takeIn()
			d.receive(commit(3), commit(2), c.files...)
			d.takeIn()
			d.is(c.want)
			if c.want[second] == "" {
				return
			}
			mustUpdate(t, d, idA, "mine\n")
			if err := d.st.Send(context.Background(), "chg-1", []string{second}); err != nil {
				t.Fatal(err)
			}
			sent, err := d.st.Sent(context.Background())
			if err != nil || len(sent) != 1 || len(sent[0].Pages) != 1 {
				t.Fatal(sent, err)
			}
			if w := sent[0].Pages[0]; w.Page != idA || w.From != second || w.Commit != commit(3) {
				t.Fatalf("%+v", w)
			}
		})
	}
}

// A page that is left alone is left alone as a whole: no second file with its id
// comes either. The page itself may be that file at the server, with what was
// written here and is on its way; somebody who deletes "the other one" then
// believes to have all of it.
func TestNoSecondFileComesBesideAPageThatIsLeftAlone(t *testing.T) {
	t.Parallel()
	const first, second = "Alder.md", "Wood/Alder.md"
	other, mine := pageText(idA, "Alder", "a copy\n"), pageText(idA, "Alder", "mine\n")
	for _, c := range []struct {
		name  string
		draft bool
	}{{name: "not sent"}, {name: "a draft", draft: true}} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d := copied(t)
			var leave []string
			want := with(seeds, first, mine)
			if c.draft {
				leave, want = []string{idA}, seeds
			} else {
				edited(t, d)
			}
			d.receive(commit(2), commit(1), goneFrom(first), has("Copy.md", other), has(second, mine))
			for range 2 {
				d.takeIn(leave...)
				d.is(want)
				if got := d.waiting(); got != "Copy.md "+second {
					t.Errorf("waiting: %q", got)
				}
				d.close()
				d.open()
			}
			if !c.draft {
				mustUpdate(t, d, idA, "alder\n") // nothing is unsent any more
			}
			d.takeIn()
			if err := same(with(seeds, first, "", "Copy.md", other, second, mine), d.files()); err != nil {
				t.Fatal(err)
			}
			if got := d.waiting(); got != "" {
				t.Errorf("waiting: %q", got)
			}
		})
	}
}

// Where a page waits for the place of a second file that is not gone here yet, a
// set that says the place is empty is about both.
func TestNothingIsLeftAtAPathThatIsGone(t *testing.T) {
	t.Parallel()
	const first, second = "Alder.md", "Wood/Alder.md"
	d := copied(t)
	pk, fk := pageKey(idA), fileKey(second)
	had := []row{{key: pk, side: side{Path: first, Blob: "1"}, here: true}, {key: fk, side: side{Path: second, Blob: "1"}, here: true}}
	waiting := map[key]theirs{pk: {side: side{Path: second, Blob: "2"}}}
	for range 30 { // whatever the order of the maps is
		items, _ := d.st.items(d.st.unsent(), []File{goneFrom(second), {Page: idA, Deleted: true}}, had, waiting, nil, false, nil)
		gone := map[key]bool{}
		for _, i := range items {
			gone[i.key] = i.gone
		}
		if !gone[pk] || !gone[fk] {
			t.Fatalf("%v", gone)
		}
	}
}
