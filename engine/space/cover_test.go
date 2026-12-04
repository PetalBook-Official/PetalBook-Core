package space

import (
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
)

func isInvalid(err error) bool {
	var inv *InvalidError
	return errors.As(err, &inv) && inv.Msg == "meta.cover must be the address of an image."
}

// A cover is written as an address on one line; the listing carries the path
// of an image of the space, and an external one only in the header.
func TestACoverIsAnAddressAndTheListingCarriesIt(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "N", meta("title", "A", "cover", "  /assets/01JD3K8Q7Z/sea.jpg "), "x\n")
	if v, _ := p.Meta.Get("cover"); v != "/assets/01JD3K8Q7Z/sea.jpg" {
		t.Fatalf("written as %#v", v)
	}
	q := mustCreate(t, s, "N", meta("title", "B", "cover", "https://example.test/b.png"), "x\n")
	if q.Meta.Cover() != "https://example.test/b.png" {
		t.Fatalf("an external cover is kept in the header: %+v", q.Meta)
	}
	r, err := s.List(index.Query{Sort: "title"})
	if err != nil || len(r.Items) != 2 || r.Items[0].Cover != "assets/01JD3K8Q7Z/sea.jpg" || r.Items[1].Cover != "" {
		t.Fatalf("%+v %v", r.Items, err)
	}
	// A save with a cover of "" takes it away; a new one is written trimmed.
	p, err = s.Save(Author{}, p.ID, p.Rev, meta("title", "A", "cover", ""), "x\n")
	if err != nil || p.Meta.Index("cover") >= 0 {
		t.Fatalf("%+v %v", p, err)
	}
	p, err = s.Save(Author{}, p.ID, p.Rev, meta("title", "A", "cover", "pics/a.png\t"), "x\n")
	if err != nil {
		t.Fatal(err)
	}
	if v, _ := p.Meta.Get("cover"); v != "pics/a.png" {
		t.Fatalf("saved as %#v", v)
	}
	// It is a field of every page, not a property.
	if checkPropKey("cover") == nil || checkPropKey("cover_position") == nil {
		t.Fatal("cover and cover_position are not properties")
	}
}

func TestACoverThatIsNoAddressIsRefused(t *testing.T) {
	t.Parallel()
	s := open(t)
	bad := []any{3, true, []any{"a.png"}, map[string]any{"a": "b"}, "/assets/a/b.png\nc", "a.png\rb", "a b.png",
		"/" + strings.Repeat("a", 2044) + ".png"}
	for _, v := range bad {
		if _, err := s.Create(Author{}, CreateInput{Meta: meta("title", "A", "cover", v), Body: "x\n"}); !isInvalid(err) {
			t.Errorf("created with %#v: %v", v, err)
		}
	}
	// 2048 bytes is the most.
	ok := "/" + strings.Repeat("a", 2043) + ".png"
	p := mustCreate(t, s, "", meta("title", "A", "cover", ok), "x\n")
	for _, v := range bad {
		if _, err := s.Save(Author{}, p.ID, p.Rev, meta("title", "A", "cover", v), "x\n"); !isInvalid(err) {
			t.Errorf("saved with %#v: %v", v, err)
		}
	}
}

// A header written by hand keeps what it has: a save that leaves an odd cover
// as it is, is not refused for it, and the listing shows no cover.
func TestAHandWrittenCoverIsKeptOnSave(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "A", "cover", "a.png"), "x\n")
	raw := strings.Replace(readDisk(t, s, p.Path), "cover: a.png", "cover: [1, 2]", 1)
	if err := os.WriteFile(filepath.Join(s.Root(), p.Path), []byte(raw), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Reindex(); err != nil {
		t.Fatal(err)
	}
	got, err := s.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got.Meta.Cover() != "" {
		t.Fatalf("read as %q", got.Meta.Cover())
	}
	saved, err := s.Save(Author{}, p.ID, got.Rev, got.Meta, "y\n")
	if err != nil {
		t.Fatalf("a save that leaves the cover as it is: %v", err)
	}
	if !strings.Contains(readDisk(t, s, saved.Path), "cover: [1, 2]") {
		t.Errorf("not kept:\n%s", readDisk(t, s, saved.Path))
	}
	if r, err := s.List(index.Query{}); err != nil || r.Items[0].Cover != "" {
		t.Fatalf("%+v %v", r.Items, err)
	}
	// Changed, it is checked.
	changed := got.Meta.Clone()
	changed[changed.Index("cover")] = page.Field{Key: "cover", Value: []any{int64(3)}}
	if _, err := s.Save(Author{}, p.ID, saved.Rev, changed, "y\n"); !isInvalid(err) {
		t.Errorf("a changed odd cover: %v", err)
	}
}
