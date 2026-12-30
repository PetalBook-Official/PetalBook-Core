package phone

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localstate"
	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/internal/convert"
)

// closedWith is an account that is not open, with something unsent in it that the
// person was shown.
func closedWith(t *testing.T) (w *world, file string) {
	t.Helper()
	w, e := newWriting(t)
	w.sent.off.Store(true)
	w.edit(t, e, mine)
	agree(t, e)
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	return w, filepath.Join(e.root, "local.db")
}

func (w *world) forget(t *testing.T, how copies.Leaving) error {
	t.Helper()
	return Forget(t.Context(), w.dir, w.srv.URL, "bo", how, "")
}

// all says that nothing was deleted.
func (w *world) all(t *testing.T, when string) {
	t.Helper()
	if len(holding(t, w.dir, mine)) == 0 {
		t.Fatalf("%s: the text is gone", when)
	}
}

func (w *world) nothing(t *testing.T) {
	t.Helper()
	if got := holding(t, w.dir, ""); len(got) > 0 {
		t.Errorf("left: %q", got)
	}
}

// writeMore writes something the person was not shown, and leaves the answer there is.
func (w *world) writeMore(t *testing.T) {
	t.Helper()
	e := w.open(t, "bo")
	w.more(t, e, theirs)
	if err := e.Close(t.Context()); err != nil {
		t.Fatal(err)
	}
}

// fullDisk is what SQLite says when there is no room.
func fullDisk(t *testing.T) error {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "full.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	db.SetMaxOpenConns(1)
	_, err = db.Exec(`PRAGMA max_page_count = 1; CREATE TABLE a (b)`)
	if !filestore.NoRoom(err) {
		t.Fatalf("no full disk: %v", err)
	}
	return err
}

// An account that cannot be opened for writing is looked at all the same: it goes when
// it is as the person was shown it.
func TestAnAccountThatCannotBeWrittenIsLookedAt(t *testing.T) {
	t.Parallel()
	full := fullDisk(t)
	for name, forgets := range map[string]func(t *testing.T, w *world, file string, how copies.Leaving) error{
		"full disk": func(t *testing.T, w *world, _ string, how copies.Leaving) error {
			return forget(t.Context(), Options{Dir: w.dir, Origin: w.srv.URL, Person: "bo", Host: nobody{}, Logger: slog.New(slog.DiscardHandler),
				openState: func(context.Context, string) (*localstate.State, error) { return nil, fmt.Errorf("x: %w", full) }}, how, "")
		},
		"read only": func(t *testing.T, w *world, file string, how copies.Leaving) error {
			if err := os.Chmod(file, 0o400); err != nil {
				t.Fatal(err)
			}
			defer os.Chmod(file, 0o600)
			return w.forget(t, how)
		},
	} {
		for _, how := range []copies.Leaving{copies.DiscardThem, copies.Everything} {
			t.Run(fmt.Sprintf("%s, %d", name, how), func(t *testing.T) {
				t.Parallel()
				if name == "read only" && (runtime.GOOS == "windows" || os.Getuid() == 0) {
					t.Skip("the file can be written")
				}
				w, file := closedWith(t)
				if err := forgets(t, w, file, how); err != nil {
					t.Fatal(err)
				}
				w.nothing(t)

				w, file = closedWith(t)
				w.writeMore(t)
				if err := forgets(t, w, file, how); !errors.Is(err, copies.ErrUnsent) {
					t.Fatalf("something more: %v", err)
				}
				w.all(t, "something more")
			})
		}
	}
}

