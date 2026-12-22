package merge

import (
	"fmt"
	"math/rand"
	"reflect"
	"strings"
	"testing"

	"petalbook.app/core/engine/page"
)

const (
	idA = "A000000001"
	idB = "B000000002"
)

// pg builds a page file.
func pg(id, path, title, body string, extra ...string) Page {
	var h strings.Builder
	h.WriteString("---\nid: " + id + "\ntitle: " + title + "\n")
	for _, e := range extra {
		h.WriteString(e + "\n")
	}
	h.WriteString("---\n")
	return Page{Path: path, Data: []byte(h.String() + body)}
}

func lines(n int, prefix string) string {
	var b strings.Builder
	for i := 1; i <= n; i++ {
		fmt.Fprintf(&b, "%s%d\n", prefix, i)
	}
	return b.String()
}

func find(t *testing.T, r Result, id string) Page {
	t.Helper()
	for _, p := range r.Pages {
		if p.ID == id {
			return p
		}
	}
	t.Fatalf("page %s not in the result: %v", id, paths(r))
	return Page{}
}

func paths(r Result) []string {
	var out []string
	for _, p := range r.Pages {
		out = append(out, p.Path)
	}
	return out
}

func body(p Page) string { return page.Parse(p.Data).Body }

func TestBodyMerge(t *testing.T) {
	base := "a\nb\nc\nd\ne\nf\ng\n"
	long := "a\nb\nc\nd\ne\nf\ng\n"
	for _, c := range []struct {
		name               string
		base               string
		ours, theirs, want string
		conflict           bool
	}{
		{"non-overlapping edits", base, "a\nB\nc\nd\ne\nf\ng\n", "a\nb\nc\nd\ne\nF\ng\n", "a\nB\nc\nd\ne\nF\ng\n", false},
		{"insert and delete apart", base, "x\na\nb\nc\nd\ne\nf\ng\n", "a\nb\nc\nd\ne\nf\n", "x\na\nb\nc\nd\ne\nf\n", false},
		{"same edit on both sides", base, "a\nB\nc\nd\ne\nf\ng\n", "a\nB\nc\nd\ne\nf\ng\n", "a\nB\nc\nd\ne\nf\ng\n", false},
		{"same line differently", base, "a\nB1\nc\nd\ne\nf\ng\n", "a\nB2\nc\nd\ne\nf\ng\n", "a\nB1\nc\nd\ne\nf\ng\n", true},
		{"edit against delete of the line", base, "a\nB\nc\nd\ne\nf\ng\n", "a\nc\nd\ne\nf\ng\n", "a\nB\nc\nd\ne\nf\ng\n", true},
		{"adjacent edits touch", base, "a\nB\nc\nd\ne\nf\ng\n", "a\nb\nC\nd\ne\nf\ng\n", "a\nB\nc\nd\ne\nf\ng\n", true},
		{"both delete the same line", base, "a\nc\nd\ne\nf\ng\n", "a\nc\nd\ne\nf\ng\n", "a\nc\nd\ne\nf\ng\n", false},
		{"both append differently", base, base + "x\n", base + "y\n", base + "x\n", true},
		{"append and edit", base, base + "x\n", "A\nb\nc\nd\ne\nf\ng\n", "A\nb\nc\nd\ne\nf\ng\nx\n", false},
		// Line ends.
		{"theirs adds a line, base had no final newline", "a\nb", "a\nb", "a\nb\nc\n", "a\nb\nc\n", false},
		{"one side lost the final newline", long, "a\nB\nc\nd\ne\nf\ng\n", "a\nb\nc\nd\ne\nf\nG", "a\nB\nc\nd\ne\nf\nG", false},
		{"both lost the final newline", "a\nb\nc\nd\ne\nf\ng", "A\nb\nc\nd\ne\nf\ng", "a\nb\nc\nd\ne\nf\nG", "A\nb\nc\nd\ne\nf\nG", false},
		{"final newline added on both", "a\nb\nc\nd\ne\nf\ng", "a\nB\nc\nd\ne\nf\ng\n", "a\nb\nc\nd\ne\nF\ng\n", "a\nB\nc\nd\ne\nF\ng\n", false},
		{"a line appended where the base had no final newline", "a\nb", "a\nb\nc", "a\nb\nd", "a\nb\nc", true},
		{"emptied by one side", base, "", base, "", false},
	} {
		t.Run(c.name, func(t *testing.T) {
			r := Merge([]Page{pg(idA, "n.md", "N", c.base)}, []Page{pg(idA, "n.md", "N", c.ours)}, []Page{pg(idA, "n.md", "N", c.theirs)})
			got := body(find(t, r, idA))
			if got != c.want {
				t.Errorf("body = %q, want %q", got, c.want)
			}
			nb := 0
			for _, k := range r.Conflicts {
				if k.Kind == KindBody {
					nb++
				}
			}
			if (nb == 1) != c.conflict || nb > 1 {
				t.Errorf("body conflicts = %d, want conflict %v: %+v", nb, c.conflict, r.Conflicts)
			}
			if c.conflict && len(r.Pages) != 2 {
				t.Errorf("want the page and a copy, got %v", paths(r))
			}
		})
	}
}

func TestEmptiedBody(t *testing.T) {
	// ours cleared the page, theirs did not touch it: ours.
	b := pg(idA, "n.md", "N", "a\nb\n")
	r := Merge([]Page{b}, []Page{pg(idA, "n.md", "N", "")}, []Page{b})
	if got := body(find(t, r, idA)); got != "" {
		t.Errorf("body = %q", got)
	}
}

