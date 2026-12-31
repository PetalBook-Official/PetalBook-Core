package filestore

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

const (
	idE = "0E0E0E0E0E"
	idF = "0F0F0F0F0F"
)

func commit(n int) string { return fmt.Sprintf("%040x", n) }

// has is a page or a settings file as the server sends it.
func has(p, text string) File {
	return File{Path: p, Page: page.Parse([]byte(text)).Meta().ID(), Mode: modeFile, Blob: gitstore.BlobID([]byte(text)), Size: int64(len(text)), Text: []byte(text)}
}

func goneFrom(p string) File { return File{Path: p, Deleted: true} }

func allOf(files map[string]string) (out []File) {
	for _, p := range slices.Sorted(maps.Keys(files)) {
		out = append(out, has(p, files[p]))
	}
	return out
}

func reading(files []File, next string) func(func(File) error) (string, error) {
	return func(put func(File) error) (string, error) {
		for _, f := range files {
			if err := put(f); err != nil {
				return "", err
			}
		}
		return next, nil
	}
}

func (d *device) receive(to, since string, files ...File) {
	d.t.Helper()
	if err := d.st.Receive(context.Background(), Part{Commit: to, Since: since, Read: reading(files, "")}); err != nil {
		d.t.Fatal(err)
	}
}

func (d *device) takeIn(leave ...string) {
	d.t.Helper()
	if _, _, err := d.s.TakeIn(context.Background(), func(id string) bool { return slices.Contains(leave, id) }); err != nil {
		d.t.Fatal(err)
	}
}

func (d *device) coming() Coming {
	d.t.Helper()
	c, err := d.st.Coming(context.Background())
	if err != nil {
		d.t.Fatal(err)
	}
	return c
}

// waiting are the paths of what waits, "-" before one that is gone.
func (d *device) waiting() string {
	d.t.Helper()
	ws, err := d.st.Waiting(context.Background())
	if err != nil {
		d.t.Fatal(err)
	}
	var out []string
	for _, w := range ws {
		p := w.Path
		if w.Deleted {
			p = "-" + p
		} else if _, err := d.st.ReadBlobsByID(context.Background(), []string{w.Blob}); err != nil {
			d.t.Errorf("the server's text of %s: %v", p, err)
		}
		if w.Blocked {
			p += "!"
		}
		out = append(out, p)
	}
	return strings.Join(out, " ")
}

// is fails unless the folder, the store and the index have these files.
func (d *device) is(want map[string]string) {
	d.t.Helper()
	if err := same(want, d.files()); err != nil {
		d.t.Fatal(err)
	}
	listed := d.listed()
	delete(listed, "Wood/oak.png") // which has no content here
	if err := same(want, listed); err != nil {
		d.t.Fatalf("in the store: %v", err)
	}
	for p, text := range want {
		id := page.Parse([]byte(text)).Meta().ID()
		if !isPage(p) || id == "" {
			continue
		}
		if got, err := d.s.Get(id); err != nil || got.Path != p {
			d.t.Fatalf("in the index: %s is at %q, not %s: %v", id, got.Path, p, err)
		}
	}
	if err := d.moveNoted(); err != nil {
		d.t.Fatal(err)
	}
}

// moveNoted fails when a batch is said to be under way.
func (d *device) moveNoted() error {
	m, err := noted(context.Background(), d.st.db)
	if err == nil && len(m) > 0 {
		err = fmt.Errorf("a batch is noted: %v", m)
	}
	return err
}

var seeds = map[string]string{
	"Alder.md": pageText(idA, "Alder", "alder\n"), "Birch.md": pageText(idB, "Birch", "birch\n"),
	"Wood/Cedar.md": pageText(idC, "Cedar", "cedar\n"), "Wood/Dogwood.md": pageText(idD, "Dogwood", "dogwood\n"),
}

// copied is an open space that has all of seeds, as of commit 1.
func copied(t testing.TB, more ...func(*Options)) *device {
	t.Helper()
	return copiedOf(t, seeds, more...)
}

func copiedOf(t testing.TB, files map[string]string, more ...func(*Options)) *device {
	t.Helper()
	d := newDevice(t)
	d.more = more
	d.open()
	d.receive(commit(1), "", allOf(files)...)
	d.takeIn()
	if c := d.coming(); !reflect.DeepEqual(c, (Coming{Tip: commit(1)})) {
		t.Fatalf("%+v", c)
	}
	return d
}

func with(files map[string]string, more ...string) map[string]string {
	out := maps.Clone(files)
	for i := 0; i < len(more); i += 2 {
		if more[i+1] == "" {
			delete(out, more[i])
		} else {
			out[more[i]] = more[i+1]
		}
	}
	return out
}

