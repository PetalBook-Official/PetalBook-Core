package filestore

import (
	"context"
	"os"
	"path/filepath"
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
