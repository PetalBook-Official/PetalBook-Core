package gitstore

import (
	"context"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

// gitAt runs plain git with both dates set to at (a zero at: the clock).
func gitAt(t testing.TB, dir string, at time.Time, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull,
		"GIT_AUTHOR_NAME=Other", "GIT_AUTHOR_EMAIL=o@example.test", "GIT_COMMITTER_NAME=Other", "GIT_COMMITTER_EMAIL=o@example.test")
	if !at.IsZero() {
		d := at.UTC().Format(time.RFC3339)
		cmd.Env = append(cmd.Env, "GIT_AUTHOR_DATE="+d, "GIT_COMMITTER_DATE="+d)
	}
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

// pageText is a page whose header line is id, with a line near the top that
// one branch edits and a line near the bottom that the other edits, far
// enough apart for a merge to take both.
func pageText(id, top, bottom string) string {
	return "id: " + id + "\n" + top + "\n" + strings.Repeat("filler line\n", 12) + bottom + "\n"
}

// historyRepo builds a branchy history of one page and returns the repository
// and the page's path at HEAD.
type historyStep func(t *testing.T, dir string, at time.Time)

func editAt(path, top, bottom string) historyStep {
	return func(t *testing.T, dir string, at time.Time) {
		write(t, dir, path, pageText("AAAA", top, bottom))
		gitAt(t, dir, at, "add", "-A")
		gitAt(t, dir, at, "commit", "-q", "-m", "edit "+path+" "+top+" "+bottom)
	}
}

// unpaged is the whole history in one page.
func unpaged(t *testing.T, r *Repo, path string) []string {
	t.Helper()
	vs, next, err := r.FileHistory(context.Background(), HistoryQuery{Start: "HEAD", Path: path, Limit: 1000, Accept: accept("AAAA")})
	if err != nil || next != nil {
		t.Fatalf("%v %v", err, next)
	}
	var out []string
	for _, v := range vs {
		out = append(out, fmt.Sprintf("%s %c %s", v.Commit[:8], v.Status, v.Path))
	}
	return out
}

func checkPaging(t *testing.T, r *Repo, path string, wantN int) {
	t.Helper()
	all := unpaged(t, r, path)
	if wantN > 0 && len(all) != wantN {
		t.Fatalf("unpaged: %d versions, want %d:\n%s", len(all), wantN, strings.Join(all, "\n"))
	}
	for limit := 1; limit <= 4; limit++ {
		got := pagedHistory(t, r, path, limit)
		if strings.Join(got, "\n") != strings.Join(all, "\n") {
			t.Errorf("limit %d:\n%s\nunpaged:\n%s", limit, strings.Join(got, "\n"), strings.Join(all, "\n"))
		}
	}
}

func TestFileHistoryPagesThroughMerges(t *testing.T) {
	t.Parallel()
	needGit(t)
	t0 := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	at := func(m int) time.Time { return t0.Add(time.Duration(m) * time.Minute) }
	for _, tc := range []struct {
		name string
		// same: every commit has the same time, so the walk's order among
		// branches rests on its ties.
		same bool
		// rename: the side branch renames the page before its edits.
		rename bool
	}{{"dated", false, false}, {"same second", true, false}, {"rename on a side", false, true}, {"rename on a side, same second", true, true}} {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()
			r := newClone(t, bareRemote(t), nil)
			dir := r.Dir()
			when := func(m int) time.Time {
				if tc.same {
					return t0
				}
				return at(m)
			}
			editAt("a.md", "top0", "bottom0")(t, dir, when(0))
			gitAt(t, dir, time.Time{}, "branch", "side")
			// The main line edits the top, interleaved in time with the side's edits of the bottom.
			editAt("a.md", "top1", "bottom0")(t, dir, when(2))
			editAt("a.md", "top2", "bottom0")(t, dir, when(4))
			write(t, dir, "unrelated.txt", "x\n")
			gitAt(t, dir, when(5), "add", "-A")
			gitAt(t, dir, when(5), "commit", "-q", "-m", "unrelated")
			editAt("a.md", "top3", "bottom0")(t, dir, when(6))
			gitAt(t, dir, time.Time{}, "checkout", "-q", "side")
			sidePath := "a.md"
			if tc.rename {
				gitAt(t, dir, when(1), "mv", "a.md", "b.md")
				gitAt(t, dir, when(1), "commit", "-q", "-m", "rename")
				sidePath = "b.md"
			}
			editAt(sidePath, "top0", "bottom1")(t, dir, when(3))
			editAt(sidePath, "top0", "bottom2")(t, dir, when(5))
			editAt(sidePath, "top0", "bottom3")(t, dir, when(7))
			gitAt(t, dir, time.Time{}, "checkout", "-q", "main")
			gitAt(t, dir, when(8), "merge", "-q", "--no-edit", "side")
			path := sidePath
			if _, err := os.Stat(filepath.Join(dir, path)); err != nil {
				t.Fatalf("after the merge: %v", err)
			}
			editAt(path, "top4", "bottom3")(t, dir, when(9))
			editAt(path, "top5", "bottom3")(t, dir, when(10))
			checkPaging(t, r, path, 0)
		})
	}
}

