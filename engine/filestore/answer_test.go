package filestore

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"testing"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// sends writes down what is unsent at these paths, and returns it as it goes.
func (d *device) sends(id string, paths ...string) Change {
	d.t.Helper()
	if err := d.st.Send(context.Background(), id, paths); err != nil {
		d.t.Fatal(err)
	}
	return d.onItsWay(id)
}

func (d *device) onItsWay(id string) Change {
	d.t.Helper()
	cs, err := d.st.Sent(context.Background())
	if err != nil {
		d.t.Fatal(err)
	}
	for _, c := range cs {
		if c.ID == id {
			return c
		}
	}
	return Change{}
}

// answers is what a server says that has these files in its commit 2 after the
// change c. moved says where a page is that is not where it was sent to.
func answers(c Change, server map[string]string) Answer {
	a := Answer{Commit: commit(2)}
	for _, o := range c.Pages {
		f := AnsweredFile{Page: o.Page, Deleted: true}
		for p, text := range server {
			if o.Page != "" && page.Parse([]byte(text)).Meta().ID() == o.Page || o.Page == "" && p == o.Path {
				f = AnsweredFile{Page: o.Page, Path: p, Blob: gitstore.BlobID([]byte(text))}
				if o.Page != "" && (o.Text == nil && f.Blob != o.Base || o.Text != nil && text != string(o.Text)) {
					f.Text = []byte(text)
				}
			}
		}
		a.Files = append(a.Files, f)
	}
	return a
}

func (d *device) answered(id string, a Answer) {
	d.t.Helper()
	if err := d.st.Answered(context.Background(), id, a); err != nil {
		d.t.Fatal(err)
	}
}

func moveTo(id, folder string) func(d *device) error {
	return func(d *device) error { _, err := d.s.Move(space.Author{}, id, folder); return err }
}

func writes(id, text string) func(d *device) error {
	return func(d *device) error { return update(d, id, body(text)) }
}

func deletes(id string) func(d *device) error {
	return func(d *device) error { return d.s.Delete(space.Author{}, id) }
}

// makes has the page be there as a new one.
func makes(p, text string) func(d *device) error {
	return func(d *device) error {
		file := filepath.Join(d.root(), filepath.FromSlash(p))
		return errors.Join(os.MkdirAll(filepath.Dir(file), 0o755), os.WriteFile(file, []byte(text), 0o644), d.note(p))
	}
}

type answerCase struct {
	name string
	more map[string]string // what the server had beside seeds
	do   []func(d *device) error
	send []string
	// since is what the person does while the change is on its way.
	since func(d *device) error
	// server are the files of commit 2, and want those of the phone when it has
	// taken them in.
	server, want    map[string]string
	unsent, waiting string
	// based: what was typed since begins from the change.
	based bool
}

var elm = pageText(idE, "Elm", "elm\n")