func TestConflictCopy(t *testing.T) {
	base := pg(idA, "dir/n.md", "Note", "a\nb\nc\n", "tags: [x]")
	ours := pg(idA, "dir/n.md", "Note", "a\nOURS\nc\n", "tags: [x]")
	theirs := pg(idA, "dir/n.md", "Note", "a\nTHEIRS\nc\nmore\n", "tags: [x]")
	r := Merge([]Page{base}, []Page{ours}, []Page{theirs})
	if len(r.Pages) != 2 || len(r.Conflicts) != 1 {
		t.Fatalf("pages %v conflicts %+v", paths(r), r.Conflicts)
	}
	k := r.Conflicts[0]
	if k.Kind != KindBody || k.ID != idA || k.Path != "dir/n.md" || k.CopyPath != "dir/Note (conflict copy).md" {
		t.Errorf("conflict = %+v", k)
	}
	if got := body(find(t, r, idA)); got != "a\nOURS\nc\nmore\n" {
		t.Errorf("kept body = %q", got)
	}
	cp := find(t, r, k.CopyID)
	if cp.Path != k.CopyPath || cp.ID == idA || !page.ValidID(cp.ID) {
		t.Errorf("copy = %s %s", cp.ID, cp.Path)
	}
	d := page.Parse(cp.Data)
	if d.Meta().Title() != "Note (conflict copy)" || d.Body != "a\nTHEIRS\nc\nmore\n" {
		t.Errorf("copy = %q", cp.Data)
	}
	if tg, _ := d.Meta().Get("tags"); !reflect.DeepEqual(tg, []any{"x"}) {
		t.Errorf("tags in the copy = %v", tg)
	}
	// A second copy of the same title is numbered.
	r2 := Merge([]Page{base, pg(idB, "dir/Note (conflict copy).md", "Other", "z\n")}, []Page{ours, pg(idB, "dir/Note (conflict copy).md", "Other", "z\n")}, []Page{theirs, pg(idB, "dir/Note (conflict copy).md", "Other", "z\n")})
	if got := r2.Conflicts[0].CopyPath; got != "dir/Note (conflict copy) 2.md" {
		t.Errorf("second copy path = %q", got)
	}
}

func TestHeaderMerge(t *testing.T) {
	base := pg(idA, "n.md", "T", "x\n", "icon: a", "color: red", "tags: [p]")
	t.Run("a field changed on one side wins", func(t *testing.T) {
		ours := pg(idA, "n.md", "T", "x\n", "icon: b", "color: red", "tags: [p]")
		theirs := pg(idA, "n.md", "T", "x\n", "icon: a", "color: blue", "tags: [p]")
		r := Merge([]Page{base}, []Page{ours}, []Page{theirs})
		m := page.Parse(find(t, r, idA).Data).Meta()
		if m.String("icon") != "b" || m.String("color") != "blue" || len(r.Conflicts) != 0 {
			t.Errorf("meta %v conflicts %+v", m, r.Conflicts)
		}
	})
	t.Run("the same change on both is fine", func(t *testing.T) {
		x := pg(idA, "n.md", "T2", "x\n", "icon: a", "color: red", "tags: [p]")
		r := Merge([]Page{base}, []Page{x}, []Page{x})
		if len(r.Conflicts) != 0 || page.Parse(find(t, r, idA).Data).Meta().Title() != "T2" {
			t.Errorf("%+v", r.Conflicts)
		}
	})
	t.Run("different changes keep ours and save theirs as a copy", func(t *testing.T) {
		ours := pg(idA, "n.md", "T", "x\n", "icon: b", "color: red", "tags: [p]")
		theirs := pg(idA, "n.md", "T", "x\n", "icon: c", "color: red", "tags: [p]")
		r := Merge([]Page{base}, []Page{ours}, []Page{theirs})
		if len(r.Pages) != 2 || len(r.Conflicts) != 1 {
			t.Fatalf("%v %+v", paths(r), r.Conflicts)
		}
		k := r.Conflicts[0]
		want := Conflict{Kind: KindHeader, ID: idA, Path: "n.md", Field: "icon", Ours: `"b"`, Theirs: `"c"`, CopyID: k.CopyID, CopyPath: "T (conflict copy).md"}
		if k != want || k.CopyID == "" {
			t.Errorf("%+v", k)
		}
		if page.Parse(find(t, r, idA).Data).Meta().String("icon") != "b" ||
			page.Parse(find(t, r, k.CopyID).Data).Meta().String("icon") != "c" {
			t.Errorf("icon in the page or its copy")
		}
	})
	t.Run("title and tags: theirs is in the copy", func(t *testing.T) {
		ours := pg(idA, "n.md", "Ours", "x\n", "icon: a", "color: red", "tags: [p, o]")
		theirs := pg(idA, "n.md", "Theirs", "x\n", "icon: a", "color: red", "tags: [p, t]")
		r := Merge([]Page{base}, []Page{ours}, []Page{theirs})
		if len(r.Pages) != 2 || len(r.Conflicts) != 2 || r.Conflicts[0].CopyID != r.Conflicts[1].CopyID {
			t.Fatalf("%v %+v", paths(r), r.Conflicts)
		}
		m := page.Parse(find(t, r, r.Conflicts[0].CopyID).Data).Meta()
		tg, _ := m.Get("tags")
		if m.Title() != "Theirs (conflict copy)" || !reflect.DeepEqual(tg, []any{"p", "t"}) {
			t.Errorf("%v", m)
		}
	})
	t.Run("header and body conflicts share one copy", func(t *testing.T) {
		b := pg(idA, "n.md", "T", base2(), "icon: a")
		ours := pg(idA, "n.md", "T", "A\nb\nc\nd\ne\nf\ng\n", "icon: b")
		theirs := pg(idA, "n.md", "T", "Z\nb\nc\nd\ne\nf\ng\n", "icon: c")
		r := Merge([]Page{b}, []Page{ours}, []Page{theirs})
		if len(r.Pages) != 2 || len(r.Conflicts) != 2 || r.Conflicts[0].CopyID == "" || r.Conflicts[0].CopyID != r.Conflicts[1].CopyID {
			t.Errorf("%v %+v", paths(r), r.Conflicts)
		}
	})
	t.Run("a field only theirs added or removed", func(t *testing.T) {
		ours := pg(idA, "n.md", "T", "x\nours\n", "icon: a", "color: red", "tags: [p]")
		theirs := pg(idA, "n.md", "T", "x\n", "icon: a", "tags: [p]", "subtitle: s")
		r := Merge([]Page{base}, []Page{ours}, []Page{theirs})
		m := page.Parse(find(t, r, idA).Data).Meta()
		if _, ok := m.Get("color"); ok || m.String("subtitle") != "s" || len(r.Conflicts) != 0 {
			t.Errorf("meta %v conflicts %+v", m, r.Conflicts)
		}
	})
	t.Run("removed against changed", func(t *testing.T) {
		ours := pg(idA, "n.md", "T", "x\n", "color: red", "tags: [p]")
		theirs := pg(idA, "n.md", "T", "x\n", "icon: c", "color: red", "tags: [p]")
		r := Merge([]Page{base}, []Page{ours}, []Page{theirs})
		if _, ok := page.Parse(find(t, r, idA).Data).Meta().Get("icon"); ok || len(r.Conflicts) != 1 || r.Conflicts[0].Ours != "(removed)" {
			t.Errorf("%+v", r.Conflicts)
		}
	})
	t.Run("header and body together", func(t *testing.T) {
		ours := pg(idA, "n.md", "T", "x\ny\n", "icon: b", "color: red", "tags: [p]")
		theirs := pg(idA, "n.md", "T", "w\nx\n", "icon: a", "color: red", "tags: [p, q]")
		r := Merge([]Page{base}, []Page{ours}, []Page{theirs})
		p := find(t, r, idA)
		m := page.Parse(p.Data).Meta()
		tg, _ := m.Get("tags")
		if m.String("icon") != "b" || !reflect.DeepEqual(tg, []any{"p", "q"}) || body(p) != "w\nx\ny\n" || len(r.Conflicts) != 0 {
			t.Errorf("%q %+v", p.Data, r.Conflicts)
		}
	})
}

