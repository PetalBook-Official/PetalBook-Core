package filestore

import (
	"context"
	"os"
	"reflect"
	"testing"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// What is not sent is told page by page, with what became of each: one entry for
// a page that was moved and changed, and one for a record that cannot be read.
func TestWhatBecameOfWhatIsNotSent(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	d := copied(t)
	is := func(want ...UnsentFile) {
		t.Helper()
		got, err := d.st.UnsentFiles(ctx)
		for i, f := range got {
			got[i] = UnsentFile{Page: f.Page, Path: f.Path, From: f.From, Record: f.Record}
		}
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("%+v %v, not %+v", got, err, want)
		}
	}
	is()
	mustUpdate(t, d, idA, "mine\n")
	is(UnsentFile{Page: idA, Path: "Alder.md", From: "Alder.md"})
	if _, err := d.s.Move(space.Author{}, idA, "Wood"); err != nil {
		t.Fatal(err)
	}
	if err := d.s.Delete(space.Author{}, idB); err != nil {
		t.Fatal(err)
	}
	p, err := d.s.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Fir"}}, Body: "fir\n"})
	if err != nil {
		t.Fatal(err)
	}
	want := []UnsentFile{{Page: idB, From: "Birch.md"}, {Page: p.ID, Path: "Fir.md"}, {Page: idA, Path: "Wood/Alder.md", From: "Alder.md"}}
	is(want...)
	d.close()
	d.open()
	is(want...)
	if got := d.unsent(); got != "Birch.md Fir.md Wood/Alder.md" {
		t.Fatalf("%q", got)
	}

	// The record of a page that cannot be read still says which page it is.
	d.close()
	if err := os.WriteFile(d.recordFile(pageKey(idA)), []byte("nothing"), 0o600); err != nil {
		t.Fatal(err)
	}
	d.open()
	is(UnsentFile{Page: idA, Record: idA + recordExt}, want[0], want[1])
}
