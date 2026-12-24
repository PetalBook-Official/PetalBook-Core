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

// A save typed on the text of a merged save has what that one was merged with.
func TestASecondMergeNamesOnlyWhatIsNew(t *testing.T) {
	t.Parallel()
	s, _, p := base(t)
	saveAs(t, s, bo, p, edited(p.Body, "Two"))
	sent := edited(p.Body, "One")
	a := saveAs(t, s, ann, p, sent)
	flushed(t, s)
	saveAs(t, s, cy, a, edited(a.Body, "Three"))
	next := *p
	next.Rev = a.TextRev
	b := saveAs(t, s, ann, &next, edited(sent, "Five"))
	if got := who(t, b); got != "Cy Wu" {
		t.Fatalf("merged with %q", got)
	}
}

func TestACommitMadeWithGitOutsideHasItsAuthorsName(t *testing.T) {
	t.Parallel()
	s, root, p := base(t)
	file := filepath.Join(root, p.Path)
	if err := os.WriteFile(file, []byte(strings.Replace(readFile(t, file), "Two.", "Two, outside.", 1)), 0o644); err != nil {
		t.Fatal(err)
	}
	git(t, root, "-c", "user.name=x", "-c", "user.email=x@example.test", "commit", "-q",
		"--author=Out Sider <out@example.test>", "-am", "outside")
	s.refresh(p.ID)
	a := saveAs(t, s, ann, p, edited(p.Body, "One"))
	if got := who(t, a); got != "Out Sider" {
		t.Fatalf("merged with %q", got)
	}
}

// Nothing is said of a base further back than the commits looked at.
func TestAMergeFurtherBackThanIsLookedSaysNothing(t *testing.T) {
	s, _, p := base(t)
	defer func(n int) { mergedWindow = n }(mergedWindow)
	mergedWindow = 2
	q := p
	for _, step := range []struct {
		by   Author
		word string
	}{{bo, "Two"}, {cy, "Three"}, {bo, "Four"}} {
		q = saveAs(t, s, step.by, q, edited(q.Body, step.word))
		flushed(t, s)
	}
	a := saveAs(t, s, ann, p, edited(p.Body, "One"))
	if got := who(t, a); got != "unknown" {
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