var answerCases = func() []answerCase {
	alder := func(text string) string { return pageText(idA, "Alder", text) }
	mine := writes(idA, "mine\n")
	return []answerCase{
		{name: "as it was sent", do: []func(*device) error{mine}, send: []string{"Alder.md"}, server: with(seeds, "Alder.md", alder("mine\n"))},
		{name: "merged", do: []func(*device) error{mine}, send: []string{"Alder.md"}, server: with(seeds, "Alder.md", alder("mine\ntheirs\n"))},
		{name: "merged, and typed since", do: []func(*device) error{mine}, send: []string{"Alder.md"}, since: writes(idA, "mine\nmore\n"),
			server: with(seeds, "Alder.md", alder("mine\ntheirs\n")), want: with(seeds, "Alder.md", alder("mine\nmore\n")), unsent: "Alder.md", waiting: "Alder.md", based: true},
		{name: "as it was sent, and typed since", do: []func(*device) error{mine}, send: []string{"Alder.md"}, since: writes(idA, "mine\nmore\n"),
			server: with(seeds, "Alder.md", alder("mine\n")), want: with(seeds, "Alder.md", alder("mine\nmore\n")), unsent: "Alder.md"},
		{name: "undone since", do: []func(*device) error{mine}, send: []string{"Alder.md"}, since: writes(idA, "alder\n"),
			server: with(seeds, "Alder.md", alder("mine\n")), want: seeds, unsent: "Alder.md"},
		{name: "merged, and undone since", do: []func(*device) error{mine}, send: []string{"Alder.md"}, since: writes(idA, "alder\n"),
			server: with(seeds, "Alder.md", alder("mine\ntheirs\n")), want: seeds, unsent: "Alder.md", waiting: "Alder.md", based: true},
		{name: "merged, and deleted since", do: []func(*device) error{mine}, send: []string{"Alder.md"}, since: deletes(idA),
			server: with(seeds, "Alder.md", alder("mine\ntheirs\n")), want: with(seeds, "Alder.md", ""), unsent: "Alder.md", waiting: "Alder.md", based: true},
		{name: "deleted by others", do: []func(*device) error{moveTo(idA, "Wood")}, send: []string{"Wood/Alder.md"}, server: with(seeds, "Alder.md", "")},
		{name: "a deletion", do: []func(*device) error{deletes(idB)}, send: []string{"Birch.md"}, server: with(seeds, "Birch.md", "")},
		{name: "a deletion of what others changed", do: []func(*device) error{deletes(idB)}, send: []string{"Birch.md"},
			server: with(seeds, "Birch.md", pageText(idB, "Birch", "theirs\n"))},
		{name: "a new page", do: []func(*device) error{makes("Elm.md", elm)}, send: []string{"Elm.md"}, server: with(seeds, "Elm.md", elm)},
		{name: "a new page that has another name, and typed since", do: []func(*device) error{makes("Elm.md", elm)}, send: []string{"Elm.md"}, since: writes(idE, "elm and more\n"),
			server: with(seeds, "Elm.md", pageText(idF, "Elm", "of others\n"), "Elm 2.md", elm),
			want:   with(seeds, "Elm.md", pageText(idE, "Elm", "elm and more\n")), unsent: "Elm.md", waiting: "Elm 2.md Elm.md!", based: true},
		{name: "a move to a name that is taken", do: []func(*device) error{moveTo(idA, "Wood")}, send: []string{"Wood/Alder.md"},
			server: with(seeds, "Alder.md", "", "Wood/Alder.md", pageText(idF, "Alder", "of others\n"), "Wood/Alder 2.md", seeds["Alder.md"])},
		{name: "a move, merged with an edit, and typed since", do: []func(*device) error{moveTo(idA, "Wood")}, send: []string{"Wood/Alder.md"}, since: writes(idA, "alder\nmore\n"),
			server: with(seeds, "Alder.md", "", "Wood/Alder.md", alder("theirs\nalder\n")), want: with(seeds, "Alder.md", "", "Wood/Alder.md", alder("alder\nmore\n")),
			unsent: "Wood/Alder.md", waiting: "Wood/Alder.md", based: true},
		{name: "a folder that moved, and one page of it typed since", do: []func(*device) error{func(d *device) error { _, err := d.s.MoveFolder(space.Author{}, "Wood", "Forest"); return err }},
			send: []string{"Forest/Cedar.md", "Forest/Dogwood.md"}, since: writes(idC, "cedar here\n"),
			server: with(seeds, "Wood/Cedar.md", "", "Wood/Dogwood.md", "", "Forest/Cedar.md", seeds["Wood/Cedar.md"], "Forest/Dogwood.md", pageText(idD, "Dogwood", "theirs\n")),
			want:   with(seeds, "Wood/Cedar.md", "", "Wood/Dogwood.md", "", "Forest/Cedar.md", pageText(idC, "Cedar", "cedar here\n"), "Forest/Dogwood.md", pageText(idD, "Dogwood", "theirs\n")),
			unsent: "Forest/Cedar.md"},
		{name: "a page that is now the second file, which was deleted here", more: secondFile,
			do:   []func(*device) error{func(d *device) error { return d.drop("Wood/Alder.md") }, deletes(idA)},
			send: []string{"Alder.md"}, server: with(seeds, "Alder.md", "", "Wood/Alder.md", secondText)},
		{name: "a page that is now the second file", more: secondFile, do: []func(*device) error{func(d *device) error { return d.drop("Alder.md") }},
			send: []string{"Alder.md"}, server: with(seeds, "Alder.md", "", "Wood/Alder.md", secondText)},
	}
}()

