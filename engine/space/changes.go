package space

// Changes: what a device without Git reads of a space. It says which commit it
// has and gets every file that is another one now, with the text of pages; for
// a first copy, all of them. The commit is the cursor, so nothing is kept about
// a device.
//
// What is shown is what a fetch is shown (serve.go): a commit that stays, never
// one the provider of the space may still refuse. A commit the device names is
// looked for only in the history of that one: about any other nothing is said,
// not even that it exists.

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"path"
	"slices"
	"sort"
	"strings"
	"unicode/utf8"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
)

const (
	// ChangesType is the media type of an answer.
	ChangesType = "application/x-petalbook-changes"
	// MaxChangesText is how many bytes of text one answer of Changes has; a
	// larger file comes in one of its own.
	MaxChangesText = 32 << 20
	// MaxChangesAsk is how many commits, and how many pages, one request names.
	MaxChangesAsk = 1000
)

var (
	// ErrChangesRequest: a commit, a page or the id of a change that cannot be
	// one, or too many of them.
	ErrChangesRequest = errors.New("the request for changes cannot be read")
	// ErrChangesAt: the commit asked for is not in the history of the space (any
	// more). The device begins again without it.
	ErrChangesAt = errors.New("the space is not at, or past, the commit asked for")
)

// ChangesRequest is what a device asks. The zero value asks for everything.
type ChangesRequest struct {
	// Since is the commit the device has, "" for none.
	Since string
	// At is the commit to compare with in place of the latest: the parts of a
	// long answer are of one commit that way.
	At string
	// After is the last path of the part before.
	After string
	// NoText leaves the texts out.
	NoText bool
	// Ask are commits: which of them are in the history?
	Ask []string
	// Change is the id of an apply: which commit holds it?
	Change string
	// Also are pages to be listed, with their text, also when they do not differ:
	// every file with such an id.
	Also []string
}

// ChangesStart is the first line of the answer.
type ChangesStart struct {
	Tip string `json:"tip"`
	// Follows: Since is in the history of Tip. When it is not, and is not "",
	// nothing is listed.
	Follows bool `json:"follows"`
	// Files and Bytes are what is listed from After on, and how much text of
	// it, in this part and in those to come.
	Files int   `json:"files"`
	Bytes int64 `json:"bytes"`
	// Asked are those of the commits asked about that are in the history of Tip,
	// and Change is the commit there that holds the change asked about.
	Asked  []string `json:"asked,omitempty"`
	Change string   `json:"change,omitempty"`
}

// ChangedFile is a line about a file. When Text is set, Size bytes follow it.
type ChangedFile struct {
	// Path is "" for a page of Also that Tip does not have.
	Path string `json:"path"`
	Mode string `json:"mode,omitempty"` // as Git has it
	Blob string `json:"blob,omitempty"`
	// Size is -1 when the space knows the file and does not have it here.
	Size int64 `json:"size,omitempty"`
	// Page is the id of a page: of one that is gone, the id it had.
	Page    string `json:"page,omitempty"`
	Deleted bool   `json:"deleted,omitempty"`
	Text    bool   `json:"text,omitempty"`
}

// ChangesEnd is the last line. An answer without it was cut off.
type ChangesEnd struct {
	End bool `json:"end"`
	// Files and Bytes are what this part had, and After, when not "", is where
	// the next one begins.
	Files int    `json:"files"`
	Bytes int64  `json:"bytes"`
	After string `json:"after,omitempty"`
}

// changed is a file of the answer; text says that its text is sent.
type changed struct {
	ChangedFile
	was  string // the blob of a page that is gone
	text bool
}

// Changes writes the answer to w: a line of JSON, one for each file in the order
// of their paths, each with its text right after it, and a last one. An error
// for which ErrChangesRequest, ErrChangesAt, ErrClosed or
// gitstore.ErrNotServable holds, or an *UnavailableError, came before anything
// was written. Any other may have come in the middle, and then the last line is
// missing.
//
// The caller checks who may read the space, limits how many run at once, and
// gives w a deadline. Closing the space ends it. What is saved and not committed
// yet is not in it.
//
// Cost: what differs, but for a listing of the whole tree without Since. At
// most a few megabytes of text are held at a time.
func (s *Space) Changes(ctx context.Context, req ChangesRequest, w io.Writer) error {
	if err := req.check(); err != nil {
		return err
	}
	return s.serve(ctx, func(ctx context.Context, repo gitstore.Repository) error {
		if l, err := repo.Layout(ctx); err != nil {
			return err
		} else if l.Prefix != "" {
			return gitstore.ErrNotServable
		}
		return s.changes(ctx, repo, req, w)
	})
}

