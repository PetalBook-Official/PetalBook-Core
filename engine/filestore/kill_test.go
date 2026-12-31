package filestore

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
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
	step func(name string)
	// fail, when set, has a step fail.
	fail func(name string) error
	// more changes the options, and now is the time.
	more []func(*Options)
	now  func() time.Time
	// own has the store own the space (NewOwn), and is it once open.
	own   bool
	owner *Own
}

func (d *device) root() string { return filepath.Join(d.dir, "pages") }

func (d *device) options() Options {
	o := Options{Root: d.root(), State: filepath.Join(d.dir, "copy"), Unsent: filepath.Join(d.dir, "unsent"), Kept: filepath.Join(d.dir, "kept"),
		Space: "space", Owner: "ann", step: func(name string) error {
			if d.step != nil {
				d.step(name)
			}
			if d.fail != nil {
				return d.fail(name)
			}
			return nil
		}}
	o.Now = d.now
	for _, f := range d.more {
		f(&o)
	}
	return o
}

func newDevice(t testing.TB) *device { return &device{t: t, dir: t.TempDir()} }

func (d *device) start() error {
	var st gitstore.Store
	if d.own {
		d.owner = NewOwn(d.options())
		d.st, st = d.owner.s, d.owner
	} else {
		d.st = New(d.options())
		st = d.st
	}
	s, err := space.Open(space.Options{Root: d.root(), StateDir: filepath.Join(d.dir, "state"), Store: st, NoServiceWrites: true, Index: PhoneIndex,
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

// kept are the files that were moved aside.
func (d *device) kept() map[string]string {
	dir := filepath.Join(d.dir, "kept")
	if _, err := os.Lstat(dir); errors.Is(err, fs.ErrNotExist) {
		return nil
	}
	return filesIn(d.t, dir)
}

func filesIn(t testing.TB, root string) map[string]string {
	t.Helper()
	out := map[string]string{}
	err := filepath.WalkDir(root, func(file string, e fs.DirEntry, err error) error {
		if err == nil && e.IsDir() && e.Name() == ".git" {
			return filepath.SkipDir // the server's: Git may be at work there
		}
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
		if err != nil && !errors.Is(err, gitstore.ErrMissing) {
			d.t.Fatalf("%s: %v", e.Path, err)
		}
		out[e.Path] = string(data)
	}
	return out
}

// unsent is what is not sent; of an owner, which sends nothing, it is the
// versions there are, so that a stop has to leave exactly those too.
func (d *device) unsent() string {
	d.t.Helper()
	if d.own {
		return strings.Join(d.recorded(), ", ")
	}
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
	return &device{t: d.t, dir: dir, own: d.own}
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
	seed          func(d *device) // before the first opening
	before, after func(d *device) error
	unsent        string
	// orNone: a stop before the answer may leave nothing of it (an attachment is
	// not in the journal).
	orNone bool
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

// A stop at any moment of a change, of the process or of the power, leaves the
// change to be finished at the next start, whole, from the moment the journal has
// it; and so does a stop while the start finishes it. Once its records are placed
// the change is in them alone: the journal can be lost.
func TestAStopAtAnyStepOfAChange(t *testing.T) {
	t.Parallel()
	if testing.Short() {
		t.Skip("thousands of starts")
	}
	skipWithoutADisk(t)
	testStops(t, changes, seeded)
}

// The same for a store that owns its space: each stop leaves the pages and exactly
// one version of each that the change was of.
func TestAStopAtAnyStepOfAnOwnersChange(t *testing.T) {
	t.Parallel()
	if testing.Short() {
		t.Skip("thousands of starts")
	}
	skipWithoutADisk(t)
	testStops(t, slices.Concat(changes, ownChanges), ownSeeded)
}

func testStops(t *testing.T, changes []change, seeded func(testing.TB) *device) {
	const journal = "flushed state/pending.journal"
	for _, c := range changes {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d := seeded(t)
			if c.seed != nil {
				c.seed(d)
			}
			d.open()
			if c.before != nil {
				if err := c.before(d); err != nil {
					t.Fatal(err)
				}
			}
			was := outcome{d.files(), d.unsent()}
			r := d.record()
			if err := c.after(d); err != nil {
				t.Fatal(err)
			}
			d.step("answered")
			stops := r.end()
			want, unsent := d.files(), d.unsent()
			if d.own {
				if err := same(want, d.lastVersions()); err != nil {
					t.Fatalf("the newest versions: %v", err)
				}
			} else if unsent != c.unsent {
				t.Fatalf("not sent: %q, not %q", unsent, c.unsent)
			}
			if err := same(want, d.listed()); err != nil {
				t.Fatalf("the store says otherwise: %v", err)
			}
			// All of it is on the disk at the answer: what was removed too.
			for _, p := range stops[len(stops)-1].files.unflushed() {
				if strings.HasPrefix(p, "pages/assets/") && strings.HasSuffix(p, "/ (that it is gone)") {
					continue // an empty folder
				}
				t.Errorf("answered, and not on the disk: %s", p)
			}
			first := slices.IndexFunc(stops, func(s stop) bool { return s.name == "journaled" })
			n, placed, tried := 0, false, map[string]bool{}
			for i, s := range stops {
				if i < first {
					continue // nobody has it yet
				}
				switch s.name {
				case "journaled":
					placed = false
				case "records placed":
					placed = true
				}
				// A change can be more than one transaction (a new text, then the
				// name): the stop leaves the one it came in, whole.
				wants := []outcome{{want, unsent}}
				if next := slices.IndexFunc(stops[i+1:], func(s stop) bool { return s.name == "journaled" }); next >= 0 {
					// As the first left it: the second takes names before it is
					// journaled.
					end := i + 1 + next
					for end > first && stops[end].name != "records ended" {
						end--
					}
					between := map[string]string{}
					for rel, f := range stops[end].files.names {
						if p, ok := strings.CutPrefix(rel, "pages/"); ok && p != "" && !strings.HasSuffix(p, "/") {
							between[p] = string(f.now)
						}
					}
					wants = []outcome{{between, "?"}}
					if s.name == journal {
						// The one after it may be there already.
						wants = append(wants, outcome{want, unsent})
						if k := slices.IndexFunc(stops[i+1+next+1:], func(s stop) bool { return s.name == "journaled" }); k >= 0 {
							t.Fatal("a change of three transactions")
						}
					}
				}
				if c.orNone && s.name != "answered" {
					wants = append(wants, was)
				}
				// The start is stopped too, after one stop of each kind: the
				// record not begun, with the one before it moved away, and the
				// files written.
				again := !tried[s.name] && slices.Contains([]string{"journaled", "record moved", "files written"}, s.name)
				tried[s.name] = true
				for _, c := range s.files.cuts(placed) {
					if n++; d.leftOut(n) && !again {
						continue
					}
					c.check(t, fmt.Sprintf("%d %s, %s", i, s.name, c.what), wants, again && c.what == "killed")
					if t.Failed() {
						return
					}
				}
			}
			t.Logf("%d stops, %d cuts", len(stops)-first, n)
		})
	}
}

// A stop after a change took its names and before the journal has it leaves
// nothing of it, and no copy is moved aside: also where a second name of a file
// is a copy, as on Android, which gives apps no hard links.
func TestAStopBeforeAChangeIsJournaled(t *testing.T) {
	t.Parallel()
	for _, c := range changes {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d := seeded(t).open()
			if c.before != nil {
				if err := c.before(d); err != nil {
					t.Fatal(err)
				}
			}
			type cutOff struct {
				d   *device
				was map[string]string
			}
			var stops []cutOff
			was := d.files()
			d.step = func(name string) {
				switch name {
				case "journaled":
					k := d.copyTo(filepath.Join(t.TempDir(), "d")) // of links it makes copies
					file := filepath.Join(k.dir, "state", "pending.journal")
					data, err := os.ReadFile(file)
					if err != nil {
						t.Error(err)
						return
					}
					// Without the change, which is the last there.
					x := bytes.LastIndex(data, []byte(`"op":"x"`))
					if x < 0 {
						t.Errorf("no change in %q", data)
						return
					}
					if err := os.WriteFile(file, data[:bytes.LastIndexByte(data[:x], '\n')+1], 0o644); err != nil {
						t.Error(err)
					}
					stops = append(stops, cutOff{k, was})
				case "records ended":
					was = d.files()
				}
			}
			err := c.after(d)
			d.step = nil
			if err != nil || len(stops) == 0 {
				t.Fatal(len(stops), err)
			}
			for i, s := range stops {
				k := s.d.open()
				if err := same(s.was, k.files()); err != nil {
					t.Errorf("transaction %d: %v", i, err)
				}
				if err := same(s.was, k.listed()); err != nil {
					t.Errorf("transaction %d: the store says otherwise: %v", i, err)
				}
				if kept := k.kept(); len(kept) > 0 {
					t.Errorf("transaction %d: moved aside: %q", i, kept)
				}
			}
		})
	}
}

// A change that is refused half way leaves nothing: once that is said no stop
// brings it back, and one before finds all of it or nothing of it.
func TestAStopWhileAChangeIsRefused(t *testing.T) {
	t.Parallel()
	if testing.Short() {
		t.Skip("thousands of starts")
	}
	skipWithoutADisk(t)
	for _, c := range changes {
		for _, at := range []string{"records written", "record moved", "record placed", "records placed"} {
			t.Run(c.name+" at "+at, func(t *testing.T) {
				t.Parallel()
				d := seeded(t).open()
				if c.before != nil {
					if err := c.before(d); err != nil {
						t.Fatal(err)
					}
				}
				before := outcome{d.files(), d.unsent()}
				whole := d.copyTo(filepath.Join(t.TempDir(), "d")).open()
				if err := c.after(whole); err != nil {
					t.Fatal(err)
				}
				after := outcome{whole.files(), "?"}
				between := after
				if c.name == "rename" { // two transactions: the text first
					between = outcome{maps.Clone(before.files), "?"}
					between.files["Alder.md"] = after.files["Alder tree.md"]
				}
				r := d.record()
				d.fail = func(name string) error {
					if name == at {
						return errors.New("no space left")
					}
					return nil
				}
				if err := c.after(d); err == nil {
					t.Fatal("it was answered")
				}
				d.fail = nil
				d.step("refused")
				stops := r.end()
				if err := same(before.files, d.files()); err != nil {
					t.Fatal(err)
				}
				if got := d.unsent(); got != before.unsent {
					t.Fatalf("not sent: %q, not %q", got, before.unsent)
				}
				if i := slices.IndexFunc(stops, func(s stop) bool { return s.name == "journaled" }); c.name == "create" {
					// Its id is another each time.
					k := cut{files: stops[i].files.left(nil, "whole")}.put(t, filepath.Join(t.TempDir(), "d")).open()
					after.files, between.files = k.files(), k.files()
				}
				n := 0
				for i, s := range stops {
					wants := []outcome{before, between, after}
					if s.name == "refused" {
						wants = wants[:1]
					}
					for _, c := range s.files.cuts(false) {
						if n++; leftOut(n) {
							continue
						}
						c.check(t, fmt.Sprintf("%d %s, %s", i, s.name, c.what), wants, false)
						if t.Failed() {
							return
						}
					}
				}
				// The next change is made, and stands.
				if err := update(d, idD, body("next\n")); err != nil {
					t.Fatal(err)
				}
				want := d.files()
				d.close()
				d.open()
				if err := same(want, d.files()); err != nil {
					t.Fatal(err)
				}
				t.Logf("%d stops, %d cuts", len(stops), n)
			})
		}
	}
}

// outcome is what a start may find: the files, and what is not sent, "?" for
// anything.
type outcome struct {
	files  map[string]string
	unsent string
}

// check starts the space after the stop. again has the start stopped too, at
// each of its moments.
func (c cut) check(t *testing.T, where string, wants []outcome, again bool) {
	t.Helper()
	dir, err := os.MkdirTemp(t.TempDir(), "")
	if err != nil {
		t.Fatal(err)
	}
	defer os.RemoveAll(dir)
	d := c.put(t, dir)
	var r *recorder
	if again {
		r = d.record()
	}
	err = d.start()
	var stops []stop
	if again {
		stops = r.end()
	}
	if err != nil {
		t.Errorf("%s: the space does not open: %v", where, err)
		return
	}
	defer d.close()
	files := d.files()
	var problem error
	var problems []error
	for _, w := range wants {
		if problem = same(w.files, files); problem == nil {
			got := d.unsent()
			ok := w.unsent == "?" || got == w.unsent || c.noVersions
			if c.noDB && w.unsent == "" {
				// An edit that was undone, stopped before the journal says that it
				// is over: that the server has it is known nowhere. It is sent.
				ok = ok || !strings.Contains(got, " ")
			}
			if !ok {
				problem = fmt.Errorf("not sent: %q, not %q", got, w.unsent)
			}
			problems = append(problems, problem)
			break
		}
		problems = append(problems, problem)
	}
	if problem != nil {
		t.Errorf("%s: %v", where, errors.Join(problems...))
		return
	}
	if err := same(files, d.listed()); err != nil {
		t.Errorf("%s: in the store: %v", where, err)
	}
	if d.own {
		if err := same(files, d.lastVersions()); err != nil {
			t.Errorf("%s: the newest versions: %v", where, err)
		}
	}
	// It goes on: the next change is made.
	if _, err := d.s.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Next"}}, Body: "next\n"}); err != nil {
		t.Errorf("%s: the next change: %v", where, err)
	}
	d.close()
	for _, ext := range []string{newExt, prevExt, badMark + "*"} {
		if left, _ := filepath.Glob(filepath.Join(d.dir, "unsent", "*"+ext)); len(left) > 0 {
			t.Errorf("%s: left over: %v", where, left)
		}
	}
	for i, s := range stops {
		for _, c := range s.files.cuts(false) {
			c.check(t, fmt.Sprintf("%s, stopped again at %d %s, %s", where, i, s.name, c.what), wants, false)
		}
	}
}