func (c answerCase) had() map[string]string {
	had := with(seeds)
	for p, text := range c.more {
		had[p] = text
	}
	return had
}

// set is what the server says of commit 2 to a phone at commit 1 that asks for
// the pages of the change too.
func (c answerCase) set() []File {
	set := allOf(c.server)
	for p := range c.had() {
		if _, ok := c.server[p]; !ok {
			set = append(set, goneFrom(p))
		}
	}
	return set
}

// begun is a phone whose change is on its way.
func (c answerCase) begun(t *testing.T) (*device, Change) {
	t.Helper()
	d := copiedOf(t, c.had())
	for _, f := range c.do {
		if err := f(d); err != nil {
			t.Fatal(err)
		}
	}
	return d, d.sends("change-1", c.send...)
}

// ended has the phone take in all the server has, and compares.
func (c answerCase) ended(d *device) error {
	d.finish(allOf(c.server), c.set())
	want := c.want
	if want == nil {
		want = c.server
	}
	if err := same(want, d.files()); err != nil {
		return err
	}
	if err := same(want, d.listed()); err != nil {
		return fmt.Errorf("in the store: %w", err)
	}
	if got := d.unsent(); got != c.unsent {
		return fmt.Errorf("not sent: %q, not %q", got, c.unsent)
	}
	if got := d.waiting(); got != c.waiting {
		return fmt.Errorf("waiting: %q, not %q", got, c.waiting)
	}
	return nil
}

// goesOn sends what was typed since, and compares what it says it began from with
// what was sent before.
func (c answerCase) goesOn(d *device, first Change) error {
	if c.unsent == "" {
		return nil
	}
	next := d.sends("change-2", c.unsent)
	for _, o := range next.Pages {
		i := slices.IndexFunc(first.Pages, func(f OnItsWay) bool { return f.Page == o.Page })
		was := first.Pages[i]
		blob := was.Base
		if was.Text != nil {
			blob = gitstore.BlobID(was.Text)
		}
		if o.From != was.Path || o.Base != blob || o.Commit != commit(2) {
			return fmt.Errorf("it begins from %+v", o)
		}
		if !c.based && (o.BaseChange != "" || o.BaseText != nil) || c.based && (o.BaseChange != first.ID || gitstore.BlobID(o.BaseText) != blob) {
			return fmt.Errorf("it begins from the change %q with %q", o.BaseChange, o.BaseText)
		}
	}
	return nil
}

func TestAnswered(t *testing.T) {
	t.Parallel()
	for _, c := range answerCases {
		for _, restart := range []bool{false, true} {
			t.Run(fmt.Sprint(c.name, " restart=", restart), func(t *testing.T) {
				t.Parallel()
				d, way := c.begun(t)
				if way.Tip != commit(1) {
					t.Fatalf("sent at %q", way.Tip)
				}
				if c.since != nil {
					if err := c.since(d); err != nil {
						t.Fatal(err)
					}
				}
				before := d.files()
				a := answers(way, c.server)
				d.answered("change-1", a)
				if err := same(before, d.files()); err != nil {
					t.Fatalf("the answer touched a file: %v", err)
				}
				if left := d.onItsWay("change-1"); left.ID != "" {
					t.Fatalf("%+v", left)
				}
				if got := d.unsent(); got != c.unsent && c.more == nil {
					t.Fatalf("not sent: %q", got)
				}
				d.answered("change-1", a) // it is not on its way any more
				if restart {
					d.close()
					d.open()
				}
				if err := c.ended(d); err != nil {
					t.Fatal(err)
				}
				if err := c.goesOn(d, way); err != nil {
					t.Fatal(err)
				}
				if kept := d.kept(); len(kept) > 0 {
					t.Fatalf("moved aside: %q", kept)
				}
			})
		}
	}
}

