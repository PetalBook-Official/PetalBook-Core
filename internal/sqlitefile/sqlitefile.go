// Package sqlitefile names a SQLite database file for the driver in the one
// form that means the same file on every system: a file: URI
// (https://www.sqlite.org/uri.html).
//
// A plain name with options after a '?' is cut at the first '?', so a path
// with one in it opens another file, and SQLite's own options (mode=ro) are
// dropped. A URI keeps them, but its path has to be written as one: '?', '#'
// and '%' escaped, and on Windows a drive letter after a third slash
// (file:///C:/...), since in file://C:/... SQLite reads "C:" as the host and
// refuses it.
//
// The URI also has SQLite keep in memory what it puts aside while it works: what
// a statement can take back, big sorts (temp_store). By itself it makes files for
// that. It looks for a folder in SQLITE_TMPDIR, TMPDIR, /var/tmp, /usr/tmp, /tmp
// and the working directory, and an app on Android may write in none of these:
// a big change of a table then fails (6410, SQLITE_IOERR_GETTEMPPATH). Naming a
// folder would not do:
//
//   - the driver copies the environment once, when the process opens its first
//     database: a variable set later is not seen;
//   - PRAGMA temp_store_directory counts for the whole process, and may not be
//     changed while another connection is at work, so spaces in different folders
//     could not each have their own.
//
// In memory no text of a page reaches a file nobody knows of, nothing is left by
// a process that was killed, and a full disk is no matter. What it costs is in
// docs/design/storage-and-sync.md, section 4.13.
package sqlitefile

import (
	"path/filepath"
	"runtime"
	"strings"
)

// URI is the file: URI of the database at path, which is made absolute
// first, with query (already encoded, without the '?') as its options, and no
// temporary files (see above).
func URI(path, query string) (string, error) {
	abs, err := filepath.Abs(path)
	if err != nil {
		return "", err
	}
	if query != "" {
		query = "&" + query
	}
	query = "_pragma=temp_store(MEMORY)" + query
	return uriOf(abs, query, runtime.GOOS == "windows"), nil
}

// uriOf is URI for an absolute path of a system that uses backslashes and
// drive letters (windows) or not. It is apart from URI so that both kinds of
// path can be tested on any system.
func uriOf(abs, query string, windows bool) string {
	p := abs
	if windows {
		// SQLite on Windows takes forward slashes, and drops the slash
		// before a drive letter ("/C:/x" is C:\x). A UNC path
		// (\\host\share\x) keeps its two leading slashes after the empty
		// host: file:////host/share/x.
		p = strings.ReplaceAll(p, `\`, "/")
	}
	var b strings.Builder
	b.Grow(len("file://") + 1 + len(p)*3 + 1 + len(query))
	b.WriteString("file://")
	if !strings.HasPrefix(p, "/") {
		b.WriteByte('/')
	}
	// SQLite decodes every %XX of the path, byte by byte, so anything but
	// the plain characters is escaped: the bytes of a non-ASCII name come
	// back as they were.
	const hex = "0123456789ABCDEF"
	for i := 0; i < len(p); i++ {
		c := p[i]
		if plain(c) {
			b.WriteByte(c)
			continue
		}
		b.WriteByte('%')
		b.WriteByte(hex[c>>4])
		b.WriteByte(hex[c&15])
	}
	if query != "" {
		b.WriteByte('?')
		b.WriteString(query)
	}
	return b.String()
}

// plain reports whether c stands for itself in the path of a URI.
func plain(c byte) bool {
	switch {
	case 'a' <= c && c <= 'z', 'A' <= c && c <= 'Z', '0' <= c && c <= '9':
		return true
	}
	return strings.IndexByte("-._~/:", c) >= 0
}
