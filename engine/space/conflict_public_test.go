package space

import (
	"context"
	"fmt"
	"strings"
	"testing"

	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
)

// A conflict copy is never public by itself. Each test here is one way a page
// comes to be in a space twice, or comes back.

func setPublic(t *testing.T, s *Space, id string, on bool, slug string) {
	t.Helper()
	if _, err := s.SetPublic(Author{}, id, on, &slug); err != nil {
		t.Fatal(err)
	}
}

// wantPublic checks whether a page is public and the slug in its header.
func wantPublic(t *testing.T, s *Space, id string, on bool, slug string) {
	t.Helper()
	p, err := s.Get(id)
	if err != nil {
		t.Fatal(err)
	}
	if is, _ := Public(p.Meta); is != on || p.Meta.String("slug") != slug {
		t.Errorf("%s: public %v with the slug %q, not %v with %q", p.Path, is, p.Meta.String("slug"), on, slug)
	}
}

func setProp(t *testing.T, s *Space, id, key, value string) {
	t.Helper()
	if _, err := s.Update(Author{}, id, "", func(m page.Meta, b string) (page.Meta, string, error) {
		m[m.Index(key)].Value = value
		return m, b, nil
	}); err != nil {
		t.Fatal(err)
	}
}

func replace(from, to string) func(string) string {
	return func(b string) string { return strings.Replace(b, from, to, 1) }
}

// Two devices on one repository: in the text, in the header, and where this
// device made the page private.
func TestConflictCopyOfASyncIsNotPublic(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	made := func(title string) *Page {
		p := mustCreate(t, a, "", meta("title", title, "tags", []any{"x", "y"}, "status", "new"), lines)
		setPublic(t, a, p.ID, true, strings.ToLower(title))
		return p
	}
	text, head, off := made("Text"), made("Head"), made("Off")
	mustSync(t, a)
	b := f.clone("b")
	for s, name := range map[*Space]string{a: "from A", b: "from B"} {
		setBody(t, s, text.ID, replace("three\n", name+"\n"))
		setProp(t, s, head.ID, "status", name)
		setBody(t, s, off.ID, replace("three\n", name+"\n"))
	}
	setPublic(t, b, off.ID, false, "off")
	mustSync(t, a)
	r := mustSync(t, b)
	if r.ConflictPages != 3 {
		t.Fatalf("%+v", r)
	}
	mustSync(t, a)
	sameFiles(t, a, b)
	for _, s := range []*Space{a, b} {
		wantPublic(t, s, text.ID, true, "text")
		wantPublic(t, s, head.ID, true, "head")
		wantPublic(t, s, off.ID, false, "off")
		for _, c := range r.Conflicts {
			wantPublic(t, s, c.CopyID, false, "")
			cp, err := s.Get(c.CopyID)
			if err != nil {
				t.Fatal(err)
			}
			tags, _ := cp.Meta.Get("tags")
			if !strings.HasSuffix(cp.Meta.Title(), merge.CopySuffix) || fmt.Sprint(tags) != "[x y]" || cp.Meta.String(page.ConflictOfKey) != c.ID {
				t.Errorf("the copy's header is %v", cp.Meta)
			}
			if !strings.Contains(cp.Body+cp.Meta.String("status"), "from A") {
				t.Errorf("the copy is %v %q", cp.Meta, cp.Body)
			}
		}
	}

	// Made public on purpose it is public, on both, and the page still is.
	cp := r.Conflicts[0]
	setPublic(t, b, cp.CopyID, true, "on-purpose")
	mustSync(t, b)
	mustSync(t, a)
	wantPublic(t, a, cp.CopyID, true, "on-purpose")
	sameFiles(t, a, b)
}

// A device that joins what the server has, and the server that takes what the
// device has, write the same copy, byte for byte.
func TestConflictCopyIsTheSameOnTheDeviceAndTheServer(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	srv := f.first()
	p := mustCreate(t, srv, "", meta("title", "Alpha", "tags", []any{"x"}), lines)
	setPublic(t, srv, p.ID, true, "alpha")
	mustSync(t, srv)
	dev := f.clone("dev")
	last := f.tip()
	d := goAway(t, srv)
	setBody(t, srv, p.ID, replace("two\n", "server\n"))
	setBody(t, dev, p.ID, replace("two\n", "device\n"))
	mustSync(t, srv)
	d.now[p.Path] = readDisk(t, dev, p.Path)

	joined := mustJoin(t, dev, on(serverFirst, last))
	sent := mustApply(t, srv, d, "chg-1")
	if len(joined.Conflicts) != 1 || len(sent.Conflicts) != 1 || joined.Conflicts[0] != sent.Conflicts[0] {
		t.Fatalf("%+v and %+v", joined.Conflicts, sent.Conflicts)
	}
	c := sent.Conflicts[0]
	if x, y := readDisk(t, dev, c.CopyPath), readDisk(t, srv, c.CopyPath); x != y {
		t.Errorf("the device has\n%s\nand the server\n%s", x, y)
	}
	for _, s := range []*Space{dev, srv} {
		wantPublic(t, s, c.CopyID, false, "")
		wantPublic(t, s, p.ID, true, "alpha")
	}
}

