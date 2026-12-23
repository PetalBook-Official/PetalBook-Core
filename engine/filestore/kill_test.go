package filestore

import (
	"context"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// device is a phone's folder: the pages, what is beside them, and the space that
// is open on it.
type device struct {
	t   testing.TB
	dir string
	st  *Store
	s   *space.Space
	// step is told each step of the store.
	step  func(name string)
	index index.Limits
}

func (d *device) root() string { return filepath.Join(d.dir, "pages") }

func (d *device) options() Options {
	return Options{Root: d.root(), State: filepath.Join(d.dir, "copy"), Unsent: filepath.Join(d.dir, "unsent"), Kept: filepath.Join(d.dir, "kept"),
		Space: "space", Owner: "ann", step: func(name string) error {
			if d.step != nil {
				d.step(name)
			}
			return nil
		}}
}

func newDevice(t testing.TB) *device { return &device{t: t, dir: t.TempDir()} }

func (d *device) start() error {
	d.st = New(d.options())
	s, err := space.Open(space.Options{Root: d.root(), StateDir: filepath.Join(d.dir, "state"), Store: d.st, NoServiceWrites: true, Index: d.index,
		CommitIdle: time.Hour, CommitMax: time.Hour, ResyncInterval: time.Millisecond})
	if err != nil {
		d.st.Close()
		return err
	}
	d.s = s
	return nil
}

func (d *device) open() *device {
	d.t.Helper()
	if err := d.start(); err != nil {
		d.t.Fatal(err)
	}
	d.t.Cleanup(d.close)
	return d
}

func (d *device) close() {
	if d.s != nil {
		if err := d.s.Close(); err != nil {
			d.t.Errorf("close: %v", err)
		}
		d.s = nil
	}
}

// put writes a file as the server has it: before the first opening.
func (d *device) put(p, text string) {
	d.t.Helper()
	file := filepath.Join(d.root(), filepath.FromSlash(p))
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		d.t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(text), 0o644); err != nil {
		d.t.Fatal(err)
	}
}

func pageText(id, title, body string) string {
	return fmt.Sprintf("---\nid: %s\ntitle: %s\ncreated: 2026-01-02\n---\n%s", id, title, body)
}

// files are all files of the space, by path.
func (d *device) files() map[string]string { return filesIn(d.t, d.root()) }

