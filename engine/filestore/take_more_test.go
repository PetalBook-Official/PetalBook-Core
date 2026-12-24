package filestore

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"math/rand/v2"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// A set of every file that is stopped between two batches: a page that moved is
// at its new place alone.
func TestAStoppedWholeSetLeavesNoPageTwice(t *testing.T) {
	t.Parallel()
	d := copied(t)
	want := with(seeds, "Alder.md", "", "Wood/Alder.md", seeds["Alder.md"])
	for i := range batchFiles + 50 {
		want[fmt.Sprintf("Many/Page %d.md", i)] = pageText(fmt.Sprintf("0M%08d", i), fmt.Sprint("Page ", i), "text\n")
	}
	d.receive(commit(2), "", allOf(want)...)
	d.st.Plan(context.Background())
	if p, err := d.st.Place(context.Background(), nil, 0); err != nil || p.Done {
		t.Fatal(p.Done, err)
	}
	d.close()
	d.open()
	d.takeIn()
	d.is(want)
	if got := d.waiting(); got != "" {
		t.Fatal(got)
	}
}

// The database that is built anew while a part is received does not have what
// came before: the part is no part of anything.
func TestTheDatabaseIsBuiltAnewWhileReceiving(t *testing.T) {
	t.Parallel()
	want := with(seeds)
	for i := range 150 {
		want[fmt.Sprintf("Many/Page %d.md", i)] = pageText(fmt.Sprintf("0M%08d", i), fmt.Sprint("Page ", i), "text\n")
	}
	files := allOf(want)
	for _, at := range []int{1, receiveFiles + 20, len(files)} {
		d := copied(t)
		err := d.st.Receive(context.Background(), Part{Commit: commit(2), Read: func(put func(File) error) (string, error) {
			for i, f := range files {
				if i == at {
					break
				}
				if err := put(f); err != nil {
					return "", err
				}
			}
			d.st.unsound.Store(true) // what finding damage does
			if err := update(d, idA, body("saved in between\n")); err != nil {
				return "", err
			}
			for _, f := range files[at:] {
				if err := put(f); err != nil {
					return "", err
				}
			}
			return "", nil
		}})
		if !errors.Is(err, ErrPart) {
			t.Fatalf("after %d: %v", at, err)
		}
		if c := d.coming(); !c.Unsure || c.Whole || c.Commit != "" {
			t.Fatalf("after %d: %+v", at, c)
		}
		d.takeIn()
		d.receive(commit(2), "", files...)
		d.takeIn()
		d.is(with(want, "Alder.md", pageText(idA, "Alder", "saved in between\n")))
		d.close()
	}
}

// A size that is not known when a file is listed is that of the text it has.
func TestASizeThatIsNotKnown(t *testing.T) {
	t.Parallel()
	for _, whole := range []bool{false, true} {
		d := copied(t)
		list := func(files []File) []File {
			for i := range files {
				files[i].Size, files[i].Text = -1, nil
			}
			return files
		}
		b2 := has("Birch.md", pageText(idB, "Birch", "birch two\n"))
		set, since := list([]File{has("Alder.md", seeds["Alder.md"]), b2, has("Wood/oak.png", "png")}), commit(1)
		if whole {
			set, since = append(set, list([]File{has("Wood/Cedar.md", seeds["Wood/Cedar.md"]), has("Wood/Dogwood.md", seeds["Wood/Dogwood.md"])})...), ""
		}
		d.receive(commit(2), since, set...)
		if err := d.st.Receive(context.Background(), Part{Commit: commit(2), More: true, Read: reading([]File{b2}, "")}); err != nil {
			t.Fatal(err)
		}
		d.takeIn()
		want := with(seeds, "Birch.md", string(b2.Text))
		d.is(want)
		for n := range 3 {
			for _, id := range []string{idA, idB} {
				mustUpdate(t, d, id, fmt.Sprintf("save %d\n", n))
			}
		}
		if _, err := d.s.MoveFolder(space.Author{}, "Wood", "Forest"); err != nil {
			t.Fatal(err)
		}
		d.close()
		d.open()
		if got := d.unsent(); !strings.HasPrefix(got, "Alder.md Birch.md Forest/Cedar.md") || strings.Contains(got, recordExt) {
			t.Fatal(got)
		}
		if err := d.st.Send(context.Background(), "change-1", []string{"Alder.md", "Birch.md"}); err != nil {
			t.Fatal(err)
		}
		d.close()
	}
}