func (r *ChangesRequest) check() error {
	if len(r.Ask) > MaxChangesAsk || len(r.Also) > MaxChangesAsk {
		return ErrChangesRequest
	}
	for _, c := range append([]string{r.Since, r.At}, r.Ask...) {
		if c != "" && !isCommitID(c) {
			return ErrChangesRequest
		}
	}
	for _, id := range r.Also {
		if !page.ValidID(id) {
			return ErrChangesRequest
		}
	}
	if r.Change != "" && !changeRe.MatchString(r.Change) {
		return ErrChangesRequest
	}
	return nil
}

func (s *Space) changes(ctx context.Context, repo gitstore.Repository, req ChangesRequest, w io.Writer) error {
	served, err := s.servedTip(ctx)
	if err != nil {
		return err
	}
	tip := served.Commit
	if tip == "" {
		return unavailable(nil, "the space has no commit yet; try again in a moment")
	}
	if req.At != "" && req.At != tip {
		if in, err := repo.IsAncestor(ctx, req.At, tip); err != nil {
			return err
		} else if !in {
			return ErrChangesAt
		}
		tip = req.At
	}
	start := ChangesStart{Tip: tip}
	if req.Since != "" {
		if start.Follows, err = repo.IsAncestor(ctx, req.Since, tip); err != nil {
			return err
		}
	}
	in, err := inHistory(ctx, repo, tip, uniq(slices.Clone(req.Ask)))
	if err != nil {
		return err
	}
	for _, c := range req.Ask {
		if in[c] {
			start.Asked = append(start.Asked, c)
		}
	}
	if req.Change != "" {
		if start.Change, err = findApplied(ctx, repo, req.Change, "", tip); err != nil {
			return err
		}
	}
	var files []changed
	if req.Since == "" || start.Follows {
		if files, err = s.changedFiles(ctx, repo, req, tip); err != nil {
			return err
		}
	}
	start.Files = len(files)
	n, part := 0, int64(0) // how many go in this part, and their text
	for i, f := range files {
		if !f.text {
			if n == i {
				n++
			}
			continue
		}
		start.Bytes += f.Size
		if n == i && (part == 0 || part+f.Size <= MaxChangesText) {
			n, part = n+1, part+f.Size
		}
	}
	end := ChangesEnd{End: true, Files: n, Bytes: part}
	if n < len(files) {
		end.After = files[n-1].Path
	}
	out := bufio.NewWriterSize(w, 64<<10)
	lines := json.NewEncoder(out)
	lines.SetEscapeHTML(false)
	if err := lines.Encode(start); err != nil {
		return err
	}
	if err := s.writeChanged(ctx, repo, files[:n], out, lines); err != nil {
		return err
	}
	if err := lines.Encode(end); err != nil {
		return err
	}
	return out.Flush()
}

