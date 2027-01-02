package index

import (
	"fmt"
	"reflect"
	"slices"
	"sort"
	"strings"
	"testing"
)

func refPaths(t *testing.T, x *Index) []string {
	t.Helper()
	rows, err := x.db.Query(`SELECT path FROM asset_refs ORDER BY path`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var p string
		rows.Scan(&p)
		out = append(out, p)
	}
	return out
}

func unref(t *testing.T, x *Index, rels ...string) []string {
	t.Helper()
	got, err := x.Unreferenced(rels)
	if err != nil {
		t.Fatal(err)
	}
	return got
}

func TestAssetRefsFollowEditsMovesAndDeletes(t *testing.T) {
	t.Parallel()
	x := openIndex(t)
	m := newMem()
	m.put("a.md", page8("0000000001", "A", "", "![x](assets/p1/one.png) and [f](assets/p1/two.pdf)\n"))
	m.put("docs/b.md", page8("0000000002", "B", "", "![y](../assets/p2/three.png)\n"))
	syncAll(t, x, m, false)
	all := []string{"assets/p1/one.png", "assets/p1/two.pdf", "assets/p2/three.png", "assets/p9/nobody.png"}
	if got := unref(t, x, all...); !reflect.DeepEqual(got, []string{"assets/p9/nobody.png"}) {
		t.Fatalf("unreferenced: %v", got)
	}

	// An edit that drops an image: it is unreferenced at once.
	m.put("a.md", page8("0000000001", "A", "", "![x](assets/p1/one.png)\n"))
	syncAll(t, x, m, false)
	if got := unref(t, x, all...); !reflect.DeepEqual(got, []string{"assets/p1/two.pdf", "assets/p9/nobody.png"}) {
		t.Fatalf("after edit: %v", got)
	}

	// A page moved to another folder keeps its references, once each, and no
	// row is left under the old path.
	delete(m.files, "docs/b.md")
	m.put("sub/deep/b.md", page8("0000000002", "B", "", "![y](../../assets/p2/three.png)\n"))
	syncAll(t, x, m, false)
	if got := unref(t, x, all...); !reflect.DeepEqual(got, []string{"assets/p1/two.pdf", "assets/p9/nobody.png"}) {
		t.Fatalf("after move: %v", got)
	}
	if n := len(refPaths(t, x)); n != 2 {
		t.Fatalf("rows after move: %v", refPaths(t, x))
	}

	// A deleted page refers to nothing.
	if err := x.Remove("0000000001"); err != nil {
		t.Fatal(err)
	}
	if got := unref(t, x, all...); len(got) != 3 {
		t.Fatalf("after delete: %v", got)
	}
	if n := len(refPaths(t, x)); n != 1 {
		t.Fatalf("rows left: %v", refPaths(t, x))
	}
}

func TestAssetRefsAreNotCapped(t *testing.T) {
	t.Parallel()
	x := openIndex(t)
	m := newMem()
	var body strings.Builder
	var rels []string
	for i := 0; i < 3*maxRowsPerKind; i++ {
		fmt.Fprintf(&body, "![i](assets/p/f%03d.png)\n", i)
		rels = append(rels, fmt.Sprintf("assets/p/f%03d.png", i))
	}
	m.put("a.md", page8("0000000001", "A", "", body.String()))
	syncAll(t, x, m, false)
	if got := unref(t, x, rels...); len(got) != 0 {
		t.Fatalf("referenced files reported as unreferenced: %v", got)
	}
}

func TestAssetRefsCountWhatTheTextMentions(t *testing.T) {
	t.Parallel()
	x := openIndex(t)
	m := newMem()
	m.put("a.md", page8("0000000001", "A", "cover: ../assets/c/cover.png\n", strings.Join([]string{
		"<img src=\"assets/h/html.png\">",
		"[ref]: assets/r/ref.png",
		"```",
		"![code](assets/k/code.png)",
		"```",
		"![space](<assets/s/my file-ab12.png>)",
		"plain mention assets/s/other name-cd34.png here",
		"![enc](assets/e/a%20b.png)",
		"![up](../assets/u/up.png)",
	}, "\n")))
	m.put("sub/c.md", page8("0000000002", "C", "cover: ../assets/c/cover.png\n", "x\n"))
	syncAll(t, x, m, false)
	want := []string{"assets/h/html.png", "assets/r/ref.png", "assets/k/code.png", "assets/s/my file-ab12.png", "assets/s/other name-cd34.png", "assets/e/a b.png", "assets/u/up.png", "assets/c/cover.png"}
	if got := unref(t, x, want...); len(got) != 0 {
		t.Fatalf("not seen as referred to: %v", got)
	}
	// Case and Unicode form do not matter.
	if got := unref(t, x, "assets/H/HTML.png", "assets/u/up.png"); len(got) != 0 {
		t.Fatalf("case: %v", got)
	}
	if got := unref(t, x, "assets/h/other.png"); len(got) != 1 {
		t.Fatalf("another file: %v", got)
	}
}

func TestAssetRefsOfARebuildAndOfEditsAgree(t *testing.T) {
	t.Parallel()
	x := openIndex(t)
	m := newMem()
	m.put("a.md", page8("0000000001", "A", "", "![x](assets/p1/one.png)\n"))
	m.put("b.md", page8("0000000002", "B", "", "![x](assets/p1/one.png) ![y](assets/p1/two.png)\n"))
	syncAll(t, x, m, false)
	m.put("a.md", page8("0000000001", "A", "", "![z](assets/p1/three.png)\n"))
	syncAll(t, x, m, false)
	inc := dumpRefs(t, x)
	syncAll(t, x, m, true)
	if full := dumpRefs(t, x); !reflect.DeepEqual(inc, full) {
		t.Fatalf("incremental %v, rebuilt %v", inc, full)
	}
}

func dumpRefs(t *testing.T, x *Index) []string {
	t.Helper()
	rows, err := x.db.Query(`SELECT r.path, p.id FROM asset_refs r JOIN pages p ON p.rowid = r.page`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	var out []string
	for rows.Next() {
		var a, b string
		rows.Scan(&a, &b)
		out = append(out, a+" "+b)
	}
	sort.Strings(out)
	return out
}

func TestWrittenAssetRefsNamesFilesAsThePageWritesThem(t *testing.T) {
	body := "![a](assets/p/One%20File.png) and <img src=\"assets/p/b c.gif\">\n" +
		"See assets/p/Notes.txt for details, not https://host/assets/p/x.png or my-assets/p/y.png.\n" +
		"Again: assets/p/notes.TXT and the folder assets/p/\n" +
		"```\n![x](assets/p/code.png)\nassets/p/more.png\n```\n"
	got := WrittenAssetRefs(body, "assets/p/cover.jpg", "")
	want := []string{"assets/p/One File.png", "assets/p/cover.jpg", "assets/p/b c.gif", "assets/p/Notes.txt"}
	if !slices.Equal(got, want) {
		t.Fatalf("%q, want %q", got, want)
	}
}
