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

func isWidthInvalid(err error) bool {
	var inv *InvalidError
	return errors.As(err, &inv) && inv.Msg == "meta.page_width must be standard, wide or full."
}

// A page's width is a field of every page: written trimmed, taken away by "", kept in the header (so it travels with the
// file), and never a property of the index nor a stray field of the page's type.
func TestAPageWidthIsAFieldOfEveryPage(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "N", meta("title", "A", "page_width", " wide "), "x\n")
	if v, _ := p.Meta.Get("page_width"); v != "wide" || p.Meta.PageWidth() != "wide" {
		t.Fatalf("written as %#v", v)
	}
	p, err := s.Save(Author{}, p.ID, p.Rev, meta("title", "A", "page_width", "full"), "x\n")
	if err != nil || p.Meta.PageWidth() != "full" {
		t.Fatalf("%+v %v", p, err)
	}
	// It is not a property: no row of the index, nothing the type lacks.
	if got, err := s.Get(p.ID); err != nil || len(got.PartialProps) != 0 {
		t.Fatalf("%+v %v", got, err)
	}
	if checkPropKey("page_width") == nil {
		t.Fatal("page_width is not a property")
	}
	if validFieldKey("page_width") == nil {
		t.Fatal("a type cannot have a field named page_width")
	}
	// "" takes it away.
	p, err = s.Save(Author{}, p.ID, p.Rev, meta("title", "A", "page_width", ""), "x\n")
	if err != nil || p.Meta.Index("page_width") >= 0 {
		t.Fatalf("%+v %v", p, err)
	}
	if _, err := s.List(index.Query{Sort: "title"}); err != nil {
		t.Fatal(err)
	}
}

func TestAPageWidthThatIsNoWidthIsRefused(t *testing.T) {
	t.Parallel()
	s := open(t)
	bad := []any{3, true, []any{"wide"}, map[string]any{"a": "b"}, "huge", "Wide", "960"}
	for _, v := range bad {
		if _, err := s.Create(Author{}, CreateInput{Meta: meta("title", "A", "page_width", v), Body: "x\n"}); !isWidthInvalid(err) {
			t.Errorf("created with %#v: %v", v, err)
		}
	}
	p := mustCreate(t, s, "", meta("title", "A", "page_width", "standard"), "x\n")
	for _, v := range bad {
		if _, err := s.Save(Author{}, p.ID, p.Rev, meta("title", "A", "page_width", v), "x\n"); !isWidthInvalid(err) {
			t.Errorf("saved with %#v: %v", v, err)
		}
	}
}

// A header written by hand keeps what it has: a save that leaves an odd width as it is, is not refused for it.
func TestAHandWrittenPageWidthIsKeptOnSave(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "A", "page_width", "wide"), "x\n")
	raw := strings.Replace(readDisk(t, s, p.Path), "page_width: wide", "page_width: 960", 1)
	if err := os.WriteFile(filepath.Join(s.Root(), p.Path), []byte(raw), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Reindex(); err != nil {
		t.Fatal(err)
	}
	q, err := s.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if q.Meta.PageWidth() != "" {
		t.Fatalf("an odd width is no width: %q", q.Meta.PageWidth())
	}
	if _, err := s.Save(Author{}, q.ID, q.Rev, q.Meta, "y\n"); err != nil {
		t.Fatalf("a save that leaves it alone is refused: %v", err)
	}
}

// A header written by hand with a number under page_width is a property of its page, a number: renaming a type's field of
// that name keeps it a number, and a save that sends the number back for the value the file has is not refused.
func TestAHandWrittenNumericPageWidthStaysANumber(t *testing.T) {
	t.Parallel()
	needGit(t)
	s := open(t)
	writeType(t, s.Root(), "box", `{"title":"Box","properties":{"page_width":{"type":"number"}}}`)
	p := mustCreate(t, s, "Work", meta("title", "A", "type", "box"), "x\n")
	raw := strings.Replace(readDisk(t, s, p.Path), "type: box", "type: box\npage_width: 960", 1)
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
	// What the browser sends back for the unchanged value is the parsed number.
	req := got.Meta.Clone()
	req[req.Index("page_width")] = page.Field{Key: "page_width", Value: float64(960)}
	if _, err := s.Save(Author{}, got.ID, got.Rev, req, "x\n"); err != nil {
		t.Fatalf("a save that leaves the number alone: %v", err)
	}
	var rev string
	ts, _, _ := s.Types()
	for _, ti := range ts {
		if ti.Name == "box" {
			rev = ti.Rev
		}
	}
	// The value is read as the number it is, never as text; a rename of the old field never turns it into text.
	if v, _ := page.Parse([]byte(readDisk(t, s, p.Path))).Meta().Get("page_width"); v != int64(960) && v != float64(960) {
		t.Fatalf("read as %#v", v)
	}
	res, err := s.RenameTypeField(Author{}, "box", rev, "page_width", "wide_px")
	if err != nil {
		t.Fatalf("%+v %v", res, err)
	}
	if disk := readDisk(t, s, p.Path); strings.Contains(disk, `"960"`) || strings.Contains(disk, "'960'") || !strings.Contains(disk, "960\n") {
		t.Errorf("the number was written as text:\n%s", disk)
	}
}

// A template is judged as a page is: a width or a cover that no page could have is refused when it is put, not when
// somebody makes a page from it.
func TestATemplateWithABadWidthOrCoverIsRefused(t *testing.T) {
	t.Parallel()
	s := open(t)
	if _, err := s.PutTemplate(Author{}, "a", "", meta("title", "T", "page_width", "huge"), "x\n"); !isWidthInvalid(err) {
		t.Errorf("width: %v", err)
	}
	if _, err := s.PutTemplate(Author{}, "b", "", meta("title", "T", "cover", 3), "x\n"); !isInvalid(err) {
		t.Errorf("cover: %v", err)
	}
	if _, err := s.PutTemplate(Author{}, "c", "", meta("title", "T", "page_width", "wide"), "x\n"); err != nil {
		t.Errorf("a good width: %v", err)
	}
}