func TestPaths(t *testing.T) {
	base := pg(idA, "old.md", "T", "a\nb\nc\nd\ne\nf\ng\n")
	t.Run("rename on one side, edit on the other", func(t *testing.T) {
		ours := pg(idA, "new/T.md", "T", "a\nb\nc\nd\ne\nf\ng\n")
		theirs := pg(idA, "old.md", "T", "a\nb\nc\nd\ne\nf\nG\n")
		for _, swap := range []bool{false, true} {
			o, th := ours, theirs
			if swap {
				o, th = theirs, ours
			}
			r := Merge([]Page{base}, []Page{o}, []Page{th})
			p := find(t, r, idA)
			if p.Path != "new/T.md" || body(p) != "a\nb\nc\nd\ne\nf\nG\n" || len(r.Conflicts) != 0 || len(r.Pages) != 1 {
				t.Errorf("swap=%v: %v %q %+v", swap, paths(r), p.Data, r.Conflicts)
			}
		}
	})
	t.Run("rename on both sides, differently", func(t *testing.T) {
		r := Merge([]Page{base}, []Page{pg(idA, "o.md", "T", base2())}, []Page{pg(idA, "t.md", "T", base2())})
		p := find(t, r, idA)
		want := Conflict{Kind: KindPath, ID: idA, Path: "o.md", Ours: "o.md", Theirs: "t.md"}
		if p.Path != "o.md" || len(r.Pages) != 1 || len(r.Conflicts) != 1 || r.Conflicts[0] != want {
			t.Errorf("%v %+v", paths(r), r.Conflicts)
		}
	})
	t.Run("rename to the same path on both sides", func(t *testing.T) {
		r := Merge([]Page{base}, []Page{pg(idA, "s.md", "T", base2())}, []Page{pg(idA, "s.md", "T", base2()+"x\n")})
		if len(r.Conflicts) != 0 || find(t, r, idA).Path != "s.md" {
			t.Errorf("%+v", r.Conflicts)
		}
	})
	t.Run("two pages land on one path", func(t *testing.T) {
		b := []Page{pg(idA, "a.md", "A", "1\n"), pg(idB, "b.md", "B", "2\n")}
		o := []Page{pg(idA, "a.md", "A", "1\n"), pg(idB, "x.md", "B", "2\n")}
		th := []Page{pg(idA, "X.md", "A", "1\n"), pg(idB, "b.md", "B", "2\n")}
		r := Merge(b, o, th)
		if len(r.Pages) != 2 || r.Pages[0].Path == r.Pages[1].Path {
			t.Fatalf("%v", paths(r))
		}
		if got := paths(r); got[0] != "X.md" || got[1] != "x 2.md" {
			t.Errorf("%v", got)
		}
		if len(r.Conflicts) != 1 || r.Conflicts[0].Kind != KindName {
			t.Errorf("%+v", r.Conflicts)
		}
	})
}

func base2() string { return "a\nb\nc\nd\ne\nf\ng\n" }

