package space

import (
	"context"
	"errors"
	"slices"
	"strings"
	"testing"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
)

const newerID = "NEWERPAGE1"

// newerText is a page file of a format above page.Format: line ends of another
// system, a comment and a link, so that whatever writes it again is seen.
func newerText(target string) string {
	return "---\r\n# mine\r\nid: " + newerID + "\r\ntitle: Later\r\npetalbook_format: 2\r\ntags: [old]\r\ntype: doc\r\nstatus: draft\r\n---\r\n" +
		"::new block::\r\n[Target](" + target + ")\r\n"
}

func openWithNewer(t *testing.T) (*Space, *Page, *Page) {
	t.Helper()
	s := open(t)
	if _, err := putCurrent(s, "doc", TypeInput{Fields: []FieldInput{{Key: "status", Kind: KindText}}}); err != nil {
		t.Fatal(err)
	}
	target := mustCreate(t, s, "", meta("title", "Target", "tags", []any{"old"}), "t\n")
	writeRaw(t, s, "Later.md", newerText("Target.md"))
	mustReindex(t, s)
	p, err := s.Get(newerID)
	if err != nil {
		t.Fatal(err)
	}
	return s, p, target
}

// Every way to write the page is refused with the one error, and the file has the
// bytes it had.
func TestAPageOfANewerFormatIsNotWritten(t *testing.T) {
	t.Parallel()
	s, p, target := openWithNewer(t)
	if !p.Meta.Newer() || !strings.Contains(p.Body, "::new block::") {
		t.Fatalf("read as %+v", p)
	}
	plain := func(m page.Meta) page.Meta {
		return slices.DeleteFunc(m.Clone(), func(f page.Field) bool { return f.Key == page.FormatKey })
	}
	later := meta("title", "N", page.FormatKey, int64(2))
	for name, write := range map[string]func() error{
		"save": func() error { _, err := s.Save(Author{}, p.ID, p.Rev, p.Meta, "x\n"); return err },
		"save without the format": func() error {
			_, err := s.Save(Author{}, p.ID, p.Rev, plain(p.Meta), "x\n")
			return err
		},
		"save as it is": func() error { _, err := s.Save(Author{}, p.ID, p.Rev, p.Meta, p.Body); return err },
		"update": func() error {
			_, err := s.UpdateBody(Author{}, p.ID, "", func(m page.Meta, b string) (page.Meta, string, error) { return m, b + "x\n", nil })
			return err
		},
		"draft":    func() error { _, err := s.CheckDraft(p.ID, p.Meta, "x\n"); return err },
		"property": func() error { _, err := s.PatchProps(Author{}, p.ID, p.Rev, meta("status", "done"), nil); return err },
		"unset":    func() error { _, err := s.PatchProps(Author{}, p.ID, p.Rev, nil, []string{"status"}); return err },
		"publish":  func() error { _, err := s.SetPublic(Author{}, p.ID, true, nil); return err },
		"create":   func() error { _, err := s.Create(Author{}, CreateInput{Meta: later, Body: "x\n"}); return err },
		"import": func() error {
			_, _, err := s.Import(Author{}, "", []ImportPage{{Meta: later, Body: "x\n"}})
			return err
		},
		"template":  func() error { _, err := s.PutTemplate(Author{}, "n", "", later, "x\n"); return err },
		"into page": func() error { _, err := s.Save(Author{}, target.ID, target.Rev, later, "x\n"); return err },
	} {
		if err := write(); !errors.Is(err, ErrNewerFormat) {
			t.Errorf("%s: %v", name, err)
		}
	}
	var refused *BulkRefusedError
	if _, err := s.BatchSet(Author{}, []string{p.ID, target.ID}, "status", "done"); !errors.As(err, &refused) || len(refused.Pages) != 1 || refused.Pages[0].ID != p.ID {
		t.Errorf("bulk: %v", err)
	}
	if got := readDisk(t, s, "Later.md"); got != newerText("Target.md") {
		t.Errorf("the file was written:\n%q", got)
	}
	if got := readDisk(t, s, target.Path); strings.Contains(got, page.FormatKey) {
		t.Errorf("a page got the format:\n%s", got)
	}
}