// A stop at any moment while an answer is taken in leaves the change to be sent
// again the same, and the same answer, taken in again, comes to the same: also
// when what waits is placed before that, and when the database is lost.
func TestAStopWhileAnAnswerIsTakenIn(t *testing.T) {
	t.Parallel()
	if testing.Short() {
		t.Skip("thousands of starts")
	}
	skipWithoutADisk(t)
	for _, c := range answerCases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d, way := c.begun(t)
			if c.since != nil {
				if err := c.since(d); err != nil {
					t.Fatal(err)
				}
			}
			a := answers(way, c.server)
			r := d.record()
			d.step("begun")
			d.answered("change-1", a)
			d.step("over")
			stops := r.end()
			for _, p := range stops[len(stops)-1].files.unflushed() {
				t.Errorf("answered, and not on the disk: %s", p)
			}
			n := 0
			for i, s := range stops {
				for _, cu := range s.files.cuts(false) {
					if n++; leftOut(n) {
						continue
					}
					for _, first := range []bool{false, true} {
						where := fmt.Sprintf("%d %s, %s, placed first=%v", i, s.name, cu.what, first)
						p := cu.put(t, filepath.Join(t.TempDir(), "d"))
						if err := p.start(); err != nil {
							t.Fatalf("%s: %v", where, err)
						}
						again := p.onItsWay("change-1")
						if _, there := s.files.names["unsent/change-1"+wayExt]; again.ID == "" && there {
							t.Fatalf("%s: the change is not on its way", where)
						}
						if again.ID != "" {
							if !reflect.DeepEqual(again, way) {
								t.Fatalf("%s: it goes again as\n%+v, not\n%+v", where, again, way)
							}
							if first {
								p.takeIn()
							}
							p.answered("change-1", a)
						}
						if err := c.ended(p); err != nil {
							t.Fatalf("%s: %v", where, err)
						}
						if err := c.goesOn(p, way); err != nil {
							t.Fatalf("%s: %v", where, err)
						}
						if kept := p.kept(); len(kept) > 0 && !cu.noDB {
							t.Fatalf("%s: moved aside: %q", where, kept)
						}
						p.close()
					}
				}
			}
			t.Logf("%d stops, %d cuts", len(stops), n)
		})
	}
}

// A step that fails leaves the space to be written in, and the change to be
// answered again.
func TestAFailureWhileAnAnswerIsTakenIn(t *testing.T) {
	t.Parallel()
	for _, c := range answerCases {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			for n := 0; ; n++ {
				d, way := c.begun(t)
				if c.since != nil {
					if err := c.since(d); err != nil {
						t.Fatal(err)
					}
				}
				a := answers(way, c.server)
				at, step := 0, ""
				d.fail = func(name string) error {
					if at++; at == n+1 {
						step = name
						return errors.New("no space left")
					}
					return nil
				}
				err := d.st.Answered(context.Background(), "change-1", a)
				d.fail = nil
				if (err == nil) != (step == "") {
					t.Fatalf("%q failed: %v", step, err)
				}
				if err == nil {
					return
				}
				mustUpdate(t, d, idC, "saved after\n")
				if c.name != "a folder that moved, and one page of it typed since" {
					mustUpdate(t, d, idC, "cedar\n")
				} else {
					mustUpdate(t, d, idC, "cedar here\n")
				}
				d.answered("change-1", a)
				if err := c.ended(d); err != nil {
					t.Fatalf("after %s: %v", step, err)
				}
				if err := c.goesOn(d, way); err != nil {
					t.Fatalf("after %s: %v", step, err)
				}
				d.close()
			}
		})
	}
}

