package filestore

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"database/sql"
	"errors"
	"io"
	"os"
	"path/filepath"
	"testing"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/convert"
	"petalbook.app/core/internal/convert/converttest"
)

// Every version of versions.db that was on a device is kept, and is converted.
func TestVersionsForms(t *testing.T) {
	converttest.Kept(t, converttest.Database{
		Name: "versions", Steps: versionsSteps,
		Fill: func(t *testing.T, db *sql.DB) {
			if _, err := db.Exec(`INSERT INTO change(id, at) VALUES (1, 1); INSERT INTO text(blob, size, packed, data) VALUES ('b1', 1, 0, 'x');
INSERT INTO version(change, n, kind, path, was, page, mode, size, blob, old) VALUES (1, 0, 'added', 'Alder.md', '', '0A0A0A0A0A', '100644', 1, 'b1', '')`); err != nil {
				t.Fatal(err)
			}
		},
		Reads: func(t *testing.T, path string) {
			d := newDevice(t)
			d.own = true
			mustAll(t, os.MkdirAll(filepath.Dir(d.versionsFile()), 0o755), os.Rename(path, d.versionsFile()))
			d.put("Wood/Alder.md", pageText(idA, "Alder", "桤木，在河边\n"))
			d.open()
			got := d.history(idA)
			want := []string{"move Wood/Alder.md 桤木，在河边", "edit Alder.md 桤木，在河边", "edit Alder.md alder, by the river", "add Alder.md alder"}
			// (Later versions may be of what the pages of this test are.)
			if len(got) < len(want) {
				t.Fatalf("%q", got)
			}
			wantList(t, "history", got[len(got)-len(want):], want)
		},
	})
}

// A conversion of versions.db that cannot be done leaves it byte for byte. It is no
// damage, for which it would be put aside.
func TestAConversionOfVersionsThatFails(t *testing.T) {
	fails, full := converttest.Fails(versionsSteps)
	path := converttest.Sample(t, "versions", versionsSteps.Version())
	was, err := os.ReadFile(path)
	mustAll(t, err)
	for name, steps := range map[string]convert.Steps{"a step fails": fails, "no room": full} {
		db, _, err := openFile(t.Context(), path, steps, versionsTables...)
		if db != nil {
			db.Close()
		}
		if err == nil || damagedVersions(err) || Newer(err) || NoRoom(err) != (name == "no room") {
			t.Errorf("%s: %v", name, err)
		}
		if now, err := os.ReadFile(path); err != nil || !bytes.Equal(now, was) {
			t.Errorf("%s: it is another file: %v", name, err)
		}
	}
}

// copy.db can be made again, so it has no steps: another layout is another number
// (layoutVersion), and the file is then built anew.
func TestCopyForms(t *testing.T) {
	for name, make := range map[string]func(testing.TB) *device{"copy": seeded, "copy-own": ownSeeded} {
		d := make(t).open()
		converttest.Definition(t, d.st.db, filepath.Join("testdata", name+"-v1.sql"))
	}
}

// Without copy.db, or with one of another version, nothing is lost: what is not sent,
// the change on its way, the pages and the older versions are beside it.
func TestTheDatabaseOfAnotherVersion(t *testing.T) {
	for name, spoil := range map[string]func(t *testing.T, file string){
		"earlier": func(t *testing.T, file string) { setVersion(t, file, "-1") },
		"later":   func(t *testing.T, file string) { setVersion(t, file, "99") },
		"none":    func(t *testing.T, file string) { mustAll(t, os.Remove(file)) },
	} {
		t.Run(name, func(t *testing.T) {
			for _, own := range []bool{false, true} {
				d := seeded(t)
				if own {
					d = ownSeeded(t)
				}
				d.open()
				mustAll(t, update(d, idA, body("one\n")), update(d, idA, body("two\n")), d.s.Delete(space.Author{}, idB))
				if !own {
					mustAll(t, d.st.Send(t.Context(), "change-1", []string{"Alder.md"}))
				}
				files, unsent := d.files(), d.unsent()
				var hist []string
				if own {
					hist = d.history(idA)
				}
				d.close()
				spoil(t, filepath.Join(d.dir, "copy", dbFile))
				d.open()
				mustAll(t, same(files, d.files()), same(files, d.listed()))
				if got := d.unsent(); got != unsent {
					t.Errorf("own %v, not sent: %q, not %q", own, got, unsent)
				}
				if own {
					wantList(t, "history", d.history(idA), hist)
				} else if err := d.st.Send(t.Context(), "change-2", []string{"Alder.md"}); !errors.Is(err, ErrOnItsWay) {
					t.Errorf("the change on its way: %v", err)
				}
			}
		})
	}
}

