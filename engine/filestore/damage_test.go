package filestore

import (
	"context"
	"errors"
	"fmt"
	"maps"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"testing"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

// look opens the store of d to look at it, as the copies' service does beside the
// open space.
func (d *device) look() *Store {
	o := d.options()
	o.Look = true
	return New(o)
}

// A look at a space changes nothing, and what is saved meanwhile stays: records
// that are being written are not taken for what a stop left.
func TestALookBesideTheOpenSpace(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	mustUpdate(t, d, idA, "text 0\n")
	stop := make(chan struct{})
	var looks sync.WaitGroup
	for range 2 {
		looks.Go(func() {
			for n := 0; ; n++ {
				select {
				case <-stop:
					return
				default:
				}
				l := d.look()
				if got, err := l.Unsent(context.Background()); err != nil || len(got) != 1 || got[0] != "Alder.md" {
					t.Errorf("look %d: %v %v", n, got, err)
				}
				if _, _, err := l.ReadBlob(context.Background(), "HEAD", "Alder.md"); err != nil && !errors.Is(err, errMoved) {
					t.Errorf("look %d: %v", n, err)
				}
				l.Close()
			}
		})
	}
	const saves = 150
	for n := 1; n <= saves; n++ {
		if err := update(d, idA, body(fmt.Sprintf("text %d\n", n))); err != nil {
			t.Errorf("save %d: %v", n, err)
		}
	}
	close(stop)
	looks.Wait()
	d.close()
	d.open()
	if x := d.files()["Alder.md"]; !strings.Contains(x, fmt.Sprintf("text %d\n", saves)) {
		t.Errorf("after the start it holds %q", x)
	}
}

// What a stop left is seen by a look as it is, and is left for the space to put
// right; so is a database that cannot be used.
func TestALookPutsNothingRight(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	mustUpdate(t, d, idA, "first\n")
	mustUpdate(t, d, idB, "first\n")
	d.close()
	a, b := d.recordFile(pageKey(idA)), d.recordFile(pageKey(idB))
	for from, to := range map[string]string{a: a + prevExt, b: b + newExt} {
		if err := os.Rename(from, to); err != nil {
			t.Fatal(err)
		}
	}
	unsent := func() map[string]string { return filesIn(t, filepath.Join(d.dir, "unsent")) }
	was := unsent()
	see := func() {
		t.Helper()
		l := d.look()
		defer l.Close()
		if got, err := l.Unsent(context.Background()); err != nil || strings.Join(got, " ") != "Alder.md" {
			t.Errorf("not sent: %v %v", got, err)
		}
		if err := l.Begin(context.Background(), nil); err == nil {
			t.Error("a look begins")
		}
		if _, err := l.PutRight(context.Background()); err == nil {
			t.Error("a look puts right")
		}
		if !maps.Equal(was, unsent()) {
			t.Error("the records have changed")
		}
	}
	see()
	db := filepath.Join(d.dir, "copy", dbFile)
	if err := os.Remove(db); err != nil {
		t.Fatal(err)
	}
	see()
	l := d.look()
	defer l.Close()
	if _, err := l.ListTree(context.Background(), "HEAD"); err == nil {
		t.Error("the files are listed without the database")
	}
	if _, err := os.Stat(db); !gone(err) {
		t.Errorf("a look made a database: %v", err)
	}
}

// Any page of copy.db can be damaged, and any piece of it missing: the space
// opens, with everything that is here and what is not sent.
func TestAnyDamageOfTheDatabase(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	mustUpdate(t, d, idA, "by the river\n")
	if err := d.s.Delete(space.Author{}, idB); err != nil {
		t.Fatal(err)
	}
	want, unsent := d.files(), d.unsent()
	d.close()
	db := filepath.Join("copy", dbFile)
	whole, err := os.ReadFile(filepath.Join(d.dir, db))
	if err != nil {
		t.Fatal(err)
	}
	const size = 4096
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
			if err := os.WriteFile(filepath.Join(k.dir, db), harm(append([]byte{}, whole...)), 0o644); err != nil {
				t.Fatal(err)
			}
			if err := k.start(); err != nil {
				t.Errorf("%s: the space does not open: %v", where, err)
				continue
			}
			if err := same(want, k.files()); err != nil {
				t.Errorf("%s: %v", where, err)
			}
			if got := k.unsent(); got != unsent {
				t.Errorf("%s: not sent: %q", where, got)
			}
			// What is found only now is put right by the next change.
			for _, id := range []string{idC, idD} {
				if err := update(k, id, body("next\n")); err != nil {
					t.Errorf("%s: a save: %v", where, err)
				}
			}
			if err := same(k.files(), k.listed()); err != nil {
				t.Errorf("%s: in the store: %v", where, err)
			}
			k.close()
		}
	}
}

