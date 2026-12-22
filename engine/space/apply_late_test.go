package space

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"petalbook.app/core/engine/merge"
)

// A page the device moved, with something at its new place before the start
// that finishes the change: the page is in the space all the same, the device
// is told where, and Git has it once.
func TestLateMoveIntoABlockedPlace(t *testing.T) {
	t.Parallel()
	outside := t.TempDir()
	for _, c := range []struct {
		name  string
		block func(root string) error
	}{
		{"a file for the folder", func(r string) error { return os.WriteFile(filepath.Join(r, "Sub"), []byte("mine\n"), 0o644) }},
		{"a link for the folder", func(r string) error { return os.Symlink(outside, filepath.Join(r, "Sub")) }},
		{"a folder for the page", func(r string) error { return os.MkdirAll(filepath.Join(r, "Sub", "Moved.md"), 0o755) }},
		{"a link for the page", func(r string) error {
			if err := os.Mkdir(filepath.Join(r, "Sub"), 0o755); err != nil {
				return err
			}
			return os.Symlink(filepath.Join(outside, "x.md"), filepath.Join(r, "Sub", "Moved.md"))
		}},
	} {
		for _, edited := range []bool{false, true} {
			name := c.name
			if edited {
				name += ", edited"
			}
			t.Run(name, func(t *testing.T) {
				needGit(t)
				root := t.TempDir()
				s := openAt(t, root)
				m := mustCreate(t, s, "", meta("title", "Moved"), "only text\n")
				d := goAway(t, s)
				if edited {
					d.edit(t, m.Path, "only text\n", "only text\ndevice\n")
				}
				d.move(m.Path, "Sub/Moved.md")
				stopAt(s, "apply committed", 1)
				survive(t, func() { s.Apply(context.Background(), deviceBo, "chg-1", d.base, d.changes()) })
				crash(s)
				os.RemoveAll(filepath.Join(root, "Sub")) // only the staged file is in it
				if err := c.block(root); err != nil {
					t.Skip(err)
				}
				for range 2 {
					s = openAt(t, root)
					p, err := s.Get(m.ID)
					if err != nil {
						t.Fatalf("the page is not in the space: %v; files %v", err, keys(files(t, s)))
					}
					if strings.Contains(p.Body, "device") != edited || !strings.Contains(p.Body, "only text\n") {
						t.Errorf("the page is %q", p.Body)
					}
					res := mustApply(t, s, d, "chg-1")
					if !res.Repeated || len(res.Conflicts) != 1 || res.Conflicts[0].Kind != merge.KindName || res.Conflicts[0].Path != p.Path {
						t.Errorf("the page is at %s, and the device is told %+v", p.Path, res)
					}
					at := 0
					for _, f := range strings.Split(git(t, root, "ls-tree", "-r", "--name-only", "HEAD"), "\n") {
						if strings.Contains(f, "Moved") {
							at++
						}
					}
					if at != 1 {
						t.Errorf("Git has the page %d times", at)
					}
					if es, _ := os.ReadDir(outside); len(es) != 0 {
						t.Errorf("written outside the space: %v", es)
					}
					if err := s.Close(); err != nil {
						t.Fatal(err)
					}
				}
			})
		}
	}
}

