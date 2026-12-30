package todos

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"slices"
	"testing"
	"time"

	"petalbook.app/core/client/localstate"
	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/internal/convert"
	"petalbook.app/core/internal/convert/converttest"
)

func open(t *testing.T, path string) *Store {
	t.Helper()
	s := New(path, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err := s.Open(t.Context()); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	return s
}

func todo(n int, now time.Time) Todo {
	return Todo{ID: fmt.Sprintf("%018x", n), Title: fmt.Sprint(n), Rev: 1, Created: now, Updated: now}
}

func TestTheLimits(t *testing.T) {
	t.Parallel()
	s, ctx, now := open(t, filepath.Join(t.TempDir(), "todos.db")), t.Context(), time.UnixMilli(1.8e12).UTC()
	for i := range MaxOpen {
		if _, made, err := s.Add(ctx, todo(i, now)); err != nil || !made {
			t.Fatal(i, made, err)
		}
	}
	if _, _, err := s.Add(ctx, todo(MaxOpen, now)); !errors.Is(err, ErrFull) {
		t.Errorf("one more: %v", err)
	}
	if row, made, err := s.Add(ctx, todo(3, now.Add(time.Hour))); err != nil || made || !row.Created.Equal(now) {
		t.Errorf("one that is there: %v %v %v", row, made, err)
	}
	var first Todo
	for i := range MaxDone + 1 {
		cur, err := s.Get(ctx, todo(i, now).ID)
		if err != nil {
			t.Fatal(err)
		}
		next := cur
		next.DoneAt = now.Add(time.Duration(i) * time.Second)
		if next, err = s.Save(ctx, cur, next); err != nil {
			t.Fatal(err)
		}
		if i == 1 {
			first = next
		}
	}
	if _, err := s.Get(ctx, todo(0, now).ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("the oldest done one is kept: %v", err)
	}
	if rows, err := s.List(ctx, true, "", MaxDone+5); err != nil || len(rows) != MaxDone || rows[0].Title != fmt.Sprint(MaxDone) {
		t.Errorf("%d done: %v", len(rows), err)
	}
	for i := range MaxDone + 1 {
		if _, _, err := s.Add(ctx, todo(2000+i, now)); err != nil {
			t.Fatal(err)
		}
	}
	again := first
	again.DoneAt = time.Time{}
	if _, err := s.Save(ctx, first, again); !errors.Is(err, ErrFull) {
		t.Errorf("opened again past the limit: %v", err)
	}
	if err := s.Delete(ctx, todo(2000, now).ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Save(ctx, first, again); err != nil {
		t.Error(err)
	}
	if err := s.Delete(ctx, todo(2001, now).ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Save(ctx, first, again); !errors.Is(err, ErrChanged) {
		t.Errorf("from an old revision: %v", err)
	}
}

func TestAMissingSpaceIsForgottenAfterThirtyDays(t *testing.T) {
	t.Parallel()
	s, ctx, now := open(t, filepath.Join(t.TempDir(), "todos.db")), t.Context(), time.UnixMilli(1.8e12).UTC()
	of := todo(1, now)
	of.Space, of.Page, of.PageTitle = "6J9W429GQW", "01FXPLAN04", "Water"
	for _, it := range []Todo{of, todo(2, now)} {
		if _, _, err := s.Add(ctx, it); err != nil {
			t.Fatal(err)
		}
	}
	there := false
	sweep := func(after time.Duration) error {
		t.Helper()
		if err := s.Sweep(ctx, func(string) bool { return there }, now.Add(after)); err != nil {
			t.Fatal(err)
		}
		_, err := s.Get(ctx, of.ID)
		return err
	}
	if err := errors.Join(sweep(0), sweep(LostKeep-time.Hour)); err != nil {
		t.Errorf("deleted too early: %v", err)
	}
	there = true
	if err := sweep(LostKeep + time.Hour); err != nil {
		t.Errorf("deleted with its space there: %v", err)
	}
	there = false
	if err := errors.Join(sweep(LostKeep+2*time.Hour), sweep(2*LostKeep)); err != nil {
		t.Errorf("counted from the first time: %v", err)
	}
	if err := sweep(2*LostKeep + 3*time.Hour); !errors.Is(err, ErrNotFound) {
		t.Errorf("kept: %v", err)
	}
	if _, err := s.Get(ctx, todo(2, now).ID); err != nil {
		t.Errorf("one of no page: %v", err)
	}
}

// Every version of the file that was ever on a device is kept, and is converted.
func TestForms(t *testing.T) {
	converttest.Kept(t, converttest.Database{
		Name: "todos", Steps: steps,
		Fill: func(t *testing.T, db *sql.DB) {
			if _, err := db.Exec(`INSERT INTO todos(id, title, rev, sort_key, created, updated) VALUES ('0198f3a1b2c2a1b2c2', 'Call Bo', 1, 'a', 1, 1)`); err != nil {
				t.Fatal(err)
			}
		},
		Reads: func(t *testing.T, path string) {
			s, now := open(t, path), time.UnixMilli(1796083200000).UTC()
			a, b, c := todo(1, now), todo(2, now), todo(3, now)
			a.Title, a.RemindAt, a.TZ = "浇花", now.Add(time.Hour), "America/Los_Angeles"
			b.Space, b.Page, b.PageTitle, b.Title = "0A0A0A0A0A", "0C0C0C0C0C", "河边", ""
			c.Title, c.DoneAt = "Call Bo", now.Add(time.Minute)
			for _, want := range []Todo{a, b, c} {
				if got, err := s.Get(t.Context(), want.ID); err != nil || got != want {
					t.Errorf("%+v, not %+v (%v)", got, want, err)
				}
			}
		},
	})
}

// A later version may have what this SQLite cannot read. That is no damage.
func TestALaterFileThatCannotBeReadIsNotDamaged(t *testing.T) {
	path := converttest.Sample(t, "todos", 1)
	converttest.Later(t, path, steps)
	s := New(path, slog.New(slog.DiscardHandler))
	defer s.Close()
	if err := s.Open(t.Context()); !errors.Is(err, convert.ErrNewer) {
		t.Error(err)
	}
	if _, err := os.Stat(path + ".damaged-1"); err == nil {
		t.Error("it was set aside")
	}
	// Nor is one that a later SQLite wrote in a format that this one does not know.
	unknown := converttest.Sample(t, "todos", 1)
	converttest.LaterFormat(t, unknown)
	s2 := New(unknown, slog.New(slog.DiscardHandler))
	defer s2.Close()
	if err := s2.Open(t.Context()); !errors.Is(err, convert.ErrNewer) || localstate.Damaged(err) {
		t.Error(err)
	}
	if _, err := os.Stat(unknown + ".damaged-1"); err == nil {
		t.Error("it was set aside")
	}
	// Also when whoever asked is gone.
	ctx, stop := context.WithCancel(t.Context())
	_, cause := openRaw(t, path)
	stop()
	if err := steps.Refused(ctx, path, cause); !errors.Is(err, convert.ErrNewer) {
		t.Errorf("%v", err)
	}
}

// openRaw reads a table of a file, and gives SQLite's own error.
func openRaw(t *testing.T, path string) (n int, err error) {
	t.Helper()
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	return n, db.QueryRow(`SELECT count(*) FROM todos`).Scan(&n)
}

// An update of the app converts the file, or leaves it as it was.
func TestAnUpdateConvertsTheFile(t *testing.T) {
	t.Parallel()
	path, now := filepath.Join(t.TempDir(), "todos.db"), time.UnixMilli(1.8e12).UTC()
	s := open(t, path)
	if _, _, err := s.Add(t.Context(), todo(1, now)); err != nil {
		t.Fatal(err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	try := func(sql ...string) error {
		db, err := openFile(context.Background(), path, convert.Steps{First: 1, SQL: append(slices.Clone(steps.SQL), sql...)})
		if err != nil {
			return err
		}
		return db.Close()
	}
	was, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	fails, full := converttest.Fails(steps)
	for name, s := range map[string]convert.Steps{"a step that fails": fails, "no room": full} {
		db, err := openFile(t.Context(), path, s)
		if err == nil {
			db.Close()
		}
		if err == nil || localstate.Damaged(err) || filestore.NoRoom(err) != (name == "no room") {
			t.Errorf("%s: %v", name, err)
		}
		if now, err := os.ReadFile(path); err != nil || !bytes.Equal(now, was) {
			t.Errorf("%s: it is another file: %v", name, err)
		}
	}
	if err := try(); err != nil {
		t.Fatalf("half converted: %v", err)
	}
	add := `ALTER TABLE todos ADD COLUMN mark TEXT NOT NULL DEFAULT 'red'`
	if err := try(add); err != nil {
		t.Fatal(err)
	}
	db, err := openFile(t.Context(), path, convert.Steps{First: 1, SQL: append(slices.Clone(steps.SQL), add)})
	if err != nil {
		t.Fatal(err)
	}
	var title, mark string
	if err := db.QueryRow(`SELECT title, mark FROM todos`).Scan(&title, &mark); err != nil || title != "1" || mark != "red" {
		t.Errorf("%q %q %v", title, mark, err)
	}
	db.Close()
	// The app before it reads it no more, and leaves it alone.
	old := New(path, slog.New(slog.NewTextHandler(io.Discard, nil)))
	if err := old.Open(t.Context()); !errors.Is(err, convert.ErrNewer) || localstate.Damaged(err) {
		t.Errorf("a file of a later version: %v", err)
	}
	if err := try(add); err != nil {
		t.Error(err)
	}
	if _, err := os.Stat(path + ".damaged-1"); err == nil {
		t.Error("it was set aside")
	}
}
