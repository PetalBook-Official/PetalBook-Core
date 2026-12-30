package copies

import (
	"context"
	"database/sql"
	"encoding/json"
	"errors"
	"unicode/utf8"

	"petalbook.app/core/engine/filestore"
	"petalbook.app/core/engine/page"
)

// Difference is one page, or another file, of what is not sent: the version the
// server had last, and the one here.
type Difference struct {
	// Kind, Path and From are as in an Item.
	Kind string `json:"kind"`
	Path string `json:"path,omitempty"`
	From string `json:"from,omitempty"`
	// Server is nil when the server does not have it, Device when it is deleted here.
	Server *Side `json:"server,omitempty"`
	Device *Side `json:"device,omitempty"`
}

// Side is one of the two versions. Of what is no page there is no text.
type Side struct {
	Path string     `json:"path,omitempty"`
	Size int64      `json:"size"`
	Meta *page.Meta `json:"meta,omitempty"`
	Body *string    `json:"body,omitempty"`
	// Draft: the text is that of a draft, which is newer than the file.
	Draft bool `json:"draft,omitempty"`
	// Why is there in place of Meta and Body, one of the Why reasons.
	Why string `json:"why,omitempty"`
}

// Why the text of a page is not given.
const (
	WhyTooLarge = "too_large"
	WhyMissing  = "missing"
	WhyNotText  = "not_text"
)

// largestShown is the largest text that is given.
const largestShown = 2 << 20

// ErrNotUnsent: nothing of that page or file is unsent.
var ErrNotUnsent = errors.New("nothing of it is unsent")

// compared is a store of which a Difference can be asked.
type compared interface {
	receiver
	FileOf(ctx context.Context, page string) (path, blob string, size int64, ok bool, err error)
}

// Difference says of one page, by its id, or of one file that is no page, by its
// path, what the server had and what is here. It only looks: it opens no space,
// and notes nothing as seen (Agree, Readable) or counted (Recount).
func (s *Service) Difference(ctx context.Context, id, pageID, path string) (Difference, error) {
	r, ok := s.row(id)
	if !ok || r.State == stateMaking || s.opt.Stores == nil {
		return Difference{}, ErrNoCopy
	}
	var store any
	if sp, release, ok := s.opt.Manager.AcquireOpen(id); ok {
		defer release()
		store = sp.Taker()
	} else {
		look, done := s.store(id)
		defer done()
		store = look
	}
	st, ok := store.(compared)
	if !ok {
		return Difference{}, errNoReceiver
	}
	f, err := unsentFile(ctx, st, pageID, path)
	if err != nil {
		return Difference{}, err
	}
	for try := 0; ; try++ {
		out, err := s.difference(ctx, id, st, f, pageID)
		if err != nil {
			return Difference{}, err
		}
		// It may have been written or sent while it was read.
		now, err := unsentFile(ctx, st, pageID, path)
		if err != nil {
			return Difference{}, err
		}
		if now == f || try == 2 {
			return out, nil
		}
		f = now
	}
}

// unsentFile is what is not sent of the page or the file, the zero one for none.
func unsentFile(ctx context.Context, st compared, pageID, path string) (filestore.UnsentFile, error) {
	files, err := st.UnsentFiles(ctx)
	if err != nil {
		return filestore.UnsentFile{}, err
	}
	for _, f := range files {
		if pageID != "" && f.Page == pageID || pageID == "" && f.Page == "" && f.Record == "" && itemOf(f).Path == path {
			return f, nil
		}
	}
	return filestore.UnsentFile{}, nil
}