// changedFiles is what is listed: all after req.After, with their sizes.
func (s *Space) changedFiles(ctx context.Context, repo gitstore.Repository, req ChangesRequest, tip string) ([]changed, error) {
	var files []changed
	there := map[string]bool{}
	add := func(p, mode, typ, blob string) {
		f := changed{ChangedFile: ChangedFile{Path: p, Mode: mode, Blob: blob}}
		f.text = typ == "blob" && ordinary(mode) && (isPagePath(p) || strings.HasPrefix(p, ".petalbook/") || path.Base(p) == ".gitkeep")
		there[p] = true
		files = append(files, f)
	}
	switch req.Since {
	case "":
		es, err := repo.ListTree(ctx, tip)
		if err != nil {
			return nil, err
		}
		for _, e := range es {
			add(e.Path, e.Mode, e.Type, e.ID)
		}
	case tip:
	default:
		raw, err := repo.DiffRaw(ctx, req.Since, tip)
		if err != nil {
			return nil, err
		}
		for _, c := range raw {
			if zeroID(c.NewID) {
				f := changed{ChangedFile: ChangedFile{Path: c.Old, Deleted: true}}
				if isPagePath(c.Old) && ordinary(c.OldMode) {
					f.was = c.OldID
				}
				files = append(files, f)
				continue
			}
			typ := "blob"
			if c.NewMode == "160000" {
				typ = "commit"
			}
			add(c.New, c.NewMode, typ, c.NewID)
		}
	}
	if len(req.Also) > 0 {
		found, err := s.pagesIn(ctx, repo, tip, req.Also)
		if err != nil {
			return nil, err
		}
		for _, id := range uniq(req.Also) {
			switch at, ok := found[id]; {
			case !ok:
				files = append(files, changed{ChangedFile: ChangedFile{Page: id, Deleted: true}})
			case !there[at.Path]:
				add(at.Path, at.Mode, at.Type, at.ID)
			}
		}
		// Of an id that several files have, all are listed: a device takes a file it
		// asked about and that is not named for gone.
		more, err := s.secondFiles(ctx, repo, tip, found)
		if err != nil {
			return nil, err
		}
		for _, e := range more {
			if !there[e.Path] {
				add(e.Path, e.Mode, e.Type, e.ID)
			}
		}
	}
	// A name that is no text cannot be said in JSON, and no phone can have it.
	files = slices.DeleteFunc(files, func(f changed) bool { return !utf8.ValidString(f.Path) })
	if req.After != "" {
		files = slices.DeleteFunc(files, func(f changed) bool { return f.Path <= req.After })
	}
	sort.SliceStable(files, func(i, j int) bool { return files[i].Path < files[j].Path })
	var ids []string
	for _, f := range files {
		if f.was != "" {
			ids = append(ids, f.was)
		} else if !f.Deleted && f.Mode != "160000" {
			ids = append(ids, f.Blob)
		}
	}
	sizes, err := repo.BlobSizes(ctx, uniq(ids))
	if err != nil {
		return nil, err
	}
	var absent []string
	for i := range files {
		f := &files[i]
		if req.NoText {
			f.text = false
		}
		if f.Deleted || f.Mode == "160000" {
			if _, ok := sizes[f.was]; f.was != "" && !ok {
				absent = append(absent, f.was)
			}
			continue
		}
		size, ok := sizes[f.Blob]
		if f.Size = size; !ok {
			f.Size = -1
			if f.text {
				absent = append(absent, f.Blob)
			}
		}
	}
	if len(absent) == 0 {
		return files, nil
	}
	// A clone that left contents out: the texts are fetched before the first
	// line says how much there is.
	if err := s.haveBlobs(ctx, repo, absent); err != nil {
		return nil, err
	}
	if sizes, err = repo.BlobSizes(ctx, uniq(absent)); err != nil {
		return nil, err
	}
	for i := range files {
		if f := &files[i]; f.text && f.Size < 0 {
			size, ok := sizes[f.Blob]
			if !ok {
				return nil, fmt.Errorf("the text of %q is not there", f.Path)
			}
			f.Size = size
		}
	}
	return files, nil
}

// writeChanged writes the lines and the texts, reading a few megabytes at a time.
func (s *Space) writeChanged(ctx context.Context, repo gitstore.Repository, files []changed, out io.Writer, lines *json.Encoder) error {
	// Whose text it is, is read from the text. For a long answer the index is
	// asked first: it knows most of them by their blobs.
	known := map[string]string{}
	if len(files) > 200 {
		var err error
		if known, err = s.idx.PageRevs(); err != nil {
			return err
		}
	}
	const atOnce, many = 4 << 20, 1000
	for len(files) > 0 {
		var need []string
		n, size := 0, int64(0)
		for ; n < len(files) && n < many && (size == 0 || size < atOnce); n++ {
			f := &files[n]
			switch {
			case f.text:
				f.Page = known[f.Blob]
				need, size = append(need, f.Blob), size+f.Size
			case f.Deleted && f.was != "":
				if f.Page = known[f.was]; f.Page == "" {
					need = append(need, f.was)
				}
			case !f.Deleted && ordinary(f.Mode) && isPagePath(f.Path):
				if f.Page = known[f.Blob]; f.Page == "" {
					need, size = append(need, f.Blob), size+max(f.Size, 0)
				}
			}
		}
		texts := map[string][]byte{}
		if err := s.readBases(ctx, repo, need, texts); err != nil {
			return err
		}
		for _, f := range files[:n] {
			blob := f.Blob
			if f.Deleted {
				blob = f.was
			}
			text, read := texts[blob]
			if read && f.Page == "" && isPagePath(f.Path) {
				f.Page = page.Parse(text).Meta().ID()
			}
			f.Text = f.text
			if err := lines.Encode(f.ChangedFile); err != nil {
				return err
			}
			if f.text {
				if int64(len(text)) != f.Size {
					return fmt.Errorf("the text of %q is not as long as it was said to be", f.Path)
				}
				if _, err := out.Write(text); err != nil {
					return err
				}
			}
		}
		files = files[n:]
	}
	return nil
}
