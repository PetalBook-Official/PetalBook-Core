// Package converttest keeps the forms that files on people's devices have. For each
// version of a database there are two files in testdata, which nothing changes any more:
//
//	<name>-v<n>.sql    what that version is made of
//	<name>-v<n>.db.gz  a file of it with something in every table, from a build that
//	                   wrote that version
//
// Changing a table without a new version fails, and so does a version without a step, or
// without its files. A new version's are written by
//
//	go test ./client/localstate -run Forms -write-forms
//
// (the package of the database), which never writes over one that is there: once a build
// with it is on anybody's device, it is as it is.
package converttest

import (
	"bytes"
	"compress/gzip"
	"context"
	"database/sql"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	_ "modernc.org/sqlite"

	"petalbook.app/core/internal/convert"
	"petalbook.app/core/internal/sqlitefile"
)

var write = flag.Bool("write-forms", false, "write the files of a version that has none")

// Database is one whose forms are kept.
type Database struct {
	Name  string
	Steps convert.Steps
	// Fill puts something into every table of a new file of the last version. For
	// Anew it may be nil.
	Fill func(t *testing.T, db *sql.DB)
	// Reads has the package itself open a converted file and read what is in it.
	Reads func(t *testing.T, path string)
	// Rewritten are the tables in which a step changes what was there, on purpose. In all
	// others every row has to keep every value. Reads has to check these.
	Rewritten []string
}

// Kept checks a database that is converted, never made anew.
func Kept(t *testing.T, d Database) {
	last := d.Steps.Version()
	fresh := filepath.Join(t.TempDir(), "fresh.db")
	db := open(t, fresh)
	bring(t, db, d.Steps)
	want := shape(t, db)
	if d.Fill != nil {
		d.Fill(t, db)
	}
	everyTable(t, db, "Fill")
	fold(t, db)
	if *write {
		put(t, name(d, last, "sql"), []byte(definition(t, db)))
		put(t, name(d, last, "db.gz"), zipped(t, fresh))
	}
	db.Close()

	for v := d.Steps.First; v <= last; v++ {
		// The steps up to v still make what they made.
		steps := convert.Steps{First: d.Steps.First, SQL: d.Steps.SQL[:v-d.Steps.First+1]}
		then := open(t, filepath.Join(t.TempDir(), "then.db"))
		bring(t, then, steps)
		Definition(t, then, name(d, v, "sql"))
		made := shape(t, then)
		then.Close()

		path := Sample(t, d.Name, v)
		db := open(t, path)
		if got := version(t, db); got != v {
			t.Fatalf("the sample of version %d says %d", v, got)
		}
		// (Not compared as text: the build that wrote it may have made the tables with
		// other words.)
		if got := shape(t, db); got != made {
			t.Fatalf("the sample of version %d is of other tables than its steps make:\n%s\nnot\n%s", v, got, made)
		}
		everyTable(t, db, fmt.Sprintf("the sample of version %d", v))
		was := rows(t, db)
		had := values(t, db, nil)
		if v != last {
			stops(t, d.Steps, path, was, want)
		}
		bring(t, db, d.Steps)
		if got := version(t, db); got != last {
			t.Fatalf("from version %d it is of version %d, not %d", v, got, last)
		}
		if got := shape(t, db); got != want {
			t.Fatalf("converted from version %d it is another one than a new file:\n%s\nnot\n%s", v, got, want)
		}
		now := values(t, db, had)
		for name, old := range had {
			if !slices.Contains(d.Rewritten, name) && !slices.Equal(now[name].rows, old.rows) {
				t.Fatalf("converted from version %d, the table %s has other values:\n%s\nnot\n%s\n(see Rewritten)", v, name, now[name].rows, old.rows)
			}
		}
		if v == last && !slices.Equal(rows(t, db), was) {
			t.Fatalf("a file of version %d was changed", v)
		}
		db.Close()
		if d.Reads != nil {
			d.Reads(t, path)
		}
	}
}

