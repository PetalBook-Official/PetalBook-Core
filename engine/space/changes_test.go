package space

import (
	"bufio"
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
)

// told is an answer of Changes, read as a device reads it.
type told struct {
	start ChangesStart
	files []ChangedFile
	texts map[string]string // by path
	end   *ChangesEnd       // nil when it was cut off
}

func readChanges(r io.Reader) (*told, error) {
	in := bufio.NewReader(r)
	line := func(v any) error {
		b, err := in.ReadBytes('\n')
		if err != nil {
			return err
		}
		return json.Unmarshal(b, v)
	}
	a := &told{texts: map[string]string{}}
	if err := line(&a.start); err != nil {
		return a, err
	}
	for {
		var l struct {
			ChangedFile
			ChangesEnd
		}
		if err := line(&l); err != nil {
			return a, err
		}
		if l.End {
			a.end = &l.ChangesEnd
			return a, nil
		}
		f := l.ChangedFile
		a.files = append(a.files, f)
		if f.Text {
			b := make([]byte, f.Size)
			if _, err := io.ReadFull(in, b); err != nil {
				return a, err
			}
			if gitstore.BlobID(b) != f.Blob {
				return a, fmt.Errorf("%s is not the text that was announced", f.Path)
			}
			a.texts[f.Path] = string(b)
		}
	}
}

func changesOf(t *testing.T, s *Space, req ChangesRequest) *told {
	t.Helper()
	var b bytes.Buffer
	if err := s.Changes(context.Background(), req, &b); err != nil {
		t.Fatalf("%+v: %v", req, err)
	}
	a, err := readChanges(&b)
	if err != nil {
		t.Fatalf("%+v: %v", req, err)
	}
	if !slices.IsSortedFunc(a.files, func(x, y ChangedFile) int { return strings.Compare(x.Path, y.Path) }) {
		t.Errorf("not in the order of the paths: %+v", a.files)
	}
	var text int64
	for _, x := range a.texts {
		text += int64(len(x))
	}
	if a.end.Files != len(a.files) || a.end.Bytes != text {
		t.Errorf("the last line says %+v of %d files, %d bytes", a.end, len(a.files), text)
	}
	return a
}

func (a *told) paths() (out []string) {
	for _, f := range a.files {
		p := f.Path
		if f.Deleted {
			p = "-" + p
		}
		out = append(out, p)
	}
	return out
}

func (a *told) file(p string) ChangedFile {
	for _, f := range a.files {
		if f.Path == p {
			return f
		}
	}
	return ChangedFile{}
}

func flushedAt(t *testing.T, s *Space) string {
	t.Helper()
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	return headOf(t, s)
}