// Two side branches merged at different times, one merged into the other first.
func TestFileHistoryPagesThroughNestedMerges(t *testing.T) {
	t.Parallel()
	needGit(t)
	r := newClone(t, bareRemote(t), nil)
	dir := r.Dir()
	t0 := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	at := func(m int) time.Time { return t0.Add(time.Duration(m) * time.Minute) }
	editAt("a.md", "t0", "b0")(t, dir, at(0))
	gitAt(t, dir, time.Time{}, "branch", "x")
	gitAt(t, dir, time.Time{}, "branch", "y")
	editAt("a.md", "t1", "b0")(t, dir, at(1))
	gitAt(t, dir, time.Time{}, "checkout", "-q", "x")
	editAt("a.md", "t0", "b1")(t, dir, at(2))
	gitAt(t, dir, time.Time{}, "checkout", "-q", "y")
	write(t, dir, "y.txt", "y\n")
	gitAt(t, dir, at(3), "add", "-A")
	gitAt(t, dir, at(3), "commit", "-q", "-m", "y only")
	gitAt(t, dir, at(4), "merge", "-q", "--no-edit", "x")
	editAt("a.md", "t0", "b3")(t, dir, at(5))
	gitAt(t, dir, time.Time{}, "checkout", "-q", "x")
	editAt("a.md", "t0", "b3")(t, dir, at(6))
	gitAt(t, dir, time.Time{}, "checkout", "-q", "main")
	editAt("a.md", "t2", "b0")(t, dir, at(7))
	gitAt(t, dir, at(8), "merge", "-q", "--no-edit", "y")
	gitAt(t, dir, at(9), "merge", "-q", "--no-edit", "x")
	editAt("a.md", "t3", "b3")(t, dir, at(10))
	checkPaging(t, r, "a.md", 0)
}

// A linear history with a rename: every page boundary, including one right
// at the rename, continues where the walk left off.
func TestFileHistoryPagesAcrossARename(t *testing.T) {
	t.Parallel()
	needGit(t)
	r := newClone(t, bareRemote(t), nil)
	dir := r.Dir()
	for i := 0; i < 3; i++ {
		editAt("a.md", fmt.Sprint("t", i), "b")(t, dir, time.Time{})
	}
	gitAt(t, dir, time.Time{}, "mv", "a.md", "d.md")
	gitAt(t, dir, time.Time{}, "commit", "-q", "-m", "rename")
	for i := 0; i < 3; i++ {
		editAt("d.md", fmt.Sprint("u", i), "b")(t, dir, time.Time{})
	}
	checkPaging(t, r, "d.md", 7)
}

// pagedHistory walks the history limit versions at a time, from cursor to cursor.
func pagedHistory(t *testing.T, r *Repo, path string, limit int) []string {
	t.Helper()
	ctx := context.Background()
	var out []string
	q := HistoryQuery{Start: "HEAD", Path: path, Limit: limit, Accept: accept("AAAA")}
	for i := 0; i < 200; i++ {
		vs, next, err := r.FileHistory(ctx, q)
		if err != nil {
			t.Fatal(err)
		}
		for _, v := range vs {
			out = append(out, fmt.Sprintf("%s %c %s", v.Commit[:8], v.Status, v.Path))
		}
		if next == nil {
			return out
		}
		q = HistoryQuery{Limit: limit, Accept: accept("AAAA"), After: next}
	}
	t.Fatal("the paging does not end")
	return nil
}