func setVersion(t *testing.T, file, v string) {
	t.Helper()
	db, err := sql.Open("sqlite", file)
	if err == nil {
		_, err = db.Exec(`PRAGMA user_version = ` + v)
	}
	mustAll(t, err, db.Close())
}

// The record of what is not sent, as the first test builds wrote it. A record of
// another form needs a way to read this one, and a sample of its own.
func TestRecordForms(t *testing.T) {
	data, err := os.ReadFile("testdata/record-v1.unsent")
	mustAll(t, err)
	r, err := decodeRecord(data)
	mustAll(t, err)
	if string(r.to) != pageText(idA, "Alder", "桤木，在河边\n") || r.Page != idA || r.To.Path != "Alder.md" {
		t.Fatalf("%+v %q", r, r.to)
	}
	if again, err := r.encode(); err != nil || !bytes.Equal(again, data) {
		t.Fatalf("it is written in another way (%v), with the same form:\n%s", err, again)
	}
}

// Whole devices as commit 1fb3f5d6, the first test build whose files are converted, left
// them when it was stopped: a change was answered and is in the journal alone, others
// are not sent, and one is on its way. All of the forms are read together here, the
// journal's too.
func TestADeviceOfTheFirstBuild(t *testing.T) {
	for _, own := range []bool{false, true} {
		d := &device{t: t, dir: t.TempDir(), own: own}
		name := "copy"
		if own {
			name = "own"
		}
		unpack(t, "testdata/"+name+"-1fb3f5d6.tar.gz", d.dir)
		d.open()
		want := map[string]string{
			"Alder.md":        pageText(idA, "Alder", "桤木，在河边\n"),
			"Birch.md":        pageText(idB, "Birch", "the last words before the stop\n"),
			"Wood/Cedar.md":   pageText(idC, "Cedar", "cedar here\n"),
			"Wood/Dogwood.md": pageText(idD, "Dogwood", "dogwood\n"),
			"Wood/notes.txt":  "of the server\n",
		}
		if own {
			want["assets/"+idA+"/river.png"] = "a picture of the river"
		}
		mustAll(t, same(want, d.files()), same(want, d.listed()))
		if own {
			wantList(t, "history of A", d.history(idA), []string{"edit Alder.md 桤木，在河边", "edit Alder.md alder, by the river", "add Alder.md alder"})
			wantList(t, "history of B", d.history(idB), []string{"edit Birch.md the last words before the stop", "add Birch.md birch"})
			continue
		}
		if got := d.unsent(); got != "Alder.md Birch.md Wood/Cedar.md" {
			t.Errorf("not sent: %q", got)
		}
		if err := d.st.Send(t.Context(), "change-2", []string{"Alder.md"}); !errors.Is(err, ErrOnItsWay) {
			t.Errorf("the change on its way: %v", err)
		}
		r, err := d.st.readRecord(pageKey(idB))
		mustAll(t, err)
		if string(r.from) != pageText(idB, "Birch", "birch\n") || r.From.Blob != gitstore.BlobID(r.from) {
			t.Errorf("what the change was made to: %q", r.from)
		}
	}
}

func unpack(t *testing.T, file, dir string) {
	t.Helper()
	data, err := os.ReadFile(file)
	mustAll(t, err)
	z, err := gzip.NewReader(bytes.NewReader(data))
	mustAll(t, err)
	for r := tar.NewReader(z); ; {
		h, err := r.Next()
		if err == io.EOF {
			return
		}
		mustAll(t, err)
		to := filepath.Join(dir, filepath.FromSlash(h.Name))
		if h.Typeflag == tar.TypeDir {
			mustAll(t, os.MkdirAll(to, 0o755))
			continue
		}
		b, err := io.ReadAll(r)
		mustAll(t, err, os.WriteFile(to, b, 0o644))
	}
}

// A later version may have what this SQLite cannot read. Such versions are not put aside.
func TestLaterVersionsThatCannotBeReadAreLeftAlone(t *testing.T) {
	d := ownSeeded(t).open()
	d.close()
	converttest.Later(t, d.versionsFile(), versionsSteps)
	if err := d.start(); !Newer(err) {
		t.Errorf("%v", err)
	}
	if all := d.kept(); len(all) != 1 {
		t.Errorf("%d files, not one", len(all))
	}
}
