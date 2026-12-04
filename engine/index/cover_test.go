package index

import (
	"strings"
	"testing"
)

// A cover is resolved like an image of the body, and a listing carries it only
// when it is an image of the space: an address can never make a listing name a
// path outside the space, nor a host outside it.
func TestCoverIsAnImageOfTheSpace(t *testing.T) {
	t.Parallel()
	// At the limit a write takes (checkCover) and one byte over it.
	atLimit := "/assets/01JD3K8Q7Z/" + strings.Repeat("a", 2048-len("/assets/01JD3K8Q7Z/.png")) + ".png"
	long := "/assets/01JD3K8Q7Z/" + strings.Repeat("a", 2049-len("/assets/01JD3K8Q7Z/.png")) + ".png"
	for _, c := range []struct{ cover, want string }{
		{"/assets/01JD3K8Q7Z/sea-3f9a1c2b.jpg", "assets/01JD3K8Q7Z/sea-3f9a1c2b.jpg"},
		{"pics/sea.PNG", "n/m/pics/sea.PNG"},
		{"./sea.webp", "n/m/sea.webp"},
		{"../sea.avif", "n/sea.avif"},
		{"../../../../sea.gif", "sea.gif"},
		{"../../etc/passwd", ""},
		{"../../../etc/x.svg", "etc/x.svg"},
		{"/../../x.png", "x.png"},
		{"https://example.test/a.png", ""},
		{"HTTP://example.test/a.png", ""},
		{"data:image/png;base64,AAAA", ""},
		{"javascript:alert(1)//.png", ""},
		{"//example.test/a.png", ""},
		{"#top.png", ""},
		{"\\\\example.test\\a.png", "n/m/example.test/a.png"}, // relative, like the client: never a host
		{"..\\..\\..\\a.png", "a.png"},
		{"/assets/01JD3K8Q7Z/a.png?v=2#x", "assets/01JD3K8Q7Z/a.png"},
		{"/assets/01JD3K8Q7Z/a.png#.pdf", "assets/01JD3K8Q7Z/a.png"},
		{"/assets/01JD3K8Q7Z/a.pdf?x.png", ""},
		{"%2e%2e/%2e%2e/%2e%2e/x.png", "x.png"},
		{"..%2F..%2F..%2Fx.png", "x.png"},
		{"/assets/01JD3K8Q7Z/a%20b.png", "assets/01JD3K8Q7Z/a b.png"},
		{"/assets/01JD3K8Q7Z/a.png ", "assets/01JD3K8Q7Z/a.png"},
		{"/assets/01JD3K8Q7Z/a.pdf", ""},
		{"/assets/01JD3K8Q7Z/noext", ""},
		{"/", ""},
		{"..", ""},
		{atLimit, atLimit[1:]},
		{long, ""},
	} {
		yaml := "cover: '" + strings.ReplaceAll(c.cover, "'", "''") + "'\n"
		e, p := BuildEntry("n/m/p.md", []byte(page8("01JD3K8Q7Z", "P", yaml, "b\n")), 1)
		if p != nil {
			t.Fatalf("%q: %+v", c.cover, p)
		}
		if e.Cover != c.want {
			t.Errorf("%q: cover %q, want %q", c.cover, e.Cover, c.want)
		}
		if strings.HasPrefix(e.Cover, "/") || strings.Contains(e.Cover, "..") || strings.Contains(e.Cover, "\\") {
			t.Errorf("%q: %q is not a path inside the space", c.cover, e.Cover)
		}
	}
	// What is not text is no cover.
	e, _ := BuildEntry("p.md", []byte(page8("01JD3K8Q7Z", "P", "cover: 3\n", "b\n")), 1)
	if e.Cover != "" || len(e.refs) != 0 {
		t.Errorf("a number: %q %v", e.Cover, e.refs)
	}
	// A page without one has none, and no reference for it.
	e, _ = BuildEntry("p.md", []byte(page8("01JD3K8Q7Z", "P", "", "b\n")), 1)
	if e.Cover != "" || e.refs != nil {
		t.Errorf("no cover: %q %v", e.Cover, e.refs)
	}
}

