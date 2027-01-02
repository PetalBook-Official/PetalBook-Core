package space

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// who is "names|self" of what a merged save says it was merged with.
func who(t *testing.T, p *Page) string {
	t.Helper()
	if !p.Merged {
		t.Fatal("the save was not merged")
	}
	f := p.MergedFrom
	if f == nil {
		return "unknown"
	}
	var names []string
	for _, c := range f.Changes {
		names = append(names, c.Name)
	}
	out := strings.Join(names, ",")
	if f.Self {
		out += "+self"
	}
	if f.At.IsZero() {
		t.Fatal("a merge with no time")
	}
	return out
}

var cy = Author{Name: "Cy Wu", Email: "cy@example.test"}

const five = "One.\n\nTwo.\n\nThree.\n\nFour.\n\nFive.\n"

func edited(old, word string) string { return strings.Replace(old, word+".", word+", edited.", 1) }

// base is a page Ann made, committed, with the space's two other people.
func base(t *testing.T) (*Space, string, *Page) {
	t.Helper()
	needGit(t)
	root := t.TempDir()
	s := openTwoAuthors(t, root)
	p, err := s.Create(ann, CreateInput{Meta: meta("title", "Notes"), Body: five})
	if err != nil {
		t.Fatal(err)
	}
	flushed(t, s)
	return s, root, p
}

func TestAMergedSaveSaysWhoChangedThePage(t *testing.T) {
	t.Parallel()
	s, _, p := base(t)
	q := saveAs(t, s, bo, p, edited(p.Body, "Two"))
	q = saveAs(t, s, cy, q, edited(q.Body, "Three"))
	saveAs(t, s, bo, q, edited(q.Body, "Four")) // not committed yet
	a := saveAs(t, s, ann, p, edited(p.Body, "One"))
	if got := who(t, a); got != "Bo Chen,Cy Wu" {
		t.Fatalf("merged with %q", got)
	}
}

func TestAMergeWithOnesOwnChangeSaysSelf(t *testing.T) {
	t.Parallel()
	s, _, p := base(t)
	saveAs(t, s, ann, p, edited(p.Body, "Two")) // the other device, not committed yet
	a := saveAs(t, s, ann, p, edited(p.Body, "One"))
	if got := who(t, a); got != "+self" {
		t.Fatalf("merged with %q", got)
	}
}

func TestAMergeFollowsTheNameOthersGaveThePage(t *testing.T) {
	t.Parallel()
	s, _, p := base(t)
	q := saveAs(t, s, bo, p, edited(p.Body, "Two"), "title", "Renamed")
	saveAs(t, s, cy, q, edited(q.Body, "Three"))
	a := saveAs(t, s, ann, p, edited(p.Body, "One"))
	if got := who(t, a); got != "Cy Wu,Bo Chen" {
		t.Fatalf("merged with %q", got)
	}
}

// What came in by another way than a save made here has nobody's name, whatever
// the commit says, and with it the saves before and after it.
func TestAMergeWithACommitFromOutsideSaysNothing(t *testing.T) {
	t.Parallel()
	for _, by := range []Author{{Name: "Out Sider", Email: "out@example.test"}, ann} {
		s, root, p := base(t)
		q := saveAs(t, s, bo, p, edited(p.Body, "Three"))
		flushed(t, s)
		file := filepath.Join(root, q.Path)
		if err := os.WriteFile(file, []byte(strings.Replace(readFile(t, file), "Two.", "Two, outside.", 1)), 0o644); err != nil {
			t.Fatal(err)
		}
		git(t, root, "-c", "user.name=x", "-c", "user.email=x@example.test", "commit", "-q",
			"--author="+by.Name+" <"+by.Email+">", "-am", "outside")
		s.refresh(p.ID)
		if q, err := s.Get(p.ID); err != nil {
			t.Fatal(err)
		} else {
			saveAs(t, s, cy, q, edited(q.Body, "Four"))
		}
		if got := who(t, saveAs(t, s, ann, p, edited(p.Body, "One"))); got != "unknown" {
			t.Fatalf("merged with %q", got)
		}
	}
}

// The names are of the saves made since the space was opened.
func TestAMergeAcrossARestartSaysNothing(t *testing.T) {
	t.Parallel()
	s, root, p := base(t)
	saveAs(t, s, bo, p, edited(p.Body, "Two"))
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s = openTwoAuthors(t, root)
	if got := who(t, saveAs(t, s, ann, p, edited(p.Body, "One"))); got != "unknown" {
		t.Fatalf("merged with %q", got)
	}
}