func TestTakingIn(t *testing.T) {
	t.Parallel()
	a, b, c := seeds["Alder.md"], seeds["Birch.md"], seeds["Wood/Cedar.md"]
	a2, b2 := pageText(idA, "Alder", "alder two\n"), pageText(idB, "Birch", "birch two\n")
	e := pageText(idE, "Elm", "elm\n")
	for _, c := range []struct {
		name    string
		before  func(t *testing.T, d *device)
		files   []File
		leave   string
		want    map[string]string
		waiting string
	}{
		{name: "an edit", files: []File{has("Alder.md", a2)}, want: with(seeds, "Alder.md", a2)},
		{name: "a new page", files: []File{has("New/Elm.md", e)}, want: with(seeds, "New/Elm.md", e)},
		{name: "a deletion", files: []File{goneFrom("Alder.md")}, want: with(seeds, "Alder.md", "")},
		{name: "a move", files: []File{goneFrom("Alder.md"), has("Wood/Alder.md", a2)}, want: with(seeds, "Alder.md", "", "Wood/Alder.md", a2)},
		{name: "two that change places", files: []File{has("Alder.md", b), has("Birch.md", a)}, want: with(seeds, "Alder.md", b, "Birch.md", a)},
		{name: "one in the place of another", files: []File{has("Alder.md", b2), goneFrom("Birch.md")}, want: with(seeds, "Alder.md", b2, "Birch.md", "")},
		{name: "a new page in the place of another", files: []File{has("Alder.md", e)}, want: with(seeds, "Alder.md", e)},
		{name: "a folder in the place of a page", files: []File{goneFrom("Alder.md"), has("Alder.md/Elm.md", e)}, want: with(seeds, "Alder.md", "", "Alder.md/Elm.md", e)},
		{name: "a folder that moves", files: []File{goneFrom("Wood/Cedar.md"), goneFrom("Wood/Dogwood.md"), has("Forest/Cedar.md", c), has("Forest/Dogwood.md", seeds["Wood/Dogwood.md"])},
			want: with(seeds, "Wood/Cedar.md", "", "Wood/Dogwood.md", "", "Forest/Cedar.md", c, "Forest/Dogwood.md", seeds["Wood/Dogwood.md"])},
		{name: "a page that is nowhere", files: []File{{Page: idA, Deleted: true}}, want: with(seeds, "Alder.md", "")},
		{name: "one that is not known", files: []File{goneFrom("Nothing.md"), {Page: idE, Deleted: true}}, want: seeds},
		{name: "a file that is only listed", files: []File{{Path: "Wood/oak.png", Mode: modeFile, Blob: gitstore.BlobID([]byte("png")), Size: 3}}, want: seeds},

		{name: "an edit of an edited page", before: edited, files: []File{has("Alder.md", a2)}, want: with(seeds, "Alder.md", pageText(idA, "Alder", "mine\n")), waiting: "Alder.md"},
		{name: "a deletion of an edited page", before: edited, files: []File{goneFrom("Alder.md")}, want: with(seeds, "Alder.md", pageText(idA, "Alder", "mine\n")), waiting: "-Alder.md"},
		{name: "a move of an edited page", before: edited, files: []File{goneFrom("Alder.md"), has("Wood/Alder.md", a2)},
			want: with(seeds, "Alder.md", pageText(idA, "Alder", "mine\n")), waiting: "Wood/Alder.md"},
		{name: "a page in the place of an edited one", before: edited, files: []File{has("Alder.md", b), goneFrom("Birch.md")},
			want: with(seeds, "Alder.md", pageText(idA, "Alder", "mine\n")), waiting: "-Alder.md Alder.md!"},
		{name: "an edit of a deleted page", before: func(t *testing.T, d *device) {
			if err := d.s.Delete(space.Author{}, idA); err != nil {
				t.Fatal(err)
			}
		}, files: []File{has("Alder.md", a2)}, want: with(seeds, "Alder.md", ""), waiting: "Alder.md"},
		{name: "an edit of a page with a draft", leave: idA, files: []File{has("Alder.md", a2), has("Birch.md", b2)}, want: with(seeds, "Birch.md", b2), waiting: "Alder.md"},
		{name: "one with a draft in the place of another", leave: idE, files: []File{has("Alder.md", e)}, want: seeds, waiting: "-Alder.md Alder.md"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d := copied(t)
			if c.before != nil {
				c.before(t, d)
			}
			unsent := d.unsent()
			d.receive(commit(2), commit(1), c.files...)
			d.takeIn(c.leave)
			d.is(c.want)
			if got := d.waiting(); got != c.waiting {
				t.Errorf("waiting: %q, not %q", got, c.waiting)
			}
			if got := d.unsent(); got != unsent {
				t.Errorf("not sent: %q, not %q", got, unsent)
			}
			if got := d.coming(); !reflect.DeepEqual(got, (Coming{Tip: commit(2)})) {
				t.Errorf("%+v", got)
			}
			// The same at the next start, with nothing to put right.
			d.close()
			d.open()
			d.is(c.want)
			// A set of every file finds nothing else.
			d.receive(commit(2), "", allOf(server(seeds, c.files))...)
			d.takeIn(c.leave)
			d.is(c.want)
			if got := d.waiting(); got != c.waiting {
				t.Errorf("waiting after a whole set: %q, not %q", got, c.waiting)
			}
			// Nothing was moved aside.
			if es, _ := os.ReadDir(filepath.Join(d.dir, "kept")); len(es) > 0 {
				t.Errorf("%v was moved aside", es)
			}
		})
	}
}

