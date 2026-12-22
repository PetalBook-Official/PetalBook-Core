package index

import (
	"fmt"
	"slices"
	"strings"
	"testing"
	"time"
)

// A text that is not saved yet is matched by a Matcher, a saved page by the
// index: the same texts and the same question give the same pages in the same
// order.
func TestMatcherMatchesAsTheIndexDoes(t *testing.T) {
	t.Parallel()
	texts := []struct {
		title, subtitle, source, body string
	}{
		{"栀子花", "", "", "六月的院子。\n"},
		{"夏", "栀子", "", "栀子，花开了\n"},
		{"", "", "汪曾祺", "**栀子**花很香\n"},
		{"Café", "", "", "a crème brûlée, at the cafe\n"},
		{"Formulas", "", "", "Euler: $e^{i\\pi}+1=0$ and x^2 + y^2\n\n$$\\sum_{n=1}^{\\infty} n^{-2}$$\n"},
		{"Lines", "", "", "the first line\nof a sentence\n\nanother paragraph\n"},
		{"诗", "", "", "床前明月光\n疑是地上霜\n"},
		{"Mixed 中文 title", "sub-title", "A. Writer", "English 和中文 mixed, foo_bar and foo-bar.\n"},
		{"Links", "", "", "see [the garden](other.md) ![a flower](assets/x.png) `inline code`\n\n```go\nfunc needle() {}\n```\n"},
		{"Windows", "", "", "crlf first\r\ncrlf second\r\n\r\n栀子\r\n花开\r\n"},
	}
	queries := []string{
		"栀子花", "栀子 花", "花开", "栀子，花", "子花", "cafe", "café", "creme brulee", "x^2", "x 2", "pi", "sum",
		"line of", "sentence another", "明月光疑", "月光 地上", "中文 mixed", "和中文", "foo bar", "foo-bar", "汪曾祺",
		"writer", "sub title", "garden", "flower", "other.md", "inline code", "needle", "first crlf", "子花开",
		"Mixed", "title", "absent", "  ", "!!", `"quoted" OR *`,
	}
	x := openIndex(t)
	at := time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)
	ids := make([]string, len(texts))
	for i, s := range texts {
		ids[i] = fmt.Sprintf("MATCH0000%d", i)
		header := "id: " + ids[i] + "\n"
		for _, f := range []struct{ key, val string }{{"title", s.title}, {"subtitle", s.subtitle}, {"source", s.source}} {
			if f.val != "" {
				header += f.key + ": '" + strings.ReplaceAll(f.val, "'", "''") + "'\n"
			}
		}
		putAt(t, x, fmt.Sprintf("p%d.md", i), header, s.body, at)
	}
	matched := 0
	for _, q := range queries {
		for _, titleOnly := range []bool{false, true} {
			res, err := x.List(Query{Text: q, TitleOnly: titleOnly, Limit: 200})
			if err != nil {
				t.Fatal(err)
			}
			want := []string{}
			if strings.TrimSpace(q) != "" {
				for _, it := range res.Items {
					want = append(want, it.ID)
				}
			}
			got := []string{}
			m, ok := NewMatcher(q, titleOnly)
			if ok {
				for _, s := range texts {
					var sources []string
					if s.source != "" {
						sources = []string{s.source}
					}
					if err := m.Add(s.title, s.subtitle, sources, s.body); err != nil {
						t.Fatal(err)
					}
				}
				at, err := m.Matches()
				if err != nil {
					t.Fatal(err)
				}
				for _, i := range at {
					got = append(got, ids[i])
				}
				if err := m.Close(); err != nil {
					t.Fatal(err)
				}
			}
			matched += len(got)
			if !slices.Equal(got, want) {
				t.Errorf("%q (titles only %v): the matcher has %v, the index %v", q, titleOnly, got, want)
			}
		}
	}
	if matched < 30 {
		t.Fatalf("only %d matches: the table tests nothing", matched)
	}
}