// A cover written by hand longer than a write takes is not indexed: it would
// be in the column and in every listing row that carries the page.
func TestALongCoverIsNotIndexed(t *testing.T) {
	t.Parallel()
	for _, cover := range []string{
		"pics/" + strings.Repeat("a", 2_700_000) + ".png",
		"/assets/01JD3K8Q7Z/" + strings.Repeat("b", 4096) + ".png",
	} {
		e, p := BuildEntry("n/p.md", []byte(page8("01JD3K8Q7Z", "P", "cover: "+cover+"\n", "b\n")), 1)
		if p != nil {
			t.Fatal(p)
		}
		if e.Cover != "" || len(e.refs) != 0 {
			t.Errorf("a cover of %d bytes: %d bytes indexed, refs %d", len(cover), len(e.Cover), len(e.refs))
		}
	}
}

// A cover under assets/ is checked like an image of the body, once even when
// the body shows the same image; one elsewhere in the space is not an
// attachment.
func TestACoverUnderAssetsIsAReference(t *testing.T) {
	t.Parallel()
	refsOf := func(cover, body string) []assetRef {
		e, p := BuildEntry("n/p.md", []byte(page8("01JD3K8Q7Z", "P", "cover: "+cover+"\n", body)), 1)
		if p != nil {
			t.Fatal(p)
		}
		return e.refs
	}
	if got := refsOf("/assets/01JD3K8Q7Z/a.png", "![x](/assets/01JD3K8Q7Z/b.png)\n"); len(got) != 2 || got[1] != (assetRef{"/assets/01JD3K8Q7Z/a.png", "assets/01JD3K8Q7Z/a.png"}) {
		t.Errorf("appended: %v", got)
	}
	if got := refsOf("../assets/01JD3K8Q7Z/a.png", "![x](/assets/01JD3K8Q7Z/a.png)\n"); len(got) != 1 {
		t.Errorf("the same file twice: %v", got)
	}
	if got := refsOf("pics/a.png", ""); got != nil {
		t.Errorf("not under assets/: %v", got)
	}
	if got := refsOf("https://example.test/assets/a/b.png", ""); got != nil {
		t.Errorf("external: %v", got)
	}
}

// The listing carries the cover from the row it already reads, and a missing
// cover is listed in Check until the file arrives.
func TestACoverIsListedAndAMissingOneIsAProblem(t *testing.T) {
	t.Parallel()
	x := openIndex(t)
	have := map[string]bool{"assets/0000000001/here.png": true}
	x.SetAssetExists(func(rel string) bool { return have[rel] })
	m := newMem()
	m.put("n/a.md", page8("0000000001", "A", "cover: /assets/0000000001/here.png\n", "a\n"))
	m.put("n/b.md", page8("0000000002", "B", "cover: ../assets/0000000002/gone.jpg\n", "b\n"))
	m.put("n/c.md", page8("0000000003", "C", "cover: https://example.test/c.png\n", "c\n"))
	m.put("n/d.md", page8("0000000004", "D", "", "d\n"))
	syncAll(t, x, m, false)

	r, err := x.List(Query{Limit: 10, Sort: "title"})
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, s := range r.Items {
		got = append(got, s.Title+"="+s.Cover)
	}
	if strings.Join(got, ",") != "A=assets/0000000001/here.png,B=assets/0000000002/gone.jpg,C=,D=" {
		t.Fatalf("listing: %v", got)
	}
	if s, ok, err := x.Summary("0000000001"); err != nil || !ok || s.Cover != "assets/0000000001/here.png" {
		t.Fatalf("one page: %+v %v %v", s, ok, err)
	}

	v := listChecks(t, x, "missing_asset", "")
	if len(v.items) != 1 || v.items[0].Path != "n/b.md" || detailOf(t, v.items[0])["target"] != "../assets/0000000002/gone.jpg" {
		t.Fatalf("missing: %v", summary(v.items))
	}
	have["assets/0000000002/gone.jpg"] = true
	if err := x.AssetAppeared("assets/0000000002/gone.jpg"); err != nil {
		t.Fatal(err)
	}
	if v := listChecks(t, x, "missing_asset", ""); len(v.items) != 0 {
		t.Fatalf("after the upload: %v", summary(v.items))
	}
	// Taking the cover away takes it out of the listing.
	m.put("n/a.md", page8("0000000001", "A", "", "a\n"))
	if _, err := x.Put("n/a.md", m.files["n/a.md"].data, clock()); err != nil {
		t.Fatal(err)
	}
	if s, _, _ := x.Summary("0000000001"); s.Cover != "" {
		t.Fatalf("after the save: %q", s.Cover)
	}
}
