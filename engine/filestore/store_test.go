package filestore

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/convert"
	"petalbook.app/core/testguard/notemp"
)

// Under the race detector and on Windows the stop tests try a part of the cuts, another one in
// each run: cutSeed says which, -1 for all. Of an owner's, whose rules are most of
// them the same, they always do (ownSeed).
const cutParts = 4

var cutSeed, ownSeed = -1, -1

// leftOut says whether the n-th cut of a test is not tried in this run.
func leftOut(n int) bool { return cutSeed >= 0 && n%cutParts != cutSeed }

func (d *device) leftOut(n int) bool {
	return leftOut(n) || d.own && ownSeed >= 0 && n%cutParts != ownSeed
}

// TestMain runs every test of the package with a git first in PATH that leaves a
// mark: a space kept in files starts no program. SQLite has no folder for
// temporary files, as in an app on Android.
func TestMain(m *testing.M) {
	notemp.Everywhere()
	ownSeed = rand.IntN(cutParts)
	if v := os.Getenv("PB_TEST_CUTS"); v == "all" {
		ownSeed = -1
	} else if n, err := strconv.Atoi(v); err == nil {
		ownSeed = n
	}
	of := "of the cuts of an owner's stop"
	if raceDetector || runtime.GOOS == "windows" { // slow there, and no phone
		cutSeed = ownSeed
		of = "of the cuts of a stop"
	}
	fmt.Fprintf(os.Stderr, "%s, part %d of %d is tried (PB_TEST_CUTS=%d; all for all of them)\n", of, ownSeed, cutParts, ownSeed)
	os.Exit(func() int {
		if runtime.GOOS == "windows" || os.Getenv(joinedEnv) != "" {
			return m.Run()
		}
		dir, err := os.MkdirTemp("", "programs")
		if err != nil {
			panic(err)
		}
		defer os.RemoveAll(dir)
		mark := filepath.Join(dir, "started")
		if err := os.WriteFile(filepath.Join(dir, "git"), []byte("#!/bin/sh\necho \"$@\" >> '"+mark+"'\nexit 1\n"), 0o755); err != nil {
			panic(err)
		}
		pathBefore = os.Getenv("PATH")
		os.Setenv("PATH", dir)
		code := m.Run()
		if what, err := os.ReadFile(mark); err == nil {
			println("a program was started:\n" + string(what))
			return 1
		}
		return code
	}())
}

func (d *device) recordFile(k key) string { return filepath.Join(d.dir, "unsent", k.fileName()) }

func mustUpdate(t *testing.T, d *device, id, text string) {
	t.Helper()
	if err := update(d, id, body(text)); err != nil {
		t.Fatal(err)
	}
}

// What is not sent is in a record at the time of the answer, readable with
// nothing but the file: both texts, and what they are of.
func TestASaveIsInItsRecord(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	mustUpdate(t, d, idA, "by the river\n")
	data, err := os.ReadFile(d.recordFile(pageKey(idA)))
	if err != nil {
		t.Fatal(err)
	}
	r, err := decodeRecord(data)
	if err != nil {
		t.Fatal(err)
	}
	if r.Space != "space" || r.Owner != "ann" || r.Page != idA || r.From.Path != "Alder.md" || r.To.Path != "Alder.md" || r.Version != 1 ||
		string(r.from) != pageText(idA, "Alder", "alder\n") || string(r.to) != d.files()["Alder.md"] || !strings.Contains(string(r.to), "by the river") {
		t.Fatalf("%+v\n%q\n%q", r, r.from, r.to)
	}
	// Only the file has moved: neither text is there.
	if _, err := d.s.Move(space.Author{}, idB, "Wood"); err != nil {
		t.Fatal(err)
	}
	if data, err = os.ReadFile(d.recordFile(pageKey(idB))); err != nil {
		t.Fatal(err)
	}
	if r, err = decodeRecord(data); err != nil || r.FromText || r.ToText || r.From.Path != "Birch.md" || r.To.Path != "Wood/Birch.md" {
		t.Fatalf("%+v %v", r, err)
	}
}