// What changes many pages goes around it; moving and deleting take the file as it is.
func TestAPageOfANewerFormatIsPassedOver(t *testing.T) {
	t.Parallel()
	s, p, target := openWithNewer(t)
	res, err := s.ChangeTag(Author{}, TagChange{From: "old", To: "new", Pages: 2})
	if err != nil || res.Pages != 1 || len(res.Skipped) != 1 || res.Skipped[0].Reason != SkippedNewer {
		t.Errorf("tag: %+v %v", res, err)
	}
	fr, err := s.RenameTypeField(Author{}, "doc", currentRev(s, "doc"), "status", "state")
	if err != nil || fr.Pages != 0 || len(fr.Skipped) != 1 || fr.Skipped[0].Reason != SkippedNewer {
		t.Errorf("field: %+v %v", fr, err)
	}
	if _, err := s.Move(Author{}, target.ID, "Deep"); err != nil {
		t.Fatal(err)
	}
	mustReindex(t, s)
	moved, err := s.Move(Author{}, p.ID, "Else")
	if err != nil {
		t.Fatal(err)
	}
	if got := readDisk(t, s, moved.Path); got != newerText("Target.md") {
		t.Errorf("the file was written:\n%q", got)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(Author{}, p.ID); err != nil || exists(s, moved.Path) {
		t.Errorf("delete: %v", err)
	}
}

// A page that is public can always be taken back, and nothing else of the file moves.
func TestAPageOfANewerFormatCanBeUnpublished(t *testing.T) {
	t.Parallel()
	s := open(t)
	text := strings.Replace(newerText("Target.md"), "type: doc\r\n", "publish: true\r\nslug: later\r\n", 1)
	writeRaw(t, s, "Later.md", text)
	mustReindex(t, s)
	if _, err := s.SetPublic(Author{}, newerID, false, nil); err != nil {
		t.Fatal(err)
	}
	got := readDisk(t, s, "Later.md")
	_, body, _ := strings.Cut(text, "---\r\n::")
	if strings.Contains(got, "publish:") || !strings.HasSuffix(got, "::"+body) || !strings.Contains(got, "petalbook_format: 2") {
		t.Errorf("got %q", got)
	}
}

// What such a page refers to is not known, so nothing of its space is unused.
func TestNothingIsUnusedBesideAPageOfANewerFormat(t *testing.T) {
	t.Parallel()
	s := open(t)
	seed(t, s, 30*day, map[string]string{"assets/p1/lonely.png": "x"})
	if u, _, err := s.UnreferencedAttachments(context.Background(), nil, 10); err != nil || len(u) != 1 {
		t.Fatalf("%v %v", u, err)
	}
	writeRaw(t, s, "Later.md", newerText("Target.md"))
	mustReindex(t, s)
	if u, _, err := s.UnreferencedAttachments(context.Background(), nil, 10); err != nil || len(u) != 0 {
		t.Errorf("%v %v", u, err)
	}
}

// A device sends its text whatever its format: taken as it is where nobody else wrote,
// both kept where somebody did.
func TestApplyTakesANewerFormatWhole(t *testing.T) {
	t.Parallel()
	for _, both := range []bool{false, true} {
		s := open(t)
		p := mustCreate(t, s, "", meta("title", "Later"), "one\n\ntwo\n")
		d := goAway(t, s)
		text := strings.Replace(newerText("x.md"), newerID, p.ID, 1)
		if both {
			setBody(t, s, p.ID, func(string) string { return "one\n\ntwo here\n" })
		}
		res, err := s.Apply(context.Background(), deviceBo, "chg-1", []ApplyFile{putPage(p.ID, p.Path, text, &ApplyBase{Commit: d.base, Path: p.Path, Blob: gitstore.BlobID([]byte(d.was[p.Path]))})})
		if err != nil {
			t.Fatal(err)
		}
		if !both {
			if got := readDisk(t, s, p.Path); got != text || len(res.Conflicts) != 0 {
				t.Errorf("got %q, %v", got, res.Conflicts)
			}
			continue
		}
		if got := readDisk(t, s, p.Path); !strings.HasSuffix(got, "two here\n") || len(res.Conflicts) != 1 {
			t.Fatalf("got %q, %v", got, res.Conflicts)
		}
		var copied string
		for _, text := range files(t, s) {
			if strings.Contains(text, "conflict_of") {
				copied = text
			}
		}
		if _, body, _ := strings.Cut(text, "---\r\n::"); !strings.HasSuffix(copied, "::"+body) || !strings.Contains(copied, "petalbook_format: 2") {
			t.Errorf("the copy is %q", copied)
		}
	}
}

func mustReindex(t *testing.T, s *Space) {
	t.Helper()
	if _, err := s.Reindex(); err != nil {
		t.Fatal(err)
	}
}