func TestChangesOfASpace(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a <&> ä\n")
	b := mustCreate(t, s, "Sub", meta("title", "Beta"), "b\n")
	c := mustCreate(t, s, "", meta("title", "Gone"), "c\n")
	writeRaw(t, s, "data.csv", "1,2\n")
	writeRaw(t, s, "assets/x/pic.md", "# not a page\n")
	writeRaw(t, s, ".petalbook/types/t.yml", "name: T\n")
	writeRaw(t, s, "empty.csv", "")
	if err := os.Symlink("Alpha.md", filepath.Join(s.Root(), "link.md")); err != nil {
		t.Skip("no symbolic links here")
	}
	commitRaw(t, s, "files")
	first := flushedAt(t, s)

	all := changesOf(t, s, ChangesRequest{})
	if all.start.Tip != first || all.start.Follows || all.end.After != "" || all.start.Files != len(all.files) || all.start.Bytes != all.end.Bytes {
		t.Errorf("%+v %+v", all.start, all.end)
	}
	if want := []string{".petalbook/space.yml", ".petalbook/types/t.yml", "Alpha.md", "Gone.md", "Sub/Beta.md", "assets/x/pic.md", "data.csv", "empty.csv", "link.md"}; !slices.Equal(all.paths(), want) {
		t.Errorf("%q", all.paths())
	}
	// Pages and settings come with their text; the rest is listed, a link too.
	if got := all.texts; len(got) != 5 || got["Alpha.md"] != readDisk(t, s, "Alpha.md") || got[".petalbook/types/t.yml"] != "name: T\n" {
		t.Errorf("%q", got)
	}
	if f := all.file("Alpha.md"); f.Page != a.ID || f.Mode != "100644" {
		t.Errorf("%+v", f)
	}
	if f := all.file("link.md"); f.Mode != "120000" || f.Page != "" || f.Text {
		t.Errorf("%+v", f)
	}
	if f := all.file("data.csv"); f.Size != 4 || f.Blob == "" || f.Page != "" || f.Text {
		t.Errorf("%+v", f)
	}
	none := changesOf(t, s, ChangesRequest{NoText: true})
	if len(none.texts) != 0 || none.end.Bytes != 0 || !slices.Equal(none.paths(), all.paths()) || none.file("Sub/Beta.md").Page != b.ID {
		t.Errorf("without texts: %+v", none.files)
	}

	// Later: what differs, both halves of a move, the page that is gone.
	setBody(t, s, a.ID, func(string) string { return "a2\n" })
	if _, err := s.Move(Author{}, b.ID, ""); err != nil {
		t.Fatal(err)
	}
	if err := s.Delete(Author{}, c.ID); err != nil {
		t.Fatal(err)
	}
	second := flushedAt(t, s)
	d := changesOf(t, s, ChangesRequest{Since: first})
	if !d.start.Follows || d.start.Tip != second || !slices.Equal(d.paths(), []string{"Alpha.md", "Beta.md", "-Gone.md", "-Sub/Beta.md"}) {
		t.Errorf("%+v %q", d.start, d.paths())
	}
	if d.file("Beta.md").Page != b.ID || d.file("Sub/Beta.md").Page != b.ID || d.file("Gone.md").Page != c.ID {
		t.Errorf("%+v", d.files)
	}
	if n := changesOf(t, s, ChangesRequest{Since: second}); len(n.files) != 0 || !n.start.Follows {
		t.Errorf("%+v", n)
	}
	// The parts of an answer are of one commit.
	if o := changesOf(t, s, ChangesRequest{At: first}); o.start.Tip != first || o.texts["Alpha.md"] != all.texts["Alpha.md"] {
		t.Errorf("%+v", o.start)
	}
	// A commit that comes after the one asked about is not before it.
	if o := changesOf(t, s, ChangesRequest{Since: second, At: first}); o.start.Follows || len(o.files) != 0 {
		t.Errorf("%+v", o)
	}
}

// Pages named in also are listed though they are the same: a phone has them
// from a later commit than the rest, and somebody changed them back.
func TestChangesAlso(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	b := mustCreate(t, s, "", meta("title", "Beta"), "b\n")
	first := flushedAt(t, s)
	res := apply(t, s, "chg-1", putPage(a.ID, a.Path, readDisk(t, s, a.Path)+"device\n", fromCommit(t, s, a.Path)),
		putPage("AAAAAAAAA1", "New.md", titled("AAAAAAAAA1", "New", "n\n"), nil))
	setBody(t, s, a.ID, func(string) string { return "a\n" })
	if err := s.Delete(Author{}, "AAAAAAAAA1"); err != nil {
		t.Fatal(err)
	}
	flushedAt(t, s)
	if d := changesOf(t, s, ChangesRequest{Since: first}); len(d.files) != 0 {
		t.Fatalf("%+v", d.files)
	}
	d := changesOf(t, s, ChangesRequest{Since: first, Also: []string{a.ID, "AAAAAAAAA1"}})
	if len(d.files) != 2 || d.files[0] != (ChangedFile{Page: "AAAAAAAAA1", Deleted: true}) || d.texts["Alpha.md"] != readDisk(t, s, "Alpha.md") {
		t.Errorf("%+v", d.files)
	}
	// At a commit where a page was elsewhere than it is today.
	if _, err := s.Move(Author{}, b.ID, "Sub"); err != nil {
		t.Fatal(err)
	}
	flushedAt(t, s)
	if d := changesOf(t, s, ChangesRequest{Since: first, At: res.Commit, Also: []string{b.ID, a.ID}}); !slices.Equal(d.paths(), []string{"Alpha.md", "Beta.md", "New.md"}) || !strings.Contains(d.texts["Alpha.md"], "device") {
		t.Errorf("%q", d.paths())
	}
}