// A text in the database that does not unpack, or is another one, is damage too:
// a save of its page builds the database anew and is made.
func TestADamagedText(t *testing.T) {
	t.Parallel()
	for _, set := range []string{`packed = 1, data = x'ff00'`, `packed = 0, data = x'41'`, `packed = 'no'`} {
		d := seeded(t).open()
		if _, err := d.st.db.Exec(`UPDATE text SET ` + set); err != nil {
			t.Fatal(err)
		}
		mustUpdate(t, d, idA, "by the river\n")
		data, err := os.ReadFile(d.recordFile(pageKey(idA)))
		if err != nil {
			t.Fatal(err)
		}
		if r, err := decodeRecord(data); err != nil || string(r.from) != pageText(idA, "Alder", "alder\n") {
			t.Fatalf("%s: the record has %q for the server's text (%v)", set, r.from, err)
		}
		if err := same(d.files(), d.listed()); err != nil {
			t.Fatalf("%s: %v", set, err)
		}
		// Read before a save finds it: said, and put right by the next save.
		if _, err := d.st.db.Exec(`UPDATE text SET ` + set); err != nil {
			t.Fatal(err)
		}
		if _, _, err := d.st.ReadBlob(context.Background(), "HEAD", "Birch.md"); err == nil {
			t.Fatalf("%s: a damaged text is given out", set)
		}
		mustUpdate(t, d, idC, "by the sea\n")
		if err := same(d.files(), d.listed()); err != nil {
			t.Fatalf("%s: %v", set, err)
		}
	}
}

// A database that is built anew while the journal holds a change that was
// written, and is in no record, does not take that for what the server has: the
// server's side is as it is without the damage.
func TestTheDatabaseIsBuiltAnewBesideTheJournal(t *testing.T) {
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
			var k *device
			d.step = func(name string) {
				if name == "files written" && k == nil {
					k = d.copyTo(filepath.Join(t.TempDir(), "d"))
				}
			}
			records := filesIn(t, filepath.Join(d.dir, "unsent"))
			if err := c.after(d); err != nil {
				t.Fatal(err)
			}
			d.step = nil
			// The records are as before the change: those of the change did not
			// reach the disk.
			if err := os.RemoveAll(filepath.Join(k.dir, "unsent")); err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(filepath.Join(k.dir, "unsent"), 0o755); err != nil {
				t.Fatal(err)
			}
			for name, data := range records {
				if err := os.WriteFile(filepath.Join(k.dir, "unsent", name), []byte(data), 0o600); err != nil {
					t.Fatal(err)
				}
			}
			whole := k.copyTo(filepath.Join(t.TempDir(), "d"))
			for _, end := range []string{"", "-wal"} {
				if err := os.Remove(filepath.Join(k.dir, "copy", dbFile+end)); err != nil && !gone(err) {
					t.Fatal(err)
				}
			}
			whole.open()
			k.open()
			if err := same(whole.files(), k.files()); err != nil {
				t.Error(err)
			}
			if got, want := k.unsent(), whole.unsent(); got != want {
				t.Errorf("not sent: %q, not %q", got, want)
			}
			if err := same(whole.servers(), k.servers()); err != nil {
				t.Errorf("of the server: %v", err)
			}
		})
	}
}

