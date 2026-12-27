package export

import (
	"archive/zip"
	"io"
	"path"
	"strings"
	"time"
)

// stored are the extensions of files that are compressed already: they go into
// the zip as they are, never compressed again (which costs time and gains
// nothing). Everything else, the text, is deflated.
var stored = map[string]bool{
	".png": true, ".jpg": true, ".jpeg": true, ".gif": true, ".webp": true, ".avif": true,
	".heic": true, ".heif": true, ".jxl": true,
	".mp3": true, ".m4a": true, ".aac": true, ".ogg": true, ".opus": true, ".flac": true,
	".mp4": true, ".m4v": true, ".mov": true, ".webm": true, ".mkv": true,
	".zip": true, ".gz": true, ".tgz": true, ".bz2": true, ".xz": true, ".7z": true, ".rar": true, ".zst": true,
	".pdf": true, ".docx": true, ".xlsx": true, ".pptx": true, ".epub": true, ".jar": true,
	".woff": true, ".woff2": true,
}

// method is how a file of this name is stored in a zip.
func method(name string) uint16 {
	if stored[strings.ToLower(path.Ext(name))] {
		return zip.Store
	}
	return zip.Deflate
}

// zipOut writes a zip of safe names, in the order files come: in one top folder,
// or at the root when top is "".
type zipOut struct {
	zw  *zip.Writer
	top string
	now time.Time
}

func newZip(w io.Writer, top string, now time.Time) *zipOut {
	return &zipOut{zw: zip.NewWriter(w), top: top, now: now.UTC()}
}

func (z *zipOut) header(name string, mod time.Time) (io.Writer, error) {
	if !validName(name) {
		return nil, errUnsafeName
	}
	if mod.IsZero() {
		mod = z.now
	}
	if z.top != "" {
		name = z.top + "/" + name
	}
	return z.zw.CreateHeader(&zip.FileHeader{Name: name, Method: method(name), Modified: mod.UTC()})
}

// bytes adds a file whose content is in memory.
func (z *zipOut) bytes(name string, data []byte, mod time.Time) error {
	w, err := z.header(name, mod)
	if err != nil {
		return err
	}
	_, err = w.Write(data)
	return err
}

// stream adds a file read from r.
func (z *zipOut) stream(name string, r io.Reader, mod time.Time) error {
	w, err := z.header(name, mod)
	if err != nil {
		return err
	}
	_, err = io.Copy(w, r)
	return err
}

func (z *zipOut) close() error { return z.zw.Close() }
