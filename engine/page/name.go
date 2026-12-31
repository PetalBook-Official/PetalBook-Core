package page

import (
	"fmt"
	"regexp"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"golang.org/x/text/unicode/norm"
)

const (
	maxStemRunes = 80
	// Most file systems cap a name at 255 bytes; leave room for ".md" and
	// a " 12" collision suffix.
	maxStemBytes = 200
	// maxNameBytes is the longest name every common file system takes (Windows
	// counts UTF-16 units, of which a name never has more than bytes).
	maxNameBytes = 255
)

// reservedNames are the names of devices on Windows, in upper case. It takes
// the superscript digits for digits here.
var reservedNames = map[string]bool{"CON": true, "PRN": true, "AUX": true, "NUL": true, "CONIN$": true, "CONOUT$": true}

func init() {
	for _, d := range "123456789¹²³" {
		reservedNames["COM"+string(d)] = true
		reservedNames["LPT"+string(d)] = true
	}
}

// deviceLen is the length in bytes of the device name that name begins with
// and that Windows reads the whole of name as, 0 when there is none: what is
// before the first dot, without the spaces at its end ("aux", "CON.backup",
// "nul .txt").
func deviceLen(name string) int {
	base, _, _ := strings.Cut(name, ".")
	base = strings.TrimRight(base, " ")
	if reservedNames[strings.ToUpper(base)] {
		return len(base)
	}
	return 0
}

// PortableName reports whether a file or folder can have this name on
// Windows, macOS and Linux alike. It judges a name that exists already (one
// that comes in from another system), so it refuses only what one of them
// cannot store; the names FileStem makes keep to a stricter rule. Whether two
// names of one folder are the same to a file system is NameKey's to say.
func PortableName(name string) bool {
	if name == "" || len(name) > maxNameBytes || !utf8.ValidString(name) || deviceLen(name) > 0 {
		return false
	}
	if last := name[len(name)-1]; last == '.' || last == ' ' { // "." and ".." too
		return false
	}
	return !strings.ContainsFunc(name, func(r rune) bool { return r < 0x20 || strings.ContainsRune(`<>:"/\|?*`, r) })
}

// UnportablePaths returns the paths (slash-separated, relative) that have a
// part that is not a PortableName, in the order given: the files of a tree
// that some system could not check out. It is linear in the length of the
// paths.
func UnportablePaths(paths []string) []string {
	var bad []string
	for _, p := range paths {
		for part := range strings.SplitSeq(p, "/") {
			if !PortableName(part) {
				bad = append(bad, p)
				break
			}
		}
	}
	return bad
}

// illegalNameRune reports characters that cannot appear in a file name on at
// least one of Windows, macOS and Linux.
func illegalNameRune(r rune) bool {
	return r < 0x20 || r == 0x7f || strings.ContainsRune(`<>:"/\|?*`, r) || r == unicode.ReplacementChar
}

// FileStem turns a title into a file name without the extension. It returns
// "" when nothing usable is left, in which case the caller falls back to
// UntitledStem.
func FileStem(title string) string {
	// NFC, so the same title is the same name however it was typed; file
	// systems differ on whether composed and decomposed forms are one name.
	title = norm.NFC.String(title)
	s := strings.Map(func(r rune) rune {
		if illegalNameRune(r) {
			return -1
		}
		return r
	}, title)
	s = strings.TrimSpace(s)
	s = strings.TrimLeft(s, ".")
	s = trimStem(s)
	if utf8.RuneCountInString(s) > maxStemRunes {
		s = string([]rune(s)[:maxStemRunes])
	}
	for len(s) > maxStemBytes {
		_, size := utf8.DecodeLastRuneInString(s)
		s = s[:len(s)-size]
	}
	s = trimStem(s)
	// After the device name, not at the end: "CON.backup_" is still CON.
	if n := deviceLen(s); n > 0 {
		s = s[:n] + "_" + s[n:]
	}
	return s
}

// trimStem removes what Windows does not allow at the end of a name.
func trimStem(s string) string {
	return strings.TrimRightFunc(strings.TrimSpace(s), func(r rune) bool { return r == '.' || unicode.IsSpace(r) })
}

// UntitledStem is the file name of a page without a title: the creation date
// and the short id, like 2026-11-21-k3f9. created is a YYYY-MM-DD string; when
// it is not a date, now is used.
func UntitledStem(created string, id string, now time.Time) string {
	day := now.UTC().Format("2006-01-02")
	if t, err := time.Parse("2006-01-02", created); err == nil {
		day = t.Format("2006-01-02")
	}
	return day + "-" + ShortID(id)
}

// NumberedStem is stem for n == 1 and "stem 2", "stem 3"... after that.
func NumberedStem(stem string, n int) string {
	if n <= 1 {
		return stem
	}
	return fmt.Sprintf("%s %d", stem, n)
}

// NumberedName is the file name NumberedStem makes with ext after it. A stem that
// leaves no room for the number loses its end, so that the name is one every common
// file system takes, provided stem+ext is.
func NumberedName(stem, ext string, n int) string {
	if n <= 1 {
		return stem + ext
	}
	if len(ext) > maxNameBytes/2 { // more of a name than of an extension
		stem, ext = stem+ext, ""
	}
	room := maxNameBytes - len(NumberedStem("", n)) - len(ext)
	if len(stem) > room {
		for len(stem) > room {
			_, size := utf8.DecodeLastRuneInString(stem)
			stem = stem[:len(stem)-size]
		}
		stem = strings.TrimRight(stem, " ")
	}
	return NumberedStem(stem, n) + ext
}

var numberedSuffix = regexp.MustCompile(` \d+$`)

// SameStem reports whether base (a file name without extension) is stem or
// stem with a collision number, so a page that already has such a name is not
// renamed again.
func SameStem(base, stem string) bool {
	if base == stem {
		return true
	}
	if strings.HasPrefix(base, stem+" ") {
		return numberedSuffix.MatchString(base) && numberedSuffix.ReplaceAllString(base, "") == stem
	}
	return false
}

// NameKey is what file names are compared by: NFC and case-folded, the
// coarsest equality any of the common file systems uses.
func NameKey(name string) string { return strings.ToLower(norm.NFC.String(name)) }