// The base of an edit is that of the change also when nothing was typed before
// the answer: the server's version waits, here for a draft, and the edit comes
// then. A restart, the loss of the database after the edit, and an edit that only
// moves the page change nothing.
func TestAnEditWhileTheAnswerWaits(t *testing.T) {
	t.Parallel()
	for _, moves := range []bool{false, true} {
		for _, lose := range []bool{false, true} {
			d := copied(t)
			edited(t, d)
			way := d.sends("change-1", "Alder.md")
			d.answered("change-1", answers(way, with(seeds, "Alder.md", pageText(idA, "Alder", "mine\ntheirs\n"))))
			if got := d.unsent(); got != "" {
				t.Fatalf("not sent: %q", got)
			}
			d.takeIn(idA)
			d.close()
			d.open()
			path, text := "Alder.md", []byte(pageText(idA, "Alder", "mine\nmore\n"))
			if moves {
				if err := moveTo(idA, "Wood")(d); err != nil {
					t.Fatal(err)
				}
				path, text = "Wood/Alder.md", nil
			} else {
				mustUpdate(t, d, idA, "mine\nmore\n")
			}
			d.close()
			if lose {
				if err := os.RemoveAll(filepath.Join(d.dir, "copy")); err != nil {
					t.Fatal(err)
				}
			}
			d.open()
			sent := []byte(pageText(idA, "Alder", "mine\n"))
			want := OnItsWay{Page: idA, From: "Alder.md", Base: gitstore.BlobID(sent), Commit: commit(2), BaseChange: "change-1", BaseText: sent, Path: path, Blob: gitstore.BlobID([]byte(cmp.Or(string(text), string(sent)))), Text: text, Version: 1}
			got := d.sends("change-2", path)
			if len(got.Pages) != 1 || !reflect.DeepEqual(got.Pages[0], want) {
				t.Fatalf("moves=%v lose=%v:\n%+v, not\n%+v", moves, lose, got.Pages, want)
			}
			// It is the same when it goes again.
			file := filepath.Join(d.dir, "unsent", "change-2"+wayExt)
			was, err := os.ReadFile(file)
			if err != nil {
				t.Fatal(err)
			}
			if !moves {
				mustUpdate(t, d, idA, "mine\nmore\nand more\n")
			}
			d.close()
			d.open()
			if is, err := os.ReadFile(file); err != nil || string(is) != string(was) {
				t.Fatalf("%v: it goes again as\n%s, not\n%s", err, is, was)
			}
			if again := d.onItsWay("change-2"); !reflect.DeepEqual(again, got) {
				t.Fatalf("it goes again as\n%+v, not\n%+v", again, got)
			}
		}
	}
}

// Of an answer that is older than what was taken in since, only that the change is
// there counts: what the server has is what the set said.
func TestAnOldAnswer(t *testing.T) {
	t.Parallel()
	mine, merged, later := pageText(idA, "Alder", "mine\n"), pageText(idA, "Alder", "mine\ntheirs\n"), pageText(idA, "Alder", "mine\nlater\n")
	for _, c := range []struct {
		name    string
		set     []File
		since   func(d *device) error
		want    map[string]string
		waiting string
		commit  int // of the base of what was typed since, 0 for the change
	}{
		{name: "changed later", set: []File{has("Alder.md", later)}, want: with(seeds, "Alder.md", later)},
		{name: "changed later, and typed since", set: []File{has("Alder.md", later)}, since: writes(idA, "more\n"), want: with(seeds, "Alder.md", pageText(idA, "Alder", "more\n")), waiting: "Alder.md"},
		{name: "as it was sent, and typed since", set: []File{has("Alder.md", mine)}, since: writes(idA, "more\n"), want: with(seeds, "Alder.md", pageText(idA, "Alder", "more\n")), commit: 3},
		{name: "taken back later", want: seeds},
		{name: "deleted later", set: []File{goneFrom("Alder.md")}, want: with(seeds, "Alder.md", "")},
		{name: "deleted later, and typed since", set: []File{goneFrom("Alder.md")}, since: writes(idA, "more\n"), want: with(seeds, "Alder.md", pageText(idA, "Alder", "more\n")), waiting: "-Alder.md"},
	} {
		t.Run(c.name, func(t *testing.T) {
			t.Parallel()
			d := copied(t)
			edited(t, d)
			way := d.sends("change-1", "Alder.md")
			d.receive(commit(3), commit(1), c.set...)
			d.takeIn()
			if c.since != nil {
				if err := c.since(d); err != nil {
					t.Fatal(err)
				}
			}
			a := answers(way, with(seeds, "Alder.md", merged))
			a.Old = true
			d.answered("change-1", a)
			if got := d.coming(); !reflect.DeepEqual(got, Coming{Tip: commit(3)}) {
				t.Fatalf("%+v", got)
			}
			d.takeIn()
			d.is(c.want)
			if got := d.waiting(); got != c.waiting {
				t.Fatalf("waiting: %q", got)
			}
			if c.since == nil {
				if got := d.unsent(); got != "" {
					t.Fatalf("not sent: %q", got)
				}
				return
			}
			o := d.sends("change-2", "Alder.md").Pages[0]
			if c.commit > 0 && (o.BaseChange != "" || o.Commit != commit(c.commit)) || c.commit == 0 && (o.BaseChange != "change-1" || o.Commit != commit(2) || string(o.BaseText) != mine) {
				t.Fatalf("%+v", o)
			}
		})
	}
}