// servers are the files the server has, as the database and the records say, by
// path: of a page that is gone with its text only that is known.
func (d *device) servers() map[string]string {
	d.t.Helper()
	out := map[string]string{}
	rows, err := d.st.db.Query(`SELECT path, blob FROM file`)
	if err != nil {
		d.t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var p, blob string
		if err := rows.Scan(&p, &blob); err != nil {
			d.t.Fatal(err)
		}
		if out[p] != "" {
			d.t.Errorf("%s is there twice", p)
		}
		out[p] = blob
	}
	for _, r := range d.st.recs {
		if !r.From.none() {
			out["in a record: "+r.From.Path] = r.From.Blob
		}
	}
	return out
}

// The record before a change goes only when the one after it can be read: with a
// damaged one beside it, it is the record.
func TestTheRecordBeforeIsKeptBesideADamagedOne(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	mustUpdate(t, d, idA, "first\n")
	want, unsent := d.files(), d.unsent()
	d.close()
	file := d.recordFile(pageKey(idA))
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if err := errors.Join(os.WriteFile(file+prevExt, data, 0o600), os.WriteFile(file, make([]byte, len(data)), 0o600)); err != nil {
		t.Fatal(err)
	}
	d.put("Alder.md", "") // so that only the record has it
	d.open()
	if err := same(want, d.files()); err != nil {
		t.Fatal(err)
	}
	if got := d.unsent(); !strings.Contains(got, unsent) {
		t.Fatalf("not sent: %q", got)
	}
}

// A space that does not open closes the store it was given.
func TestASpaceThatDoesNotOpenClosesItsStore(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	d.close()
	st := New(d.options())
	if err := st.Begin(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	if _, err := space.Open(space.Options{Root: d.root(), Store: st, StateDir: filepath.Join(d.root(), "state")}); err == nil {
		t.Fatal("it opens with its state among its pages")
	}
	if _, err := st.Unsent(context.Background()); !errors.Is(err, errClosed) {
		t.Fatalf("the store is open still: %v", err)
	}
	var _ gitstore.Keeper = st
}

// A damaged description of the tables is damage: SQLite then knows no such
// column, which is no other error than that of a wrong question.
func TestADamagedSchema(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	mustUpdate(t, d, idA, "by the river\n")
	want, unsent := d.files(), d.unsent()
	d.close()
	file := filepath.Join(d.dir, "copy", dbFile)
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	bad := []byte(strings.Replace(string(data), "mode TEXT NOT NULL, size", "modx TEXT NOT NULL, size", 1))
	if string(bad) == string(data) {
		t.Fatal("the schema is not in the file")
	}
	if err := os.WriteFile(file, bad, 0o644); err != nil {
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
		t.Fatalf("not sent: %q", got)
	}
}

// The database that was set aside makes room for the new one when there is none.
func TestTheOldDatabaseMakesRoom(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	want := d.files()
	d.close()
	file := filepath.Join(d.dir, "copy", dbFile)
	if err := os.WriteFile(file, []byte(strings.Repeat("not a database ", 1000)), 0o644); err != nil {
		t.Fatal(err)
	}
	o := d.options()
	o.step = func(name string) error {
		if _, err := os.Stat(file + oldExt); name == "filling" && err == nil {
			return syscall.ENOSPC
		}
		return nil
	}
	st := New(o)
	defer st.Close()
	if err := st.Begin(context.Background(), nil); err != nil {
		t.Fatal(err)
	}
	d.st = st
	if err := same(want, d.listed()); err != nil {
		t.Fatal(err)
	}
}

// A damaged record beside a good one from before does not hold the page: its
// file is put right from the good one, at every start.
func TestAGoodRecordBesideADamagedOneCounts(t *testing.T) {
	t.Parallel()
	d := seeded(t).open()
	mustUpdate(t, d, idA, "first\n")
	want := d.files()
	d.close()
	file := d.recordFile(pageKey(idA))
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	if err := errors.Join(os.Rename(file, file+prevExt), os.WriteFile(file, make([]byte, len(data)), 0o600)); err != nil {
		t.Fatal(err)
	}
	for range 3 {
		d.put("Alder.md", "")
		d.open()
		if err := same(want, d.files()); err != nil {
			t.Fatal(err)
		}
		if got := d.unsent(); got != "Alder.md" {
			t.Fatalf("not sent: %q", got)
		}
		d.close()
	}
}
