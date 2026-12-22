package page

import (
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

// Which names each system can store. A name is portable when all three can.
func TestPortableNames(t *testing.T) {
	t.Parallel()
	const win, mac, linux = "windows", "macos", "linux"
	for _, c := range []struct {
		name  string
		fails []string // the systems that cannot store it
	}{
		{"notes.md", nil},
		{"暮雪.md", nil},
		{"cafe\u0301.md", nil},
		{".hidden", nil},
		{" leading space.md", nil},
		{"two..dots.md", nil},
		{"100% & co (1) [a] {b} 'c' #d.md", nil},
		{"del\x7f.md", nil},
		{"console.md", nil},
		{"CONSOLE", nil},
		{"COM0.md", nil},
		{"COM10.md", nil},
		{"my.con", nil},
		{"_CON.md", nil},
		{"CON_.md", nil},
		{strings.Repeat("a", 255), nil},
		{strings.Repeat("长", 85), nil},

		{"CON", []string{win}},
		{"con.md", []string{win}},
		{"aux.md", []string{win}},
		{"Aux.notes.md", []string{win}},
		{"PRN.tar.gz", []string{win}},
		{"nul .txt", []string{win}},
		{"COM1.md", []string{win}},
		{"lpt9", []string{win}},
		{"COM¹.md", []string{win}},
		{"LPT³", []string{win}},
		{"CONIN$", []string{win}},
		{"conout$.md", []string{win}},
		{"a:b", []string{win}},
		{"what?.md", []string{win}},
		{"a*b", []string{win}},
		{"<a>", []string{win}},
		{"a|b", []string{win}},
		{`say "hi".md`, []string{win}},
		{`a\b`, []string{win}},
		{"tab\there", []string{win}},
		{"trailing dot.", []string{win}},
		{"trailing space ", []string{win}},
		{"...", []string{win}},

		{"bad\xffutf8", []string{win, mac}},
		{strings.Repeat("a", 256), []string{win, mac, linux}},
		{strings.Repeat("长", 86), []string{win, mac, linux}},
		{"", []string{win, mac, linux}},
		{".", []string{win, mac, linux}},
		{"..", []string{win, mac, linux}},
		{"a/b", []string{win, mac, linux}},
		{"nul\x00byte", []string{win, mac, linux}},
	} {
		if got := PortableName(c.name); got != (len(c.fails) == 0) {
			t.Errorf("PortableName(%q) = %v, but these cannot store it: %v", c.name, got, c.fails)
		}
	}
}

// Every name called portable can be stored here, and comes back as it was
// given or in another normal form of it. CI runs this on all three systems.
func TestPortableNamesCanBeStoredHere(t *testing.T) {
	t.Parallel()
	for _, name := range []string{"notes.md", "暮雪.md", ".hidden", " leading space.md", "two..dots.md", "del\x7f.md", "COM0.md", "COM10.md",
		"CON_.backup.md", "aux_.notes.md", "my.con", strings.Repeat("a", 255), strings.Repeat("长", 85)} {
		if !PortableName(name) {
			t.Errorf("%q is not portable", name)
			continue
		}
		dir := t.TempDir()
		if err := os.WriteFile(filepath.Join(dir, name), []byte("x"), 0o644); err != nil {
			t.Errorf("%q: %v", name, err)
			continue
		}
		es, err := os.ReadDir(dir)
		if err != nil || len(es) != 1 || NameKey(es[0].Name()) != NameKey(name) {
			t.Errorf("%q was stored as %v (%v)", name, es, err)
		}
	}
}

// The names FileStem makes are portable, with the extension of a page and with
// a number after them.
func TestFileStemIsPortable(t *testing.T) {
	t.Parallel()
	for _, title := range []string{"CON", "con.backup", "aux.notes", "NUL .a", "COM¹.x", "conin$.y", "a:b", "x. ", "..", "LPT1. ", "PRN...",
		strings.Repeat("长", 200), "CON." + strings.Repeat("长", 200), "bad\xffutf8", strings.Repeat("a", 79) + ".b"} {
		s := FileStem(title)
		if s == "" {
			continue // the caller names it after its date and id
		}
		for _, name := range []string{s, s + ".md", NumberedStem(s, 12) + ".md"} {
			if !PortableName(name) {
				t.Errorf("FileStem(%q) gives the name %q, which some system cannot store", title, name)
			}
		}
	}
}

func TestUnportablePaths(t *testing.T) {
	t.Parallel()
	got := UnportablePaths([]string{"a.md", "x/CON/a.md", "x/b.md", "aux.d/ok.md", "ok/a:b.md", "assets/01/p.jpg", "dir./a.md", "/abs.md", "a//b.md", "../up.md"})
	want := []string{"x/CON/a.md", "aux.d/ok.md", "ok/a:b.md", "dir./a.md", "/abs.md", "a//b.md", "../up.md"}
	if !reflect.DeepEqual(got, want) {
		t.Errorf("got %q, want %q", got, want)
	}
	if got := UnportablePaths([]string{"a.md", "b/c.md"}); got != nil {
		t.Errorf("clean paths: %q", got)
	}
}