// A record that could not be read again is not written.
func TestARecordWithAWrongSizeIsNotWritten(t *testing.T) {
	t.Parallel()
	r := &record{Page: idA, FromText: true, from: []byte("text"), From: side{Path: "A.md", Blob: "x", Size: -1}}
	if _, err := r.encode(); err == nil {
		t.Fatal("it was written")
	}
}

// Random histories of a server and of a phone, with stops between the batches
// and sets of every kind: no unsent text is ever another one, and once nothing is
// unsent the phone has what the server has.
func TestRandomHistories(t *testing.T) {
	t.Parallel()
	n := 60
	if testing.Short() {
		n = 10
	}
	first := rand.Uint64()
	for i := range n {
		seed := first + uint64(i)
		t.Run(fmt.Sprint(seed), func(t *testing.T) {
			t.Parallel()
			randomHistory(t, rand.New(rand.NewPCG(seed, 1)))
		})
	}
}

func randomHistory(t *testing.T, r *rand.Rand) {
	ctx := context.Background()
	folds := r.IntN(2) == 0
	var between func() // a save now and then, while a set is planned
	d := copied(t, func(o *Options) {
		o.batch = 1 + r.IntN(3)
		o.planned = func() {
			if between != nil && r.IntN(12) == 0 {
				between()
			}
		}
		if folds {
			o.fold = page.NameKey
		}
	})
	now, tip := maps.Clone(seeds), 1
	at := map[int]map[string]string{1: now}
	mine := map[string]string{} // by the id, the unsent body
	first := map[string]string{idA: "alder\n", idB: "birch\n", idC: "cedar\n", idD: "dogwood\n"}
	titles := map[string]string{idA: "Alder", idB: "Birch", idC: "Cedar", idD: "Dogwood"}
	ids := []string{idA, idB, idC, idD, idE, idF}
	pathOf := func(m map[string]string, id string) string {
		for p, text := range m {
			if strings.Contains(text, "id: "+id) {
				return p
			}
		}
		return ""
	}
	free := func(m map[string]string, p string) bool {
		n := newNames(page.NameKey)
		for q := range m {
			n.add(q)
		}
		return !n.clash(p)
	}
	serverMoves := func() {
		now = maps.Clone(now)
		for range 1 + r.IntN(4) {
			id := ids[r.IntN(len(ids))]
			p := pathOf(now, id)
			to := fmt.Sprintf("%s%s.md", []string{"", "Wood/", "wood/", "New/", "Alder.md/"}[r.IntN(5)], []string{"Alder", "alder", "Birch", "Cedar", "Elm"}[r.IntN(5)])
			switch q := r.IntN(6); {
			case p == "" || q < 2:
				text := now[p]
				if text == "" {
					text = pageText(id, "Of "+id, fmt.Sprintf("made at %d\n", tip))
				}
				delete(now, p)
				if free(now, to) {
					now[to] = text
				} else if p != "" {
					now[p] = text
				}
			case q == 2:
				delete(now, p)
			case q == 3: // two change places
				if o := pathOf(now, ids[r.IntN(len(ids))]); o != "" {
					now[p], now[o] = now[o], now[p]
				}
			default:
				now[p] = pageText(id, "Of "+id, fmt.Sprintf("server %d\n", r.IntN(1000)))
			}
		}
		tip++
		at[tip] = now
	}
	check := func() {
		t.Helper()
		for id, text := range mine {
			if p, err := d.s.Get(id); err != nil || p.Body != text {
				t.Fatalf("the unsent text of %s: %v", id, err)
			}
		}
	}
	take := func(leave []string) {
		c := d.coming()
		if !c.Whole {
			since, n := "", 0
			if fmt.Sscanf(c.Tip, "%x", &n); !c.Unsure && r.IntN(2) == 0 {
				since = c.Tip
			}
			to, files := tip, allOf(now)
			if since != "" {
				files = nil
				for p := range at[n] {
					if _, ok := now[p]; !ok {
						files = append(files, goneFrom(p))
					}
				}
				for _, f := range allOf(now) {
					if at[n][f.Path] != string(f.Text) {
						files = append(files, f)
					}
				}
			}
			short := slices.Clone(files)
			for i := range short {
				if !short[i].Deleted && r.IntN(3) == 0 {
					short[i].Text, short[i].Size = nil, -1
				}
			}
			d.receive(commit(to), since, short...)
			if err := d.st.Receive(ctx, Part{Commit: commit(to), More: true, Read: reading(files, "")}); err != nil {
				t.Fatal(err)
			}
		}
		for {
			var done bool
			if r.IntN(2) == 0 {
				d.st.Plan(ctx)
				p, err := d.st.Place(ctx, func(id string) bool { return slices.Contains(leave, id) }, 0)
				if err != nil {
					t.Fatal(err)
				}
				done = p.Done
				d.close() // which has the index be right again, too
				d.open()
			} else {
				d.takeIn(leave...)
				done = true
			}
			check()
			if done {
				if len(leave) == 0 && len(mine) == 0 {
					d.is(now)
				}
				return
			}
		}
	}
	save := func() {
		id := ids[r.IntN(4)]
		if p, err := d.s.Get(id); err == nil && first[id] != "" && strings.HasSuffix(titles[id], p.Meta.Title()) {
			text := fmt.Sprintf("mine %d\n", r.IntN(1000))
			if mine[id] == "" {
				first[id] = p.Body
			}
			mustUpdate(t, d, id, text)
			mine[id] = text
		}
	}
	between = save
	for range 12 {
		switch r.IntN(4) {
		case 0:
			save()
		case 1:
			serverMoves()
		default:
			var leave []string
			if r.IntN(3) == 0 {
				leave = ids[r.IntN(len(ids)):]
			}
			take(leave)
		}
	}
	between = nil
	for id := range mine { // as it was: nothing is unsent
		mustUpdate(t, d, id, first[id])
	}
	mine = nil
	if got := d.unsent(); got != "" {
		t.Fatalf("not sent: %q", got)
	}
	for range 3 {
		take(nil)
	}
	d.is(now)
	if got := d.waiting(); got != "" {
		t.Fatalf("waiting: %q", got)
	}
	if es, _ := os.ReadDir(filepath.Join(d.dir, "kept")); len(es) > 0 {
		t.Fatalf("moved aside: %v", es)
	}
}