// Every change of one bit, and every shorter form, of a record is found.
func TestADamagedRecordIsFound(t *testing.T) {
	t.Parallel()
	r := &record{Page: idA, Version: 3, From: side{Path: "a.md", Blob: gitstore.BlobID([]byte("one")), Size: 3}, FromText: true, from: []byte("one"),
		To: side{Path: "b.md", Blob: gitstore.BlobID([]byte("two")), Size: 3}, ToText: true, to: []byte("two")}
	data, err := r.encode()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := decodeRecord(data); err != nil {
		t.Fatal(err)
	}
	for i := range data {
		if _, err := decodeRecord(data[:i]); err == nil {
			t.Fatalf("cut at %d it is taken", i)
		}
		for bit := range 8 {
			bad := append([]byte(nil), data...)
			bad[i] ^= 1 << bit
			if _, err := decodeRecord(bad); err == nil {
				t.Fatalf("bit %d of byte %d changed, it is taken", bit, i)
			}
		}
	}
	evil := &record{Page: idA, To: side{Path: "../outside.md"}}
	if data, err = evil.encode(); err != nil {
		t.Fatal(err)
	}
	if _, err := decodeRecord(data); err == nil {
		t.Fatal("a file outside the space is taken")
	}
}

// A page whose record cannot be read stays as it is: its file is neither put
// back nor moved away, it counts as not sent, and the record is kept. A save of
// the page makes a new record.
func TestAPageWithADamagedRecordIsLeftAlone(t *testing.T) {
	t.Parallel()
	for _, moved := range []bool{false, true} {
		d := seeded(t).open()
		mustUpdate(t, d, idA, "by the river\n")
		if moved {
			if _, err := d.s.Move(space.Author{}, idA, "Wood"); err != nil {
				t.Fatal(err)
			}
		}
		d.close()
		want := d.files()
		file := d.recordFile(pageKey(idA))
		if err := os.WriteFile(file, []byte("not a record"), 0o600); err != nil {
			t.Fatal(err)
		}
		for range 2 {
			if err := d.start(); err != nil {
				t.Fatal(err)
			}
			if err := same(want, d.files()); err != nil {
				t.Fatalf("moved %v: %v", moved, err)
			}
			if d.unsent() == "" {
				t.Fatal("nothing is said to be not sent")
			}
			d.close()
		}
		if bad, _ := filepath.Glob(file + badMark + "*"); len(bad) != 1 {
			t.Fatalf("the damaged record is not kept: %v", bad)
		}
		d.open()
		mustUpdate(t, d, idA, "by the lake\n")
		data, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if r, err := decodeRecord(data); err != nil || r.From.Path != "Alder.md" || !strings.Contains(string(r.to), "by the lake") {
			t.Fatalf("moved %v: the new record: %+v %v", moved, r, err)
		}
	}
}

// A record of a newer version of the app is neither read nor thrown away, and
// its page cannot be changed.
func TestARecordOfANewerVersionIsKept(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	mustUpdate(t, d, idA, "by the river\n")
	d.close()
	file := d.recordFile(pageKey(idA))
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	data = []byte(strings.Replace(string(data), recordMagic+" 1 ", recordMagic+" 2 ", 1))
	if err := os.WriteFile(file, data, 0o600); err != nil {
		t.Fatal(err)
	}
	want := d.files()
	d.open()
	if err := update(d, idA, body("by the lake\n")); !errors.Is(err, convert.ErrNewer) {
		t.Fatalf("the page was changed, or it is not said why: %v", err)
	}
	mustUpdate(t, d, idB, "goes on\n")
	want["Birch.md"] = d.files()["Birch.md"]
	if err := same(want, d.files()); err != nil {
		t.Fatal(err)
	}
	if now, err := os.ReadFile(file); err != nil || string(now) != string(data) {
		t.Fatalf("the record was changed: %v", err)
	}
}

// Without copy.db, or with one that is damaged, the space opens with all that is
// not sent; the damaged one is kept.
func TestTheDatabaseIsBuiltAnew(t *testing.T) {
	t.Parallel()
	for name, harm := range map[string]func(file string) error{
		"gone": os.Remove,
		"no database": func(file string) error {
			return os.WriteFile(file, []byte(strings.Repeat("not a database ", 1000)), 0o644)
		},
		"damaged": func(file string) error {
			data, err := os.ReadFile(file)
			if err != nil {
				return err
			}
			for i := 100; i < len(data); i++ {
				data[i] ^= 0x5a
			}
			return os.WriteFile(file, data, 0o644)
		},
	} {
		t.Run(name, func(t *testing.T) {
			d := seeded(t).open()
			mustUpdate(t, d, idA, "by the river\n")
			if err := d.s.Delete(space.Author{}, idB); err != nil {
				t.Fatal(err)
			}
			if _, err := d.s.Move(space.Author{}, idC, ""); err != nil {
				t.Fatal(err)
			}
			want, unsent := d.files(), d.unsent()
			d.close()
			file := filepath.Join(d.dir, "copy", dbFile)
			if err := harm(file); err != nil {
				t.Fatal(err)
			}
			d.open()
			if err := same(want, d.files()); err != nil {
				t.Fatal(err)
			}
			if err := same(want, d.listed()); err != nil {
				t.Fatal(err)
			}
			if got := d.unsent(); got != unsent {
				t.Fatalf("not sent: %q, not %q", got, unsent)
			}
			if old, _ := filepath.Glob(file + oldExt); (len(old) == 0) != (name == "gone") {
				t.Fatalf("kept: %v", old)
			}
			if v, err := getState(context.Background(), d.st.db, stateUnsure); err != nil || v == "" {
				t.Fatalf("the server's side is taken for certain: %q %v", v, err)
			}
			// The server's text of an edited page is what the record had.
			row, ok, err := oneRow(context.Background(), d.st.db, `key = ?`, pageKey(idA))
			if err != nil || !ok || row.side.Blob != gitstore.BlobID([]byte(pageText(idA, "Alder", "alder\n"))) {
				t.Fatalf("%+v %v %v", row, ok, err)
			}
		})
	}
}