func filesIn(t testing.TB, root string) map[string]string {
	t.Helper()
	out := map[string]string{}
	err := filepath.WalkDir(root, func(file string, e fs.DirEntry, err error) error {
		if err != nil || e.IsDir() {
			return err
		}
		data, err := os.ReadFile(file)
		rel, _ := filepath.Rel(root, file)
		out[filepath.ToSlash(rel)] = string(data)
		return err
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// listed are the files as the store has them, with the text of each.
func (d *device) listed() map[string]string {
	d.t.Helper()
	out := map[string]string{}
	ts, err := d.st.ListTree(context.Background(), "HEAD")
	if err != nil {
		d.t.Fatal(err)
	}
	for _, e := range ts {
		data, _, err := d.st.ReadBlob(context.Background(), "HEAD", e.Path)
		if err != nil {
			d.t.Fatalf("%s: %v", e.Path, err)
		}
		out[e.Path] = string(data)
	}
	return out
}

func (d *device) unsent() string {
	d.t.Helper()
	ps, err := d.st.Unsent(context.Background())
	if err != nil {
		d.t.Fatal(err)
	}
	return strings.Join(ps, " ")
}

func same(a, b map[string]string) error {
	for p, x := range a {
		if y, ok := b[p]; !ok {
			return fmt.Errorf("%s is missing", p)
		} else if x != y {
			return fmt.Errorf("%s holds %.60q, not %.60q", p, y, x)
		}
	}
	for p := range b {
		if _, ok := a[p]; !ok {
			return fmt.Errorf("%s should not be there", p)
		}
	}
	return nil
}

// copyTo is the folder as a stop at this moment leaves it, but for what SQLite
// shares between processes: Windows does not let it be read, and SQLite makes it
// anew.
func (d *device) copyTo(dir string) *device {
	d.t.Helper()
	err := filepath.WalkDir(d.dir, func(file string, e fs.DirEntry, err error) error {
		if err != nil || strings.HasSuffix(file, "-shm") {
			return err
		}
		rel, err := filepath.Rel(d.dir, file)
		if err != nil {
			return err
		}
		if e.IsDir() {
			return os.MkdirAll(filepath.Join(dir, rel), 0o755)
		}
		data, err := os.ReadFile(file)
		if err != nil {
			return err
		}
		return os.WriteFile(filepath.Join(dir, rel), data, 0o644)
	})
	if err != nil {
		d.t.Fatal(err)
	}
	return &device{t: d.t, dir: dir}
}

const (
	idA = "0A0A0A0A0A"
	idB = "0B0B0B0B0B"
	idC = "0C0C0C0C0C"
	idD = "0D0D0D0D0D"
)

// seeded has four pages of the server's, two of them in a folder, and a change
// that is not sent.
func seeded(t testing.TB) *device {
	d := newDevice(t)
	d.put("Alder.md", pageText(idA, "Alder", "alder\n"))
	d.put("Birch.md", pageText(idB, "Birch", "birch\n"))
	d.put("Wood/Cedar.md", pageText(idC, "Cedar", "cedar\n"))
	d.put("Wood/Dogwood.md", pageText(idD, "Dogwood", "dogwood\n"))
	d.put("Wood/notes.txt", "of the server\n")
	return d
}

func body(text string) func(page.Meta, string) (page.Meta, string, error) {
	return func(m page.Meta, _ string) (page.Meta, string, error) { return m, text, nil }
}

func update(d *device, id string, f func(page.Meta, string) (page.Meta, string, error)) error {
	p, err := d.s.Get(id)
	if err != nil {
		return err
	}
	_, err = d.s.Update(space.Author{}, id, p.Rev, f)
	return err
}

type change struct {
	name          string
	before, after func(d *device) error
	unsent        string
}

var changes = []change{
	{name: "edit", after: func(d *device) error { return update(d, idA, body("alder, by the river\n")) }, unsent: "Alder.md"},
	{name: "edit again", before: func(d *device) error { return update(d, idA, body("first\n")) },
		after: func(d *device) error { return update(d, idA, body("second\n")) }, unsent: "Alder.md"},
	{name: "edit back", before: func(d *device) error { return update(d, idA, body("first\n")) },
		after: func(d *device) error { return update(d, idA, body("alder\n")) }},
	{name: "create", after: func(d *device) error {
		_, err := d.s.Create(space.Author{}, space.CreateInput{Folder: "Wood", Meta: page.Meta{{Key: "title", Value: "Elm"}}, Body: "elm\n"})
		return err
	}, unsent: "Wood/Elm.md"},
	{name: "delete", after: func(d *device) error { return d.s.Delete(space.Author{}, idB) }, unsent: "Birch.md"},
	{name: "delete an edited one", before: func(d *device) error { return update(d, idB, body("first\n")) },
		after: func(d *device) error { return d.s.Delete(space.Author{}, idB) }, unsent: "Birch.md"},
	{name: "rename", after: func(d *device) error {
		return update(d, idA, func(m page.Meta, _ string) (page.Meta, string, error) {
			m = slices.Clone(m)
			for i := range m {
				if m[i].Key == "title" {
					m[i].Value = "Alder tree"
				}
			}
			return m, "alder tree\n", nil
		})
	}, unsent: "Alder tree.md"},
	{name: "move", after: func(d *device) error { _, err := d.s.Move(space.Author{}, idA, "Wood"); return err }, unsent: "Wood/Alder.md"},
	{name: "move a folder", before: func(d *device) error { return update(d, idC, body("cedar here\n")) },
		after:  func(d *device) error { _, err := d.s.MoveFolder(space.Author{}, "Wood", "Forest"); return err },
		unsent: "Forest/Cedar.md Forest/Dogwood.md Forest/notes.txt Wood/notes.txt"},
	{name: "delete a folder", after: func(d *device) error { _, err := d.s.DeleteFolder(space.Author{}, "Wood", true); return err },
		unsent: "Wood/Cedar.md Wood/Dogwood.md"},
}

// A stop of the process at any step of a change leaves the change to be finished
// at the next start, whole, from the moment the journal has it; and so does a
// stop while the start finishes it.
func TestAStopAtAnyStepOfAChange(t *testing.T) {
	t.Parallel()
	if testing.Short() {
		t.Skip("hundreds of starts")
	}
	for _, c := range changes {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d := seeded(t).open()
			if c.before != nil {
				if err := c.before(d); err != nil {
					t.Fatal(err)
				}
			}
			var kills []*device
			var names []string
			at := t.TempDir()
			d.step = func(name string) {
				kills = append(kills, d.copyTo(filepath.Join(at, fmt.Sprint(len(kills)))))
				names = append(names, name)
			}
			if err := c.after(d); err != nil {
				t.Fatal(err)
			}
			d.step("answered")
			d.step = nil
			want, unsent := d.files(), d.unsent()
			if unsent != c.unsent {
				t.Fatalf("not sent: %q, not %q", unsent, c.unsent)
			}
			if err := same(want, d.listed()); err != nil {
				t.Fatalf("the store says otherwise: %v", err)
			}
			for i, k := range kills {
				// A change can be more than one transaction (a new text, then the
				// name): the stop leaves the one it came in, whole.
				want, unsent := want, unsent
				if next := slices.Index(names[i+1:], "journaled"); next >= 0 {
					want, unsent = filesIn(t, kills[i+next].root()), "?"
				}
				for _, cut := range cuts(d, k, names[i], c) {
					cut.check(fmt.Sprintf("%d %s", i, names[i]), want, unsent, cut.what == "killed")
				}
			}
			t.Logf("%d stops: %s", len(kills), strings.Join(names, ", "))
		})
	}
}

// cut is a stop, and what a power cut took with it.
type cut struct {
	*device
	what string
}

// cuts are the stop at k as a killed process leaves it, and as a power cut may:
// a file of the space that was written, and whose name is not known to be on the
// disk, is as it was before, not there, empty, or something else.
func cuts(d, k *device, _ string, _ change) []cut {
	out := []cut{{k, "killed"}}
	now, before := filesIn(d.t, k.root()), filesIn(d.t, filepath.Join(filepath.Dir(k.dir), "0", "pages"))
	var differ []string
	for p, x := range now {
		if before[p] != x {
			differ = append(differ, p)
		}
	}
	for p := range before {
		if _, ok := now[p]; !ok {
			differ = append(differ, p)
		}
	}
	if len(differ) == 0 {
		return out
	}
	for _, what := range []string{"names lost", "files lost", "files empty", "files torn"} {
		c := k.copyTo(k.dir + " " + what)
		for _, p := range differ {
			file := filepath.Join(c.root(), filepath.FromSlash(p))
			was, had := before[p]
			_, has := now[p]
			switch {
			case what == "names lost" && had:
				c.put(p, was)
			case what == "names lost" || what == "files lost":
				os.Remove(file)
			case has && what == "files empty":
				c.put(p, "")
			case has:
				c.put(p, strings.Repeat("\x00", len(now[p])))
			}
		}
		out = append(out, cut{c, what})
	}
	return out
}

// check starts the space again after the stop. again has the start stopped too,
// at each of its steps.
func (c cut) check(at string, want map[string]string, unsent string, again bool) {
	t := c.t
	t.Helper()
	where := at + ", " + c.what
	var kills []*device
	if again {
		c.step = func(string) { kills = append(kills, c.copyTo(fmt.Sprintf("%s again %d", c.dir, len(kills)))) }
	}
	if err := c.start(); err != nil {
		t.Errorf("%s: the space does not open: %v", where, err)
		return
	}
	c.step = nil
	if err := same(want, c.files()); err != nil {
		t.Errorf("%s: %v", where, err)
	}
	if err := same(want, c.listed()); err != nil {
		t.Errorf("%s: in the store: %v", where, err)
	}
	if got := c.unsent(); unsent != "?" && got != unsent {
		t.Errorf("%s: not sent: %q, not %q", where, got, unsent)
	}
	// It goes on: the next change is made, and stands after another start.
	if _, err := c.s.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Next"}}, Body: "next\n"}); err != nil {
		t.Errorf("%s: the next change: %v", where, err)
	}
	c.close()
	if left, _ := filepath.Glob(filepath.Join(c.dir, "unsent", "*"+newExt)); len(left) > 0 {
		t.Errorf("%s: left over: %v", where, left)
	}
	for i, k := range kills {
		cut{k, c.what}.check(fmt.Sprintf("%s, stopped again at %d", at, i), want, unsent, false)
	}
}