func edited(t *testing.T, d *device) { mustUpdate(t, d, idA, "mine\n") }

// server is what the server has after a set.
func server(files map[string]string, set []File) map[string]string {
	out := maps.Clone(files)
	for _, f := range set {
		if f.Deleted && f.Path == "" {
			for p, text := range files {
				if strings.Contains(text, f.Page) {
					delete(out, p)
				}
			}
		} else if f.Deleted {
			delete(out, f.Path)
		}
	}
	for _, f := range set {
		if f.Text != nil {
			out[f.Path] = string(f.Text)
		}
	}
	return out
}

// What waited comes when its reason has ended: at the next TakeIn, without
// anything being received.
func TestWhatWaitedComes(t *testing.T) {
	t.Parallel()
	d := copied(t)
	a2 := pageText(idA, "Alder", "alder two\n")
	d.receive(commit(2), commit(1), has("Alder.md", a2), goneFrom("Birch.md"))
	d.takeIn(idA, idB)
	d.is(seeds)
	if got := d.waiting(); got != "Alder.md -Birch.md" {
		t.Fatal(got)
	}
	mustUpdate(t, d, idB, "edited\n")
	d.takeIn()
	want := with(seeds, "Alder.md", a2, "Birch.md", pageText(idB, "Birch", "edited\n"))
	d.is(want)
	if got := d.waiting(); got != "-Birch.md" {
		t.Fatal(got)
	}
	mustUpdate(t, d, idB, "birch\n") // as it was: nothing is unsent
	d.takeIn()
	d.is(with(want, "Birch.md", ""))
	if got := d.waiting(); got != "" {
		t.Fatal(got)
	}
}

// Without a newer text of the server's the one that waited is not kept.
func TestTheServerTakesAnEditBack(t *testing.T) {
	t.Parallel()
	d := copied(t)
	edited(t, d)
	d.receive(commit(2), commit(1), has("Alder.md", pageText(idA, "Alder", "alder two\n")))
	d.takeIn()
	d.receive(commit(3), commit(2), has("Alder.md", seeds["Alder.md"]))
	d.takeIn()
	if got := d.waiting(); got != "" {
		t.Fatal(got)
	}
	if got := d.unsent(); got != "Alder.md" {
		t.Fatal(got)
	}
}

