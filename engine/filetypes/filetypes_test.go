package filetypes

import (
	"encoding/json"
	"errors"
	"os"
	"slices"
	"strings"
	"testing"
)

// The web app runs the same cases (web/src/lib/fileTypes.test.ts).
func TestExt(t *testing.T) {
	data, err := os.ReadFile("testdata/names.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases [][2]string
	if err := json.Unmarshal(data, &cases); err != nil {
		t.Fatal(err)
	}
	for _, c := range cases {
		if got := Ext(c[0]); got != c[1] {
			t.Errorf("Ext(%q) = %q, want %q", c[0], got, c[1])
		}
	}
}

func TestShown(t *testing.T) {
	want := "png jpg jpeg gif webp avif svg bmp ico mp3 m4a ogg wav mp4 webm mov pdf txt"
	if got := strings.Join(Expand([]string{AtShown}), " "); got != want {
		t.Errorf("shown: %s", got)
	}
}

func TestAllows(t *testing.T) {
	for _, c := range []struct {
		rule []string
		ext  string
		want bool
	}{
		{nil, "exe", true},
		{[]string{}, "", true},
		{[]string{"*"}, "", true},
		{[]string{"*"}, "exe", true},
		{[]string{"@shown"}, "png", true},
		{[]string{"@shown"}, "docx", false},
		{[]string{"@shown"}, "", false},
		{[]string{"@shown", "docx"}, "docx", true},
		{[]string{"docx"}, "png", false},
	} {
		if got := Allows(c.rule, c.ext); got != c.want {
			t.Errorf("Allows(%q, %q) = %v", c.rule, c.ext, got)
		}
		if got := Allows(Expand(c.rule), c.ext); got != c.want {
			t.Errorf("written out, Allows(%q, %q) = %v", c.rule, c.ext, got)
		}
	}
}

func TestNormalize(t *testing.T) {
	for _, c := range []struct{ in, want string }{
		{"*", "*"},
		{"docx * @shown", "*"},
		{".DOCX docx png @shown", "@shown docx"},
		{"zip doc", "doc zip"},
		{"png jpg", "jpg png"},
		{"@shown", "@shown"},
	} {
		got, err := Normalize(strings.Fields(c.in))
		if err != nil || !slices.Equal(got, strings.Fields(c.want)) {
			t.Errorf("Normalize(%q) = %q, %v", c.in, got, err)
		}
	}
	long := make([]string, MaxEntries+1)
	for i := range long {
		long[i] = "a"
	}
	for _, bad := range [][]string{nil, {}, long, {"tar.gz"}, {""}, {"."}, {"abcdefghijk"}, {"a b"}, {"@all"}} {
		if got, err := Normalize(bad); err == nil {
			t.Errorf("Normalize(%q) = %q", bad, got)
		}
	}
}

func TestCheck(t *testing.T) {
	err := Check([]string{"@shown"}, "a/Report.DOCX")
	var no *NotAllowedError
	if !errors.As(err, &no) || no.Type != "docx" || len(no.Allowed) != 18 || !strings.HasPrefix(no.Error(), "Files of the type .docx cannot be attached here. Allowed types: png, jpg, ") {
		t.Fatalf("%#v", err)
	}
	if err := Check([]string{"@shown"}, "Makefile"); !strings.HasPrefix(err.Error(), "Files without an extension ") {
		t.Error(err)
	}
	if err := Check(nil, "x.exe"); err != nil {
		t.Error(err)
	}
}