// What may pass deletes nothing, whatever the person said.
func TestAnAccountThatCannotBeLookedAtNowStays(t *testing.T) {
	t.Parallel()
	for name, hinder := range map[string]func(t *testing.T, file string) (end func()){
		"in use": func(t *testing.T, file string) func() {
			db, err := sql.Open("sqlite", file)
			if err != nil {
				t.Fatal(err)
			}
			db.SetMaxOpenConns(1)
			if _, err := db.Exec(`PRAGMA locking_mode = EXCLUSIVE; BEGIN EXCLUSIVE`); err != nil {
				t.Fatal(err)
			}
			return func() { db.Close() }
		},
		"not to be read": func(t *testing.T, file string) func() {
			if runtime.GOOS == "windows" || os.Getuid() == 0 {
				t.Skip("the file can be read")
			}
			if err := os.Chmod(file, 0); err != nil {
				t.Fatal(err)
			}
			return func() { os.Chmod(file, 0o600) }
		},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w, file := closedWith(t)
			end := hinder(t, file)
			for _, how := range []copies.Leaving{copies.DiscardThem, copies.Everything} {
				if err := w.forget(t, how); err == nil || errors.Is(err, copies.ErrUnsent) {
					t.Fatalf("%d: %v", how, err)
				}
			}
			end()
			w.all(t, name)
			if err := w.forget(t, copies.DiscardThem); err != nil {
				t.Fatal(err)
			}
			w.nothing(t)
		})
	}
}

// A sign-out that goes on in the next run was agreed to with a list, so it deletes
// nothing that cannot be compared with one, however often it is tried. Only who was told
// that nothing can be shown has it deleted.
func TestADamagedAccountGoesWithEverythingAlone(t *testing.T) {
	t.Parallel()
	for name, spoil := range map[string]func(t *testing.T, file string){
		"damaged": func(t *testing.T, file string) {
			if err := os.WriteFile(file, []byte(strings.Repeat("x", 9000)), 0o600); err != nil {
				t.Fatal(err)
			}
		},
		"damaged where only an open looks": func(t *testing.T, file string) {
			db, err := sql.Open("sqlite", file)
			if err == nil {
				_, err = db.Exec(`DROP TABLE spaces`)
			}
			if err := errors.Join(err, db.Close()); err != nil {
				t.Fatal(err)
			}
		},
		// What Forget opens it with does not read this one; what the app opens it with does.
		"damaged where only the app looks":         func(t *testing.T, file string) { spoilIndex(t, file, "sqlite_autoindex_accounts_1") },
		"a version that is not converted any more": func(t *testing.T, file string) { setVersion(t, file, 1) },
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w, file := closedWith(t)
			w.writeMore(t)
			spoil(t, file)
			for range 2 {
				if err := w.forget(t, copies.DiscardThem); !errors.Is(err, copies.ErrUnsent) {
					t.Fatalf("%v", err)
				}
				w.all(t, name)
			}
			if err := w.forget(t, copies.Everything); err != nil {
				t.Fatal(err)
			}
			w.nothing(t)
		})
	}
}

// An account of a newer version of the app is whole: an update opens it. So nothing that a person answers in this one
// deletes it, and the word for it is always the same.
func TestANewerAccountIsNeverDeleted(t *testing.T) {
	t.Parallel()
	w, file := closedWith(t)
	w.writeMore(t)
	was := version(t, file)
	setVersion(t, file, 99)
	for _, how := range []copies.Leaving{copies.NotAsked, copies.SendFirst, copies.ExportFirst, copies.DiscardThem, copies.Everything} {
		for _, first := range []error{nil, fullDisk(t)} { // also where something else is in the way of opening it
			o := Options{Dir: w.dir, Origin: w.srv.URL, Person: "bo", Host: nobody{}, Logger: slog.New(slog.DiscardHandler)}
			if first != nil {
				if how != copies.DiscardThem && how != copies.Everything {
					continue // nothing looks at it then
				}
				o.openState = func(context.Context, string) (*localstate.State, error) { return nil, first }
			}
			err := forget(t.Context(), o, how, t.TempDir())
			if !errors.Is(err, convert.ErrNewer) || errors.Is(err, copies.ErrUnsent) {
				t.Errorf("%d, %v: %v", how, first, err)
			}
			w.all(t, fmt.Sprint(how, first))
		}
	}
	// With the version that made it all is there.
	setVersion(t, file, was)
	if err := w.open(t, "bo").Close(t.Context()); err != nil {
		t.Fatal(err)
	}
	w.all(t, "after the update")
}

