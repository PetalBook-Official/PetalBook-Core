package index

import (
	"context"
	"database/sql"
	"database/sql/driver"
	"fmt"
	"sync/atomic"
	"testing"

	"modernc.org/sqlite"
	"modernc.org/sqlite/vtab"
)

// changing is a virtual table without rows that commits a change of the schema
// each time a connection opens it, as long as left says so.
type changing struct {
	left   atomic.Int32
	change func() error
}

func (c *changing) Create(ctx vtab.Context, args []string) (vtab.Table, error) {
	return c, ctx.Declare(`CREATE TABLE changing(k, v)`)
}

func (c *changing) Connect(ctx vtab.Context, args []string) (vtab.Table, error) {
	if c.left.Add(-1) >= 0 {
		if err := c.change(); err != nil {
			return nil, err
		}
	}
	return c, ctx.Declare(`CREATE TABLE changing(k, v)`)
}

func (c *changing) BestIndex(*vtab.IndexInfo) error        { return nil }
func (c *changing) Open() (vtab.Cursor, error)             { return c, nil }
func (c *changing) Disconnect() error                      { return nil }
func (c *changing) Destroy() error                         { return nil }
func (c *changing) Filter(int, string, []vtab.Value) error { return nil }
func (c *changing) Next() error                            { return nil }
func (c *changing) Eof() bool                              { return true }
func (c *changing) Column(int) (vtab.Value, error)         { return nil, nil }
func (c *changing) Rowid() (int64, error)                  { return 0, nil }
func (c *changing) Close() error                           { return nil }

// connector opens connections with a driver that is not registered.
type connector struct {
	dsn string
	d   driver.Driver
}

func (c connector) Connect(context.Context) (driver.Conn, error) { return c.d.Open(c.dsn) }
func (c connector) Driver() driver.Driver                        { return c.d }

// A rebuild changes the schema twice: it makes a new full-text table and puts it
// in the place of the old one. A connection that opens the full-text table reads
// its settings with a statement of their own, and SQLite gives up when the schema
// changes just before that, twice in a row. The changes are put exactly there:
// the settings are read through a view on a table that makes them.
func TestSearchWhileTheTextTableIsReplaced(t *testing.T) {
	t.Parallel()
	x := openIndex(t)
	m := newMem()
	m.put("a.md", "---\nid: A000000001\ntitle: hello\n---\nworld\n")
	syncAll(t, x, m, false)

	side, err := sql.Open("sqlite", x.path+"?_pragma=busy_timeout(10000)")
	if err != nil {
		t.Fatal(err)
	}
	defer side.Close()
	side.SetMaxOpenConns(1)
	made := 0
	table := &changing{change: func() error {
		made++
		_, err := side.Exec(fmt.Sprintf(`CREATE TABLE change_%d (a)`, made))
		return err
	}}
	// A driver of its own, so that no other test has the table.
	d := &sqlite.Driver{}
	if err := d.RegisterModule("changing", table); err != nil {
		t.Fatal(err)
	}
	open := func(dsn string) *sql.DB {
		return sql.OpenDB(connector{dsn, d})
	}
	setup := open(x.path)
	if _, err := setup.Exec(`CREATE VIRTUAL TABLE changing USING changing;
		DROP TABLE fts_config;
		CREATE VIEW fts_config AS SELECT 'version' AS k, 4 AS v UNION ALL SELECT k, v FROM changing`); err != nil {
		t.Fatal(err)
	}
	if err := setup.Close(); err != nil {
		t.Fatal(err)
	}

	for _, c := range []struct {
		name string
		read func() (int, error)
	}{
		{"by relevance", func() (int, error) {
			r, err := x.List(Query{Text: "hello"})
			return len(r.Items), err
		}},
		{"by title", func() (int, error) {
			r, err := x.List(Query{Text: "hello", Sort: "title"})
			return len(r.Items), err
		}},
		{"in the order of a person", func() (int, error) {
			r, err := x.List(Query{Text: "hello", Sort: SortManual, Order: []string{"A000000001"}})
			return len(r.Items), err
		}},
		{"pages whose draft matches", func() (int, error) {
			r, err := x.Unmatched(Query{Text: "draft"}, []string{"A000000001"})
			return len(r), err
		}},
	} {
		// Connections that have not opened the table yet.
		x.db.Close()
		x.db = open(x.path + "?_pragma=busy_timeout(10000)&_pragma=query_only(1)")
		table.left.Store(2)
		if n, err := c.read(); err != nil || n != 1 {
			t.Errorf("%s: %d pages, %v; want 1", c.name, n, err)
		}
		if table.left.Load() == 2 {
			t.Errorf("%s: the schema was not changed meanwhile", c.name)
		}
	}
}
