package space

import (
	"context"
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A header longer than the start of a file that the history reads at first is
// read to its end: every version is listed, and each can be opened.
func TestHistoryReadsAHeaderLongerThanItsFirstWindow(t *testing.T) {
	t.Parallel()
	s := localSpace(t)
	ctx := context.Background()
	long := strings.Repeat("a long note in the header ", 1500) // about 39 KB
	p := mustCreate(t, s, "", meta("title", "Big", "notes", long), "v1\n")
	flushed(t, s)
	p2, err := s.Save(Author{}, p.ID, p.Rev, meta("title", "Big", "notes", long+"!"), "v2\n")
	if err != nil {
		t.Fatal(err)
	}
	flushed(t, s)
	// Renamed and rewritten: found again by the id in the header of the file the commit deleted.
	if _, err := s.Save(Author{}, p.ID, p2.Rev, meta("title", "Bigger", "notes", "short now"), strings.Repeat("all new text\n", 40)); err != nil {
		t.Fatal(err)
	}
	flushed(t, s)
	items, next, err := s.History(ctx, p.ID, 30, "")
	if err != nil || next != "" {
		t.Fatalf("%v %q", err, next)
	}
	var got []string
	for _, it := range items {
		got = append(got, it.Change)
	}
	if strings.Join(got, ",") != "edit,edit,add" {
		t.Fatalf("changes %v", got)
	}
	for _, it := range items {
		v, err := s.Version(ctx, p.ID, it.Commit)
		if err != nil || v.Meta.ID() != p.ID {
			t.Fatalf("%s: %v", it.Commit, err)
		}
	}
}

// A page edited on two branches that a merge joined (two clones of a remote
// space): paging through its history, a few versions at a time, gives what one
// page of all of it gives, in the same order, none left out and none twice.
func TestHistoryPagesThroughAMerge(t *testing.T) {
	t.Parallel()
	s := localSpace(t)
	ctx := context.Background()
	lines := func(top, bottom string) string {
		return top + "\n" + strings.Repeat("middle\n", 12) + bottom + "\n"
	}
	p := mustCreate(t, s, "", meta("title", "Shared"), lines("top0", "bottom0"))
	flushed(t, s)
	root := s.Root()
	side := filepath.Join(t.TempDir(), "side")
	git(t, root, "worktree", "add", "-q", "-b", "side", side)
	rev := p.Rev
	for i, top := range []string{"top1", "top2", "top3"} {
		q, err := s.Save(Author{}, p.ID, rev, meta("title", "Shared"), lines(top, "bottom0"))
		if err != nil {
			t.Fatal(err)
		}
		rev = q.Rev
		flushed(t, s)
		// The other clone's edit of the bottom, in between.
		file := filepath.Join(side, filepath.FromSlash(p.Path))
		data, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		bottom := "bottom" + string(rune('1'+i))
		if err := os.WriteFile(file, []byte(strings.Replace(string(data), "bottom"+string(rune('0'+i)), bottom, 1)), 0o644); err != nil {
			t.Fatal(err)
		}
		gitAs(t, side, "Bo", "commit", "-q", "-am", "side "+bottom)
	}
	gitAs(t, root, "Bo", "merge", "-q", "--no-edit", "side")
	all, next, err := s.History(ctx, p.ID, 100, "")
	if err != nil || next != "" {
		t.Fatalf("%v %q", err, next)
	}
	if len(all) != 7 {
		t.Fatalf("%d versions: %+v", len(all), all)
	}
	for limit := 1; limit <= 3; limit++ {
		var paged []HistoryItem
		cursor := ""
		for i := 0; i < 50; i++ {
			items, n, err := s.History(ctx, p.ID, limit, cursor)
			if err != nil {
				t.Fatal(err)
			}
			paged = append(paged, items...)
			if n == "" {
				break
			}
			cursor = n
		}
		if len(paged) != len(all) {
			t.Fatalf("limit %d: %d versions, want %d", limit, len(paged), len(all))
		}
		for i := range all {
			if paged[i] != all[i] {
				t.Fatalf("limit %d, item %d: %+v vs %+v", limit, i, paged[i], all[i])
			}
		}
	}
}

// A cursor this server did not hand out (garbage, one of an earlier format,
// or one that names commits the space does not have) is refused as invalid.
func TestHistoryRefusesCursorsItDidNotHandOut(t *testing.T) {
	t.Parallel()
	s := localSpace(t)
	ctx := context.Background()
	p := mustCreate(t, s, "", meta("title", "One"), "v1\n")
	flushed(t, s)
	for i := 0; i < 3; i++ {
		q, err := s.Save(Author{}, p.ID, p.Rev, meta("title", "One"), "v"+string(rune('2'+i))+"\n")
		if err != nil {
			t.Fatal(err)
		}
		p.Rev = q.Rev
		flushed(t, s)
	}
	_, next, err := s.History(ctx, p.ID, 1, "")
	if err != nil || next == "" {
		t.Fatalf("%v %q", err, next)
	}
	head := git(t, s.Root(), "rev-parse", "HEAD")
	b64 := func(s string) string { return base64.RawURLEncoding.EncodeToString([]byte(s)) }
	missing := strings.Repeat("ab", 20)
	for _, bad := range []string{
		"!!!", "x", b64("garbage"),
		b64(head + "\nafter\n" + p.Path), // the format before this one
		b64(head + "\nfrom\n" + p.Path),
		b64("h2\n\n" + head + "\n" + p.Path), // the form before this one
		b64("h3\n\n" + head + "\n-1\n" + p.Path),
		b64("h3\n\n" + head + "\n01\n" + p.Path),
		next + "x",
		strings.Replace(next, next[len(next)-6:], "AAAAAA", 1),
	} {
		_, _, err := s.History(ctx, p.ID, 1, bad)
		var inv *InvalidError
		if !errors.As(err, &inv) {
			t.Errorf("cursor %q: %v", bad, err)
		}
	}
	// Well-formed, but naming commits the space does not have.
	forged := mustDecode(t, next)
	for _, w := range strings.FieldsFunc(forged, func(r rune) bool { return r == '\n' || r == ',' }) {
		if commitIDRe.MatchString(w) {
			forged = strings.ReplaceAll(forged, w, missing)
		}
	}
	if _, _, err := s.History(ctx, p.ID, 1, b64(forged)); !errors.As(err, new(*InvalidError)) {
		t.Errorf("a cursor naming a missing commit: %v", err)
	}
	// Heads that exist, with nothing of the page after them, and a last
	// version that does not.
	odd := b64("h3\n" + missing + "\n" + head + "\n0\nnowhere.md")
	if _, _, err := s.History(ctx, p.ID, 1, odd); !errors.As(err, new(*InvalidError)) {
		t.Errorf("a cursor whose last version is missing: %v", err)
	}
}

func mustDecode(t *testing.T, c string) string {
	t.Helper()
	b, err := base64.RawURLEncoding.DecodeString(c)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}
