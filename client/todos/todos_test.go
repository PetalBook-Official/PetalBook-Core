package todos

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path/filepath"
	"testing"
	"time"

	"petalbook.app/core/client/localstate"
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
	try := func(versions ...string) error {
		db, err := openFile(context.Background(), path, versions)
		if err != nil {
			return err
		}
		return db.Close()
	}
	add := `ALTER TABLE todos ADD COLUMN mark TEXT NOT NULL DEFAULT 'red'`
	if err := try(versions[0], add, `INSERT INTO nowhere VALUES (1)`); err == nil || localstate.Damaged(err) {
		t.Errorf("a conversion that fails: %v", err)
	}
	if err := try(versions...); err != nil {
		t.Fatalf("half converted: %v", err)
	}
	if err := try(versions[0], add); err != nil {
		t.Fatal(err)
	}
	db, err := openFile(t.Context(), path, []string{versions[0], add})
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
	if err := old.Open(t.Context()); err == nil || localstate.Damaged(err) {
		t.Errorf("a file of a later version: %v", err)
	}
	if err := try(versions[0], add); err != nil {
		t.Error(err)
	}
	if _, err := os.Stat(path + ".damaged-1"); err == nil {
		t.Error("it was set aside")
	}
}