// The server went down after the commit of what a device sent, and finishes it
// at the next start.
func TestConflictCopyOfALateApplyIsNotPublic(t *testing.T) {
	t.Parallel()
	needGit(t)
	root := t.TempDir()
	s := openAt(t, root)
	p := mustCreate(t, s, "", meta("title", "Alpha"), lines)
	setPublic(t, s, p.ID, true, "alpha")
	d := goAway(t, s)
	setBody(t, s, p.ID, replace("two\n", "server\n"))
	d.edit(t, p.Path, "two\n", "device\n")
	stopAt(s, "apply committed", 1)
	survive(t, func() { s.Apply(context.Background(), deviceBo, "chg-1", d.base, d.changes()) })
	crash(s)
	s = openAt(t, root)
	wantPublic(t, s, merge.CopyID(merge.Page{Data: []byte(d.now[p.Path])}), false, "")
	wantPublic(t, s, p.ID, true, "alpha")
}

// Files that are not pages: the copy of an attachment is at an address no page
// refers to, and that of the settings is not read as settings.
func TestConflictCopyOfAFileIsNotPublic(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	p := mustCreate(t, a, "", meta("title", "Alpha"), "![x](/assets/P/a.csv)\n")
	setPublic(t, a, p.ID, true, "alpha")
	writeRaw(t, a, "assets/P/a.csv", "base\n")
	commitRaw(t, a, "a file")
	mustSync(t, a)
	b := f.clone("b")
	for s, name := range map[*Space]string{a: "a", b: "b"} {
		if _, err := s.SetPublish(Author{}, &PublishConfig{Site: true, Slug: "site-" + name}); err != nil {
			t.Fatal(err)
		}
		if err := s.Flush(); err != nil {
			t.Fatal(err)
		}
		writeRaw(t, s, "assets/P/a.csv", name+"\n")
		commitRaw(t, s, "a file")
	}
	mustSync(t, a)
	r := mustSync(t, b)
	if len(r.FileConflicts) != 2 {
		t.Fatalf("%+v", r)
	}
	for _, c := range r.FileConflicts {
		if used := pagesWith(t, b, c.CopyPath); c.CopyPath == c.Path || len(used) != 0 {
			t.Errorf("%s is referred to by %v", c.CopyPath, used)
		}
	}
	if got := b.Publish(); got == nil || got.Slug != "site-b" {
		t.Errorf("the settings are %+v", got)
	}
}

// Pages that are not copies keep their own state: one that comes back because
// it was changed where the other side deleted it, and two at one path.
func TestPagesThatAreNotCopiesKeepTheirPublicState(t *testing.T) {
	t.Parallel()
	f := newSyncFx(t)
	a := f.first()
	back := mustCreate(t, a, "", meta("title", "Back"), lines)
	setPublic(t, a, back.ID, true, "back")
	mustSync(t, a)
	b := f.clone("b")
	if err := a.Delete(Author{}, back.ID); err != nil {
		t.Fatal(err)
	}
	setBody(t, b, back.ID, replace("two\n", "TWO\n"))
	one := mustCreate(t, a, "", meta("title", "Same"), "a\n")
	two := mustCreate(t, b, "", meta("title", "Same"), "b\n")
	setPublic(t, a, one.ID, true, "one")
	mustSync(t, a)
	mustSync(t, b)
	mustSync(t, a)
	for _, s := range []*Space{a, b} {
		wantPublic(t, s, back.ID, true, "back")
		wantPublic(t, s, one.ID, true, "one")
		wantPublic(t, s, two.ID, false, "")
	}
}

// A page made from the header and the text of a public one (a duplicate, a
// template, an import) is a page of its own, and an old version that is saved
// again does not bring back that the page was public.
func TestNoOtherPageIsMadePublicByItsHeader(t *testing.T) {
	t.Parallel()
	s := open(t)
	p := mustCreate(t, s, "", meta("title", "Alpha"), "old\n")
	setPublic(t, s, p.ID, true, "alpha")
	old, err := s.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	var m page.Meta
	for _, f := range old.Meta {
		if f.Key != "id" {
			m = append(m, f)
		}
	}
	dup := mustCreate(t, s, "", m, old.Body)
	if _, _, err := s.Import(Author{}, "In", []ImportPage{{ID: "AAAAAAAAA1", Meta: m, Body: old.Body}}); err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{dup.ID, "AAAAAAAAA1"} {
		wantPublic(t, s, id, false, "alpha") // the slug is what it asks for once it is public
	}

	setPublic(t, s, p.ID, false, "alpha")
	setBody(t, s, p.ID, func(string) string { return "new\n" })
	now, err := s.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Save(Author{}, p.ID, now.Rev, old.Meta, old.Body); err != nil {
		t.Fatal(err)
	}
	wantPublic(t, s, p.ID, false, "alpha")
}