func TestDeletion(t *testing.T) {
	base := pg(idA, "n.md", "T", base2())
	changed := pg(idA, "n.md", "T", "a\nb\nc\nd\ne\nf\nG\n")
	moved := pg(idA, "m.md", "T", base2())
	for _, c := range []struct {
		name         string
		ours, theirs []Page
		want         []string
	}{
		{"deleted on both", nil, nil, nil},
		{"deleted by us, unchanged by them", nil, []Page{base}, nil},
		{"deleted by them, unchanged by us", []Page{base}, nil, nil},
		{"deleted by us, changed by them", nil, []Page{changed}, []string{"n.md"}},
		{"deleted by them, changed by us", []Page{changed}, nil, []string{"n.md"}},
		{"deleted by us, moved by them", nil, []Page{moved}, []string{"m.md"}},
		{"deleted by them, moved by us", []Page{moved}, nil, []string{"m.md"}},
	} {
		t.Run(c.name, func(t *testing.T) {
			r := Merge([]Page{base}, c.ours, c.theirs)
			if got := paths(r); !reflect.DeepEqual(got, c.want) || len(r.Conflicts) != 0 {
				t.Errorf("%v %+v", got, r.Conflicts)
			}
		})
	}
	t.Run("a change survives byte for byte", func(t *testing.T) {
		r := Merge([]Page{base}, nil, []Page{changed})
		if string(r.Pages[0].Data) != string(changed.Data) {
			t.Errorf("%q", r.Pages[0].Data)
		}
	})
}

func TestCreatedOnBothSides(t *testing.T) {
	a := pg(idA, "n.md", "T", "one\ntwo\n")
	t.Run("identical", func(t *testing.T) {
		r := Merge(nil, []Page{a}, []Page{a})
		if len(r.Pages) != 1 || len(r.Conflicts) != 0 {
			t.Errorf("%v %+v", paths(r), r.Conflicts)
		}
	})
	t.Run("different", func(t *testing.T) {
		b := pg(idA, "n.md", "T", "three\nfour\n")
		r := Merge(nil, []Page{a}, []Page{b})
		if len(r.Pages) != 2 || len(r.Conflicts) != 1 || r.Conflicts[0].Kind != KindBody {
			t.Fatalf("%v %+v", paths(r), r.Conflicts)
		}
		all := string(r.Pages[0].Data) + string(r.Pages[1].Data)
		for _, w := range []string{"one", "two", "three", "four"} {
			if !strings.Contains(all, w) {
				t.Errorf("%q lost", w)
			}
		}
	})
	t.Run("different only in a header", func(t *testing.T) {
		b := pg(idA, "n.md", "T", "one\ntwo\n", "icon: x")
		r := Merge(nil, []Page{a}, []Page{b})
		if len(r.Pages) != 1 || page.Parse(r.Pages[0].Data).Meta().String("icon") != "x" {
			t.Errorf("%v %+v", paths(r), r.Conflicts)
		}
	})
	t.Run("only on one side", func(t *testing.T) {
		r := Merge(nil, []Page{a}, []Page{pg(idB, "b.md", "B", "z\n")})
		if len(r.Pages) != 2 || len(r.Conflicts) != 0 {
			t.Errorf("%v", paths(r))
		}
	})
}

func TestLineEnds(t *testing.T) {
	base := pg(idA, "n.md", "T", "a\nb\nc\nd\ne\nf\ng\n")
	crlf := func(p Page) Page {
		return Page{Path: p.Path, Data: []byte(strings.ReplaceAll(string(p.Data), "\n", "\r\n"))}
	}
	t.Run("a side saved with CRLF is no change", func(t *testing.T) {
		ours := pg(idA, "n.md", "T", "A\nb\nc\nd\ne\nf\ng\n")
		r := Merge([]Page{base}, []Page{ours}, []Page{crlf(base)})
		if string(find(t, r, idA).Data) != string(ours.Data) || len(r.Conflicts) != 0 {
			t.Errorf("%q", r.Pages[0].Data)
		}
	})
	t.Run("CRLF theirs and LF ours merge without conflict", func(t *testing.T) {
		ours := pg(idA, "n.md", "T", "A\nb\nc\nd\ne\nf\ng\n")
		theirs := crlf(pg(idA, "n.md", "T", "a\nb\nc\nd\ne\nf\nG\n"))
		r := Merge([]Page{base}, []Page{ours}, []Page{theirs})
		p := find(t, r, idA)
		if body(p) != "A\nb\nc\nd\ne\nf\nG\n" || strings.Contains(string(p.Data), "\r") || len(r.Conflicts) != 0 {
			t.Errorf("%q %+v", p.Data, r.Conflicts)
		}
	})
	t.Run("our convention is kept", func(t *testing.T) {
		ours := crlf(pg(idA, "n.md", "T", "A\nb\nc\nd\ne\nf\ng\n"))
		theirs := pg(idA, "n.md", "T", "a\nb\nc\nd\ne\nf\nG\n")
		r := Merge([]Page{base}, []Page{ours}, []Page{theirs})
		want := string(crlf(pg(idA, "n.md", "T", "A\nb\nc\nd\ne\nf\nG\n")).Data)
		if got := string(find(t, r, idA).Data); got != want {
			t.Errorf("%q, want %q", got, want)
		}
	})
	t.Run("all CRLF, edits apart", func(t *testing.T) {
		r := Merge([]Page{crlf(base)}, []Page{crlf(pg(idA, "n.md", "T", "A\nb\nc\nd\ne\nf\ng\n"))}, []Page{crlf(pg(idA, "n.md", "T", "a\nb\nc\nd\ne\nf\nG\n"))})
		if len(r.Conflicts) != 0 || body(find(t, r, idA)) != "A\nb\nc\nd\ne\nf\nG\n" {
			t.Errorf("%+v", r.Conflicts)
		}
	})
}

