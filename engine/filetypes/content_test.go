package filetypes

import (
	"errors"
	"io"
	"strings"
	"testing"
	"testing/iotest"
)

func TestCheckContent(t *testing.T) {
	t.Parallel()
	const (
		zip = "PK\x03\x04\x14\x00"
		ole = "\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"
		png = "\x89PNG\r\n\x1a\n"
		pdf = "%PDF-1.7"
		exe = "MZ\x90\x00\x03"
	)
	shown, office := []string{AtShown}, []string{AtShown, "docx", "xls", "zip", "psd", "gz"}
	for _, c := range []struct {
		rule       []string
		name, head string
		ok         bool
	}{
		{shown, "a.png", zip, false},
		{shown, "a.PNG", "Rar!\x1a\x07\x01", false},
		{shown, "a.jpg", "7z\xbc\xaf\x27\x1c", false},
		{shown, "a.mp4", "\x1f\x8b\x08", false},
		{shown, "a.txt", "BZh91AY&SY", false},
		{shown, "a.txt", exe, false},
		{shown, "a.pdf", "\x7fELF", false},
		{shown, "a.pdf", ole, false},
		{shown, "a.png", pdf, false},
		{office, "a.docx", pdf, false},
		{office, "a.zip", exe, false},
		// What is right, and what is not certain.
		{shown, "a.png", png, true},
		{shown, "a.jpg", png, true},
		{shown, "a.jpg", "\x00\x00\x00\x18ftypheic", true},
		{shown, "a.pdf", pdf, true},
		{shown, "a.txt", "MZ is how the text begins", true},
		{shown, "a.txt", "PK", true},
		{shown, "a.png", "", true},
		{office, "a.docx", zip, true},
		{office, "a.docx", ole, true},
		{office, "a.xls", zip, true},
		{office, "a.zip", "Rar!\x1a\x07\x01", true},
		{office, "a.psd", zip, true}, // an extension we know nothing of
		// Where every type may be attached, nobody has to dress one up.
		{[]string{All}, "a.png", zip, true},
		{nil, "a.png", zip, true},
	} {
		err := CheckContent(c.rule, c.name, []byte(c.head))
		if (err == nil) != c.ok {
			t.Errorf("%v %s %q: %v", c.rule, c.name, c.head, err)
		}
		var not *ContentError
		if err != nil && (!errors.As(err, &not) || not.Name != c.name || not.Type != Ext(c.name)) {
			t.Errorf("%s: %#v", c.name, err)
		}
	}
}

func TestCheckReaderGivesTheWholeFile(t *testing.T) {
	t.Parallel()
	rule := []string{AtShown}
	for _, n := range []int{0, 1, HeadSize - 1, HeadSize, HeadSize + 1, 5000} {
		in := strings.Repeat("x", n)
		r, err := CheckReader(rule, "a.txt", iotest.OneByteReader(strings.NewReader(in)))
		if err != nil {
			t.Fatal(err)
		}
		if out, err := io.ReadAll(r); err != nil || string(out) != in {
			t.Errorf("%d bytes: %d, %v", n, len(out), err)
		}
	}
	if _, err := CheckReader(rule, "a.png", iotest.OneByteReader(strings.NewReader("PK\x03\x04"))); err == nil {
		t.Error("an archive passed as a picture")
	}
	// An error of the reader is said by the reader.
	broken := errors.New("gone")
	r, err := CheckReader(rule, "a.png", io.MultiReader(strings.NewReader("PK\x03\x04"), iotest.ErrReader(broken)))
	if err != nil {
		t.Fatal(err)
	}
	if out, err := io.ReadAll(r); !errors.Is(err, broken) || string(out) != "PK\x03\x04" {
		t.Errorf("%q, %v", out, err)
	}
}