// A change that was accepted, and that the start could not finish: it is not
// forgotten when something else is saved.
func TestLateApplyThatFailsOnce(t *testing.T) {
	t.Parallel()
	needGit(t)
	root := t.TempDir()
	s := openAt(t, root)
	a := mustCreate(t, s, "", meta("title", "Alpha"), lines)
	b := mustCreate(t, s, "", meta("title", "Beta"), "b\n")
	o := mustCreate(t, s, "", meta("title", "Other"), "o\n")
	d := goAway(t, s)
	d.edit(t, a.Path, "eight\n", "device\n")
	d.edit(t, b.Path, "b\n", "device b\n")
	stopAt(s, "apply committed", 1)
	survive(t, func() { s.Apply(context.Background(), deviceBo, "chg-1", d.base, d.changes()) })
	crash(s)
	writeRaw(t, s, a.Path, strings.Replace(readDisk(t, s, a.Path), "one\n", "outside\n", 1))
	mh := filepath.Join(root, ".git", "MERGE_HEAD")
	if err := os.WriteFile(mh, []byte(headOf(t, s)+"\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	s = openAt(t, root) // it cannot be finished
	os.Remove(mh)
	for _, body := range []string{"saved\n", "saved again\n"} {
		setBody(t, s, o.ID, func(string) string { return body })
		if err := s.Flush(); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s = openAt(t, root)
	for _, id := range []string{a.ID, b.ID} {
		if got := bodyOf(t, s, id); !strings.Contains(got, "device") {
			t.Errorf("the device's text is not on disk: %q", got)
		}
	}
	if got := bodyOf(t, s, a.ID); !strings.HasPrefix(got, "outside\n") {
		t.Errorf("the page is %q", got)
	}
	if got := bodyOf(t, s, o.ID); got != "saved again\n" {
		t.Errorf("the other page is %q", got)
	}
	applied(t, s)
}

// The same in a space that keeps running: the files of a committed change
// cannot be written, nor taken from the commit. They are at the next change,
// or the next start.
func TestApplyWhoseFilesCannotBeWritten(t *testing.T) {
	t.Parallel()
	for _, restart := range []bool{false, true} {
		t.Run(map[bool]string{false: "next change", true: "next start"}[restart], func(t *testing.T) {
			t.Parallel()
			needGit(t)
			root := t.TempDir()
			s := openAt(t, root)
			a := mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
			b := mustCreate(t, s, "", meta("title", "Beta"), "b\n")
			o := mustCreate(t, s, "", meta("title", "Other"), "o\n")
			d := goAway(t, s)
			d.edit(t, a.Path, "a\n", "device a\n")
			d.edit(t, b.Path, "b\n", "device b\n")
			lock := filepath.Join(root, ".git", "index.lock")
			s.step = func(name string) error {
				if name == "apply committed" {
					os.Remove(filepath.Join(root, a.Path))
					writeRaw(t, s, a.Path+"/mine.txt", "mine\n")
					os.WriteFile(lock, nil, 0o644)
				}
				return nil
			}
			mustApply(t, s, d, "chg-1")
			s.step = nil
			os.Remove(lock)
			if restart {
				crash(s)
				s = openAt(t, root)
			}
			setBody(t, s, o.ID, func(string) string { return "saved\n" })
			for id, want := range map[string]string{a.ID: "device a\n", b.ID: "device b\n", o.ID: "saved\n"} {
				if got := bodyOf(t, s, id); got != want {
					t.Errorf("the page is %q, not %q", got, want)
				}
			}
			if got := files(t, s)[a.Path+"/mine.txt"]; got != "mine\n" {
				t.Errorf("the file in the way is %q", got)
			}
			if res := mustApply(t, s, d, "chg-1"); !res.Repeated || len(res.Conflicts) != 1 {
				t.Errorf("the device is told %+v", res)
			}
		})
	}
}

// Two names that NameKey keeps apart and the file system takes for one: neither
// file replaces the other.
func TestApplyOfOneNameToTheFileSystem(t *testing.T) {
	t.Parallel()
	for _, c := range [][2]string{{"straße", "strasse"}, {"Οδός", "Οδόσ"}, {"ΟΔΟΣ", "οδος"}, {"ﬁle", "file"}, {"ſet", "set"}, {"a\u200db", "ab"}} {
		for _, ext := range []string{".md", ".csv"} {
			content := func(id, text string) string {
				if ext == ".md" {
					return pageText(id, "Title", text)
				}
				return text
			}
			has := func(t *testing.T, s *Space, texts ...string) {
				t.Helper()
				for _, text := range texts {
					n := 0
					for _, x := range files(t, s) {
						if strings.Contains(x, text) {
							n++
						}
					}
					if n != 1 {
						t.Errorf("%q is in %d files: %v", text, n, keys(files(t, s)))
					}
				}
			}
			t.Run(c[0]+ext, func(t *testing.T) {
				t.Parallel()
				for _, atBase := range []bool{false, true} {
					s := open(t)
					had, dev := c[0]+ext, c[1]+ext
					d := goAway(t, s)
					writeRaw(t, s, had, content("AAAAAAAAA1", "the space's only text\n"))
					commitRaw(t, s, "a file")
					if atBase {
						d = goAway(t, s)
					}
					d.now[dev] = content("AAAAAAAAA2", "the device's text\n")
					mustApply(t, s, d, "chg-1")
					has(t, s, "the space's only text", "the device's text")
					s.resyncNow() // the file made by hand
					consistent(t, s)
				}
			})
			t.Run("both new "+c[0]+ext, func(t *testing.T) {
				t.Parallel()
				s := open(t)
				mustCreate(t, s, "", meta("title", "Alpha"), "a\n")
				d := goAway(t, s)
				d.now[c[0]+ext] = content("AAAAAAAAA1", "first text\n")
				d.now[c[1]+ext] = content("AAAAAAAAA2", "second text\n")
				d.now[c[0]+"/x"+ext] = content("AAAAAAAAA3", "third text\n")
				d.now[c[1]+"/x"+ext] = content("AAAAAAAAA4", "fourth text\n")
				mustApply(t, s, d, "chg-1")
				has(t, s, "first text", "second text", "third text", "fourth text")
				consistent(t, s)
			})
			t.Run("renamed "+c[0]+ext, func(t *testing.T) {
				t.Parallel()
				s := open(t)
				writeRaw(t, s, c[0]+ext, content("AAAAAAAAA1", "the text\n"))
				commitRaw(t, s, "a file")
				d := goAway(t, s)
				d.move(c[0]+ext, c[1]+ext)
				mustApply(t, s, d, "chg-1")
				if fs := files(t, s); fs[c[1]+ext] == "" {
					t.Errorf("the files are %v", keys(fs))
				}
				has(t, s, "the text")
			})
		}
	}
}

// A dropped publish or slug whose value another field uses.
func TestApplyDropsAnAnchoredPublish(t *testing.T) {
	t.Parallel()
	for _, h := range []string{"publish: &p true\nflag: *p\nagain: *p\n", "slug: &s x\nq: *s\n", "&k publish: true\nflag: *k\n"} {
		s := open(t)
		d := goAway(t, s)
		d.now["New.md"] = "---\nid: AAAAAAAAA1\ntitle: New\n" + h + "---\nn\n"
		mustApply(t, s, d, "chg-1")
		p, err := s.Get("AAAAAAAAA1")
		if err != nil {
			t.Errorf("%v: %q", err, readDisk(t, s, "New.md"))
			continue
		}
		if on, _ := Public(p.Meta); on || len(p.Meta) < 3 {
			t.Errorf("the header is %v", p.Meta)
		}
	}
}