// What a device asks about its commits and its change, and what it may not know.
func TestChangesAnswersAboutCommits(t *testing.T) {
	t.Parallel()
	s := open(t)
	a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
	first := flushedAt(t, s)
	res := apply(t, s, "chg-1", putPage(a.ID, a.Path, readDisk(t, s, a.Path)+"device\n", fromCommit(t, s, a.Path)))
	side := git(t, s.Root(), "-c", "user.name=x", "-c", "user.email=x@example.test", "commit-tree", "-m", "side", "HEAD^{tree}")
	unknown := strings.Repeat("a", 40)
	d := changesOf(t, s, ChangesRequest{Since: res.Commit, Ask: []string{first, side, unknown, res.Commit}, Change: "chg-1"})
	if !slices.Equal(d.start.Asked, []string{first, res.Commit}) || d.start.Change != res.Commit {
		t.Errorf("%+v", d.start)
	}
	if d := changesOf(t, s, ChangesRequest{Since: res.Commit, Change: "chg-2"}); d.start.Change != "" {
		t.Errorf("%+v", d.start)
	}
	// Beside the history: no word of it, whether the commit exists or not.
	for _, c := range []string{side, unknown} {
		if d := changesOf(t, s, ChangesRequest{Since: c}); d.start.Follows || len(d.files) != 0 || d.start.Tip != res.Commit {
			t.Errorf("since %s: %+v", c, d)
		}
		var b bytes.Buffer
		if err := s.Changes(context.Background(), ChangesRequest{At: c}, &b); !errors.Is(err, ErrChangesAt) || b.Len() > 0 {
			t.Errorf("at %s: %v", c, err)
		}
	}
	for _, r := range []ChangesRequest{{Since: "HEAD"}, {At: "main"}, {Ask: []string{first[:10]}}, {Change: "a b"}, {Also: []string{"../x"}}, {Ask: make([]string, MaxChangesAsk+1)}} {
		var b bytes.Buffer
		if err := s.Changes(context.Background(), r, &b); !errors.Is(err, ErrChangesRequest) || b.Len() > 0 {
			t.Errorf("%+v: %v", r, err)
		}
	}
}

// A commit that waits for its push is in no answer, whatever is asked.
func TestChangesNeverShowACommitAwaitingItsPush(t *testing.T) {
	t.Parallel()
	q := queueBehindAPush(t)
	s := q.f.s
	head := git(t, q.f.root, "rev-parse", "HEAD")
	d := changesOf(t, s, ChangesRequest{Ask: []string{head}, NoText: true})
	if d.start.Tip == head || len(d.start.Asked) != 0 {
		t.Errorf("the commit waiting for its push is shown: %+v", d.start)
	}
	if o := changesOf(t, s, ChangesRequest{Since: head}); o.start.Follows || len(o.files) != 0 {
		t.Errorf("%+v", o)
	}
	if err := s.Changes(context.Background(), ChangesRequest{At: head}, io.Discard); !errors.Is(err, ErrChangesAt) {
		t.Errorf("at the waiting commit: %v", err)
	}
	q.release()
	if err := <-q.aDone; err != nil {
		t.Fatal(err)
	}
	if err := q.answer(); err != nil {
		t.Fatal(err)
	}
	if got, want := changesOf(t, s, ChangesRequest{}).start.Tip, git(t, q.f.remote, "rev-parse", "main"); got != want {
		t.Errorf("shown %s once pushed, the remote has %s", got, want)
	}
}

// The change that waits for its push is not said to be made.
func TestChangesDoNotSayAWaitingChangeWasMade(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	a := mustCreate(t, f.s, "", meta("title", "Alpha"), "a\n")
	file := putPage(a.ID, a.Path, readDisk(t, f.s, a.Path)+"device\n", fromCommit(t, f.s, a.Path))
	during := make(chan string, 1)
	once := false
	f.net.mu.Lock()
	f.net.beforePush = func() {
		if once {
			return
		}
		once = true
		var b bytes.Buffer
		if err := f.s.Changes(context.Background(), ChangesRequest{Change: "chg-1", NoText: true}, &b); err != nil {
			during <- err.Error()
			return
		}
		d, _ := readChanges(&b)
		during <- d.start.Change
	}
	f.net.mu.Unlock()
	res := apply(t, f.s, "chg-1", file)
	if got := <-during; got != "" {
		t.Errorf("said to be made before its push: %q", got)
	}
	if d := changesOf(t, f.s, ChangesRequest{Change: "chg-1"}); d.start.Change != res.Commit {
		t.Errorf("%+v", d.start)
	}
}