// An answer that is said to be old while the copy is where it was cannot be: it
// is taken for what it says.
func TestAnAnswerCannotBeOldAtTheSameCommit(t *testing.T) {
	t.Parallel()
	d := copied(t)
	edited(t, d)
	merged := with(seeds, "Alder.md", pageText(idA, "Alder", "mine\ntheirs\n"))
	a := answers(d.sends("change-1", "Alder.md"), merged)
	a.Old = true
	d.answered("change-1", a)
	d.takeIn()
	d.is(merged)
}

// The pages an answer has brought further than the copy are asked for with the
// next set, and one that others put back since is put back here too, though
// nothing differs from the copy's commit.
func TestWhatIsAheadOfTheCopy(t *testing.T) {
	t.Parallel()
	d := copied(t)
	if err := errors.Join(writes(idA, "mine\n")(d), moveTo(idB, "Wood")(d), deletes(idD)(d)); err != nil {
		t.Fatal(err)
	}
	here := with(seeds, "Alder.md", pageText(idA, "Alder", "mine\n"), "Birch.md", "", "Wood/Birch.md", seeds["Birch.md"], "Wood/Dogwood.md", "")
	d.answered("change-1", answers(d.sends("change-1", "Alder.md", "Wood/Birch.md", "Wood/Dogwood.md"), here))
	d.takeIn()
	d.is(here)
	d.close()
	d.open()
	if c := d.coming(); !reflect.DeepEqual(c, Coming{Tip: commit(1), Also: []string{idA, idB, idD}, Answers: []string{commit(2)}}) {
		t.Fatalf("%+v", c)
	}
	// All of it was taken back: the set has only what was asked for by id.
	d.st.opt.batch = 1
	d.receive(commit(3), commit(1), has("Alder.md", seeds["Alder.md"]), has("Birch.md", seeds["Birch.md"]), has("Wood/Dogwood.md", seeds["Wood/Dogwood.md"]))
	if c := d.coming(); !slices.Equal(c.Also, []string{idA, idB, idD}) {
		t.Fatalf("%+v", c)
	}
	// A stop between two files of it.
	d.st.Plan(context.Background())
	if p, err := d.st.Place(context.Background(), nil, 0); err != nil || p.Done {
		t.Fatal(p, err)
	}
	d.close()
	d.open()
	d.takeIn()
	d.is(seeds)
	if c := d.coming(); !reflect.DeepEqual(c, Coming{Tip: commit(3)}) {
		t.Fatalf("%+v", c)
	}
	// One that is nowhere any more.
	mustUpdate(t, d, idA, "mine\n")
	here = with(seeds, "Alder.md", pageText(idA, "Alder", "mine\n"))
	a := answers(d.sends("change-2", "Alder.md"), here)
	a.Commit = commit(4)
	d.answered("change-2", a)
	d.receive(commit(5), commit(3), File{Page: idA, Deleted: true})
	d.takeIn()
	d.is(with(seeds, "Alder.md", ""))
}

