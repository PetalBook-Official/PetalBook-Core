package sqlitefile

import (
	"database/sql"
	"os"
	"path/filepath"
	"testing"

	_ "modernc.org/sqlite"

	"petalbook.app/core/testguard/notemp"
)

// Windows paths become URIs SQLite reads as the same path: the drive letter
// after a third slash (never as the host), backslashes as slashes, and the
// characters a URI gives a meaning to escaped.
func TestWindowsPathsAreWrittenSoSQLiteReadsTheDriveAsAPath(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{`C:\Users\tester\pb-test-space\.git\petalbook-state\local.db`,
			"file:///C:/Users/tester/pb-test-space/.git/petalbook-state/local.db"},
		{`C:\Users\tester\pb 测试\state\local.db`,
			"file:///C:/Users/tester/pb%20%E6%B5%8B%E8%AF%95/state/local.db"},
		{`D:\a#b\c%20d\e&f=g;h+i\x.db`, "file:///D:/a%23b/c%2520d/e%26f%3Dg%3Bh%2Bi/x.db"},
		{`\\server\share\state\local.db`, "file:////server/share/state/local.db"},
	} {
		if got := uriOf(c.in, "", true); got != c.want {
			t.Errorf("%s:\n got %s\nwant %s", c.in, got, c.want)
		}
	}
	if got := uriOf(`C:\x.db`, "mode=ro&_pragma=busy_timeout(10000)", true); got != "file:///C:/x.db?mode=ro&_pragma=busy_timeout(10000)" {
		t.Errorf("with options: %s", got)
	}
}

// On a system without drive letters a backslash is part of a name and is
// kept (escaped), and '?' in a name never starts the options.
func TestUnixPathsKeepEveryCharacterOfTheName(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"/home/a/local.db", "file:///home/a/local.db"},
		{`/home/a\b/what?#100%/测试.db`, "file:///home/a%5Cb/what%3F%23100%25/%E6%B5%8B%E8%AF%95.db"},
	} {
		if got := uriOf(c.in, "", false); got != c.want {
			t.Errorf("%s:\n got %s\nwant %s", c.in, got, c.want)
		}
	}
}

// A database opened by its URI is the file at the path, whatever the path
// holds, and the options reach both SQLite (mode=ro) and the driver
// (_pragma).
func TestTheURIOpensTheFileAtThePath(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "a b#c%41d 测试")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "x.db")
	u, err := URI(path, "_pragma=journal_mode(WAL)")
	if err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", u)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Exec(`CREATE TABLE t (v TEXT)`); err != nil {
		t.Fatal(err)
	}
	var mode string
	if err := db.QueryRow(`PRAGMA journal_mode`).Scan(&mode); err != nil || mode != "wal" {
		t.Errorf("journal mode %q %v", mode, err)
	}
	db.Close()
	if _, err := os.Stat(path); err != nil {
		t.Fatalf("the database is not at its path: %v", err)
	}
	ro, err := URI(path, "mode=ro")
	if err != nil {
		t.Fatal(err)
	}
	db, err = sql.Open("sqlite", ro)
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	if _, err := db.Exec(`INSERT INTO t VALUES ('x')`); err == nil {
		t.Error("a read-only connection wrote")
	}
}

// Every database opened by its URI does without a folder for temporary files
// (TestMain), to change it and to read it only.
func TestNoTemporaryFolderIsNeeded(t *testing.T) {
	path := filepath.Join(t.TempDir(), "x.db")
	for _, options := range []string{"", "mode=ro&_pragma=query_only(1)"} {
		u, err := URI(path, options)
		if err != nil {
			t.Fatal(err)
		}
		db, err := sql.Open("sqlite", u)
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		if options == "" {
			if _, err := db.Exec(`CREATE TABLE t (v TEXT);
				WITH RECURSIVE n(i) AS (VALUES (1) UNION ALL SELECT i + 1 FROM n WHERE i < 20000) INSERT INTO t SELECT hex(randomblob(500)) FROM n`); err != nil {
				t.Fatal(err)
			}
		}
		// More than SQLite sorts in memory by itself.
		var first string
		if err := db.QueryRow(`SELECT v FROM (SELECT v, row_number() OVER (ORDER BY v) AS n FROM t) WHERE n = 1`).Scan(&first); err != nil {
			t.Errorf("a sort with the options %q: %v", options, err)
		}
	}
}

func TestMain(m *testing.M) {
	notemp.Everywhere()
	os.Exit(m.Run())
}
