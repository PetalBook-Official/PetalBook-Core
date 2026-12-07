package index

import (
	"fmt"
	"reflect"
	"strings"
	"testing"
)

// The tags of a page-at-a-time walk are those of Tags, in its order, whatever
// the page size; a page has at most limit rows and the cursor is the last one.
func TestTagsPageWalksTheListOfTags(t *testing.T) {
	t.Parallel()
	x := openIndex(t)
	m := newMem()
	// Tag t0..t29 used 1..30 times, in a mix that has ties (every count appears for two tags).
	n := 0
	for i := 0; i < 30; i++ {
		for k := 0; k <= i/2; k++ {
			n++
			m.put(fmt.Sprintf("p%d.md", n), pageFile(fmt.Sprintf("%010d", n), "P", "", []string{fmt.Sprintf("t%02d", i)}, "", ""))
		}
	}
	syncAll(t, x, m, false)
	all, err := x.Tags()
	if err != nil {
		t.Fatal(err)
	}
	for _, size := range []int{1, 2, 7, 30, 100} {
		var got []TagCount
		after, afterTag := -1, ""
		for rounds := 0; ; rounds++ {
			page, err := x.TagsPage(after, afterTag, size+1)
			if err != nil {
				t.Fatal(err)
			}
			if len(page) > size+1 {
				t.Fatalf("size %d: %d rows", size, len(page))
			}
			more := len(page) > size
			if more {
				page = page[:size]
			}
			got = append(got, page...)
			if !more {
				break
			}
			last := page[len(page)-1]
			after, afterTag = last.Pages, last.Tag
			if rounds > 100 {
				t.Fatal("does not end")
			}
		}
		if !reflect.DeepEqual(got, all) {
			t.Fatalf("size %d: %v\nwant %v", size, got, all)
		}
	}
}

func folderFixture(t *testing.T) (*Index, []string) {
	t.Helper()
	x := openIndex(t)
	m := newMem()
	dirs := []string{"a", "a/b", "a/b/c", "a/b/d", "a-x", "a0", "a/e", "z", "é", "é/ü", "é/ü/x", "empty", "ab"}
	for i, d := range dirs {
		if i%2 == 0 {
			m.put(d+"/p.md", pageFile(fmt.Sprintf("%010d", i+1), "P", "", nil, "", ""))
		}
	}
	m.put("top.md", pageFile("0000000099", "T", "", nil, "", ""))
	syncAll(t, x, &withDirs{m, dirs}, false)
	return x, dirs
}

// A page of folders is what Tree gives for the same parent: in path order,
// with the same counts, the folders directly in the parent unless recursive.
func TestFoldersPageIsTheTreeFromTheCursor(t *testing.T) {
	t.Parallel()
	x, _ := folderFixture(t)
	tree, err := x.Tree()
	if err != nil {
		t.Fatal(err)
	}
	for _, parent := range []string{"", "a", "a/b", "é", "empty", "nope"} {
		for _, rec := range []bool{false, true} {
			var want []FolderCount
			for _, f := range tree {
				rest := strings.TrimPrefix(f.Path, parent+"/")
				if parent == "" {
					rest = f.Path
				}
				if f.Path == "" || f.Path == parent || (parent != "" && !strings.HasPrefix(f.Path, parent+"/")) || (!rec && strings.Contains(rest, "/")) {
					continue
				}
				want = append(want, FolderCount{Path: f.Path, Pages: f.Pages})
			}
			for _, size := range []int{1, 2, 100} {
				var got []FolderCount
				after := ""
				for rounds := 0; ; rounds++ {
					page, err := x.FoldersPage(parent, rec, after, size+1)
					if err != nil {
						t.Fatal(err)
					}
					more := len(page) > size
					if more {
						page = page[:size]
					}
					got = append(got, page...)
					if !more {
						break
					}
					after = page[len(page)-1].Path
					if rounds > 100 {
						t.Fatal("does not end")
					}
				}
				if len(got) != len(want) || (len(want) > 0 && !reflect.DeepEqual(got, want)) {
					t.Fatalf("parent %q recursive %v size %d:\n got %v\nwant %v", parent, rec, size, got, want)
				}
			}
		}
	}
}

// A page of folders is a range scan of the key of the folders table, not a
// scan of the table sorted afterwards, and a page of tags counts on the
// (tag, page) index alone.
func TestListPagesUseTheIndexes(t *testing.T) {
	t.Parallel()
	x, _ := folderFixture(t)
	plan := func(q string, args ...any) string {
		rows, err := x.db.Query("EXPLAIN QUERY PLAN "+q, args...)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		var b strings.Builder
		for rows.Next() {
			var id, parent, notused int
			var detail string
			if err := rows.Scan(&id, &parent, &notused, &detail); err != nil {
				t.Fatal(err)
			}
			b.WriteString(detail + "\n")
		}
		return b.String()
	}
	got := plan(`SELECT f.path FROM folders f WHERE f.path > ?1 AND f.path >= ?2 AND f.path < ?3 AND f.path <> '' ORDER BY f.path LIMIT 5`, "a", "a/", "a0")
	if !strings.Contains(got, "SEARCH f USING") || strings.Contains(got, "TEMP B-TREE") {
		t.Fatalf("%s", got)
	}
	got = plan(`SELECT tag, count(*) AS n FROM tags GROUP BY tag ORDER BY n DESC, tag LIMIT 5`)
	// The order is by use, so every tag is counted (on the key of tags, no page row is read).
	if !strings.Contains(got, "SCAN tags") || strings.Contains(got, "pages") {
		t.Fatalf("%s", got)
	}
}