// An empty folder written otherwise is written as the server has it, once.
func TestAnEmptyFolderInAnotherCase(t *testing.T) {
	t.Parallel()
	d := copied(t, func(o *Options) { o.fold = page.NameKey })
	if err := os.MkdirAll(filepath.Join(d.root(), "New", "Empty"), 0o755); err != nil {
		t.Fatal(err)
	}
	e := pageText(idE, "Elm", "elm\n")
	d.receive(commit(2), commit(1), has("new/empty/Elm.md", e))
	d.takeIn()
	for range 3 {
		d.is(with(seeds, "new/empty/Elm.md", e))
		if es, _ := os.ReadDir(filepath.Join(d.dir, "kept")); len(es) > 0 {
			t.Fatalf("moved aside: %v", es)
		}
		d.close()
		d.open()
	}
}

// A file nobody knows, where a folder has to be, is moved aside like one where a
// page has to be.
func TestAnUnknownFileInTheWayOfAFolder(t *testing.T) {
	t.Parallel()
	d := copied(t)
	d.put("New", "of nobody\n")
	e := pageText(idE, "Elm", "elm\n")
	d.receive(commit(2), commit(1), has("New/Deep/Elm.md", e))
	d.takeIn()
	d.is(with(seeds, "New/Deep/Elm.md", e))
	if kept := slices.Collect(maps.Values(filesIn(t, filepath.Join(d.dir, "kept")))); !slices.Equal(kept, []string{"of nobody\n"}) {
		t.Fatal(kept)
	}
}

// A name that is no text waits, and nothing else does.
func TestANameThatIsNoText(t *testing.T) {
	t.Parallel()
	d := copied(t)
	e := pageText(idE, "Elm", "elm\n")
	d.receive(commit(2), commit(1), has("Elm\xff.md", e), has("Birch.md", pageText(idB, "Birch", "two\n")))
	d.takeIn()
	d.is(with(seeds, "Birch.md", pageText(idB, "Birch", "two\n")))
	if got := d.waiting(); got != "Elm\xff.md!" {
		t.Fatalf("%q", got)
	}
}