// stops converts a copy of a file and cuts what was written of it anywhere, as a stop of
// the process or of the power does. It is the file as it was, or converted, and the next
// start makes the same of it.
func stops(t *testing.T, steps convert.Steps, path string, was []string, want string) {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	work := filepath.Join(t.TempDir(), "work.db")
	if err := os.WriteFile(work, data, 0o600); err != nil {
		t.Fatal(err)
	}
	db := open(t, work)
	from := version(t, db)
	bring(t, db, steps)
	base, err1 := os.ReadFile(work)
	log, err2 := os.ReadFile(work + "-wal")
	if err := errors.Join(err1, err2); err != nil || len(log) == 0 {
		t.Fatal("no log of the conversion", err)
	}
	db.Close()
	old, whole := 0, 0
	for cut := 0; ; cut += 2060 { // half a frame
		cut = min(cut, len(log))
		at := filepath.Join(t.TempDir(), "cut.db")
		if err := errors.Join(os.WriteFile(at, base, 0o600), os.WriteFile(at+"-wal", log[:cut], 0o600)); err != nil {
			t.Fatal(err)
		}
		db := open(t, at)
		switch v := version(t, db); v {
		case from:
			if old++; !slices.Equal(rows(t, db), was) {
				t.Fatalf("cut at %d of %d: it is another file", cut, len(log))
			}
		case steps.Version():
			whole++
		default:
			t.Fatalf("cut at %d of %d: version %d", cut, len(log), v)
		}
		bring(t, db, steps)
		if got := shape(t, db); got != want {
			t.Fatalf("cut at %d of %d, and gone on with:\n%s\nnot\n%s", cut, len(log), got, want)
		}
		db.Close()
		if cut == len(log) {
			break
		}
	}
	if old == 0 || whole == 0 {
		t.Fatalf("%d cuts left it as it was, %d converted", old, whole)
	}
}

// Later makes a closed file one of a later version, with a table that this SQLite cannot
// read.
func Later(t *testing.T, path string, steps convert.Steps) {
	t.Helper()
	db := open(t, path)
	if _, err := db.Exec(fmt.Sprintf(`CREATE TABLE later (a); PRAGMA writable_schema = 1;
UPDATE sqlite_master SET sql = 'CREATE TABLE later (a OF A LATER KIND (((' WHERE name = 'later'; PRAGMA user_version = %d`, steps.Version()+1)); err != nil {
		t.Fatal(err)
	}
	if err := db.Close(); err != nil {
		t.Fatal(err)
	}
}

// Fails are steps after those of d that do not come to an end: one that fails, and one
// for which there is no room on the disk.
func Fails(steps convert.Steps) (fails, full convert.Steps) {
	add := func(sql string) convert.Steps {
		return convert.Steps{First: steps.First, SQL: append(slices.Clone(steps.SQL), `CREATE TABLE converted (a); INSERT INTO converted VALUES (1);`, sql)}
	}
	return add(`INSERT INTO nowhere VALUES (1)`),
		add(`PRAGMA max_page_count = 1; CREATE TABLE more (a); INSERT INTO more VALUES (zeroblob(100000))`)
}

// Definition compares what a database is made of with the file that says it. The file is
// written when it is missing and -write-forms is given.
func Definition(t *testing.T, db *sql.DB, file string) {
	t.Helper()
	got := definition(t, db)
	if *write {
		put(t, file, []byte(got))
	}
	want, err := os.ReadFile(file)
	if err != nil {
		t.Fatalf("%v: a new version needs its files (-write-forms writes them)", err)
	}
	if got != string(want) {
		t.Fatalf("the tables are no longer those of %s. Files on people's devices have these: leave what makes them as it was, and add a version.\n%s", file, got)
	}
}

