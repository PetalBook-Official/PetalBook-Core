package filestore

import (
	"context"
	"errors"
	"fmt"
	"io/fs"
	"maps"
	"math/rand/v2"
	"os"
	"path/filepath"
	"runtime"
	"runtime/debug"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// ownSeeded is seeded, owned by the device, with an attachment.
func ownSeeded(t testing.TB) *device {
	d := seeded(t)
	d.own = true
	d.put("assets/"+idA+"/river.png", "a picture of the river")
	return d
}

func (d *device) versionsFile() string { return filepath.Join(d.dir, "kept", "versions.db") }

// recorded are all versions there are, the oldest first, by what became of
// which path: "changed Alder.md", "moved Alder.md > Wood/Alder.md".
func (d *device) recorded() []string {
	d.t.Helper()
	rs, err := d.st.own.db.Query(`SELECT kind, path, was, blob FROM version ORDER BY change, n`)
	if err != nil {
		d.t.Fatal(err)
	}
	defer rs.Close()
	out := []string{}
	for rs.Next() {
		var kind, path, was, blob string
		if err := rs.Scan(&kind, &path, &was, &blob); err != nil {
			d.t.Fatal(err)
		}
		if was != "" {
			path = was + " > " + path
		}
		out = append(out, strings.TrimSpace(kind+" "+path+" "+blob[:min(6, len(blob))]))
	}
	if err := rs.Err(); err != nil {
		d.t.Fatal(err)
	}
	return out
}

// lastVersions has the newest version of every file, which is to be the file.
func (d *device) lastVersions() map[string]string {
	d.t.Helper()
	ctx := context.Background()
	out := map[string]string{}
	head := d.owner.Head(ctx)
	if head == "" {
		return out
	}
	es, err := d.owner.ListTree(ctx, head)
	if err != nil {
		d.t.Fatal(err)
	}
	for _, e := range es {
		data, _, err := d.owner.ReadBlob(ctx, head, e.Path)
		if err != nil {
			d.t.Fatalf("%s: %v", e.Path, err)
		}
		out[e.Path] = string(data)
	}
	return out
}

func (d *device) history(id string) (out []string) {
	d.t.Helper()
	items, next, err := d.s.History(context.Background(), id, 1000, "")
	if err != nil || next != "" {
		d.t.Fatalf("history of %s: %v %q", id, err, next)
	}
	for _, it := range items {
		text := ""
		if it.Change != "delete" {
			v, err := d.s.Version(context.Background(), id, it.Commit)
			if err != nil {
				d.t.Fatalf("version %s of %s: %v", it.Commit, id, err)
			}
			text = " " + strings.TrimSpace(v.Body)
		}
		if it.Author != "" || it.Via != "" || it.Time.IsZero() {
			d.t.Fatalf("%+v", it)
		}
		out = append(out, it.Change+" "+it.Path+text)
	}
	return out
}

func wantList(t *testing.T, what string, got, want []string) {
	t.Helper()
	if !slices.Equal(got, want) {
		t.Fatalf("%s:\n got %s\nwant %s", what, strings.Join(got, " | "), strings.Join(want, " | "))
	}
}

func mustAll(t *testing.T, errs ...error) {
	t.Helper()
	if err := errors.Join(errs...); err != nil {
		t.Fatal(err)
	}
}

// ownChanges are the changes of attachments, that an owner has alone.
var ownChanges = []change{
	{name: "attach", orNone: true, after: func(d *device) error {
		_, err := d.s.PutAsset(space.Author{}, idA, "lake.png", []byte("a picture of the lake"))
		return err
	}},
	{name: "remove an attachment", seed: longAgo, after: cleanUp},
	{name: "put an attachment back", orNone: true, seed: longAgo, before: cleanUp,
		after: func(d *device) error {
			_, err := d.s.RestoreAttachments(context.Background(), space.Author{}, []string{river})
			return err
		}},
}

// longAgo has the space begin when its attachments are old enough to be removed.
func longAgo(d *device) {
	d.now = func() time.Time {
		if d.s == nil {
			return time.Now().Add(-20 * 24 * time.Hour)
		}
		return time.Now()
	}
}

// Only a store that owns its space has older versions, and it takes nothing in.
func TestOnlyAnOwnerHasVersions(t *testing.T) {
	t.Parallel()
	if _, ok := gitstore.AsVersions(NewOwn(Options{})); !ok {
		t.Error("an owner has no versions")
	}
	if _, ok := gitstore.AsVersions(New(Options{})); ok {
		t.Error("a copy says that it has versions")
	}
	if _, ok := gitstore.Store(NewOwn(Options{})).(gitstore.Taker); ok {
		t.Error("an owner takes in what a server has")
	}
}

// A change is over on the device: no record waits for a server, and there is one
// version of each thing it changed.
func TestAnOwnersChangeIsOver(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	mustAll(t, update(d, idA, body("by the river\n")), update(d, idA, body("by the lake\n")))
	_, err := d.s.Move(space.Author{}, idA, "Wood")
	mustAll(t, err)
	_, err = d.s.MoveFolder(space.Author{}, "Wood", "Forest")
	mustAll(t, err, update(d, idA, body("alder\n")), d.s.Delete(space.Author{}, idB))
	if left := filesIn(t, filepath.Join(d.dir, "unsent")); len(left) > 0 {
		t.Errorf("records are left: %v", slices.Collect(maps.Keys(left)))
	}
	want := []string{"edit Forest/Alder.md alder", "move Forest/Alder.md by the lake", "move Wood/Alder.md by the lake", "edit Alder.md by the lake", "edit Alder.md by the river", "add Alder.md alder"}
	wantList(t, "history", d.history(idA), want)
	if err := same(d.files(), d.lastVersions()); err != nil {
		t.Errorf("the newest versions: %v", err)
	}
	n := len(d.recorded())
	files := d.files()
	d.close()
	d.open()
	wantList(t, "history after a start", d.history(idA), want)
	if len(d.recorded()) != n || same(files, d.files()) != nil {
		t.Errorf("a start added %d versions", len(d.recorded())-n)
	}
	// In pages of every size.
	for size := 1; size < len(want); size++ {
		var got []string
		for cursor := ""; ; {
			items, next, err := d.s.History(context.Background(), idA, size, cursor)
			mustAll(t, err)
			for _, it := range items {
				got = append(got, it.Change+" "+it.Path)
			}
			if cursor = next; cursor == "" || len(got) > 100 {
				break
			}
		}
		for i, w := range want {
			if i >= len(got) || !strings.HasPrefix(w, got[i]) || len(got) != len(want) {
				t.Fatalf("%d at a time: %v", size, got)
			}
		}
	}
}

// Two pages trade places, a name is used by another page, and a page comes back
// after it was deleted: each history is of its own page only, and whole.
func TestAHistoryIsOfItsPage(t *testing.T) {
	t.Parallel()
	d := newDevice(t)
	d.own = true
	d.put("f1/x.md", pageText(idA, "x", "a1\n"))
	d.put("f2/x.md", pageText(idB, "x", "b1\n"))
	d.open()
	mustAll(t, update(d, idA, body("a2\n")), update(d, idB, body("b2\n")))
	for _, mv := range [][2]string{{"f1", "tmp"}, {"f2", "f1"}, {"tmp", "f2"}} {
		_, err := d.s.MoveFolder(space.Author{}, mv[0], mv[1])
		mustAll(t, err)
	}
	mustAll(t, update(d, idA, body("a3\n")))
	wantList(t, "a", d.history(idA), []string{"edit f2/x.md a3", "move f2/x.md a2", "move tmp/x.md a2", "edit f1/x.md a2", "add f1/x.md a1"})
	wantList(t, "b", d.history(idB), []string{"move f1/x.md b2", "edit f2/x.md b2", "add f2/x.md b1"})
	// a goes, b takes its name, and a comes back elsewhere.
	mustAll(t, d.s.Delete(space.Author{}, idA))
	_, err := d.s.Move(space.Author{}, idB, "f2")
	mustAll(t, err)
	d.close()
	d.put("f3/x.md", pageText(idA, "x", "a4\n"))
	d.open()
	wantList(t, "a, back", d.history(idA), []string{"add f3/x.md a4", "delete f2/x.md", "edit f2/x.md a3", "move f2/x.md a2", "move tmp/x.md a2", "edit f1/x.md a2", "add f1/x.md a1"})
	// No other page's version is read through a page.
	ofA := map[string]bool{} // one change can be of several pages
	items, _, err := d.s.History(context.Background(), idA, 100, "")
	mustAll(t, err)
	for _, it := range items {
		ofA[it.Commit] = true
	}
	items, _, err = d.s.History(context.Background(), idB, 100, "")
	mustAll(t, err)
	for _, it := range items {
		if ofA[it.Commit] {
			continue
		}
		if _, err := d.s.Version(context.Background(), idA, it.Commit); !errors.Is(err, space.ErrNoVersion) {
			t.Errorf("%s of b is read through a: %v", it.Path, err)
		}
	}
	if _, err := d.s.Version(context.Background(), idA, strings.Repeat("0", 40)); !errors.Is(err, space.ErrNoVersion) {
		t.Errorf("a version nobody has: %v", err)
	}
}

// Without copy.db the folder is the truth: every file is taken as it is, none is
// put aside, and only what is new or another one becomes a version.
func TestAnOwnersFolderIsTheTruth(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	mustAll(t, update(d, idA, body("by the river\n")))
	was := d.recorded()
	d.close()
	d.put("Stray.md", pageText("0E0E0E0E0E", "Stray", "of nobody\n"))
	d.put("assets/x/film.mp4", "a film")
	d.put("Birch.md", pageText(idB, "Birch", "written over\n")) // and a page moved by hand
	mustAll(t, os.Rename(filepath.Join(d.root(), "Wood", "Cedar.md"), filepath.Join(d.root(), "Cedar.md")), os.RemoveAll(filepath.Join(d.dir, "copy")))
	want := d.files()
	d.open()
	if err := same(want, d.files()); err != nil {
		t.Fatal(err)
	}
	if err := same(want, d.listed()); err != nil {
		t.Fatalf("in the store: %v", err)
	}
	if err := same(want, d.lastVersions()); err != nil {
		t.Fatalf("the newest versions: %v", err)
	}
	var kinds []string
	for _, v := range d.recorded()[len(was):] {
		kinds = append(kinds, v[:strings.LastIndex(v, " ")])
	}
	slices.Sort(kinds)
	wantList(t, "new versions", kinds, []string{"added Stray.md", "added assets/x/film.mp4", "changed Birch.md", "moved Wood/Cedar.md > Cedar.md"})
	wantList(t, "history", d.history(idC), []string{"move Cedar.md cedar", "add Wood/Cedar.md cedar"})
	// The same with a file that comes while copy.db is whole.
	d.close()
	d.put("Later.md", pageText("0F0F0F0F0F", "Later", "later\n"))
	want = d.files()
	d.open()
	if err := errors.Join(same(want, d.files()), same(want, d.listed()), same(want, d.lastVersions())); err != nil {
		t.Fatal(err)
	}
	for p := range d.kept() {
		if !strings.HasPrefix(p, "versions.db") {
			t.Errorf("put aside: %s", p)
		}
	}
}

// Any damage of versions.db leaves every page as it is: the space opens and is
// written to, the damaged file is kept under another name, and versions begin
// with the pages as they are.
func TestAnyDamageOfTheVersions(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	mustAll(t, update(d, idA, body("by the river\n")), d.s.Delete(space.Author{}, idB))
	want := d.files()
	d.close()
	whole, err := os.ReadFile(d.versionsFile())
	if err != nil {
		t.Fatal(err)
	}
	const size = 4096
	aside := 0
	for at := 0; at < len(whole); at += size {
		for what, harm := range map[string]func([]byte) []byte{
			"zeros": func(b []byte) []byte { clear(b[at : at+size]); return b },
			"noise": func(b []byte) []byte {
				for i := range size {
					b[at+i] ^= byte(i*31 + 7)
				}
				return b
			},
			"cut off": func(b []byte) []byte { return b[:at] },
		} {
			where := fmt.Sprintf("page %d, %s", at/size, what)
			k := d.copyTo(filepath.Join(t.TempDir(), "d"))
			bad := harm(slices.Clone(whole))
			mustAll(t, os.WriteFile(k.versionsFile(), bad, 0o644))
			if err := k.start(); err != nil {
				t.Errorf("%s: the space does not open: %v", where, err)
				continue
			}
			if err := same(want, k.files()); err != nil {
				t.Errorf("%s: %v", where, err)
			}
			// Looking may find it; the next change puts it right.
			k.s.History(context.Background(), idA, 100, "")
			for _, id := range []string{idA, idC, idD} {
				if err := update(k, id, body("next\n")); err != nil {
					t.Errorf("%s: a save: %v", where, err)
				}
			}
			now := k.files()
			if err := same(now, k.listed()); err != nil {
				t.Errorf("%s: in the store: %v", where, err)
			}
			k.close()
			mustAll(t, k.start()) // found by the last save, it is put right now
			if err := errors.Join(same(now, k.files()), same(now, k.lastVersions())); err != nil {
				t.Errorf("%s: the newest versions: %v", where, err)
			}
			for _, id := range []string{idA, idC, idD} {
				if h := k.history(id); !strings.HasSuffix(h[0], " next") {
					t.Errorf("%s: history of %s: %v", where, id, h)
				}
			}
			olds, _ := filepath.Glob(k.versionsFile() + ".damaged-?")
			if len(olds) > 0 {
				aside++
			}
			k.close()
		}
	}
	if aside == 0 {
		t.Error("no damage was found")
	}
	t.Logf("%d pages of versions.db, %d times put aside", len(whole)/size, aside)
}

// Versions that a newer app wrote are whole: they are not put aside, and the space
// is not opened by one that cannot read them.
func TestNewerVersionsAreLeftAlone(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	if _, err := d.st.own.db.Exec(`PRAGMA user_version = 99`); err != nil {
		t.Fatal(err)
	}
	d.close()
	if err := d.start(); err == nil {
		d.close()
		t.Fatal("it was opened")
	}
	if len(d.kept()) != 1 {
		t.Fatalf("%d files, not one", len(d.kept()))
	}
}

// What is put aside is the damaged file as it was, never one before it.
func TestDamagedVersionsAreKept(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	d.close()
	for n := 1; n <= 2; n++ {
		bad := fmt.Sprintf("damaged for the %d. time, and long enough to be no database at all", n)
		mustAll(t, os.WriteFile(d.versionsFile(), []byte(bad), 0o644))
		d.open()
		wantList(t, "history", d.history(idA), []string{"add Alder.md alder"})
		d.close()
		if got, err := os.ReadFile(fmt.Sprintf("%s.damaged-%d", d.versionsFile(), n)); err != nil || string(got) != bad {
			t.Fatalf("%q %v", got, err)
		}
	}
	if got, err := os.ReadFile(d.versionsFile() + ".damaged-1"); err != nil || !strings.Contains(string(got), "the 1. time") {
		t.Fatalf("the first one: %q %v", got, err)
	}
}

// One text that is damaged takes no other version with it, and a page that gets
// that text again has it whole.
func TestADamagedVersionIsAlone(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	mustAll(t, update(d, idA, body("by the river\n")), update(d, idA, body("by the lake\n")))
	id := gitstore.BlobID([]byte(strings.Replace(d.files()["Alder.md"], "lake", "river", 1)))
	if r, err := d.st.own.db.Exec(`UPDATE text SET packed = 0, data = x'41' WHERE blob = ?`, id); err != nil {
		t.Fatal(err)
	} else if n, _ := r.RowsAffected(); n != 1 {
		t.Fatal("no such text")
	}
	wantList(t, "history", d.history(idA), []string{"edit Alder.md by the lake", "add Alder.md alder"})
	mustAll(t, update(d, idA, body("by the river\n")))
	wantList(t, "history", d.history(idA), []string{"edit Alder.md by the river", "edit Alder.md by the lake", "edit Alder.md by the river", "add Alder.md alder"})
}

// A disk that fills up while a change ends loses nothing: what was answered is
// in the file, the next change waits, and then there is one version of each.
func TestNoRoomForAVersion(t *testing.T) {
	t.Parallel()
	for _, at := range []string{"names flushed", "version added", "row set"} {
		for _, restart := range []bool{false, true} {
			d := ownSeeded(t).open()
			d.fail = func(name string) error {
				if name == at {
					return syscall.ENOSPC
				}
				return nil
			}
			if err := update(d, idA, body("by the river\n")); err != nil {
				t.Fatalf("%s: %v", at, err)
			}
			want := d.files()
			if !strings.Contains(want["Alder.md"], "by the river") {
				t.Fatalf("%s: %q", at, want["Alder.md"])
			}
			if err := update(d, idA, body("too early\n")); err == nil {
				t.Fatalf("%s: the next change is made though there is no room", at)
			}
			if err := errors.Join(same(want, d.files()), same(want, d.listed())); err != nil {
				t.Fatalf("%s: %v", at, err)
			}
			d.fail = nil
			if restart {
				d.close()
				d.open()
			}
			mustAll(t, update(d, idA, body("by the lake\n")))
			wantList(t, at, d.history(idA), []string{"edit Alder.md by the lake", "edit Alder.md by the river", "add Alder.md alder"})
		}
	}
}

// A record that cannot be read holds no page of an owner back: the file is the
// truth, and the record is kept aside.
func TestAnOwnersDamagedRecord(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	mustAll(t, update(d, idA, body("by the river\n")))
	d.close()
	mustAll(t, os.WriteFile(d.recordFile(pageKey(idA)), []byte("not a record"), 0o600))
	d.put("Alder.md", pageText(idA, "Alder", "by the lake\n"))
	want := d.files()
	d.open()
	if err := errors.Join(same(want, d.files()), same(want, d.listed()), same(want, d.lastVersions())); err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(slices.Collect(maps.Values(d.kept())), "not a record") {
		t.Error("the record is not kept")
	}
	mustAll(t, update(d, idA, body("next\n")))
	wantList(t, "history", d.history(idA), []string{"edit Alder.md next", "edit Alder.md by the lake", "edit Alder.md by the river", "add Alder.md alder"})
}

// The journal and the records can be lost with a change in its records only: the
// start finishes it by itself.
func TestALeftRecordOfAnOwnerIsFinished(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	var k *device
	d.step = func(name string) {
		if name == "records placed" {
			k = d.copyTo(filepath.Join(t.TempDir(), "d"))
		}
	}
	mustAll(t, update(d, idA, body("by the river\n")))
	d.step = nil
	mustAll(t, os.RemoveAll(filepath.Join(k.dir, "state")))
	k.open()
	if err := same(d.files(), k.files()); err != nil {
		t.Fatal(err)
	}
	wantList(t, "history", k.history(idA), d.history(idA))
	if left := filesIn(t, filepath.Join(k.dir, "unsent")); len(left) > 0 {
		t.Error("the record is left")
	}
}

// A second name of a page, with the same text, is no second page. One whose file
// is at another place only has moved.
func TestASecondNameOfAnOwnersPageGoes(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	mustAll(t, update(d, idA, body("by the river\n")))
	want, n := d.files(), len(d.recorded())
	d.close()
	d.put("Wood/Alder.md", want["Alder.md"])
	d.open()
	if err := errors.Join(same(want, d.files()), same(want, d.listed())); err != nil || len(d.recorded()) != n {
		t.Fatal(err, d.recorded())
	}
	// With another text it is one, and is kept.
	d.close()
	d.put("Wood/Alder.md", pageText(idA, "Alder", "another\n"))
	mustAll(t, os.Remove(filepath.Join(d.root(), "Birch.md")))
	d.put("Forest/Birch.md", want["Birch.md"])
	want = d.files()
	d.open()
	if err := errors.Join(same(want, d.files()), same(want, d.listed()), same(want, d.lastVersions())); err != nil {
		t.Fatal(err)
	}
	wantList(t, "history", d.history(idB), []string{"move Forest/Birch.md birch", "add Birch.md birch"})
}

// The only file with a page's text is never removed, whatever copy.db says and
// whether the older versions have that text or not.
func TestTheOnlyFileOfAPageStays(t *testing.T) {
	t.Parallel()
	for what, harm := range map[string]func(d *device) error{
		"whole": func(*device) error { return nil },
		"gone":  func(d *device) error { return os.Remove(d.versionsFile()) },
		"noise": func(d *device) error {
			return os.WriteFile(d.versionsFile(), []byte("no database, for long enough"), 0o644)
		},
	} {
		d := ownSeeded(t).open()
		d.close()
		mustAll(t, harm(d), os.Rename(filepath.Join(d.root(), "Wood", "Cedar.md"), filepath.Join(d.root(), "Cedar.md")))
		want := d.files()
		d.open()
		if err := errors.Join(same(want, d.files()), same(want, d.listed()), same(want, d.lastVersions())); err != nil {
			t.Errorf("versions %s: %v", what, err)
		}
	}
	// And with that one text damaged.
	d := ownSeeded(t).open()
	if _, err := d.st.own.db.Exec(`UPDATE text SET packed = 0, data = x'41'`); err != nil {
		t.Fatal(err)
	}
	d.close()
	mustAll(t, os.Rename(filepath.Join(d.root(), "Wood", "Cedar.md"), filepath.Join(d.root(), "Cedar.md")))
	want := d.files()
	d.open()
	if err := errors.Join(same(want, d.files()), same(want, d.listed())); err != nil {
		t.Errorf("a damaged text: %v", err)
	}
}

// What a change replaces, moves or deletes is in the older versions before it is
// taken from its file, also when these had lost it: no stop leaves it nowhere.
func TestWhatAChangeReplacesIsKeptFirst(t *testing.T) {
	t.Parallel()
	for what, change := range map[string]func(d *device) error{
		"edit":   func(d *device) error { return update(d, idA, body("by the river\n")) },
		"delete": func(d *device) error { return d.s.Delete(space.Author{}, idA) },
		"move":   func(d *device) error { _, err := d.s.Move(space.Author{}, idA, "Wood"); return err },
	} {
		d := ownSeeded(t).open()
		text := d.files()["Alder.md"]
		if _, err := d.st.own.db.Exec(`UPDATE text SET packed = 0, data = x'41'`); err != nil {
			t.Fatal(err)
		}
		d.step = func(name string) {
			if name != "records placed" {
				return
			}
			if _, ok, err := getText(context.Background(), d.st.own.db, gitstore.BlobID([]byte(text))); !ok || err != nil {
				t.Errorf("%s: %v %v", what, ok, err)
			}
			// Without the journal and the versions the text is a file still.
			k := d.copyTo(filepath.Join(t.TempDir(), "d"))
			mustAll(t, os.RemoveAll(filepath.Join(k.dir, "state")), os.Remove(k.versionsFile()))
			os.Remove(k.versionsFile() + "-wal")
			k.open()
			if !slices.Contains(slices.Concat(slices.Collect(maps.Values(k.files())), slices.Collect(maps.Values(k.kept()))), text) {
				t.Errorf("%s: the text is nowhere", what)
			}
		}
		mustAll(t, change(d))
		d.step = nil
	}
}

// putBack takes the databases in these folders back to how the device k has them.
func (d *device) putBack(k *device, dirs ...string) {
	d.t.Helper()
	for _, dir := range dirs {
		if err := errors.Join(os.RemoveAll(filepath.Join(d.dir, dir)), os.CopyFS(filepath.Join(d.dir, dir), os.DirFS(filepath.Join(k.dir, dir)))); err != nil {
			d.t.Fatal(err)
		}
	}
}

// A copy.db that is older than the files and the versions changes neither.
func TestAnOldCopyChangesNothing(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	d.close()
	old := d.copyTo(filepath.Join(t.TempDir(), "d"))
	d.open()
	_, err := d.s.Move(space.Author{}, idA, "Wood")
	mustAll(t, err, update(d, idC, body("by the river\n")))
	_, err = d.s.Move(space.Author{}, idC, "Forest")
	mustAll(t, err, d.s.Delete(space.Author{}, idB), update(d, idD, body("DOGWOOD\n")))
	want, was := d.files(), d.recorded()
	d.close()
	d.putBack(old, "copy")
	d.open()
	if err := errors.Join(same(want, d.files()), same(want, d.listed()), same(want, d.lastVersions())); err != nil {
		t.Fatal(err)
	}
	wantList(t, "versions", d.recorded(), was)
}

// Files that are newer than both databases are changes of their pages: what they
// hold is not put where nobody looks, nor lost with the next save.
func TestAnOwnersFilesAreNewerThanTheDatabases(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	d.close()
	old := d.copyTo(filepath.Join(t.TempDir(), "d"))
	d.open()
	mustAll(t, update(d, idA, body("by the river\n")), update(d, idD, body("DOGWOOD\n"))) // the second of the same size
	_, err := d.s.Move(space.Author{}, idC, "Forest")
	mustAll(t, err, update(d, idC, body("cedar, moved\n")))
	want := d.files()
	d.close()
	d.putBack(old, "copy", "kept")
	d.open()
	if err := errors.Join(same(want, d.files()), same(want, d.listed()), same(want, d.lastVersions())); err != nil {
		t.Fatal(err)
	}
	wantList(t, "longer", d.history(idA), []string{"edit Alder.md by the river", "add Alder.md alder"})
	wantList(t, "of the same size", d.history(idD), []string{"edit Wood/Dogwood.md DOGWOOD", "add Wood/Dogwood.md dogwood"})
	wantList(t, "moved", d.history(idC), []string{"edit Forest/Cedar.md cedar, moved", "add Wood/Cedar.md cedar"})
	for p := range d.kept() {
		if !strings.HasPrefix(p, "versions.db") {
			t.Errorf("put aside: %s", p)
		}
	}
	// What is no text of the page is no change of it, also with the same size.
	d.close()
	d.put("Alder.md", strings.Repeat("\x00", len(want["Alder.md"])))
	d.put("Wood/Dogwood.md", want["Wood/Dogwood.md"][:60]+strings.Repeat("\x00", len(want["Wood/Dogwood.md"])-60))
	d.open()
	if err := errors.Join(same(want, d.files()), same(want, d.listed())); err != nil {
		t.Fatal(err)
	}
}

// A start after files got other times (a backup that was put back) reads them once.
func TestOtherTimesOfFilesAreNoChange(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	n := len(d.recorded())
	d.close()
	at := time.Now().Add(-time.Hour)
	for p := range d.files() {
		mustAll(t, os.Chtimes(filepath.Join(d.root(), filepath.FromSlash(p)), at, at))
	}
	want := d.files()
	d.open()
	if err := errors.Join(same(want, d.files()), same(want, d.listed())); err != nil || len(d.recorded()) != n {
		t.Fatal(err, d.recorded())
	}
	seen, err := d.st.seenTimes(context.Background())
	mustAll(t, err)
	if seen["Alder.md"] != at.UnixNano() {
		t.Error("it will be read again")
	}
}

// Without copy.db, with a change whose content was lost and a file of the size
// that is known: the space opens, with the file as it is.
func TestALostChangeAndAFileOfTheSameSize(t *testing.T) {
	t.Parallel()
	for _, versions := range []bool{true, false} {
		d := ownSeeded(t).open()
		var k *device
		d.step = func(name string) {
			if name == "journaled" {
				k = d.copyTo(filepath.Join(t.TempDir(), "d"))
			}
		}
		mustAll(t, update(d, idA, body(strings.Repeat("a long text\n", 10_000))))
		d.step = nil
		staged := 0
		for p := range filesIn(t, filepath.Join(k.dir, "state")) {
			if strings.HasPrefix(p, "tx-") {
				staged++
				mustAll(t, os.Remove(filepath.Join(k.dir, "state", p)))
			}
		}
		if staged == 0 {
			t.Fatal("nothing was staged", slices.Collect(maps.Keys(filesIn(t, filepath.Join(k.dir, "state")))))
		}
		mustAll(t, os.RemoveAll(filepath.Join(k.dir, "copy")))
		if !versions {
			mustAll(t, os.RemoveAll(filepath.Join(k.dir, "kept")))
		}
		k.put("Alder.md", pageText(idA, "Alder", "ALDER\n"))
		want := k.files()
		k.open()
		if err := errors.Join(same(want, k.files()), same(want, k.listed()), same(want, k.lastVersions())); err != nil {
			t.Errorf("with versions %v: %v", versions, err)
		}
	}
}

// Without the versions a start does not hold the texts of all pages at a time.
func TestVersionsBeginWithoutMuchMemory(t *testing.T) {
	d := newDevice(t)
	d.own = true
	const pages, size = 300, 400_000
	for i := range pages {
		id := fmt.Sprintf("0A0A0A%04d", i)
		d.put(fmt.Sprintf("Page %d.md", i), pageText(id, fmt.Sprint("Page ", i), strings.Repeat(fmt.Sprintf("%07d\n", i), size/8)))
	}
	st := NewOwn(d.options())
	defer st.Close()
	// Collected often, so that what is measured is what is held, not what waits to be collected.
	defer debug.SetGCPercent(debug.SetGCPercent(10))
	runtime.GC()
	var m runtime.MemStats
	runtime.ReadMemStats(&m)
	before, most := m.HeapAlloc, uint64(0)
	stop, done := make(chan struct{}), make(chan struct{})
	go func() {
		defer close(done)
		for {
			select {
			case <-stop:
				return
			case <-time.After(5 * time.Millisecond):
				runtime.ReadMemStats(&m)
				most = max(most, m.HeapAlloc)
			}
		}
	}()
	err := st.Begin(context.Background(), nil)
	if err == nil {
		_, err = st.PutRight(context.Background())
	}
	close(stop)
	<-done
	mustAll(t, err)
	t.Logf("it took %d MB", (int64(most)-int64(before))>>20)
	if most > before+pages*size/3 {
		t.Errorf("it took %d MB, the pages are %d", (most-before)>>20, pages*size>>20)
	}
}

// The older versions and a page are lost while that page moves: the others are
// there, and the space is.
func TestAnOwnersChangeWhoseContentIsLost(t *testing.T) {
	t.Parallel()
	for _, journal := range []bool{true, false} {
		d := ownSeeded(t).open()
		var k *device
		d.step = func(name string) {
			if name == "records placed" {
				k = d.copyTo(filepath.Join(t.TempDir(), "d"))
			}
		}
		_, err := d.s.Move(space.Author{}, idA, "Wood")
		d.step = nil
		mustAll(t, err, os.RemoveAll(filepath.Join(k.dir, "kept")))
		os.Remove(filepath.Join(k.root(), "Alder.md"))
		os.Remove(filepath.Join(k.root(), "Wood", "Alder.md"))
		if !journal {
			mustAll(t, os.RemoveAll(filepath.Join(k.dir, "state")))
		}
		want := k.files()
		k.open()
		if err := errors.Join(same(want, k.files()), same(want, k.listed()), same(want, k.lastVersions())); err != nil {
			t.Fatalf("with the journal %v: %v", journal, err)
		}
		mustAll(t, update(k, idB, body("next\n")))
	}
}

// A file that is not as it was noted is written again, and what it held is kept
// when nothing else has that.
func TestAnOwnersFileThatIsNotAsNoted(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	mustAll(t, update(d, idA, body("by the river\n")))
	want := d.files()
	d.close()
	d.put("Alder.md", "")
	d.put("Birch.md", "nobody has this")
	mustAll(t, os.Remove(filepath.Join(d.root(), "Wood", "Cedar.md")))
	d.open()
	if err := errors.Join(same(want, d.files()), same(want, d.listed()), same(want, d.lastVersions())); err != nil {
		t.Fatal(err)
	}
	if !slices.Contains(slices.Collect(maps.Values(d.kept())), "nobody has this") {
		t.Error("what the file held is gone")
	}
}

// ownCleaned is a space whose attachment was removed by the cleanup, which wants
// it to be a week old.
func ownCleaned(t *testing.T) (d *device, clock *time.Time) {
	now := time.Now().Add(-20 * 24 * time.Hour)
	d, clock = ownSeeded(t), &now
	d.now = func() time.Time { return *clock }
	d.open()
	*clock = time.Now()
	return d, clock
}

const river = "assets/" + idA + "/river.png"

func cleanUp(d *device) error {
	res, err := d.s.RemoveUnreferencedAttachments(context.Background(), space.Author{}, space.CleanupInput{All: true})
	if err == nil && (len(res.Removed) != 1 || res.Commit == "") {
		err = fmt.Errorf("removed: %+v", res)
	}
	return err
}

// An attachment that the cleanup removes is kept beside the space for the days it
// can be put back, and not in the database.
func TestARemovedAttachmentComesBack(t *testing.T) {
	t.Parallel()
	d, clock := ownCleaned(t)
	ctx := context.Background()
	want := d.files()
	mustAll(t, cleanUp(d))
	if _, ok := d.files()[river]; ok {
		t.Fatal("it is still there")
	}
	for range 2 { // and after a start
		rs, err := d.s.RemovedAttachments(ctx)
		if err != nil || len(rs) != 1 || rs[0].Path != river || rs[0].Bytes != int64(len(want[river])) || rs[0].RemovedBy != "" {
			t.Fatalf("%+v %v", rs, err)
		}
		d.close()
		d.open()
	}
	var n int
	mustAll(t, d.st.own.db.QueryRow(`SELECT COUNT(*) FROM text WHERE blob = ?`, gitstore.BlobID([]byte(want[river]))).Scan(&n))
	if n != 0 {
		t.Error("the attachment is in the database")
	}
	_, err := d.s.RestoreAttachments(ctx, space.Author{}, []string{river})
	mustAll(t, err)
	if err := errors.Join(same(want, d.files()), same(want, d.listed()), same(want, d.lastVersions())); err != nil {
		t.Fatal(err)
	}
	if rs, err := d.s.RemovedAttachments(ctx); err != nil || len(rs) != 0 {
		t.Fatalf("%+v %v", rs, err)
	}
	// Once the days are over it goes for good; what is in the space stays.
	removed := filepath.Join(d.dir, "kept", "removed")
	if len(filesIn(t, removed)) != 1 {
		t.Fatal(filesIn(t, removed))
	}
	*clock = clock.Add(29 * 24 * time.Hour)
	d.close()
	d.open()
	if len(filesIn(t, removed)) != 1 {
		t.Fatal("it is gone before its time")
	}
	// Not by a clock that is ahead at one start, nor by changes made with it.
	right := *clock
	*clock = clock.Add(400 * 24 * time.Hour)
	for range 2 {
		d.close()
		d.open()
		if len(filesIn(t, removed)) != 1 {
			t.Fatal("a clock that is ahead took it")
		}
		mustAll(t, update(d, idA, body(fmt.Sprint(clock.Unix(), len(d.recorded()), "\n"))))
	}
	*clock = right.Add(5 * 24 * time.Hour)
	for i := range 3 {
		*clock = clock.Add(24 * time.Hour)
		mustAll(t, update(d, idA, body(fmt.Sprint("day ", i, "\n"))))
	}
	want = d.files()
	d.close()
	d.open()
	if got := filesIn(t, removed); len(got) != 0 {
		t.Fatalf("kept for ever: %v", got)
	}
	if err := same(want, d.files()); err != nil {
		t.Fatal(err)
	}
}

// An attachment whose content is nowhere any more is not offered.
func TestARemovedAttachmentThatIsGoneIsNotOffered(t *testing.T) {
	t.Parallel()
	d, _ := ownCleaned(t)
	mustAll(t, cleanUp(d), os.RemoveAll(filepath.Join(d.dir, "kept", "removed")))
	if rs, err := d.s.RemovedAttachments(context.Background()); err != nil || len(rs) != 0 {
		t.Fatalf("%+v %v", rs, err)
	}
}

// What an owner has is on this device only, all of it.
func TestAnOwnersSpaceIsNowhereElse(t *testing.T) {
	t.Parallel()
	d := ownSeeded(t).open()
	ctx := context.Background()
	got, err := d.owner.Unsent(ctx)
	if err != nil || len(got) != len(d.files()) {
		t.Fatal(got, err)
	}
	a, err := d.owner.Mark(ctx)
	mustAll(t, err, update(d, idA, body("by the river\n")))
	b, err := d.owner.Mark(ctx)
	mustAll(t, err)
	if a == b {
		t.Error("the mark is the same after a change")
	}
	mustAll(t, d.owner.Fold(ctx))
	for _, f := range []string{d.versionsFile(), filepath.Join(d.dir, "copy", dbFile)} {
		if fi, err := os.Stat(f + "-wal"); err == nil && fi.Size() > 0 {
			t.Errorf("%s has %d bytes beside it", f, fi.Size())
		} else if err != nil && !errors.Is(err, fs.ErrNotExist) {
			t.Error(err)
		}
	}
}

// Changes in any order, with starts between them and copy.db lost at times: the
// store, the folder and the newest versions are the same, and every text a page
// ever had is a version of it, in its order.
func TestAnOwnerAtRandom(t *testing.T) {
	t.Parallel()
	seed := rand.Uint64()
	r := rand.New(rand.NewPCG(seed, 1))
	d := ownSeeded(t).open()
	texts := map[string][]string{idA: {"alder"}, idB: {"birch"}, idC: {"cedar"}, idD: {"dogwood"}}
	ids := []string{idA, idB, idC, idD}
	for i := range 250 {
		id := ids[r.IntN(len(ids))]
		var err error
		what := r.IntN(12)
		switch {
		case what < 6:
			text := fmt.Sprint("text ", r.IntN(40))
			if err = update(d, id, body(text+"\n")); err == nil && texts[id][len(texts[id])-1] != text {
				texts[id] = append(texts[id], text)
			}
		case what == 6:
			_, err = d.s.Move(space.Author{}, id, []string{"", "Wood", "Forest", "Wood/Deep"}[r.IntN(4)])
		case what == 7:
			from, to := []string{"Wood", "Forest", "Field"}[r.IntN(3)], []string{"Wood", "Forest", "Field"}[r.IntN(3)]
			d.s.MoveFolder(space.Author{}, from, to) // refused when it is not there, or something is
		case what == 8:
			var p *space.Page
			text := fmt.Sprint("made ", i)
			if p, err = d.s.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Made"}}, Body: text + "\n"}); err == nil {
				ids, texts[p.ID] = append(ids, p.ID), []string{text}
			}
		case what == 9 && len(ids) > 4:
			err = d.s.Delete(space.Author{}, id)
			ids = slices.DeleteFunc(ids, func(x string) bool { return x == id })
		case what == 10:
			d.close()
			err = d.start()
		case what == 11:
			d.close()
			mustAll(t, os.RemoveAll(filepath.Join(d.dir, "copy")))
			err = d.start()
		}
		if err != nil {
			t.Fatalf("seed %d, change %d (%d): %v", seed, i, what, err)
		}
		if files := d.files(); i%10 == 0 || what > 9 {
			if err := errors.Join(same(files, d.listed()), same(files, d.lastVersions())); err != nil {
				t.Fatalf("seed %d, change %d (%d): %v", seed, i, what, err)
			}
		}
	}
	for _, id := range ids {
		var got []string
		for _, h := range slices.Backward(d.history(id)) {
			if !strings.HasPrefix(h, "move ") {
				_, text, _ := strings.Cut(h, ".md ")
				got = append(got, text)
			}
		}
		wantList(t, fmt.Sprintf("seed %d, texts of %s", seed, id), got, texts[id])
	}
}