// A long answer comes in parts of at most MaxChangesText, in the order of the
// paths; a file larger than a part has one of its own; and together they are
// the space, also when it moves on in between.
func TestChangesInParts(t *testing.T) {
	t.Parallel()
	s := open(t)
	sizes := map[string]int{"a.md": 12 << 20, "b.md": 12 << 20, "c.md": 12 << 20, "d.md": MaxChangesText + 1, "e.md": 10, "z/f.md": 20 << 20, "z/g.csv": 100}
	i := 0
	for p, n := range sizes {
		i++
		text := strings.Repeat("0123456789abcde\n", n/16)
		if strings.HasSuffix(p, ".md") {
			text = pageText(fmt.Sprintf("AAAAAAAAA%d", i), p, text)
		}
		writeRaw(t, s, p, text)
	}
	commitRaw(t, s, "large")
	tip := headOf(t, s)
	var parts [][]string
	got := map[string]string{}
	req := ChangesRequest{}
	left := -1
	for {
		a := changesOf(t, s, req)
		if left >= 0 && a.start.Files != left {
			t.Errorf("%d files are left, not %d", a.start.Files, left)
		}
		left = a.start.Files - a.end.Files
		parts = append(parts, a.paths())
		for p, x := range a.texts {
			got[p] = x
		}
		if a.end.After == "" {
			break
		}
		writeRaw(t, s, "a.md", fmt.Sprintf("changed %d\n", len(parts)))
		commitRaw(t, s, "later")
		req.At, req.After = a.start.Tip, a.end.After
	}
	want := [][]string{{".petalbook/space.yml", "a.md", "b.md"}, {"c.md"}, {"d.md"}, {"e.md", "z/f.md", "z/g.csv"}}
	if !reflect.DeepEqual(parts, want) {
		t.Errorf("%q", parts)
	}
	for p := range sizes {
		if strings.HasSuffix(p, ".md") && blobOf(got[p]) != git(t, s.Root(), "rev-parse", tip+":"+p) {
			t.Errorf("%s is not the text of the first commit", p)
		}
	}
}

// The id of a page is the one in its text, also where the index is asked for it:
// in a long answer, with and without texts.
func TestChangesSayWhosePageItIs(t *testing.T) {
	t.Parallel()
	s := open(t)
	for i := range 230 {
		writeRaw(t, s, fmt.Sprintf("p%03d.md", i), pageText(fmt.Sprintf("%010X", i+1), fmt.Sprintf("P%d", i), "text\n"))
	}
	writeRaw(t, s, "no id.md", "just text\n")
	writeRaw(t, s, "twice.md", pageText("0000000001", "Another", "other text\n"))
	writeRaw(t, s, "the same.md", pageText("0000000002", "P1", "text\n"))
	commitRaw(t, s, "pages")
	want := map[string]string{}
	all := changesOf(t, s, ChangesRequest{})
	for p, text := range all.texts {
		if strings.HasSuffix(p, ".md") {
			want[p] = page.Parse([]byte(text)).Meta().ID()
		}
	}
	if len(want) != 233 {
		t.Fatalf("%d pages", len(want))
	}
	for _, a := range []*told{all, changesOf(t, s, ChangesRequest{NoText: true})} {
		for p, id := range want {
			if got := a.file(p).Page; got != id {
				t.Errorf("%s is said to be %q, its text says %q", p, got, id)
			}
		}
	}
}

// failAfter fails once n bytes were written.
type failAfter struct {
	bytes.Buffer
	n int
}

func (f *failAfter) Write(b []byte) (int, error) {
	if f.Len()+len(b) > f.n {
		k := max(0, f.n-f.Len())
		f.Buffer.Write(b[:k])
		return k, io.ErrClosedPipe
	}
	return f.Buffer.Write(b)
}