// Names the disk takes for one: the first is there, the other waits and says so,
// and one that is only written otherwise now is written so.
func TestNamesTheDiskTakesForOne(t *testing.T) {
	t.Parallel()
	folds := func(o *Options) { o.fold = page.NameKey }
	const composed, apart = "Caf\u00e9.md", "Cafe\u0301.md"
	e, f := pageText(idE, "E", "e\n"), pageText(idF, "F", "f\n")
	for _, c := range []struct {
		name    string
		before  func(t *testing.T, d *device)
		files   []File
		want    map[string]string
		waiting string
	}{
		{name: "case", files: []File{has("Foo.md", e), has("foo.md", f)}, want: with(seeds, "Foo.md", e), waiting: "foo.md!"},
		{name: "composed", files: []File{has(apart, e), has(composed, f)}, want: with(seeds, apart, e), waiting: composed + "!"},
		{name: "one that is here", files: []File{has("alder.md", e)}, want: seeds, waiting: "alder.md!"},
		{name: "a folder", files: []File{has("wood/Elm.md", e)}, want: seeds, waiting: "wood/Elm.md!"},
		{name: "another case", files: []File{goneFrom("Alder.md"), has("alder.md", seeds["Alder.md"])}, want: with(seeds, "Alder.md", "", "alder.md", seeds["Alder.md"])},
		{name: "a folder in another case", files: []File{goneFrom("Wood/Cedar.md"), goneFrom("Wood/Dogwood.md"), has("wood/Cedar.md", seeds["Wood/Cedar.md"]), has("wood/Dogwood.md", seeds["Wood/Dogwood.md"])},
			want: with(seeds, "Wood/Cedar.md", "", "Wood/Dogwood.md", "", "wood/Cedar.md", seeds["Wood/Cedar.md"], "wood/Dogwood.md", seeds["Wood/Dogwood.md"])},
		{name: "a folder in another case with an edited page", before: func(t *testing.T, d *device) { mustUpdate(t, d, idC, "mine\n") },
			files:   []File{goneFrom("Wood/Cedar.md"), goneFrom("Wood/Dogwood.md"), has("wood/Cedar.md", seeds["Wood/Cedar.md"]), has("wood/Dogwood.md", seeds["Wood/Dogwood.md"])},
			want:    with(seeds, "Wood/Cedar.md", pageText(idC, "Cedar", "mine\n")),
			waiting: "wood/Cedar.md wood/Dogwood.md!"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d := copied(t, folds)
			if c.before != nil {
				c.before(t, d)
			}
			d.receive(commit(2), commit(1), c.files...)
			d.takeIn()
			d.is(c.want)
			if got := d.waiting(); got != c.waiting {
				t.Fatalf("waiting: %q, not %q", got, c.waiting)
			}
			d.close()
			d.open()
			d.is(c.want)
		})
	}
	t.Run("the first goes", func(t *testing.T) {
		t.Parallel()
		d := copied(t, folds)
		d.receive(commit(2), commit(1), has("Foo.md", e), has("foo.md", f))
		d.takeIn()
		d.receive(commit(3), commit(2), goneFrom("Foo.md"))
		d.takeIn()
		d.is(with(seeds, "foo.md", f))
		if got := d.waiting(); got != "" {
			t.Fatal(got)
		}
	})
}

// What cannot be a file here is listed as waiting, and the rest comes.
func TestNamesThatCannotBeHere(t *testing.T) {
	t.Parallel()
	d := copied(t)
	e := pageText(idE, "Elm", "elm\n")
	d.receive(commit(2), commit(1), has("Elm.md", e), has(strings.Repeat("long/", 200)+"x.md", "y\n"))
	d.takeIn()
	d.is(with(seeds, "Elm.md", e))
	if got := d.waiting(); got != strings.Repeat("long/", 200)+"x.md!" {
		t.Fatal(got)
	}
	err := d.st.Receive(context.Background(), Part{Commit: commit(3), Since: commit(2), Read: reading([]File{has("../Elm.md", e)}, "")})
	if !errors.Is(err, ErrBytes) {
		t.Fatal(err)
	}
	if _, err := os.Lstat(filepath.Join(d.dir, "Elm.md")); err == nil {
		t.Fatal("written outside")
	}
}

// Settings come like pages, and the space reads them.
func TestSettingsComeToo(t *testing.T) {
	t.Parallel()
	d := copied(t)
	const p = ".petalbook/types/book.yaml"
	d.receive(commit(2), commit(1), has(p, "name: Book\n"), has("Empty/.gitkeep", ""))
	d.takeIn()
	want := with(seeds, p, "name: Book\n")
	want["Empty/.gitkeep"] = ""
	d.is(want)
}

// A file nobody knows is not written over.
func TestAnUnknownFileIsNotWrittenOver(t *testing.T) {
	t.Parallel()
	d := copied(t)
	d.put("Elm.md", "of nobody\n")
	e := pageText(idE, "Elm", "elm\n")
	d.receive(commit(2), commit(1), has("Elm.md", e))
	d.takeIn()
	d.is(with(seeds, "Elm.md", e))
	found := false
	for _, text := range filesIn(t, filepath.Join(d.dir, "kept")) {
		found = found || text == "of nobody\n"
	}
	if !found {
		t.Fatal("it is gone")
	}
}