// difference is the Difference of f, or of a draft alone when f is the zero one.
func (s *Service) difference(ctx context.Context, id string, st compared, f filestore.UnsentFile, pageID string) (out Difference, err error) {
	var draft *Side
	if pageID != "" {
		if draft, err = s.draftSide(ctx, id, pageID); err != nil {
			return out, err
		}
	}
	isPage := pageID != ""
	switch {
	case f == (filestore.UnsentFile{}):
		if draft == nil {
			return out, ErrNotUnsent
		}
		out.Kind = ItemDraft
		path, blob, size, ok, err := st.FileOf(ctx, pageID)
		switch {
		case ctx.Err() != nil:
			return out, ctx.Err()
		case err != nil:
			out.Server = &Side{Why: WhyMissing}
		case ok:
			if out.Server, err = sideOf(ctx, st, isPage, path, blob, size); err != nil {
				return out, err
			}
			draft.Path = path
		}
		out.Device = draft
		return out, nil
	case f.Record != "":
		out.Kind = itemOf(f).Kind
		out.Device = &Side{Why: WhyMissing}
		path, blob, size, ok, err := st.FileOf(ctx, pageID)
		if ctx.Err() != nil {
			return out, ctx.Err()
		} else if err != nil {
			out.Server = &Side{Why: WhyMissing}
		} else if ok {
			out.Server, err = sideOf(ctx, st, isPage, path, blob, size)
			return out, err
		}
		return out, nil
	}
	it := itemOf(f)
	out.Kind, out.Path, out.From = it.Kind, it.Path, it.From
	if f.From != "" {
		if out.Server, err = sideOf(ctx, st, isPage, f.From, f.FromBlob, f.FromSize); err != nil {
			return out, err
		}
	}
	switch {
	case f.Path == "":
	case draft != nil:
		draft.Path, out.Device = f.Path, draft
	default:
		out.Device, err = sideOf(ctx, st, isPage, f.Path, f.Blob, f.Size)
	}
	return out, err
}

// sideOf is a version that the store has. Its size says whether it is read.
func sideOf(ctx context.Context, st compared, isPage bool, path, blob string, size int64) (*Side, error) {
	out := &Side{Path: path, Size: size}
	switch {
	case !isPage:
	case size > largestShown:
		out.Why = WhyTooLarge
	default:
		got, err := st.ReadBlobsByID(ctx, []string{blob})
		switch {
		case ctx.Err() != nil:
			return nil, ctx.Err()
		case err != nil:
			out.Why = WhyMissing
		case !utf8.Valid(got[blob]):
			out.Why = WhyNotText
		default:
			doc := page.Parse(got[blob])
			meta := doc.Meta()
			if meta == nil {
				meta = page.Meta{}
			}
			out.Meta, out.Body = &meta, &doc.Body
		}
	}
	return out, nil
}

// draftSide is the newest draft of a page, nil when there is none. Its size is
// that of its meta and body as they are kept.
func (s *Service) draftSide(ctx context.Context, id, pageID string) (*Side, error) {
	out := &Side{Draft: true}
	var user string
	err := s.opt.DB.Q().QueryRow(ctx, `SELECT user_id, length(CAST(meta AS BLOB)) + length(CAST(body AS BLOB)) FROM drafts WHERE space_id = ? AND page_id = ? ORDER BY updated DESC, user_id LIMIT 1`,
		id, pageID).Scan(&user, &out.Size)
	switch {
	case errors.Is(err, sql.ErrNoRows):
		return nil, nil
	case err != nil:
		return nil, err
	case out.Size > largestShown:
		out.Why = WhyTooLarge
		return out, nil
	}
	var head, body string
	err = s.opt.DB.Q().QueryRow(ctx, `SELECT meta, body FROM drafts WHERE space_id = ? AND page_id = ? AND user_id = ?`, id, pageID, user).Scan(&head, &body)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil // it went meanwhile
	} else if err != nil {
		return nil, err
	}
	meta := page.Meta{}
	switch {
	case !utf8.ValidString(head) || !utf8.ValidString(body):
		out.Why = WhyNotText
	case json.Unmarshal([]byte(head), &meta) != nil:
		out.Why = WhyMissing
	default:
		out.Meta, out.Body = &meta, &body
	}
	return out, nil
}