// An answer that is cut off anywhere cannot be taken for a whole one.
func TestChangesCutOff(t *testing.T) {
	t.Parallel()
	s := open(t)
	for i := range 5 {
		mustCreate(t, s, "", meta("title", fmt.Sprintf("P%d", i)), lines)
	}
	flushedAt(t, s)
	var whole bytes.Buffer
	if err := s.Changes(context.Background(), ChangesRequest{}, &whole); err != nil {
		t.Fatal(err)
	}
	for n := range whole.Len() {
		if a, err := readChanges(bytes.NewReader(whole.Bytes()[:n])); err == nil || a.end != nil {
			t.Fatalf("%d of %d bytes are a whole answer", n, whole.Len())
		}
	}
	if err := s.Changes(context.Background(), ChangesRequest{}, &failAfter{n: 100}); err == nil {
		t.Error("no error when the device goes away")
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	if err := s.Changes(context.Background(), ChangesRequest{}, io.Discard); !errors.Is(err, ErrClosed) {
		t.Errorf("closed: %v", err)
	}
}

// PETALBOOK_TIMING=1: 1,000 and 10,000 pages, a first copy and 50 commits later.
func TestTimingChanges(t *testing.T) {
	if os.Getenv("PETALBOOK_TIMING") == "" {
		t.Skip("set PETALBOOK_TIMING=1")
	}
	needGit(t)
	for _, total := range []int{1000, 10000} {
		root := t.TempDir()
		at := func(i int) string { return fmt.Sprintf("d%02d/p%d.md", i%40, i) }
		for i := range total {
			p := filepath.Join(root, at(i))
			os.MkdirAll(filepath.Dir(p), 0o755)
			var b strings.Builder
			for k := range 60 {
				fmt.Fprintf(&b, "Line %d of page %d: %x and some words that repeat, as people write.\n", k, i, (i*7919+k*104729)%(1<<31))
			}
			if err := os.WriteFile(p, []byte(pageText(fmt.Sprintf("%010X", i+1), fmt.Sprintf("p%d", i), b.String())), 0o644); err != nil {
				t.Fatal(err)
			}
		}
		git(t, root, "init", "-q", "-b", "main")
		git(t, root, "config", "gc.auto", "0") // the packing below is the only one
		git(t, root, "add", "-A")
		gitO(t, root, "commit", "-qm", "pages")
		git(t, root, "gc", "-q")
		s := openAt(t, root)
		base := flushedAt(t, s)
		for i := range 50 {
			setBody(t, s, fmt.Sprintf("%010X", (i*977)%total+1), func(b string) string { return fmt.Sprintf("edit %d\n", i) + b })
			flushedAt(t, s)
		}
		for name, req := range map[string]ChangesRequest{
			"a first copy": {}, "50 commits later": {Since: base}, "nothing new": {Since: headOf(t, s)}, "ids only": {NoText: true},
			"one also": {Since: base, Also: []string{fmt.Sprintf("%010X", 500)}}, "a change that was not made": {Since: headOf(t, s), Change: "none"},
		} {
			var took []time.Duration
			files, bytesOut, zipped := 0, 0, 0
			for range 5 {
				spent := time.Duration(0)
				files, bytesOut = 0, 0
				for r := req; ; {
					var b bytes.Buffer
					began := time.Now()
					if err := s.Changes(context.Background(), r, &b); err != nil {
						t.Fatal(err)
					}
					spent += time.Since(began) // reading the answer is the device's
					bytesOut += b.Len()
					a, err := readChanges(&b)
					if err != nil {
						t.Fatal(err)
					}
					files += len(a.files)
					if a.end.After == "" {
						break
					}
					r.At, r.After = a.start.Tip, a.end.After
				}
				took = append(took, spent)
			}
			{
				var b, z bytes.Buffer
				if err := s.Changes(context.Background(), req, &b); err != nil {
					t.Fatal(err)
				}
				g := gzip.NewWriter(&z)
				g.Write(b.Bytes())
				g.Close()
				zipped = z.Len()
			}
			slices.Sort(took)
			t.Logf("%d pages, %s: %d files, %d bytes, the first part %d compressed, median %v, worst %v", total, name, files, bytesOut, zipped, took[2], took[4])
		}
	}
}

// Asked for a page by its id, the space lists every file with the id: a device
// takes one it knew, and that is not named, for gone.
func TestChangesListsEveryFileWithAnID(t *testing.T) {
	t.Parallel()
	const id = "N000000001"
	s := open(t)
	writeRaw(t, s, "A.md", titled(id, "A", "a\n"))
	writeRaw(t, s, "B.md", titled(id, "A", "b\n"))
	writeRaw(t, s, "Other.md", titled("N000000002", "Other", "o\n"))
	commitRaw(t, s, "two files, one id")
	s.resyncNow()
	d := changesOf(t, s, ChangesRequest{Since: headOf(t, s), Also: []string{id}})
	if !slices.Equal(d.paths(), []string{"A.md", "B.md"}) || !strings.HasSuffix(d.texts["B.md"], "b\n") {
		t.Errorf("%v %q", d.paths(), d.texts)
	}
	// One that the index still has and the commit does not is not listed.
	git(t, s.Root(), "rm", "-q", "B.md")
	commitRaw(t, s, "one is gone")
	if d := changesOf(t, s, ChangesRequest{Since: headOf(t, s), Also: []string{id}}); !slices.Equal(d.paths(), []string{"A.md"}) {
		t.Error(d.paths())
	}
}