// Also one that this version of SQLite does not read at all.
func TestANewerAccountInAFormatOfALaterSQLiteIsNeverDeleted(t *testing.T) {
	t.Parallel()
	for name, change := range map[string]struct {
		at   int64
		byte byte
	}{"the schema": {47, 5}, "the file": {19, 3}} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			w, file := closedWith(t)
			setVersion(t, file, 99)
			f, err := os.OpenFile(file, os.O_RDWR, 0)
			if err == nil {
				_, err = f.WriteAt([]byte{change.byte}, change.at)
			}
			if err := errors.Join(err, f.Close()); err != nil {
				t.Fatal(err)
			}
			for _, how := range []copies.Leaving{copies.DiscardThem, copies.Everything} {
				o := Options{Dir: w.dir, Origin: w.srv.URL, Person: "bo", Host: nobody{}, Logger: slog.New(slog.DiscardHandler)}
				if err := forget(t.Context(), o, how, ""); !errors.Is(err, convert.ErrNewer) {
					t.Errorf("%d: %v", how, err)
				}
				w.all(t, fmt.Sprint(how))
			}
		})
	}
}

func version(t *testing.T, file string) (v int) {
	t.Helper()
	db, err := sql.Open("sqlite", file)
	if err == nil {
		err = db.QueryRow(`PRAGMA user_version`).Scan(&v)
	}
	if err := errors.Join(err, db.Close()); err != nil {
		t.Fatal(err)
	}
	return v
}

func setVersion(t *testing.T, file string, v int) {
	t.Helper()
	db, err := sql.Open("sqlite", file)
	if err == nil {
		_, err = db.Exec(fmt.Sprintf(`PRAGMA user_version = %d`, v))
	}
	if err := errors.Join(err, db.Close()); err != nil {
		t.Fatal(err)
	}
}

// spoilIndex damages one index alone.
func spoilIndex(t *testing.T, file, index string) {
	t.Helper()
	db, err := sql.Open("sqlite", file)
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	var page, size int64
	_, err = db.Exec(`PRAGMA wal_checkpoint(TRUNCATE)`)
	err = errors.Join(err, db.QueryRow(`SELECT rootpage FROM sqlite_master WHERE name = ?`, index).Scan(&page),
		db.QueryRow(`PRAGMA page_size`).Scan(&size), db.Close())
	if err != nil {
		t.Fatal(err)
	}
	f, err := os.OpenFile(file, os.O_RDWR, 0)
	if err == nil {
		_, err = f.WriteAt([]byte(strings.Repeat("x", int(size))), (page-1)*size)
		err = errors.Join(err, f.Close())
	}
	if err != nil {
		t.Fatal(err)
	}
}

// Damage that the app opens the account with all the same is no reason to delete what
// can be shown.
func TestADamagedAccountThatOpensIsCompared(t *testing.T) {
	t.Parallel()
	for _, index := range []string{"sqlite_autoindex_accounts_2", "sqlite_autoindex_copies_2", "notifications_tenant"} {
		t.Run(index, func(t *testing.T) {
			t.Parallel()
			w, file := closedWith(t)
			w.writeMore(t)
			spoilIndex(t, file, index)
			err := w.forget(t, copies.Everything)
			if !errors.Is(err, copies.ErrUnsent) {
				t.Fatalf("%v", err)
			}
			w.all(t, index)
			if err := w.open(t, "bo").Close(t.Context()); err != nil {
				t.Fatal(err)
			}
		})
	}
}

// An account that can be opened is compared, whatever the person was asked.
func TestEverythingIsComparedWhereItCanBe(t *testing.T) {
	t.Parallel()
	w, _ := closedWith(t)
	w.writeMore(t)
	if err := w.forget(t, copies.Everything); !errors.Is(err, copies.ErrUnsent) {
		t.Fatalf("closed: %v", err)
	}
	e := w.open(t, "bo")
	if err := e.SignOut(t.Context(), copies.Everything, ""); !errors.Is(err, copies.ErrUnsent) {
		t.Fatalf("open: %v", err)
	}
	w.has(t, e, theirs)
	agree(t, e)
	if err := e.SignOut(t.Context(), copies.Everything, ""); err != nil {
		t.Fatal(err)
	}
	w.nothing(t)
}