func TestIdentity(t *testing.T) {
	x := []Page{pg(idA, "a.md", "A", "1\n2\n3"), pg(idB, "d/b.md", "B", "x\r\ny\r\n"), {Path: "plain.md", Data: []byte("no header\n")}}
	y := []Page{pg(idA, "a2.md", "A", "1\n2\n3\n4\n"), pg(idB, "d/b.md", "B2", "x\r\ny\r\nz\r\n")}
	same := func(a, b Result) bool {
		if len(a.Pages) != len(b.Pages) {
			return false
		}
		for i := range a.Pages {
			if a.Pages[i].Path != b.Pages[i].Path || string(a.Pages[i].Data) != string(b.Pages[i].Data) {
				return false
			}
		}
		return true
	}
	if r := Merge(x, x, x); !same(r, Merge(nil, x, x)) || len(r.Conflicts) != 0 || len(r.Pages) != 3 {
		t.Errorf("merge(a,a,a): %v", paths(r))
	}
	for _, p := range Merge(x, x, x).Pages {
		for _, q := range x {
			if q.Path == p.Path && string(q.Data) != string(p.Data) {
				t.Errorf("%s changed", p.Path)
			}
		}
	}
	if r := Merge(x, y, x); !same(r, Merge(nil, y, y)) || len(r.Conflicts) != 0 {
		t.Errorf("merge(base, y, base) != y: %v", paths(r))
	}
	if r := Merge(x, x, y); !same(r, Merge(nil, y, y)) || len(r.Conflicts) != 0 {
		t.Errorf("merge(base, base, y) != y: %v", paths(r))
	}
}

func TestPagesWithoutIDs(t *testing.T) {
	b := Page{Path: "p.md", Data: []byte("a\nb\nc\nd\ne\nf\ng\n")}
	o := Page{Path: "p.md", Data: []byte("A\nb\nc\nd\ne\nf\ng\n")}
	th := Page{Path: "p.md", Data: []byte("a\nb\nc\nd\ne\nf\nG\n")}
	r := Merge([]Page{b}, []Page{o}, []Page{th})
	if len(r.Pages) != 1 || string(r.Pages[0].Data) != "A\nb\nc\nd\ne\nf\nG\n" {
		t.Errorf("%v %q", paths(r), r.Pages)
	}
	// Two files with one id are both kept.
	d := []Page{pg(idA, "a.md", "A", "1\n"), pg(idA, "b.md", "B", "2\n")}
	if r := Merge(d, d, d); len(r.Pages) != 2 {
		t.Errorf("%v", paths(r))
	}
}

func TestDeterministicInputOrder(t *testing.T) {
	b := []Page{pg(idA, "a.md", "A", base2()), pg(idB, "b.md", "B", base2())}
	o := []Page{pg(idA, "a.md", "A", "x\n"+base2()), pg(idB, "b.md", "B", "1\n"+base2())}
	th := []Page{pg(idA, "a.md", "A", "y\n"+base2()), pg(idB, "b.md", "B", "2\n"+base2())}
	r1 := Merge(b, o, th)
	r2 := Merge([]Page{b[1], b[0]}, []Page{o[1], o[0]}, []Page{th[1], th[0]})
	if !reflect.DeepEqual(r1, r2) {
		t.Errorf("order of the input changed the result")
	}
}

