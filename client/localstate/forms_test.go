package localstate

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"petalbook.app/core/internal/convert"
	"petalbook.app/core/internal/convert/converttest"
)

// Every version of the file that was on a device since the first that is converted is
// kept, and is converted with all that is in it. testdata/fill.sql says what that is.
func TestForms(t *testing.T) {
	fill, err := os.ReadFile("testdata/fill.sql")
	if err != nil {
		t.Fatal(err)
	}
	converttest.Kept(t, converttest.Database{
		Name: "local", Steps: steps,
		Fill: func(t *testing.T, db *sql.DB) {
			if _, err := db.Exec(string(fill)); err != nil {
				t.Fatal(err)
			}
		},
		Reads: hasAll,
	})
}

// hasAll opens a file as the app does and reads what the samples have.
func hasAll(t *testing.T, path string) {
	t.Helper()
	ctx := context.Background()
	s, err := Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for q, want := range map[string]string{
		`SELECT body FROM drafts WHERE page_id = '0C0C0C0C0C'`:                                                 "写了一半，还没有保存。\nHalf written, and nowhere else.\n",
		`SELECT name || personal || sync FROM spaces WHERE id = '0A0A0A0A0A'`:                                  "我的笔记1local",
		`SELECT name || unsent || shared || max_file FROM copies WHERE id = '0B0B0B0B0B'`:                      "Garden2c0ffee10485760",
		`SELECT files FROM copy_sends`:                                                                         `[{"path":"Alder.md","blob":"b1"}]`,
		`SELECT group_concat(person || state) FROM accounts JOIN account_credentials ON account = accounts.id`: "book",
	} {
		var got string
		if err := s.Q().QueryRow(ctx, q).Scan(&got); err != nil || got != want {
			t.Errorf("%s: %q, not %q (%v)", q, got, want, err)
		}
	}
}

// A conversion that cannot be done leaves the file byte for byte, and says why.
func TestAConversionThatFailsLeavesTheFile(t *testing.T) {
	ctx := context.Background()
	fails, full := converttest.Fails(steps)
	for v := steps.First; v <= Version; v++ {
		path := converttest.Sample(t, "local", v)
		was, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		for name, c := range map[string]struct {
			steps convert.Steps
			says  string
		}{"a step fails": {fails, "no such table"}, "no room": {full, "full"}} {
			s, err := open(ctx, path, c.steps)
			if err == nil {
				s.Close()
			}
			if err == nil || !strings.Contains(err.Error(), c.says) || Damaged(err) || Lasting(err) || errors.Is(err, ErrVersion) {
				t.Errorf("from %d, %s: %v", v, name, err)
			}
			if now, err := os.ReadFile(path); err != nil || !bytes.Equal(now, was) {
				t.Errorf("from %d, %s: it is another file: %v", v, name, err)
			}
			if all, err := os.ReadDir(filepath.Dir(path)); err != nil || len(all) != 1 {
				t.Errorf("from %d, %s: %v %v", v, name, all, err)
			}
		}
		hasAll(t, path) // and there is room again
	}
}

// The same for what a stop left in the log beside the file: SQLite takes it into the file,
// and nothing of it is lost.
func TestAConversionThatFailsKeepsTheLog(t *testing.T) {
	ctx := context.Background()
	src := converttest.Sample(t, "local", steps.First)
	db, err := sql.Open("sqlite", src+"?_pragma=journal_mode(WAL)")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`UPDATE drafts SET body = 'the last words' WHERE page_id = '0D0D0D0D0D'`); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), "local.db")
	for _, end := range []string{"", "-wal"} {
		data, err := os.ReadFile(src + end)
		if err != nil || len(data) == 0 {
			t.Fatal("no log", err)
		}
		if err := os.WriteFile(path+end, data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	fails, full := converttest.Fails(steps)
	for _, steps := range []convert.Steps{fails, full} {
		if s, err := open(ctx, path, steps); err == nil {
			s.Close()
			t.Fatal("it was opened")
		}
	}
	hasAll(t, path)
	s, err := Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	var got string
	if err := s.Q().QueryRow(ctx, `SELECT body FROM drafts WHERE page_id = '0D0D0D0D0D'`).Scan(&got); err != nil || got != "the last words" {
		t.Errorf("%q %v", got, err)
	}
}

// What a look says of a file that is to be converted is nothing that lasts: whoever
// deletes what cannot be read does not delete it.
func TestALookAtAnEarlierVersion(t *testing.T) {
	path := converttest.Sample(t, "local", steps.First)
	was, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	defer func() {
		if now, err := os.ReadFile(path); err != nil || !bytes.Equal(now, was) {
			t.Errorf("a look changed it: %v", err)
		}
	}()
	if s, err := Look(context.Background(), path); err == nil {
		s.Close()
		t.Fatal("it was opened")
	} else if Lasting(err) || Damaged(err) || errors.Is(err, ErrVersion) {
		t.Fatal(err)
	}
}

// Another version than those is refused and left alone. Only a later one is newer.
func TestVersionsThatAreNotConverted(t *testing.T) {
	ctx := context.Background()
	for v, newer := range map[string]bool{"99": true, "5": false} {
		path := converttest.Sample(t, "local", steps.First)
		db, err := sql.Open("sqlite", path)
		if err == nil {
			_, err = db.Exec(`PRAGMA user_version = ` + v)
		}
		if err := errors.Join(err, db.Close()); err != nil {
			t.Fatal(err)
		}
		was, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		for how, open := range map[string]func(context.Context, string) (*State, error){"Open": Open, "Look": Look} {
			s, err := open(ctx, path)
			if err == nil {
				s.Close()
			}
			if !errors.Is(err, ErrVersion) || errors.Is(err, convert.ErrNewer) != newer || Damaged(err) || !Lasting(err) {
				t.Errorf("%s of version %s: %v", how, v, err)
			}
		}
		if now, err := os.ReadFile(path); err != nil || !bytes.Equal(now, was) {
			t.Errorf("version %s: it is another file: %v", v, err)
		}
	}
}

// A later version may have what this SQLite cannot read. That is no damage, for which the
// file would be set aside.
func TestALaterFileThatCannotBeReadIsNotDamaged(t *testing.T) {
	path, unknown := converttest.Sample(t, "local", Version), converttest.Sample(t, "local", Version)
	converttest.Later(t, path, steps)
	converttest.LaterFormat(t, unknown)
	opens := map[string]func(context.Context, string) (*State, error){"Open": Open, "Look": Look}
	for how, open := range opens {
		for _, path := range []string{path, unknown} {
			if _, err := open(t.Context(), path); !errors.Is(err, convert.ErrNewer) || !errors.Is(err, ErrVersion) || Damaged(err) {
				t.Errorf("%s: %v", how, err)
			}
		}
	}
	// Damage that leaves the first words of the header, and a number where the version is.
	junk := converttest.Sample(t, "local", Version)
	b, err := os.ReadFile(junk)
	if err != nil {
		t.Fatal(err)
	}
	copy(b[16:100], bytes.Repeat([]byte{0x5a}, 84))
	if err := os.WriteFile(junk, b, 0o600); err != nil {
		t.Fatal(err)
	}
	for how, open := range opens {
		if _, err := open(t.Context(), junk); !Damaged(err) || errors.Is(err, convert.ErrNewer) {
			t.Errorf("%s, damaged: %v", how, err)
		}
	}
}
