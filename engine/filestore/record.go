package filestore

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"path/filepath"
	"strconv"
	"strings"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/convert"
)

// A record is a file in the folder of what is not sent (Options.Unsent): one for
// each page, and for each other file. It is read without any database, by every
// later version of this package, so its form carries a number.
//
//	petalbook-unsent <form> <sha256 of all that follows this line>\n
//	{the head, as JSON}\n
//	<the text as the server had it><the text now>
//
// Neither text is there when nothing changed in it: the page only moved, and a
// renamed folder is one short file for each page in it.
const (
	recordMagic = "petalbook-unsent"
	recordForm  = 1
)

// side is a file as one of the two sides has it. The zero side is no file:
// "new here", or "deleted".
type side struct {
	// Commit is the server's commit it is from, "" when that is not confirmed.
	// Only of the server's side.
	Commit string `json:"commit,omitempty"`
	// Change is set when no commit has this: it is what was sent in the change of
	// this id, which the server merged and made Commit for. Only of a page, and of
	// the server's side.
	Change string `json:"change,omitempty"`
	Path   string `json:"path,omitempty"`
	Blob   string `json:"blob,omitempty"`
	Mode   string `json:"mode,omitempty"`
	Size   int64  `json:"size,omitempty"`
}

func (s side) none() bool { return s.Path == "" }

// same says whether two sides are one file with one content.
func (s side) same(o side) bool { return s.Path == o.Path && s.Blob == o.Blob }

// record is what is not sent of one page or file.
type record struct {
	Space string `json:"space,omitempty"`
	Owner string `json:"owner,omitempty"`
	// Page is the page's id; File is the path of what is no page, and of a
	// second file with the same id.
	Page string `json:"page,omitempty"`
	File string `json:"file,omitempty"`
	// Version goes up by one with each change.
	Version int64 `json:"version"`
	From    side  `json:"from"` // as the server had it
	To      side  `json:"to"`   // as it is here
	// FromText and ToText say that the texts are in the record. A content that
	// is in the file only (an attachment kept beside the pages) is not.
	FromText bool `json:"fromText,omitempty"`
	ToText   bool `json:"toText,omitempty"`
	// InFolder: the content of To is new, and only the file at To.Path has it, as
	// it is too large to be here too.
	InFolder bool `json:"inFolder,omitempty"`

	from, to []byte
}

// key names what a record, or a row of the database, is about.
type key string

func pageKey(id string) key { return key("p:" + id) }
func fileKey(p string) key  { return key("f:" + p) }

// keyOf is the key for a file made at p with this content.
func keyOf(p string, data []byte) key {
	if id := page.Parse(data).Meta().ID(); isPage(p) && page.ValidID(id) {
		return pageKey(id)
	}
	return fileKey(p)
}

func (k key) page() string {
	id, ok := strings.CutPrefix(string(k), "p:")
	if !ok {
		return ""
	}
	return id
}

func (r *record) key() key {
	if r.Page != "" {
		return pageKey(r.Page)
	}
	return fileKey(r.File)
}

// finished says that the server has what the record says: it may go.
func (r *record) finished() bool { return r.From.same(r.To) }

// recordExt ends the name of a record.
const recordExt = ".unsent"

// fileName is the name of the record of k. A page's id has letters of one case
// only, so no system takes two of them for one.
func (k key) fileName() string {
	if id := k.page(); id != "" {
		return id + recordExt
	}
	sum := sha256.Sum256([]byte(k))
	return "f-" + hex.EncodeToString(sum[:16]) + recordExt
}

func (r *record) encode() ([]byte, error) {
	if r.FromText && r.From.Size != int64(len(r.from)) || r.ToText && r.To.Size != int64(len(r.to)) {
		return nil, errors.New("a text is not as long as the record says")
	}
	head, err := json.Marshal(r)
	if err != nil {
		return nil, err
	}
	body := make([]byte, 0, len(head)+1+len(r.from)+len(r.to))
	body = append(append(body, head...), '\n')
	if r.FromText {
		body = append(body, r.from...)
	}
	if r.ToText {
		body = append(body, r.to...)
	}
	sum := sha256.Sum256(body)
	return append(fmt.Appendf(nil, "%s %d %x\n", recordMagic, recordForm, sum), body...), nil
}

// errNewerRecord: a later version of this package wrote the record.
var errNewerRecord = fmt.Errorf("the record: %w", convert.ErrNewer)

// decodeRecord reads a record. Everything in it is checked.
func decodeRecord(data []byte) (*record, error) {
	first, body, ok := bytes.Cut(data, []byte("\n"))
	parts := strings.Split(string(first), " ")
	if !ok || len(parts) != 3 || parts[0] != recordMagic {
		return nil, errors.New("not a record")
	}
	if form, err := strconv.Atoi(parts[1]); err != nil || form < 1 {
		return nil, errors.New("not a record")
	} else if form > recordForm {
		return nil, errNewerRecord
	}
	if sum := sha256.Sum256(body); hex.EncodeToString(sum[:]) != parts[2] {
		return nil, errors.New("the record is damaged")
	}
	head, texts, ok := bytes.Cut(body, []byte("\n"))
	r := &record{}
	if err := json.Unmarshal(head, r); err != nil || !ok {
		return nil, fmt.Errorf("the head of the record cannot be read: %w", err)
	}
	take := func(has bool, s side) ([]byte, error) {
		if !has {
			return nil, nil
		}
		if s.Size < 0 || s.Size > int64(len(texts)) {
			return nil, errors.New("the record is cut short")
		}
		b := texts[:s.Size:s.Size]
		texts = texts[s.Size:]
		if gitstore.BlobID(b) != s.Blob {
			return nil, errors.New("a text of the record is not the one it names")
		}
		return b, nil
	}
	var err error
	if r.from, err = take(r.FromText, r.From); err != nil {
		return nil, err
	}
	if r.to, err = take(r.ToText, r.To); err != nil {
		return nil, err
	}
	if len(texts) != 0 || (r.Page == "") == (r.File == "") || r.Page != "" && !page.ValidID(r.Page) {
		return nil, errors.New("the record is not whole")
	}
	for _, p := range []string{r.From.Path, r.To.Path, r.File} {
		if p != "" && !filepath.IsLocal(filepath.FromSlash(p)) {
			return nil, errors.New("the record names a file outside the space")
		}
	}
	return r, nil
}