// A file without an id, of which the answer says too little, cannot be asked for,
// and a question has room for so many: then every file is compared.
func TestWhatIsAheadAndCannotBeAskedFor(t *testing.T) {
	t.Parallel()
	if maxAlso != space.MaxChangesAsk {
		t.Fatalf("a question has room for %d pages, not %d", space.MaxChangesAsk, maxAlso)
	}
	d := copied(t)
	if _, err := d.s.CreateFolder(space.Author{}, "Empty"); err != nil {
		t.Fatal(err)
	}
	edited(t, d)
	way := d.sends("change-1", "Alder.md", "Empty/.gitkeep")
	server := with(seeds, "Alder.md", pageText(idA, "Alder", "mine\n"))
	a := answers(way, server)
	for i, o := range way.Pages {
		if o.Page == "" {
			a.Files[i] = AnsweredFile{Path: o.Path, Deleted: true}
		}
	}
	d.answered("change-1", a)
	if c := d.coming(); !reflect.DeepEqual(c, Coming{Tip: commit(1), Unsure: true, Answers: []string{commit(2)}}) {
		t.Fatalf("%+v", c)
	}
	if err := d.st.Receive(context.Background(), Part{Commit: commit(3), Since: commit(1), Read: reading(nil, "")}); !errors.Is(err, ErrUnsure) {
		t.Fatal(err)
	}
	d.receive(commit(3), "", allOf(server)...) // others took the folder away
	d.takeIn()
	d.is(server)
	if c := d.coming(); !reflect.DeepEqual(c, Coming{Tip: commit(3)}) {
		t.Fatalf("%+v", c)
	}

	// Two changes that are too many together.
	many := func(n, from int) (ps []string) {
		for i := range n {
			p := fmt.Sprintf("Many/Page %d.md", from+i)
			if err := makes(p, pageText(fmt.Sprintf("0M%08d", from+i), fmt.Sprint("Page ", from+i), "text\n"))(d); err != nil {
				t.Fatal(err)
			}
			ps = append(ps, p)
		}
		return ps
	}
	same := func(c Change, n int) Answer {
		a := Answer{Commit: commit(n)}
		for _, o := range c.Pages {
			a.Files = append(a.Files, AnsweredFile{Page: o.Page, Path: o.Path, Blob: gitstore.BlobID(o.Text)})
		}
		return a
	}
	d.answered("change-2", same(d.sends("change-2", many(maxAlso-1, 0)...), 4))
	if c := d.coming(); c.Unsure || len(c.Also) != maxAlso-1 {
		t.Fatalf("%v %d", c.Unsure, len(c.Also))
	}
	d.answered("change-3", same(d.sends("change-3", many(2, maxAlso)...), 5))
	if c := d.coming(); !c.Unsure || len(c.Also) != 0 {
		t.Fatalf("%v %d", c.Unsure, len(c.Also))
	}
}

// A set that was being received is of a commit before the answer: it is given up.
// One that is being placed ends first.
func TestAnAnswerWhileASetComes(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	mine := with(seeds, "Alder.md", pageText(idA, "Alder", "mine\n"))
	old := []File{has("Alder.md", pageText(idA, "Alder", "older\n")), has("Birch.md", pageText(idB, "Birch", "two\n"))}
	d := copied(t)
	edited(t, d)
	a := answers(d.sends("change-1", "Alder.md"), mine)
	d.receive(commit(9), commit(1), old...)
	d.answered("change-1", a)
	if c := d.coming(); !reflect.DeepEqual(c, Coming{Tip: commit(1), Also: []string{idA}, Answers: []string{commit(2)}}) {
		t.Fatalf("%+v", c)
	}
	d.takeIn()
	d.is(mine)

	d = copied(t, func(o *Options) { o.batch = 1 })
	edited(t, d)
	a = answers(d.sends("change-1", "Alder.md"), mine)
	d.receive(commit(9), commit(1), old...)
	d.st.Plan(ctx)
	if p, err := d.st.Place(ctx, nil, 0); err != nil || p.Done {
		t.Fatal(p, err)
	}
	if err := d.st.Answered(ctx, "change-1", a); !errors.Is(err, ErrPlacing) {
		t.Fatal(err)
	}
	if c := d.onItsWay("change-1"); c.ID == "" {
		t.Fatal("the change is not on its way")
	}
	d.takeIn()
	d.answered("change-1", a)
	if c := d.coming(); !reflect.DeepEqual(c, Coming{Tip: commit(9), Also: []string{idA}, Answers: []string{commit(2)}}) {
		t.Fatalf("%+v", c)
	}
	d.takeIn()
	d.is(with(mine, "Birch.md", pageText(idB, "Birch", "two\n")))
}

