package space

import "testing"

func TestTextAtIsWhatARevStoodFor(t *testing.T) {
	t.Parallel()
	needGit(t)
	s := openTwoAuthors(t, t.TempDir())
	p, err := s.Create(ann, CreateInput{Meta: meta("title", "Notes"), Body: "One.\n"})
	if err != nil {
		t.Fatal(err)
	}
	other, err := s.Create(ann, CreateInput{Meta: meta("title", "Other"), Body: "Not this.\n"})
	if err != nil {
		t.Fatal(err)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	q := saveAs(t, s, bo, p, "Two.\n", "title", "Renamed")
	for rev, want := range map[string][2]string{p.Rev: {"Notes", "One.\n"}, q.Rev: {"Renamed", "Two.\n"}} {
		if m, body, ok := s.TextAt(p.ID, rev); !ok || m.Title() != want[0] || body != want[1] {
			t.Errorf("%v %q %v", m, body, ok)
		}
	}
	for _, rev := range []string{"", "x", other.Rev, "0123456789012345678901234567890123456789"} {
		if _, _, ok := s.TextAt(p.ID, rev); ok {
			t.Errorf("%q is a text of the page", rev)
		}
	}
}