// The matcher opens nothing until it is given a text, and keeps what SQLite
// puts aside in memory: a text that is not saved never reaches a file.
func TestMatcherStaysInMemory(t *testing.T) {
	t.Parallel()
	m, ok := NewMatcher("needle", false)
	if !ok {
		t.Fatal("needle is searchable")
	}
	if at, err := m.Matches(); err != nil || len(at) != 0 || m.db != nil {
		t.Fatalf("%v %v %v", at, err, m.db)
	}
	if err := m.Add("needle", "", nil, ""); err != nil {
		t.Fatal(err)
	}
	defer m.Close()
	var store int
	if err := m.db.QueryRow(`PRAGMA temp_store`).Scan(&store); err != nil || store != 2 {
		t.Fatalf("temp_store %d %v", store, err)
	}
	var file string
	var seq int
	var name string
	if err := m.db.QueryRow(`PRAGMA database_list`).Scan(&seq, &name, &file); err != nil || file != "" {
		t.Fatalf("database file %q %v", file, err)
	}
	for _, q := range []string{"", " ", "，。"} {
		if _, ok := NewMatcher(q, false); ok {
			t.Errorf("%q is not searchable", q)
		}
	}
}

// Unmatched answers which of the pages named are there, meet the conditions of
// the query and do not match its text by their file.
func TestUnmatched(t *testing.T) {
	t.Parallel()
	x := openIndex(t)
	day := func(s string) time.Time {
		d, err := time.Parse("2006-01-02", s)
		if err != nil {
			t.Fatal(err)
		}
		return d
	}
	putAt(t, x, "a/one.md", "id: DRAFT00001\ntitle: one\ncreated: 2025-12-03\ntags: [t]\nstatus: draft\n", "x\n", day("2026-11-01"))
	putAt(t, x, "a/b/two.md", "id: DRAFT00002\ntitle: two\ncreated: 2026-01-10\n", "x\n", day("2026-11-02"))
	putAt(t, x, "c/three.md", "id: DRAFT00003\ntitle: three\ntags: [t]\n", "needle\n", day("2026-11-03"))
	putAt(t, x, "c/four.md", "id: DRAFT00004\ntitle: needle four\n", "x\n", day("2026-11-04"))
	ids := []string{"DRAFT00004", "DRAFT00003", "MISSING000", "DRAFT00002", "DRAFT00001"}
	ns := func(s string) int64 { return day(s).UnixNano() }
	for _, c := range []struct {
		name string
		q    Query
		want string
	}{
		{"the order of the ids; a file that matches is left out", Query{Text: "needle"}, "two,one"},
		{"titles only", Query{Text: "needle", TitleOnly: true}, "three,two,one"},
		{"folder", Query{Text: "needle", Folder: strp("a")}, "one"},
		{"folder, recursive", Query{Text: "needle", Folder: strp("a"), Recursive: true}, "two,one"},
		{"tag", Query{Text: "needle", Tags: []string{"t"}}, "one"},
		{"property", Query{Text: "needle", Filters: []Filter{{Key: "status", Op: "in", Values: []any{"draft"}}}}, "one"},
		{"updated", Query{Text: "needle", UpdatedFrom: ns("2026-11-02")}, "two"},
		{"updated to", Query{Text: "needle", UpdatedTo: ns("2026-11-02")}, "one"},
		{"created", Query{Text: "needle", CreatedFrom: "2026-01-01"}, "two"},
		{"created to", Query{Text: "needle", CreatedTo: "2026-01-01"}, "one"},
		{"sort and limit are not of it", Query{Text: "needle", Sort: "title", Limit: 1}, "two,one"},
		{"nothing searchable", Query{Text: "!"}, ""},
	} {
		got, err := x.Unmatched(c.q, ids)
		if err != nil {
			t.Fatalf("%s: %v", c.name, err)
		}
		var names []string
		for _, s := range got {
			names = append(names, s.Title)
			if s.Excerpt != "" || s.Rev != "" {
				t.Errorf("%s: %+v", c.name, s)
			}
		}
		if strings.Join(names, ",") != c.want {
			t.Errorf("%s: %v, want %s", c.name, names, c.want)
		}
	}
	got, err := x.Unmatched(Query{Text: "needle", Props: true}, ids[:4])
	if err != nil || len(got) != 1 || got[0].Rev == "" || got[0].Props == nil {
		t.Fatalf("with props: %+v %v", got, err)
	}
	if got, err := x.Unmatched(Query{Text: "needle"}, nil); err != nil || len(got) != 0 {
		t.Fatalf("%v %v", got, err)
	}
	if _, err := x.Unmatched(Query{Text: "needle", Filters: []Filter{{Key: "status", Op: "nonsense"}}}, ids); err == nil {
		t.Fatal("a bad filter was accepted")
	}
}