// Random edits on both sides: nothing that either side wrote is lost, and the
// same input gives the same result.
func TestNoLossProperty(t *testing.T) {
	rng := rand.New(rand.NewSource(20261205))
	for round := 0; round < 200; round++ {
		tok := 0
		fresh := func(side string) string { tok++; return fmt.Sprintf("%s%d-%d", side, round, tok) }
		type pageState struct {
			id, path string
			lines    []string
			icon     string
		}
		var base []pageState
		for i, n := 0, 1+rng.Intn(5); i < n; i++ {
			ls := make([]string, 3+rng.Intn(25))
			for j := range ls {
				ls[j] = fresh("b")
			}
			base = append(base, pageState{fmt.Sprintf("P%09d", round*10+i), fmt.Sprintf("p%d.md", i), ls, "b"})
		}
		render := func(ps []pageState) []Page {
			var out []Page
			for _, p := range ps {
				out = append(out, pg(p.id, p.path, "T"+p.id, strings.Join(p.lines, "\n")+"\n", "icon: "+p.icon, "tags: ["+p.icon+"-tag]"))
			}
			return out
		}
		edit := func(side string) []pageState {
			var out []pageState
			for _, p := range base {
				ls := append([]string(nil), p.lines...)
				path := p.path
				if rng.Intn(10) == 0 {
					continue // deleted
				}
				if rng.Intn(8) == 0 {
					path = side + "-" + path
				}
				for k, n := 0, rng.Intn(5); k < n; k++ {
					i := rng.Intn(len(ls) + 1)
					switch op := rng.Intn(4); {
					case op == 0 && len(ls) > 1 && i < len(ls):
						ls = append(ls[:i], ls[i+1:]...)
					case op == 1 && i < len(ls):
						ls[i] = fresh(side)
					case op == 2 && i < len(ls):
						ls = append(ls[:i+1], append([]string{fresh(side)}, ls[i+1:]...)...)
					default:
						ls = append(ls[:i], append([]string{fresh(side)}, ls[i:]...)...)
					}
				}
				icon := p.icon
				if rng.Intn(3) == 0 {
					icon = fresh(side)
				}
				out = append(out, pageState{p.id, path, ls, icon})
			}
			if rng.Intn(4) == 0 { // a page created on this side
				out = append(out, pageState{fmt.Sprintf("N%09d", round*10), side + "-new.md", []string{fresh(side), fresh(side)}, "b"})
			}
			return out
		}
		ours, theirs := edit("o"), edit("t")
		b, o, th := render(base), render(ours), render(theirs)
		r := Merge(b, o, th)
		if again := Merge(b, o, th); !reflect.DeepEqual(r, again) {
			t.Fatalf("round %d: not deterministic", round)
		}
		var all strings.Builder
		seen := map[string]bool{}
		for _, p := range r.Pages {
			if seen[page.NameKey(p.Path)] {
				t.Fatalf("round %d: path %s twice", round, p.Path)
			}
			seen[page.NameKey(p.Path)] = true
			all.Write(p.Data)
		}
		text := "\n" + all.String()
		for _, side := range [][]pageState{ours, theirs} {
			for _, p := range side {
				for _, l := range p.lines {
					if l[0] != 'o' && l[0] != 't' {
						continue
					}
					if !strings.Contains(text, "\n"+l+"\n") {
						t.Fatalf("round %d: line %s of %s lost", round, l, p.path)
					}
				}
			}
		}
		// A header value either side wrote is in the page or in a copy.
		for _, side := range [][]pageState{ours, theirs} {
			for _, p := range side {
				if p.icon != "b" && !strings.Contains(text, "icon: "+p.icon+"\n") {
					t.Fatalf("round %d: icon %s of %s lost", round, p.icon, p.path)
				}
			}
		}
		// Every page either side still has is there (a change beats a deletion;
		// a page both kept is kept).
		ids := map[string]bool{}
		for _, p := range r.Pages {
			ids[p.ID] = true
		}
		for _, side := range [][]pageState{ours, theirs} {
			for _, p := range side {
				was := base[0]
				for _, q := range base {
					if q.id == p.id {
						was = q
					}
				}
				if (p.path != was.path || !reflect.DeepEqual(p.lines, was.lines)) && !ids[p.id] {
					t.Fatalf("round %d: changed page %s lost", round, p.id)
				}
			}
		}
	}
}

func TestDiffMatches(t *testing.T) {
	rng := rand.New(rand.NewSource(7))
	for i := 0; i < 500; i++ {
		a := make([]int32, rng.Intn(40))
		b := make([]int32, rng.Intn(40))
		for j := range a {
			a[j] = int32(rng.Intn(6))
		}
		for j := range b {
			b[j] = int32(rng.Intn(6))
		}
		m := matchLines(a, b)
		last := -1
		for x, y := range m {
			if y < 0 {
				continue
			}
			if y <= last || a[x] != b[y] {
				t.Fatalf("bad match %v %v %v", a, b, m)
			}
			last = y
		}
	}
	// Identical input matches entirely; the cap does not cut an edit-free pair.
	a := make([]int32, 5000)
	for j := range a {
		a[j] = int32(j % 3)
	}
	for _, y := range matchLines(a, a) {
		if y < 0 {
			t.Fatal("identical lines not matched")
		}
	}
}

func bigPage(id string, n int, edit func(i int, l string) string) Page {
	var b strings.Builder
	for i := 0; i < n/70; i++ {
		l := fmt.Sprintf("line %d of a long page with some text in it to fill the line", i)
		b.WriteString(edit(i, l) + "\n")
	}
	return pg(id, "big.md", "Big", b.String())
}

func TestLargePageIsFast(t *testing.T) {
	r := benchResult(1 << 20)
	if len(r.Conflicts) != 0 || len(r.Pages) != 1 {
		t.Errorf("%+v", r.Conflicts)
	}
}

func benchResult(n int) Result {
	id := func(i int, l string) string { return l }
	base := bigPage(idA, n, id)
	ours := bigPage(idA, n, func(i int, l string) string {
		if i%500 == 7 {
			return "ours " + l
		}
		return l
	})
	theirs := bigPage(idA, n, func(i int, l string) string {
		if i%500 == 250 {
			return "theirs " + l
		}
		return l
	})
	return Merge([]Page{base}, []Page{ours}, []Page{theirs})
}

func BenchmarkMerge1MiB(b *testing.B) {
	for i := 0; i < b.N; i++ {
		benchResult(1 << 20)
	}
}

// Worst case for the diff: unrelated pages of 1 MiB with many repeated lines.
func BenchmarkMerge1MiBUnrelated(b *testing.B) {
	rng := rand.New(rand.NewSource(1))
	mk := func() Page {
		return bigPage(idA, 1<<20, func(i int, l string) string { return fmt.Sprint(rng.Intn(50)) })
	}
	base, ours, theirs := mk(), mk(), mk()
	b.ResetTimer()
	for i := 0; i < b.N; i++ {
		Merge([]Page{base}, []Page{ours}, []Page{theirs})
	}
}

