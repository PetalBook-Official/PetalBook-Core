package phone

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localstate"
	"petalbook.app/core/internal/convert"
)

// asBefore makes the local.db of a closed place one of version 6, which the first test
// builds had. (localstate has files that such a build wrote; here it is the place around
// the file that counts.)
func asBefore(t *testing.T, file string) {
	t.Helper()
	db, err := sql.Open("sqlite", file)
	if err == nil {
		_, err = db.Exec(`ALTER TABLE copies DROP COLUMN types; ALTER TABLE copies DROP COLUMN rules; PRAGMA user_version = 6`)
	}
	if err := errors.Join(err, db.Close()); err != nil {
		t.Fatal(err)
	}
}

// An update of the app leaves every page, every text that is not saved and every to-do.
func TestTheLocalPlaceFromBefore(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	id := o.make(t, at, "Marigold", "old\n")
	was := o.ok(t, "GET", at+"/pages/"+id, nil)
	o.ok(t, "PUT", at+"/pages/"+id+"/draft", obj{"prev": "", "baseRev": was["rev"], "meta": was["meta"], "body": "typed, and not saved\n"})
	o.ok(t, "POST", "/api/todos", obj{"title": "Water them"})
	todos := o.todos(t)
	drafts := func() (out string) {
		t.Helper()
		if err := o.l.state.Q().QueryRow(t.Context(), `SELECT group_concat(page_id || body) FROM drafts`).Scan(&out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	want := drafts()
	// As a stop leaves it: closing in order would save the text to the page.
	stopped := &own{dir: t.TempDir()}
	if err := os.CopyFS(stopped.dir, os.DirFS(o.dir)); err != nil {
		t.Fatal(err)
	}
	o = stopped
	asBefore(t, filepath.Join(o.dir, "local.db"))
	o.start(t)
	if got := drafts(); got != want || got == "" {
		t.Errorf("the text that is not saved: %q, not %q", got, want)
	}
	if got := o.texts(t, at); got["Marigold"] != "old\n" {
		t.Errorf("%q", got)
	}
	if got := o.todos(t); fmt.Sprint(got) != fmt.Sprint(todos) || len(got) != 1 {
		t.Errorf("%q, not %q", got, todos)
	}
}

// Where it cannot be converted, for want of room or as a step fails, an account of an earlier version is neither
// opened nor deleted, whatever the person said.
func TestAnAccountFromBefore(t *testing.T) {
	t.Parallel()
	w, file := closedWith(t)
	asBefore(t, file)
	for _, failed := range []error{
		fullDisk(t),
		fmt.Errorf("%w: %w", convert.ErrFailed, sqlError(t, `SELECT * FROM nowhere`)),
		fmt.Errorf("%w: %w", convert.ErrFailed, sqlError(t, `CREATE TABLE a (b UNIQUE); INSERT INTO a VALUES (1), (1)`)),
	} {
		for _, how := range []copies.Leaving{copies.DiscardThem, copies.Everything} {
			err := forget(t.Context(), Options{Dir: w.dir, Origin: w.srv.URL, Person: "bo", Host: nobody{}, Logger: slog.New(slog.DiscardHandler),
				openState: func(context.Context, string) (*localstate.State, error) { return nil, fmt.Errorf("x: %w", failed) }}, how, "")
			if err == nil || errors.Is(err, copies.ErrUnsent) {
				t.Fatalf("%v, %d: %v", failed, how, err)
			}
			w.all(t, failed.Error())
		}
	}
	// With room it is as the person was shown it, and with something more it stays.
	if err := w.forget(t, copies.DiscardThem); err != nil {
		t.Fatal(err)
	}
	w.nothing(t)
	w, file = closedWith(t)
	w.writeMore(t)
	asBefore(t, file)
	if err := w.forget(t, copies.DiscardThem); !errors.Is(err, copies.ErrUnsent) {
		t.Fatalf("something more: %v", err)
	}
	w.all(t, "something more")
}

func sqlError(t *testing.T, q string) error {
	t.Helper()
	db, err := sql.Open("sqlite", filepath.Join(t.TempDir(), "x.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err = db.Exec(q); err == nil {
		t.Fatalf("%s: no error", q)
	}
	return err
}

// To-dos of a newer version are refused with the word of all the others, and stay.
func TestNewerTodosAreLeftAlone(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	o.ok(t, "POST", "/api/todos", obj{"title": "Water them"})
	o.close(t)
	file := filepath.Join(o.dir, "todos.db")
	set := func(v int) {
		t.Helper()
		db, err := sql.Open("sqlite", file)
		if err == nil {
			_, err = db.Exec(fmt.Sprintf(`PRAGMA user_version = %d`, v))
		}
		if err := errors.Join(err, db.Close()); err != nil {
			t.Fatal(err)
		}
	}
	set(99)
	o.start(t)
	o.refused(t, "GET", "/api/todos", nil, http.StatusServiceUnavailable, "newer")
	o.refused(t, "POST", "/api/todos", obj{"title": "More"}, http.StatusServiceUnavailable, "newer")
	if got := o.spaces(t); len(got) != 1 {
		t.Errorf("the pages: %v", got)
	}
	if err := o.l.Pause(t.Context()); err != nil {
		t.Errorf("only the to-dos are of a newer version: %v", err)
	}
	o.close(t)
	set(1)
	o.start(t)
	if got := o.todos(t); len(got) != 1 {
		t.Errorf("%q", got)
	}
}

// The record of what was copied, as the first test builds wrote it. Another form needs a
// way to read this one, and a sample of its own: without the record a copy is sent twice.
func TestHandoverForms(t *testing.T) {
	t.Parallel()
	data, err := os.ReadFile("testdata/handover-v1.json")
	if err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(t.TempDir(), "handover.json")
	if err := os.WriteFile(file, data, 0o600); err != nil {
		t.Fatal(err)
	}
	all, err := (&handover{file: file, log: slog.New(slog.DiscardHandler)}).read()
	if err != nil || len(all.Accounts) != 1 {
		t.Fatalf("%+v %v", all, err)
	}
	if again, err := json.Marshal(all); err != nil || string(again) != string(data) {
		t.Errorf("it is written in another way (%v), with the same form:\n%s", err, again)
	}
	for _, later := range []string{`{"form":2}`, `{"form":2,"accounts":["of another shape"]}`} {
		if err := os.WriteFile(file, []byte(later), 0o600); err != nil {
			t.Fatal(err)
		}
		if _, err := (&handover{file: file, log: slog.New(slog.DiscardHandler)}).read(); !errors.Is(err, convert.ErrNewer) {
			t.Errorf("a newer one: %v", err)
		}
		if b, err := os.ReadFile(file); err != nil || string(b) != later {
			t.Errorf("a newer one is not left alone: %q %v", b, err)
		}
	}
}

// A text that is not saved in a space of a newer version stays, and does not make leaving
// the app fail for the whole place.
func TestADraftInANewerSpace(t *testing.T) {
	t.Parallel()
	o := newOwn(t)
	at := o.first(t)
	id := o.make(t, at, "Marigold", "old\n")
	was := o.ok(t, "GET", at+"/pages/"+id, nil)
	o.ok(t, "PUT", at+"/pages/"+id+"/draft", obj{"prev": "", "baseRev": was["rev"], "meta": was["meta"], "body": "typed\n"})
	stopped := &own{dir: t.TempDir()}
	if err := os.CopyFS(stopped.dir, os.DirFS(o.dir)); err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", filepath.Join(stopped.dir, "kept", filepath.Base(at), "versions.db"))
	if err == nil {
		_, err = db.Exec(`PRAGMA user_version = 99`)
	}
	if err := errors.Join(err, db.Close()); err != nil {
		t.Fatal(err)
	}
	stopped.start(t)
	stopped.refused(t, "GET", at+"/pages/"+id, nil, http.StatusServiceUnavailable, "newer")
	if err := stopped.l.Pause(t.Context()); err != nil {
		t.Error(err)
	}
	var n int
	if err := stopped.l.state.Q().QueryRow(t.Context(), `SELECT count(*) FROM drafts WHERE body = 'typed' || char(10)`).Scan(&n); err != nil || n != 1 {
		t.Errorf("%d drafts, %v", n, err)
	}
}
