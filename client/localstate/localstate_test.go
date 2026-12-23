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

// A file of version 2, which had no pins or visits of spaces, gains them and
// keeps its spaces.
func TestAVersion2FileGainsThePinsAndVisitsOfSpaces(t *testing.T) {
	t.Parallel()
	path := filepath.Join(t.TempDir(), "local.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	for _, stmt := range []string{
		`CREATE TABLE spaces (id TEXT PRIMARY KEY, path TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, inbox TEXT NOT NULL,
		  personal INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL, created INTEGER NOT NULL,
		  sync TEXT NOT NULL DEFAULT 'local', remote TEXT NOT NULL DEFAULT '{}')`,
		`INSERT INTO spaces(id, name, inbox, personal, position, created) VALUES ('A', 'Notes', 'Inbox', 1, 0, 0)`,
		`PRAGMA user_version = 2`,
	} {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	db.Close()
	s, err := localstate.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	var name string
	var pinned, visited sql.NullInt64
	if err := s.Q().QueryRow(ctx, `SELECT name, pinned_at, visited_at FROM spaces WHERE id = 'A'`).Scan(&name, &pinned, &visited); err != nil {
		t.Fatal(err)
	}
	if name != "Notes" || pinned.Valid || visited.Valid {
		t.Fatalf("%q %v %v", name, pinned, visited)
	}
	var v int
	if err := s.Q().QueryRow(ctx, `PRAGMA user_version`).Scan(&v); err != nil || v != localstate.Version {
		t.Fatalf("user_version %d %v", v, err)
	}
}

// version3 makes a file of version 3 with a space and a draft in it.
func version3(t *testing.T, more ...string) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "local.db")
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	for _, stmt := range append([]string{
		`CREATE TABLE spaces (id TEXT PRIMARY KEY, path TEXT NOT NULL DEFAULT '', name TEXT NOT NULL, inbox TEXT NOT NULL,
		  personal INTEGER NOT NULL DEFAULT 0, position INTEGER NOT NULL, created INTEGER NOT NULL,
		  sync TEXT NOT NULL DEFAULT 'local', remote TEXT NOT NULL DEFAULT '{}', pinned_at INTEGER, visited_at INTEGER)`,
		`INSERT INTO spaces(id, name, inbox, personal, position, created, pinned_at) VALUES ('A', 'Notes', 'Inbox', 1, 0, 0, 7)`,
		`PRAGMA user_version = 3`,
	}, more...) {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatal(err)
		}
	}
	return path
}

// A file of version 3 gains the tables of the copies, and its spaces belong to
// no account.
func TestAVersion3FileGainsTheCopies(t *testing.T) {
	t.Parallel()
	s, err := localstate.Open(ctx, version3(t))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	var name, account string
	var pinned int64
	if err := s.Q().QueryRow(ctx, `SELECT name, account, pinned_at FROM spaces WHERE id = 'A'`).Scan(&name, &account, &pinned); err != nil {
		t.Fatal(err)
	}
	if name != "Notes" || account != "" || pinned != 7 {
		t.Fatalf("%q %q %d", name, account, pinned)
	}
	for _, table := range []string{"accounts", "account_credentials", "copies", "copy_sends", "copy_confirms", "copy_assets"} {
		var n int
		if err := s.Q().QueryRow(ctx, `SELECT COUNT(*) FROM `+table).Scan(&n); err != nil || n != 0 {
			t.Errorf("%s: %d %v", table, n, err)
		}
	}
}

// An upgrade that stops part way changes nothing: the file is still of the
// version it was, and the next start makes the upgrade.
func TestAnUpgradeThatStopsPartWayLeavesTheFileAsItWas(t *testing.T) {
	t.Parallel()
	// A table in the way stops the upgrade after its first steps.
	path := version3(t, `CREATE TABLE copy_sends (x TEXT)`)
	if s, err := localstate.Open(ctx, path); err == nil {
		s.Close()
		t.Fatal("the upgrade went through")
	}
	db, err := sql.Open("sqlite", path)
	if err != nil {
		t.Fatal(err)
	}
	var v, n int
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&v); err != nil || v != 3 {
		t.Errorf("user_version %d %v", v, err)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE name IN ('accounts', 'copies')`).Scan(&n); err != nil || n != 0 {
		t.Errorf("%d tables of the new version, %v", n, err)
	}
	if _, err := db.Exec(`DROP TABLE copy_sends`); err != nil {
		t.Fatal(err)
	}
	db.Close()
	s, err := localstate.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	s.Close()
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