// What a set may not be, and what one that was cut off leaves: nothing.
func TestWhatIsNotReceived(t *testing.T) {
	t.Parallel()
	d := copied(t)
	ctx := context.Background()
	bad := has("Alder.md", "text\n")
	bad.Text = []byte("txet\n")
	cut := errors.New("the line was cut")
	for _, c := range []struct {
		name string
		p    Part
		want error
	}{
		{"another text", Part{Commit: commit(2), Since: commit(1), Read: reading([]File{has("Elm.md", "elm\n"), bad}, "")}, ErrBytes},
		{"another beginning", Part{Commit: commit(3), Since: commit(2), Read: reading(nil, "")}, ErrPart},
		{"a later part first", Part{Commit: commit(3), Since: commit(1), After: "B", Read: reading(nil, "")}, ErrPart},
		{"cut off", Part{Commit: commit(2), Since: commit(1), Read: func(put func(File) error) (string, error) {
			for i := range 300 {
				if err := put(has(fmt.Sprintf("Page %d.md", i), fmt.Sprintf("page %d\n", i))); err != nil {
					return "", err
				}
			}
			return "", cut
		}}, cut},
	} {
		if err := d.st.Receive(ctx, c.p); !errors.Is(err, c.want) {
			t.Fatalf("%s: %v", c.name, err)
		}
		d.takeIn()
		d.is(seeds)
		if got := d.coming(); got.Tip != commit(1) || got.Whole {
			t.Fatalf("%s: %+v", c.name, got)
		}
	}
	// A text that is missing is asked for, and the set goes on with it.
	a2 := has("Alder.md", pageText(idA, "Alder", "alder two\n"))
	short := a2
	short.Text = nil
	d.receive(commit(2), commit(1), short)
	_, _, err := d.s.TakeIn(ctx, nil)
	var need *NeedTextError
	if !errors.As(err, &need) || !slices.Equal(need.Pages, []string{idA}) {
		t.Fatal(err)
	}
	d.is(seeds)
	mustUpdate(t, d, idB, "saved in between\n")
	if err := d.st.Receive(ctx, Part{Commit: commit(2), More: true, Read: reading([]File{a2}, "")}); err != nil {
		t.Fatal(err)
	}
	d.takeIn()
	d.is(with(seeds, "Alder.md", string(a2.Text), "Birch.md", pageText(idB, "Birch", "saved in between\n")))
}

// A save on a text that the server replaced meanwhile is merged with the new one.
func TestASaveOnAReplacedText(t *testing.T) {
	t.Parallel()
	text := func(first, last string) string {
		return first + "\n\n" + strings.Repeat("between\n\n", 10) + last + "\n"
	}
	d := newDevice(t).open()
	d.receive(commit(1), "", has("Alder.md", pageText(idA, "Alder", text("first", "last"))))
	d.takeIn()
	open, err := d.s.Get(idA)
	if err != nil {
		t.Fatal(err)
	}
	d.receive(commit(2), commit(1), has("Alder.md", pageText(idA, "Alder", text("first", "last, of the server"))))
	d.takeIn()
	d.close() // nothing is known from before
	d.open()
	got, err := d.s.Save(space.Author{}, idA, open.Rev, open.Meta, text("first, of mine", "last"))
	if err != nil {
		t.Fatal(err)
	}
	if want := text("first, of mine", "last, of the server"); got.Body != want {
		t.Fatalf("%q", got.Body)
	}
	// It is not kept for ever.
	d.now = func() time.Time { return time.Now().Add(keepReplaced + time.Hour) }
	d.close()
	d.open()
	d.receive(commit(3), commit(2), has("Birch.md", seeds["Birch.md"]))
	d.takeIn()
	if m, err := d.st.BlobSizes(context.Background(), []string{open.Rev}); err != nil || len(m) > 0 {
		t.Fatal(m, err)
	}
}

// Without the database what the server has is not known for certain: only a set
// of every file is taken, and it needs no text that is here.
func TestAfterTheDatabaseWasLost(t *testing.T) {
	t.Parallel()
	d := copied(t)
	edited(t, d)
	d.close()
	if err := os.Remove(filepath.Join(d.dir, "copy", dbFile)); err != nil {
		t.Fatal(err)
	}
	d.open()
	if c := d.coming(); !c.Unsure || c.Tip != "" {
		t.Fatalf("%+v", c)
	}
	if err := d.st.Receive(context.Background(), Part{Commit: commit(2), Since: commit(1), Read: reading(nil, "")}); !errors.Is(err, ErrUnsure) {
		t.Fatal(err)
	}
	b2 := pageText(idB, "Birch", "birch two\n")
	files := allOf(with(seeds, "Birch.md", b2, "Wood/Dogwood.md", ""))
	for i := range files {
		if files[i].Path != "Birch.md" {
			files[i].Text = nil
		}
	}
	d.receive(commit(2), "", files...)
	d.takeIn()
	d.is(with(seeds, "Birch.md", b2, "Wood/Dogwood.md", "", "Alder.md", pageText(idA, "Alder", "mine\n")))
	if c := d.coming(); !reflect.DeepEqual(c, (Coming{Tip: commit(2)})) {
		t.Fatalf("%+v", c)
	}
}
