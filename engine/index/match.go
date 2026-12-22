package index

import (
	"database/sql"
	"fmt"
)

// Matcher matches a few texts that are not in the index (drafts) against a
// search, as the index matches its pages: the same folding, columns,
// tokenizer, expression and ranking, in a table of its own that lives in
// memory until Close. It is not safe for concurrent use.
type Matcher struct {
	match string
	// db is opened by the first Add.
	db *sql.DB
	n  int
}

// NewMatcher is a Matcher for the search text q, in titles only when
// titleOnly; false when nothing in q is searchable, so nothing can match.
func NewMatcher(q string, titleOnly bool) (*Matcher, bool) {
	match, ok := matchExpr(q, titleOnly)
	if !ok {
		return nil, false
	}
	return &Matcher{match: match}, true
}

func (m *Matcher) open() error {
	// temp_store: what SQLite puts aside while it works stays in memory too,
	// for these texts are not to reach a file.
	db, err := sql.Open("sqlite", ":memory:?_pragma=temp_store(MEMORY)")
	if err != nil {
		return err
	}
	// Every connection to :memory: is a database of its own.
	db.SetMaxOpenConns(1)
	if _, err := db.Exec(`CREATE VIRTUAL TABLE fts USING fts5(` + ftsColumns + `, content='', ` + ftsTokenize + `)`); err != nil {
		db.Close()
		return err
	}
	m.db = db
	return nil
}

// Add gives the matcher the next text; body is Markdown.
func (m *Matcher) Add(title, subtitle string, sources []string, body string) error {
	if m.db == nil {
		if err := m.open(); err != nil {
			return fmt.Errorf("open the matcher: %w", err)
		}
	}
	t := ftsTexts(title, subtitle, sources, body)
	if _, err := m.db.Exec(`INSERT INTO fts(rowid, `+ftsColumns+`) VALUES (?, ?, ?, ?, ?)`, m.n, t[0], t[1], t[2], t[3]); err != nil {
		return fmt.Errorf("add to the matcher: %w", err)
	}
	m.n++
	return nil
}

// Matches are the positions of the texts that match, in the order they were
// added from 0: the best first, ties in that order.
func (m *Matcher) Matches() ([]int, error) {
	if m.db == nil {
		return nil, nil
	}
	rows, err := m.db.Query(`SELECT rowid FROM fts WHERE fts MATCH ? ORDER BY `+ftsRank+`, rowid`, m.match)
	if err != nil {
		return nil, fmt.Errorf("match: %w", err)
	}
	defer rows.Close()
	var out []int
	for rows.Next() {
		var i int
		if err := rows.Scan(&i); err != nil {
			return nil, err
		}
		out = append(out, i)
	}
	return out, rows.Err()
}

// Close drops the table and the texts with it.
func (m *Matcher) Close() error {
	if m.db == nil {
		return nil
	}
	return m.db.Close()
}