// Sample is a copy of the sample of a version, in a folder of its own.
func Sample(t testing.TB, name string, v int) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join("testdata", fmt.Sprintf("%s-v%d.db.gz", name, v)))
	if err != nil {
		t.Fatalf("%v: a new version needs its files (-write-forms writes them)", err)
	}
	z, err := gzip.NewReader(bytes.NewReader(data))
	if err != nil {
		t.Fatal(err)
	}
	if data, err = io.ReadAll(z); err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(t.TempDir(), name+".db")
	if err := os.WriteFile(path, data, 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

func name(d Database, v int, ext string) string {
	return filepath.Join("testdata", fmt.Sprintf("%s-v%d.%s", d.Name, v, ext))
}

func put(t *testing.T, file string, data []byte) {
	t.Helper()
	if _, err := os.Stat(file); !errors.Is(err, fs.ErrNotExist) {
		return // it is as it is
	}
	if err := errors.Join(os.MkdirAll(filepath.Dir(file), 0o755), os.WriteFile(file, data, 0o644)); err != nil {
		t.Fatal(err)
	}
	t.Logf("%s is written", file)
}

func zipped(t *testing.T, path string) []byte {
	t.Helper()
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	var b bytes.Buffer
	z, _ := gzip.NewWriterLevel(&b, gzip.BestCompression)
	if _, err := z.Write(data); err != nil {
		t.Fatal(err)
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func open(t *testing.T, path string) *sql.DB {
	t.Helper()
	uri, err := sqlitefile.URI(path, "_pragma=journal_mode(WAL)&_txlock=immediate")
	if err != nil {
		t.Fatal(err)
	}
	db, err := sql.Open("sqlite", uri)
	if err != nil {
		t.Fatal(err)
	}
	db.SetMaxOpenConns(1)
	t.Cleanup(func() { db.Close() })
	return db
}

func bring(t *testing.T, db *sql.DB, steps convert.Steps) {
	t.Helper()
	tx, err := db.Begin()
	if err != nil {
		t.Fatal(err)
	}
	if _, err := steps.Do(context.Background(), tx); err != nil {
		tx.Rollback()
		t.Fatal(err)
	}
	if err := tx.Commit(); err != nil {
		t.Fatal(err)
	}
}

func fold(t *testing.T, db *sql.DB) {
	t.Helper()
	var busy, log, done int
	if err := db.QueryRow(`PRAGMA wal_checkpoint(TRUNCATE)`).Scan(&busy, &log, &done); err != nil || busy != 0 {
		t.Fatal(busy, err)
	}
}

func version(t *testing.T, db *sql.DB) (v int) {
	t.Helper()
	if err := db.QueryRow(`PRAGMA user_version`).Scan(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

var (
	comments = regexp.MustCompile(`--[^\n]*`)
	spaces   = regexp.MustCompile(`\s+`)
)

// definition is the version and every statement a database is made of, without comments.
func definition(t *testing.T, db *sql.DB) string {
	t.Helper()
	var b strings.Builder
	fmt.Fprintf(&b, "PRAGMA user_version = %d;\n", version(t, db))
	for _, r := range query(t, db, `SELECT sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type DESC, name`) {
		fmt.Fprintf(&b, "%s;\n", strings.TrimSpace(spaces.ReplaceAllString(comments.ReplaceAllString(r[0], " "), " ")))
	}
	return b.String()
}

func tables(t *testing.T, db *sql.DB) (names []string) {
	t.Helper()
	for _, r := range query(t, db, `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`) {
		names = append(names, r[0])
	}
	return names
}

var checks = regexp.MustCompile(`(?i)\bCHECK\s*\(.*`)

// shape is what the tables are, however they were made: the columns, the indexes and
// what else has a name.
func shape(t *testing.T, db *sql.DB) string {
	t.Helper()
	var b strings.Builder
	for _, name := range tables(t, db) {
		fmt.Fprintln(&b, "table", name, query(t, db, `SELECT type, ncol, wr, strict FROM pragma_table_list WHERE schema = 'main' AND name = ?`, name))
		for _, c := range query(t, db, `SELECT cid, name, type, "notnull", dflt_value, pk, hidden FROM pragma_table_xinfo(?)`, name) {
			fmt.Fprintln(&b, "  column", c)
		}
		for _, i := range query(t, db, `SELECT l.name, l."unique", l.origin, l.partial, group_concat(quote(x.name) || x.desc || x.coll || x.key)
			FROM pragma_index_list(?) l, pragma_index_xinfo(l.name) x GROUP BY l.name ORDER BY l.origin, l.name`, name) {
			fmt.Fprintln(&b, "  index", i)
		}
		for _, r := range query(t, db, `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`, name) {
			one := spaces.ReplaceAllString(comments.ReplaceAllString(r[0], " "), " ")
			if c := checks.FindString(one); c != "" {
				fmt.Fprintln(&b, "  "+c)
			}
		}
	}
	for _, r := range query(t, db, `SELECT type, name, sql FROM sqlite_master WHERE type <> 'table' AND sql IS NOT NULL ORDER BY type, name`) {
		fmt.Fprintln(&b, r[0], r[1], spaces.ReplaceAllString(r[2], " "))
	}
	return b.String()
}

func everyTable(t *testing.T, db *sql.DB, what string) {
	t.Helper()
	for _, name := range tables(t, db) {
		if len(query(t, db, `SELECT 1 FROM "`+name+`" LIMIT 1`)) == 0 {
			t.Fatalf("%s has nothing in the table %s", what, name)
		}
	}
}

func rows(t *testing.T, db *sql.DB) (all []string) {
	t.Helper()
	for _, name := range tables(t, db) {
		var lines []string
		for _, r := range query(t, db, `SELECT * FROM "`+name+`"`) {
			lines = append(lines, fmt.Sprintf("%s %q", name, r))
		}
		slices.Sort(lines)
		all = append(all, lines...)
	}
	return all
}

// content is what is in the columns of a table.
type content struct{ cols, rows []string }

// values are the contents of all tables, and with of those of its tables, in its columns.
func values(t *testing.T, db *sql.DB, of map[string]content) map[string]content {
	t.Helper()
	out := map[string]content{}
	for _, name := range tables(t, db) {
		c := content{cols: of[name].cols}
		if of == nil {
			for _, r := range query(t, db, `SELECT name FROM pragma_table_info(?)`, name) {
				c.cols = append(c.cols, `"`+r[0]+`"`)
			}
		} else if c.cols == nil {
			continue // a new one
		}
		for _, col := range c.cols {
			if len(query(t, db, `SELECT 1 FROM pragma_table_info(?) WHERE '"' || name || '"' = ?`, name, col)) == 0 {
				c.rows = append(c.rows, "no column "+col)
			}
		}
		if c.rows == nil {
			for _, r := range query(t, db, `SELECT quote(`+strings.Join(c.cols, "), quote(")+`) FROM "`+name+`"`) {
				c.rows = append(c.rows, fmt.Sprintf("%q", r))
			}
			slices.Sort(c.rows)
		}
		out[name] = c
	}
	return out
}

func query(t *testing.T, db *sql.DB, q string, args ...any) (all [][]string) {
	t.Helper()
	rs, err := db.Query(q, args...)
	if err != nil {
		t.Fatalf("%s: %v", q, err)
	}
	defer rs.Close()
	cols, err := rs.Columns()
	if err != nil {
		t.Fatal(err)
	}
	for rs.Next() {
		vals, to := make([]any, len(cols)), make([]any, len(cols))
		for i := range vals {
			to[i] = &vals[i]
		}
		if err := rs.Scan(to...); err != nil {
			t.Fatal(err)
		}
		line := make([]string, len(cols))
		for i, v := range vals {
			if b, ok := v.([]byte); ok {
				v = string(b)
			}
			line[i] = fmt.Sprint(v)
		}
		all = append(all, line)
	}
	if err := rs.Err(); err != nil {
		t.Fatal(err)
	}
	return all
}

// LaterFormat makes the file at path one of version 99 that a later SQLite wrote, in a format
// that this one does not read at all.
func LaterFormat(t testing.TB, path string) {
	t.Helper()
	f, err := os.OpenFile(path, os.O_RDWR, 0)
	if err != nil {
		t.Fatal(err)
	}
	_, format := f.WriteAt([]byte{3, 3}, 18)
	_, version := f.WriteAt([]byte{0, 0, 0, 99}, 60)
	if err := errors.Join(format, version, f.Close()); err != nil {
		t.Fatal(err)
	}
}