// What a file holds is never an edit: a file changed, or put there, behind the
// space's back is not sent. It is written again, or moved aside, at the start.
func TestAFileIsNeverAnEdit(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	mustUpdate(t, d, idA, "by the river\n")
	want, unsent := d.files(), d.unsent()
	d.close()
	d.put("Alder.md", pageText(idA, "Alder", "of nobody\n"))
	d.put("Birch.md", "")
	d.put("Wood/Stray.md", pageText("0E0E0E0E0E", "Stray", "of nobody\n"))
	d.open()
	if got := d.unsent(); got != unsent {
		t.Fatalf("not sent: %q", got)
	}
	if err := same(want, d.files()); err != nil {
		t.Fatal(err)
	}
	kept := filesIn(t, filepath.Join(d.dir, "kept"))
	if len(kept) != 1 {
		t.Fatalf("kept aside: %v", kept)
	}
	for p, x := range kept {
		if !strings.HasSuffix(p, "Wood/Stray.md") || !strings.Contains(x, "of nobody") {
			t.Fatalf("%s: %q", p, x)
		}
	}
}

// A second page with an id that is here is another page.
func TestTwoPagesWithOneID(t *testing.T) {
	t.Parallel()
	d := seeded(t)
	d.put("Wood/Alder.md", pageText(idA, "Alder", "the other\n"))
	d.open()
	want := d.files()
	if err := same(want, d.listed()); err != nil {
		t.Fatal(err)
	}
	d.close()
	d.open()
	if err := same(want, d.files()); err != nil {
		t.Fatal(err)
	}
}

// stop makes the steps of the store with these names fail.
func (d *device) stop(names ...string) {
	d.st.opt.step = func(name string) error {
		for _, n := range names {
			if n == name {
				return errors.New("no space left")
			}
		}
		return nil
	}
}

// A change that cannot be noted is refused, and nothing has changed.
func TestAChangeThatCannotBeNotedIsNotMade(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	mustUpdate(t, d, idA, "first\n")
	want, unsent := d.files(), d.unsent()
	// The folder of the records does not take a file.
	d.st.opt.Unsent = filepath.Join(d.dir, "nowhere")
	if err := update(d, idA, body("second\n")); err == nil {
		t.Fatal("it was answered")
	}
	d.st.opt.Unsent = filepath.Join(d.dir, "unsent")
	for range 2 {
		if err := same(want, d.files()); err != nil {
			t.Fatal(err)
		}
		if got := d.unsent(); got != unsent {
			t.Fatalf("not sent: %q", got)
		}
		d.close() // the journal says that it was given up
		d.open()
	}
	mustUpdate(t, d, idA, "third\n")
}

// A change whose end cannot be put on the disk is answered, being in its record,
// and is put right before the next change; while it cannot be, none is made.
func TestAChangeIsPutRightBeforeTheNext(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	d.stop("files written")
	mustUpdate(t, d, idA, "first\n")
	var un *space.UnavailableError
	if err := update(d, idB, body("second\n")); !errors.As(err, &un) {
		t.Fatalf("the next change: %v", err)
	}
	d.stop()
	mustUpdate(t, d, idB, "second\n")
	if d.unsent() != "Alder.md Birch.md" {
		t.Fatal(d.unsent())
	}
	d.close()
	d.open()
	if x := d.files(); !strings.Contains(x["Alder.md"], "first") || !strings.Contains(x["Birch.md"], "second") {
		t.Fatal(x)
	}
}

