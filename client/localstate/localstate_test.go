package localstate_test

import (
	"context"
	"database/sql"
	"os"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"testing"
	"time"

	_ "modernc.org/sqlite"

	"petalbook.app/core/client/localstate"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/client/userstate/userstatetest"
)

var ctx = context.Background()

// The file keeps state as the server's database does: the same suite runs on both.
// Not beside the other tests: it hooks into every PutDraft of the process.
func TestConformsToUserstate(t *testing.T) {
	userstatetest.Run(t, func(t *testing.T) userstatetest.Backend {
		s, err := localstate.Open(ctx, filepath.Join(t.TempDir(), "local.db"))
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { s.Close() })
		return userstatetest.Backend{Q: s.Q(), Tx: s.Tx}
	})
}

// macOS keeps what fsync wrote in the disk's own cache, which a power cut
// empties: a commit has to ask for more (F_FULLFSYNC), and so has a checkpoint,
// before the log that holds the same pages is written over.
func TestACommitIsOnTheDiskItself(t *testing.T) {
	t.Parallel()
	s, err := localstate.Open(ctx, filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	for pragma, want := range map[string]int{"synchronous": 2, "fullfsync": 1, "checkpoint_fullfsync": 1} {
		var got int
		if err := s.Q().QueryRow(ctx, "PRAGMA "+pragma).Scan(&got); err != nil {
			t.Fatal(err)
		}
		if got != want {
			t.Errorf("%s is %d, want %d", pragma, got, want)
		}
	}
}

func TestTheFileKeepsItsStateAndItsVersion(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "local.db")
	s, err := localstate.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := userstate.PutDraft(ctx, s.Q(), userstate.Draft{SpaceID: "default", PageID: "P", UserID: "local", BaseRev: "r", Meta: "{}", Body: "b", Updated: time.Now()}, "", time.Minute, time.Hour); err != nil {
		t.Fatal(err)
	}
	made := time.Date(2026, 12, 1, 1, 2, 3, 4000000, time.UTC)
	if c, err := s.Created(ctx, made); err != nil || !c.Equal(made) {
		t.Fatalf("created: %v %v", c, err)
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = localstate.Open(ctx, path)
	if err != nil {
		t.Fatalf("opened again: %v", err)
	}
	if d, err := userstate.GetDraft(ctx, s.Q(), "default", "P", "local"); err != nil || d.Body != "b" {
		t.Fatalf("the draft is kept: %v %v", d, err)
	}
	if c, err := s.Created(ctx, made.Add(time.Hour)); err != nil || !c.Equal(made) {
		t.Fatalf("created is kept from the first time: %v %v", c, err)
	}
	var v int
	if err := s.Q().QueryRow(ctx, `PRAGMA user_version`).Scan(&v); err != nil || v != localstate.Version {
		t.Fatalf("user_version %d %v", v, err)
	}
	s.Close()

	// A file of another version is refused and left as it is.
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`PRAGMA user_version = 99`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if _, err := localstate.Open(ctx, path); err == nil || !strings.Contains(err.Error(), "version 99") {
		t.Fatalf("a newer file: %v", err)
	}
}

func TestAFileThatIsNotAnEnginesIsRefused(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "other.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE users (id TEXT)`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	if _, err := localstate.Open(ctx, path); err == nil || !strings.Contains(err.Error(), "not an engine's state") {
		t.Fatalf("%v", err)
	}
	if _, err := localstate.Open(ctx, ""); err == nil {
		t.Fatal("no path")
	}
}

// The file is at the path given, whatever characters the path holds.
func TestTheFileIsAtItsPathWhateverThePathHolds(t *testing.T) {
	t.Parallel()
	// Windows forbids ? in a name; there the other characters are kept.
	name := "a b#c?d%41e 测试"
	if runtime.GOOS == "windows" {
		name = strings.ReplaceAll(name, "?", "")
	}
	path := filepath.Join(t.TempDir(), name, "local.db")
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	s, err := localstate.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("the file is not at its path: %v", err)
	}
}

// The heads of a listing's drafts are found by the primary key (space, page,
// user), so no other index is needed for them.
func TestTheDraftHeadsQueryUsesThePrimaryKey(t *testing.T) {
	t.Parallel()
	s, err := localstate.Open(ctx, filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	rows, err := s.Q().Query(ctx, `EXPLAIN QUERY PLAN SELECT page_id, meta, substr(body, 1, 10) FROM drafts WHERE space_id = ? AND user_id = ? AND page_id IN (?, ?)`, "default", "local", "a", "b")
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var plan []string
	for rows.Next() {
		var id, parent, unused int
		var detail string
		if err := rows.Scan(&id, &parent, &unused, &detail); err != nil {
			t.Fatal(err)
		}
		plan = append(plan, detail)
	}
	if got := strings.Join(plan, "; "); !strings.Contains(got, "PRIMARY KEY (space_id=? AND page_id=? AND user_id=?)") && !strings.Contains(got, "sqlite_autoindex_drafts_1 (space_id=? AND page_id=?") {
		t.Errorf("the plan does not use the primary key: %s", got)
	}
}

// SQLite goes through a long text to reach a column stored after it, and the
// sizes and times of all drafts are read in one query.
func TestTheTextsOfADraftAreItsLastColumns(t *testing.T) {
	t.Parallel()
	s, err := localstate.Open(ctx, filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	rows, err := s.Q().Query(ctx, `SELECT name FROM pragma_table_info('drafts') ORDER BY cid DESC LIMIT 2`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var last []string
	for rows.Next() {
		var name string
		if err := rows.Scan(&name); err != nil {
			t.Fatal(err)
		}
		last = append(last, name)
	}
	if err := rows.Err(); err != nil || !slices.Equal(last, []string{"body", "meta"}) {
		t.Fatalf("the last columns are %v (%v)", last, err)
	}
}
