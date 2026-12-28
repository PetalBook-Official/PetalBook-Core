package filetypes

import (
	"bytes"
	"io"
	"slices"
)

// Where a rule names types, a file's first bytes are looked at too, so that an
// archive or a program is not attached as a picture by giving it another
// extension. Only what is certain is refused: a file that begins as one of the
// formats below, under a known extension that such a file never has. Everything
// else passes: a picture under another picture's extension, a format or an
// extension that is not known here. It is no protection against somebody who
// hides one file in another.

// HeadSize is how much of a file's beginning CheckContent looks at.
const HeadSize = 512

// ContentError is a file whose content is not what its extension says: the API
// answers it 415 file_content_mismatch.
type ContentError struct {
	Name, Type string
}

func (e *ContentError) Error() string {
	return "The content of the file is not that of a ." + e.Type + " file."
}

type format struct {
	is func(head []byte) bool
	// exts are the known extensions such a file may have.
	exts []string
}

func begins(magic ...string) func([]byte) bool {
	return func(head []byte) bool {
		return slices.ContainsFunc(magic, func(m string) bool { return bytes.HasPrefix(head, []byte(m)) })
	}
}

var (
	// An archive is often named as another kind of archive, and opens all the same.
	archives = []string{"zip", "7z", "rar", "tar", "gz", "tgz", "xz"}
	// An office program opens a file in its older or newer form under either
	// extension, and one with a password is always in the older form.
	office = []string{"doc", "docx", "xls", "xlsx", "ppt", "pptx", "odt", "ods", "odp", "rtf"}
	zipped = slices.Concat(archives, office, []string{"epub", "pages", "numbers", "key"})

	formats = []format{
		{begins("PK\x03\x04", "PK\x05\x06", "PK\x07\x08"), zipped},
		{begins("\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1"), office},
		{begins("Rar!\x1a\x07", "7z\xbc\xaf\x27\x1c", "\x1f\x8b\x08", "\xfd7zXZ\x00", "\x28\xb5\x2f\xfd"), archives},
		{func(h []byte) bool {
			return len(h) >= 10 && bytes.HasPrefix(h, []byte("BZh")) && bytes.Equal(h[4:10], []byte("1AY&SY"))
		}, archives},
		{begins("%PDF-"), []string{"pdf"}},
		// Programs of Linux, macOS and Windows. A text may begin with "MZ", but has no zero byte.
		{begins("\x7fELF", "\xcf\xfa\xed\xfe", "\xce\xfa\xed\xfe", "\xca\xfe\xba\xbe"), nil},
		{func(h []byte) bool { return bytes.HasPrefix(h, []byte("MZ")) && bytes.IndexByte(h, 0) >= 0 }, nil},
	}
)

// CheckContent judges a file whose name the rule takes by its first HeadSize
// bytes: nil, or a *ContentError. Where every type is taken nothing is judged.
func CheckContent(rule []string, name string, head []byte) error {
	ext := Ext(name)
	if len(rule) == 0 || slices.Contains(rule, All) || !known[ext] {
		return nil
	}
	for _, f := range formats {
		if f.is(head) {
			if slices.Contains(f.exts, ext) {
				return nil
			}
			return &ContentError{Name: name, Type: ext}
		}
	}
	return nil
}

// CheckReader is CheckContent for a file that comes from r. The reader it gives
// has the whole file, and also says whatever error came up here.
func CheckReader(rule []string, name string, r io.Reader) (io.Reader, error) {
	if len(rule) == 0 || slices.Contains(rule, All) {
		return r, nil
	}
	head, err := io.ReadAll(io.LimitReader(r, HeadSize))
	if err != nil {
		return io.MultiReader(bytes.NewReader(head), failed{err}), nil
	}
	if err := CheckContent(rule, name, head); err != nil {
		return nil, err
	}
	return io.MultiReader(bytes.NewReader(head), r), nil
}

type failed struct{ err error }

func (f failed) Read([]byte) (int, error) { return 0, f.err }