// A conflict copy names the page it is a copy of, so that it can be told from
// a page somebody made.
func TestConflictCopyNamesItsOriginal(t *testing.T) {
	t.Parallel()
	b := pg("A000000001", "A.md", "A", "one\n")
	o := pg("A000000001", "A.md", "A", "ours\n")
	th := pg("A000000001", "A.md", "A", "theirs\n")
	r := Merge([]Page{b}, []Page{o}, []Page{th})
	if len(r.Conflicts) != 1 {
		t.Fatalf("%+v", r.Conflicts)
	}
	cp := find(t, r, r.Conflicts[0].CopyID)
	if got := page.Parse(cp.Data).Meta().String(page.ConflictOfKey); got != "A000000001" {
		t.Fatalf("conflict_of is %q:\n%s", got, cp.Data)
	}
	if _, ok := page.Parse(find(t, r, "A000000001").Data).Meta().Get(page.ConflictOfKey); ok {
		t.Fatal("the page itself must not carry conflict_of")
	}

	// A copy of a page that is itself a conflict copy names the page it copies.
	x := func(body string) Page {
		return pg("B000000001", "B.md", "B", body, page.ConflictOfKey+": A000000001")
	}
	r = Merge([]Page{x("one\n")}, []Page{x("ours\n")}, []Page{x("theirs\n")})
	cp = find(t, r, r.Conflicts[0].CopyID)
	if got := page.Parse(cp.Data).Meta().String(page.ConflictOfKey); got != "B000000001" {
		t.Fatalf("conflict_of is %q", got)
	}

	// A page with no id has no address to give.
	n := func(body string) Page { return Page{Path: "N.md", Data: []byte(body)} }
	r = Merge([]Page{n("one\n")}, []Page{n("ours\n")}, []Page{n("theirs\n")})
	cp = find(t, r, r.Conflicts[0].CopyID)
	if _, ok := page.Parse(cp.Data).Meta().Get(page.ConflictOfKey); ok {
		t.Fatalf("conflict_of of a page with no id:\n%s", cp.Data)
	}
}

// With OursFirst, two pages that come to one path never move the page ours
// already had there, whichever id sorts first.
func TestOursKeepsItsPath(t *testing.T) {
	t.Parallel()
	for _, ids := range [][2]string{{"A000000001", "B000000001"}, {"B000000001", "A000000001"}} {
		o, th := pg(ids[0], "Same.md", "Same", "ours\n"), pg(ids[1], "same.md", "same", "theirs\n")
		r := MergeWith(nil, []Page{o}, []Page{th}, Options{OursFirst: true})
		if got := find(t, r, ids[0]).Path; got != "Same.md" {
			t.Errorf("%v: ours is at %q", ids, got)
		}
		if got := find(t, r, ids[1]).Path; got != "same 2.md" {
			t.Errorf("%v: theirs is at %q", ids, got)
		}
		if len(r.Conflicts) != 1 || r.Conflicts[0].Kind != KindName || r.Conflicts[0].ID != ids[1] {
			t.Errorf("%v: %+v", ids, r.Conflicts)
		}
	}
	// Without it the order is that of the ids, as it always was.
	r := Merge(nil, []Page{pg("B000000001", "Same.md", "Same", "ours\n")}, []Page{pg("A000000001", "Same.md", "Same", "theirs\n")})
	if got := find(t, r, "B000000001").Path; got != "Same 2.md" {
		t.Errorf("ours is at %q", got)
	}
}

// Merging the same edit into ours a second time (a device that did not learn
// that its change arrived) finds the copy that ours has and makes no other.
func TestOursFirstKeepsOneCopyOfAVersion(t *testing.T) {
	t.Parallel()
	b := pg("A000000001", "A.md", "A", "one\n")
	o := pg("A000000001", "A.md", "A", "ours\n")
	th := pg("A000000001", "A.md", "A", "theirs\n")
	opt := Options{OursFirst: true}
	first := MergeWith([]Page{b}, []Page{o}, []Page{th}, opt)
	again := MergeWith([]Page{b}, first.Pages, []Page{th}, opt)
	if len(first.Pages) != 2 || len(again.Pages) != 2 {
		t.Fatalf("%v then %v", paths(first), paths(again))
	}
	if again.Conflicts[0] != first.Conflicts[0] {
		t.Fatalf("%+v then %+v", first.Conflicts, again.Conflicts)
	}
}

// An id a page outside the merge has is not given to a copy.
func TestCopyIDAvoidsUsedIDs(t *testing.T) {
	t.Parallel()
	b := []Page{pg("A000000001", "A.md", "A", "one\n")}
	o := []Page{pg("A000000001", "A.md", "A", "ours\n")}
	th := []Page{pg("A000000001", "A.md", "A", "theirs\n")}
	id := Merge(b, o, th).Conflicts[0].CopyID
	r := MergeWith(b, o, th, Options{Used: func(s string) bool { return s == id }})
	if got := r.Conflicts[0].CopyID; got == id || got == "" {
		t.Fatalf("the copy got the id %q, taken by another page", got)
	}
}