func TestAnAnswerThatIsRefused(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	d := copied(t)
	edited(t, d)
	way := d.sends("change-1", "Alder.md")
	good := answers(way, with(seeds, "Alder.md", pageText(idA, "Alder", "theirs\n")))
	before := filesIn(t, filepath.Join(d.dir, "unsent"))
	change := func(f func(a *Answer)) Answer {
		a := Answer{Commit: good.Commit, Files: slices.Clone(good.Files)}
		f(&a)
		return a
	}
	for name, a := range map[string]Answer{
		"no commit":      change(func(a *Answer) { a.Commit = "" }),
		"no files":       change(func(a *Answer) { a.Files = nil }),
		"one too many":   change(func(a *Answer) { a.Files = append(a.Files, a.Files[0]) }),
		"another page":   change(func(a *Answer) { a.Files[0].Page = idB }),
		"another text":   change(func(a *Answer) { a.Files[0].Text = []byte("other") }),
		"no text":        change(func(a *Answer) { a.Files[0].Text = nil }),
		"no path":        change(func(a *Answer) { a.Files[0].Path = "" }),
		"a path outside": change(func(a *Answer) { a.Files[0].Path = "../Alder.md" }),
	} {
		if err := d.st.Answered(ctx, "change-1", a); err == nil {
			t.Errorf("%s: it was taken", name)
		}
		if err := same(before, filesIn(t, filepath.Join(d.dir, "unsent"))); err != nil {
			t.Errorf("%s: %v", name, err)
		}
		if got := d.waiting(); got != "" {
			t.Errorf("%s: waiting: %q", name, got)
		}
	}
	if err := d.st.Answered(ctx, "change-9", good); err != nil {
		t.Fatal(err)
	}
	if err := d.st.Answered(ctx, "../x", good); err == nil {
		t.Fatal("an id that is none")
	}
	d.answered("change-1", good)
}

// An answer that comes in the middle of a save has the page begin from what was
// sent whatever becomes of the save: made, taken back, or stopped.
func TestAnAnswerInTheMiddleOfASave(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	for _, end := range []string{"done", "undone", "stopped"} {
		for _, back := range []bool{false, true} { // the save writes what was sent again
			d := copied(t)
			edited(t, d)
			way := d.sends("change-1", "Alder.md")
			mustUpdate(t, d, idA, "more\n")
			data := []byte(pageText(idA, "Alder", "more still\n"))
			if back {
				data = way.Pages[0].Text
			}
			n, err := d.st.Note(ctx, []gitstore.Noted{{Path: "Alder.md", ID: gitstore.BlobID(data), Data: func() ([]byte, error) { return data, nil }}})
			if err != nil {
				t.Fatal(err)
			}
			d.answered("change-1", answers(way, with(seeds, "Alder.md", pageText(idA, "Alder", "mine\ntheirs\n"))))
			switch end {
			case "done":
				if err := os.WriteFile(filepath.Join(d.root(), "Alder.md"), data, 0o644); err != nil {
					t.Fatal(err)
				}
				err = n.Done(ctx)
			case "undone":
				err = n.Undo(ctx)
			}
			if err != nil {
				t.Fatal(err)
			}
			d.close()
			d.open()
			if end != "undone" && back {
				if got := d.unsent(); got != "" && end == "done" {
					t.Fatalf("%s: not sent: %q", end, got)
				}
				continue
			}
			o := d.sends("change-2", "Alder.md").Pages[0]
			if o.BaseChange != "change-1" || string(o.BaseText) != string(way.Pages[0].Text) {
				t.Fatalf("%s: %+v", end, o)
			}
			if want := string(data); end == "done" && string(o.Text) != want || end == "undone" && !strings.HasSuffix(string(o.Text), "more\n") {
				t.Fatalf("%s: %q", end, o.Text)
			}
		}
	}
}