// One clone's clock is behind: its commits are dated before the commit they
// were made on, and Git's walk (newest date first) visits that commit before
// them. Paging leaves nothing out; the commit is met again on a later page
// (Git's own order is not one where a commit comes after all of its
// descendants then), which is the one known difference from a single walk.
func TestFileHistoryPagingWithASkewedClockLeavesNothingOut(t *testing.T) {
	t.Parallel()
	needGit(t)
	r := newClone(t, bareRemote(t), nil)
	dir := r.Dir()
	t0 := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	at := func(m int) time.Time { return t0.Add(time.Duration(m) * time.Minute) }
	editAt("a.md", "top0", "bottom0")(t, dir, at(100))
	gitAt(t, dir, time.Time{}, "branch", "side")
	editAt("a.md", "top1", "bottom0")(t, dir, at(102))
	editAt("a.md", "top2", "bottom0")(t, dir, at(104))
	gitAt(t, dir, time.Time{}, "checkout", "-q", "side")
	editAt("a.md", "top0", "bottom1")(t, dir, at(1))
	editAt("a.md", "top0", "bottom2")(t, dir, at(2))
	gitAt(t, dir, time.Time{}, "checkout", "-q", "main")
	gitAt(t, dir, at(105), "merge", "-q", "--no-edit", "side")
	editAt("a.md", "top3", "bottom2")(t, dir, at(106))
	all := unpaged(t, r, "a.md")
	if len(all) != 6 {
		t.Fatalf("%v", all)
	}
	for limit := 1; limit <= 4; limit++ {
		got := map[string]bool{}
		for _, v := range pagedHistory(t, r, "a.md", limit) {
			got[v] = true
		}
		for _, v := range all {
			if !got[v] {
				t.Errorf("limit %d: %s left out", limit, v)
			}
		}
	}
}

// A header that goes on past HeadWindow is read to its closing line, up to
// MaxHead; a short one costs no more than the window, and the body is never kept.
func TestFileHistoryReadsAHeaderToItsEnd(t *testing.T) {
	t.Parallel()
	needGit(t)
	ctx := context.Background()
	r := newClone(t, bareRemote(t), nil)
	dir := r.Dir()
	body := strings.Repeat("body text\n", 10000)
	file := func(notes int) string {
		return "---\nnotes: " + strings.Repeat("n", notes) + "\nid: AAAA\n---\n" + body
	}
	var heads []int
	closed := func(_ string, head []byte) bool {
		heads = append(heads, len(head))
		h := string(head)
		i := strings.Index(h, "\n---\n")
		return i > 0 && strings.Contains(h[:i], "\nid: AAAA")
	}
	sizes := []int{100, 40 << 10, 200 << 10, MaxHead + 1}
	for _, n := range sizes {
		write(t, dir, "a.md", file(n))
		gitAt(t, dir, time.Time{}, "add", "-A")
		gitAt(t, dir, time.Time{}, "commit", "-q", "-m", fmt.Sprint(n))
	}
	vs, _, err := r.FileHistory(ctx, HistoryQuery{Start: "HEAD", Path: "a.md", Limit: 10, Accept: closed})
	if err != nil {
		t.Fatal(err)
	}
	// Newest first: the header longer than MaxHead is not read to its end, and is refused.
	if len(vs) != 3 {
		t.Fatalf("%d versions", len(vs))
	}
	for _, n := range heads {
		if n > MaxHead {
			t.Fatalf("read %d bytes of a head", n)
		}
	}
	short, err := r.readHeads(ctx, []string{vs[2].Commit + ":a.md"}, HeadWindow)
	if err != nil || len(short[0].head) != HeadWindow {
		t.Fatalf("a short header: %d bytes kept (%v)", len(short[0].head), err)
	}
	long, err := r.readHeads(ctx, []string{vs[1].Commit + ":a.md"}, HeadWindow)
	if err != nil || len(long[0].head) < 40<<10 || len(long[0].head) > 40<<10+2*HeadWindow {
		t.Fatalf("a long header: %d bytes kept (%v)", len(long[0].head), err)
	}
}

func TestHeaderOpen(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]bool{
		"":                          false,
		"no header\n":               false,
		"---\nid: x\n---\nbody":     false,
		"---\r\nid: x\r\n---\r\nb":  false,
		"\xef\xbb\xbf---\nid: x\n":  true,
		"---  \nid: x\n...\n":       false,
		"---\nid: x\nnotes: long":   true,
		"---\nid: x\n---":           true, // the window may end inside the line
		"--- \n":                    true,
		"----\nid: x\n":             false,
		"--- \r\nid: x\r\n... \r\n": false,
		"---\nid: x\n---\r \nmore":  true,  // a CR before the spaces is not a line end: no closing line
		"---\r \nid: x\n---\n":      false, // nor an opening one
	} {
		if got := headerOpen([]byte(in)); got != want {
			t.Errorf("%q: %v", in, got)
		}
	}
}