// A conflict copy is never public by itself, whatever made it and however the
// page was written: it has neither the field that makes a page public nor the
// page's address. The page keeps both, and the copy the rest of theirs.
func TestConflictCopyIsNotPublic(t *testing.T) {
	t.Parallel()
	const pub = "publish: true\nslug: hello\n"
	file := func(head, body string) string { return "---\n" + head + "---\n" + body }
	std := func(more, body string) string {
		return file("id: A000000001\ntitle: A\ntags: [x, y]\n"+more, body)
	}
	crlf := func(s string) string { return strings.ReplaceAll(s, "\n", "\r\n") }
	for name, c := range map[string]struct {
		base, ours, theirs string
		public             bool // the page itself, after the merge
	}{
		"body":        {std(pub, "one\n"), std(pub, "ours\n"), std(pub, "theirs\n"), true},
		"header only": {std(pub+"status: a\n", "one\n"), std(pub+"status: b\n", "one\n"), std(pub+"status: theirs\n", "one\n"), true},
		"address only": {std(pub, "one\n"), std("publish: true\nslug: ours\n", "one\n"),
			std("publish: true\nslug: theirs\n", "one\n"), true},
		"CRLF": {crlf(std(pub, "one\n")), crlf(std(pub, "ours\n")), crlf(std(pub, "theirs\n")), true},
		"no id": {file("title: A\ntags: [x, y]\n"+pub, "one\n"), file("title: A\ntags: [x, y]\n"+pub, "ours\n"),
			file("title: A\ntags: [x, y]\n"+pub, "theirs\n"), true},
		"no base":           {"", std(pub, "ours\n"), std(pub, "theirs\n"), true},
		"made public twice": {std(pub, "one\n"), std(pub, "ours\n"), std(pub+"publish: true\n", "theirs\n"), true},
		"an alias of it": {std("publish: &p true\nslug: hello\nflag: *p\n", "one\n"), std("publish: &p true\nslug: hello\nflag: *p\n", "ours\n"),
			std("publish: &p true\nslug: hello\nflag: *p\n", "theirs\n"), true},
		"ours was made private":   {std(pub, "one\n"), std("slug: hello\n", "ours\n"), std(pub, "theirs\n"), false},
		"theirs was made public":  {std("", "one\n"), std("", "ours\n"), std(pub, "theirs\n"), true},
		"theirs was made private": {std(pub, "one\n"), std(pub, "ours\n"), std("slug: hello\n", "theirs\n"), false},
	} {
		for _, opt := range []Options{{}, {OursFirst: true}} {
			t.Run(fmt.Sprintf("%s, ours first %v", name, opt.OursFirst), func(t *testing.T) {
				t.Parallel()
				at := func(s string) []Page {
					if s == "" {
						return nil
					}
					return []Page{{Path: "A.md", Data: []byte(s)}}
				}
				r := MergeWith(at(c.base), at(c.ours), at(c.theirs), opt)
				if len(r.Pages) != 2 || len(r.Conflicts) == 0 {
					t.Fatalf("%v, %+v", paths(r), r.Conflicts)
				}
				cp := find(t, r, r.Conflicts[0].CopyID)
				m := page.Parse(cp.Data).Meta()
				for _, f := range m {
					if f.Key == "publish" || f.Key == "slug" {
						t.Errorf("the copy has %s:\n%s", f.Key, cp.Data)
					}
				}
				if m.Title() != "A"+CopySuffix {
					t.Errorf("the copy's title is %q", m.Title())
				}
				// Everything else of theirs is in it.
				th := page.Parse([]byte(c.theirs))
				if got := strings.ReplaceAll(body(cp), "\r\n", "\n"); got != strings.ReplaceAll(th.Body, "\r\n", "\n") {
					t.Errorf("the copy's text is %q", got)
				}
				for _, f := range th.Meta() {
					switch f.Key {
					case "id", "title", "publish", "slug":
						continue
					}
					if v, ok := m.Get(f.Key); !ok || !page.ValuesEqual(v, f.Value) {
						t.Errorf("the copy's %s is %v, not %v", f.Key, v, f.Value)
					}
				}
				// The page itself.
				for _, p := range r.Pages {
					if p.ID == cp.ID {
						continue
					}
					pm := page.Parse(p.Data).Meta()
					if on, _ := pm.Get("publish"); (on == true) != c.public {
						t.Errorf("the page is public: %v, not %v", on, c.public)
					}
					want := page.Parse([]byte(c.ours)).Meta().String("slug")
					if want == "" {
						want = "hello"
					}
					if got := pm.String("slug"); got != want {
						t.Errorf("the page's address is %q, not %q", got, want)
					}
				}
				if again := MergeWith(at(c.base), at(c.ours), at(c.theirs), opt); !reflect.DeepEqual(again, r) {
					t.Error("the same merge gave something else")
				}
				if c.base != "" && name != "no id" {
					if id := CopyID(at(c.theirs)[0]); id != cp.ID {
						t.Errorf("the copy's id is %s, not the one its content gives (%s)", cp.ID, id)
					}
				}
			})
		}
	}
}

// A copy that somebody made public stays so when the same version comes again,
// and a copy made of it starts private like any other.
func TestConflictCopyMadePublicOnPurpose(t *testing.T) {
	t.Parallel()
	pub := func(text string) Page { return pg("A000000001", "A.md", "A", text, "publish: true", "slug: a") }
	opt := Options{OursFirst: true}
	base, theirs := []Page{pub("one\n")}, []Page{pub("theirs\n")}
	r := MergeWith(base, []Page{pub("ours\n")}, theirs, opt)
	id := r.Conflicts[0].CopyID
	var now []Page
	for _, p := range r.Pages {
		if p.ID == id {
			p.Data = []byte(strings.Replace(string(p.Data), "---\n", "---\npublish: true\n", 1))
		}
		now = append(now, p)
	}
	r = MergeWith(base, now, theirs, opt)
	if len(r.Pages) != 2 || !strings.Contains(string(find(t, r, id).Data), "publish: true\n") {
		t.Fatalf("%v:\n%s", paths(r), find(t, r, id).Data)
	}
	was := find(t, r, id)
	edit := func(to string) []Page {
		return []Page{{Path: was.Path, Data: []byte(strings.Replace(string(was.Data), "theirs\n", to, 1))}}
	}
	r = Merge([]Page{was}, edit("a\n"), edit("b\n"))
	if on, _ := page.Parse(find(t, r, id).Data).Meta().Get("publish"); on != true {
		t.Error("the copy that was made public is not any more")
	}
	if _, ok := page.Parse(find(t, r, r.Conflicts[0].CopyID).Data).Meta().Get("publish"); ok {
		t.Error("the copy of the copy is public")
	}
}