// While the changes before are being committed they are in no version yet: the
// answer is the same.
func TestAMergeDuringTheBackgroundCommitNamesEverybody(t *testing.T) {
	t.Parallel()
	s, _, p := base(t)
	q := saveAs(t, s, bo, p, edited(p.Body, "Two"))
	saveAs(t, s, ann, q, edited(q.Body, "Three")) // the other device
	var got string
	s.cm.snapshotted = func() {
		s.cm.snapshotted = nil
		cur, err := s.Get(p.ID)
		if err != nil {
			t.Error(err)
			return
		}
		if f := s.mb.mergedFrom(ann, p.ID, cur.Rev, p.Rev, ""); f != nil && f.Self && len(f.Changes) == 1 {
			got = f.Changes[0].Name
		}
	}
	flushed(t, s)
	if got != "Bo Chen" {
		t.Fatalf("merged with %q", got)
	}
}

// Ann's save is sent once more, its answer lost. That makes the text a base, and
// it was the file too: who saved after it is still named, everybody.
func TestASaveSentTwiceIsNoChangeFromElsewhere(t *testing.T) {
	t.Parallel()
	s, _, p := base(t)
	text := edited(p.Body, "One")
	a := saveAs(t, s, ann, p, text)
	q := saveAs(t, s, bo, a, edited(a.Body, "Two"))
	if got := who(t, saveAs(t, s, ann, p, text)); got != "Bo Chen" {
		t.Fatalf("sent again: merged with %q", got)
	}
	saveAs(t, s, Author{Name: "Dee", Email: "dee@example.test"}, q, edited(q.Body, "Three"))
	if got := who(t, saveAs(t, s, cy, a, edited(a.Body, "Four"))); got != "Dee,Bo Chen" {
		t.Fatalf("on the text it was: merged with %q", got)
	}
}

// A merged save sent once more after somebody saved on top of it writes nothing;
// what is typed on its text still knows it as the person's own.
func TestAMergedSaveSentTwiceStaysThePersonsOwn(t *testing.T) {
	t.Parallel()
	s, _, p := base(t)
	saveAs(t, s, bo, p, edited(p.Body, "Two"))
	text := edited(p.Body, "One")
	a := saveAs(t, s, ann, p, text)
	saveAs(t, s, cy, a, edited(a.Body, "Three"))
	saveAs(t, s, ann, p, text)
	on := *p
	on.Rev = a.TextRev
	if got := who(t, saveAs(t, s, ann, &on, edited(text, "Five"))); got != "Cy Wu,Bo Chen" {
		t.Fatalf("merged with %q", got)
	}
}

// Typed on while a merged save was out: the text on the screen has nothing of
// what that one was merged with, so the next one says it again.
func TestASaveOnTheTextOfAMergedOneNamesThoseOfBoth(t *testing.T) {
	t.Parallel()
	s, _, p := base(t)
	saveAs(t, s, bo, p, edited(p.Body, "Two"))
	text := edited(p.Body, "One")
	a := saveAs(t, s, ann, p, text)
	if got := who(t, a); got != "Bo Chen" {
		t.Fatalf("the first: %q", got)
	}
	on := *p
	on.Rev = a.TextRev
	text = edited(text, "Four")
	b := saveAs(t, s, ann, &on, text)
	if got := who(t, b); got != "Bo Chen" {
		t.Fatalf("the second: %q", got)
	}
	saveAs(t, s, cy, b, edited(b.Body, "Three"))
	on.Rev = b.TextRev
	if got := who(t, saveAs(t, s, ann, &on, edited(text, "Five"))); got != "Cy Wu,Bo Chen" {
		t.Fatalf("the third: %q", got)
	}
}

// Somebody whose name was changed meanwhile is one person, and the saver is
// never given as somebody else.
func TestAMergeKnowsAPersonByMoreThanTheName(t *testing.T) {
	t.Parallel()
	s, _, p := base(t)
	as := func(name, email string) Author { return Author{Name: name, Email: email} }
	q := saveAs(t, s, as("Old", "7+old@example.test"), p, edited(p.Body, "Two"))
	q = saveAs(t, s, as("Bo", "8+bo@example.test"), q, edited(q.Body, "Three"))
	saveAs(t, s, as("Bo Chen", "8+chen@example.test"), q, edited(q.Body, "Four"))
	if got := who(t, saveAs(t, s, as("New", "7+new@example.test"), p, edited(p.Body, "One"))); got != "Bo Chen+self" {
		t.Fatalf("merged with %q", got)
	}
}

// With no author set, as the single-user server runs, the person's own commits
// are in the service's name.
func TestOnesOwnCommittedChangeSaysSelfWithNoAuthorSet(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "N"), five)
	flushed(t, s)
	saveAs(t, s, Author{}, p, edited(p.Body, "Two"))
	flushed(t, s)
	a := saveAs(t, s, Author{}, p, edited(p.Body, "One"))
	if got := who(t, a); got != "+self" {
		t.Fatalf("merged with %q", got)
	}
}