// What takes a repository says that there is none.
func TestWithoutARepository(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	if err := d.s.EnableSync(context.Background(), space.SyncOptions{URL: "https://example.com/a.git", Branch: "main"}); !errors.Is(err, gitstore.ErrNoRepository) {
		t.Errorf("sync: %v", err)
	}
	if _, _, err := d.s.History(context.Background(), idA, 10, ""); !errors.Is(err, gitstore.ErrNoVersions) {
		t.Errorf("history: %v", err)
	}
	if _, err := d.s.Apply(context.Background(), space.Author{Name: "Bo", Email: "bo@example.test"}, "chg-1", []space.ApplyFile{{Page: idA, Path: "A.md", Data: []byte("x")}}); !errors.Is(err, gitstore.ErrNoRepository) {
		t.Errorf("an apply: %v", err)
	}
	var out strings.Builder
	if err := d.s.Changes(context.Background(), space.ChangesRequest{}, &out); !errors.Is(err, gitstore.ErrNoRepository) || out.Len() != 0 {
		t.Errorf("changes: %v %q", err, out.String())
	}
	// Older versions are on the server: that is said, and not that there are none.
	var nc *space.NotCachedError
	if _, _, err := d.s.History(context.Background(), idA, 10, ""); !errors.As(err, &nc) || !strings.Contains(err.Error(), "server") {
		t.Errorf("history: %v", err)
	}
	if _, err := d.s.Version(context.Background(), idA, strings.Repeat("a", 40)); !errors.As(err, &nc) {
		t.Errorf("a version: %v", err)
	}
	if got, err := d.s.RemovedAttachments(context.Background()); !errors.As(err, &nc) {
		t.Errorf("removed attachments: %v %v", got, err)
	}
	if _, err := space.Open(space.Options{Root: d.root(), Store: d.st}); err == nil {
		t.Error("it opens with no place for its state")
	}
	if _, err := space.Open(space.Options{Root: d.root(), Store: d.st, StateDir: filepath.Join(d.root(), "state")}); err == nil {
		t.Error("its state is among its pages")
	}
}

// A file that cannot be written (a full disk, here a folder that takes none)
// leaves the old text, and nothing of the new one in the records.
func TestAFileThatCannotBeWrittenChangesNothing(t *testing.T) {
	t.Parallel()
	if runtime.GOOS == "windows" || os.Getuid() == 0 {
		t.Skip("needs a folder that refuses to be written")
	}
	d := seeded(t).open()
	mustUpdate(t, d, idA, "first\n")
	want, unsent := d.files(), d.unsent()
	if err := os.Chmod(d.root(), 0o500); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { os.Chmod(d.root(), 0o700) })
	for _, id := range []string{idA, idB} {
		if err := update(d, id, body("second\n")); err == nil {
			t.Fatal("it was answered")
		}
	}
	os.Chmod(d.root(), 0o700)
	for range 2 {
		if err := same(want, d.files()); err != nil {
			t.Fatal(err)
		}
		if err := same(want, d.listed()); err != nil {
			t.Fatal(err)
		}
		if got := d.unsent(); got != unsent {
			t.Fatalf("not sent: %q", got)
		}
		d.close()
		d.open()
	}
	mustUpdate(t, d, idB, "third\n")
}

// A damaged page of the server's comes back from copy.db; one whose text is
// nowhere else is left, and the space opens.
func TestADamagedFileIsWrittenAgain(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	want := d.files()
	d.close()
	d.put("Birch.md", "")
	os.Remove(filepath.Join(d.root(), "Wood", "Cedar.md"))
	d.open()
	if err := same(want, d.files()); err != nil {
		t.Fatal(err)
	}
	if d.unsent() != "" {
		t.Fatal(d.unsent())
	}
}

// The journal is replaced by a shorter one once a start has finished what it
// held. If a power cut brings the replaced file back, what it held is over: a
// save made since stays.
func TestAJournalThatComesBackChangesNothing(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	var k *device
	d.step = func(name string) {
		if name == "journaled" && k == nil {
			k = d.copyTo(filepath.Join(t.TempDir(), "d"))
		}
	}
	mustUpdate(t, d, idA, "first\n")
	journal := filepath.Join(k.dir, "state", "pending.journal")
	if err := os.Link(journal, journal+".was"); err != nil {
		t.Skip("no second names here: ", err)
	}
	k.open()
	mustUpdate(t, k, idA, "second\n")
	k.close()
	if err := os.Rename(journal+".was", journal); err != nil {
		t.Fatal(err)
	}
	k.open()
	if x := k.files()["Alder.md"]; !strings.Contains(x, "second") {
		t.Fatalf("the page went back: %q", x)
	}
}
