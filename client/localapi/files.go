package localapi

import (
	"errors"
	"net/http"
	"path"
	"strings"
	"time"

	"petalbook.app/core/engine/space"
)

// inlineTypes are the files a browser may show in place: the content type is
// decided here, by extension, never by what the file claims or looks like.
// Everything else is downloaded.
var inlineTypes = map[string]string{
	".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif",
	".webp": "image/webp", ".avif": "image/avif", ".svg": "image/svg+xml", ".bmp": "image/bmp",
	".ico": "image/x-icon",
	".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".ogg": "audio/ogg", ".wav": "audio/wav",
	".mp4": "video/mp4", ".webm": "video/webm", ".mov": "video/quicktime",
	".pdf": "application/pdf",
	".txt": "text/plain; charset=utf-8",
}

// fileCSP keeps a file that is opened as a document (an SVG, a PDF) from
// running scripts or loading anything, and gives it an origin of its own.
const fileCSP = "default-src 'none'; style-src 'unsafe-inline'; sandbox"

// filenameStar encodes a file name for `filename*=UTF-8”…` (RFC 5987): only
// attr-char stays as it is, everything else is percent-encoded byte by byte.
func filenameStar(name string) string {
	const hexdigits = "0123456789ABCDEF"
	var b strings.Builder
	for i := 0; i < len(name); i++ {
		c := name[i]
		if c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || strings.IndexByte("!#$&+-.^_`|~", c) >= 0 {
			b.WriteByte(c)
			continue
		}
		b.WriteByte('%')
		b.WriteByte(hexdigits[c>>4])
		b.WriteByte(hexdigits[c&15])
	}
	return b.String()
}

// GetFile is GET and HEAD /api/spaces/{space}/files/{path}.
func (h *Handlers) GetFile(c *Call) {
	rel := c.R.PathValue("path")
	h.host.Opened(c, Read{Kind: ViewFile, Subject: rel})
	// A browser that has the file of the attachment repository already is told
	// so from the table, before anything is fetched: also when the repository
	// cannot be reached.
	if tag := c.Space.Space.AssetTag(rel); tag != "" && NoneMatch(c.R.Header.Get("If-None-Match"), tag) {
		notModified(c.W, tag)
		return
	}
	if h.getPassed(c, rel) {
		return
	}
	f, st, etag, err := c.Space.Space.OpenFileTag(c.R.Context(), rel)
	if err != nil {
		h.fileFailed(c, err)
		return
	}
	defer f.Close()
	h.opened(c, rel)
	fileHeaders(c.W.Header(), rel, etag)
	modTime := st.ModTime()
	if etag != "" {
		// A file of the attachment repository has no modification time
		// (finding one would walk the history).
		modTime = time.Time{}
	}
	http.ServeContent(h.longWrite(c.W), c.R, "", modTime, f)
}

// getPassed answers GetFile from the backend's passing; false when the file is
// not to be had that way, with nothing written.
func (h *Handlers) getPassed(c *Call, rel string) bool {
	from, below, err := c.Space.Space.Passer(rel)
	if err != nil {
		return false
	}
	err = ServePassed(h.longWrite(c.W), c.R, Passing{
		From: from, Rel: below, ID: c.Space.Space.AssetTag(rel),
		Headers: func(hdr http.Header, status int) {
			switch status {
			case http.StatusNotModified, http.StatusPreconditionFailed:
				hdr.Set("Cache-Control", "private, no-cache")
				return
			case http.StatusRequestedRangeNotSatisfiable:
				hdr.Set("Cache-Control", "no-store")
			default:
				fileHeaders(hdr, rel, "")
			}
			h.opened(c, rel)
		},
		Report: func(err error) {
			args := []any{"path", rel, "error", err}
			// The errors of attachments say their own text only.
			if cause := errors.Unwrap(err); cause != nil {
				args = append(args, "cause", cause)
			}
			h.log.Warn("could not pass a file through", args...)
		},
	})
	switch {
	case errors.Is(err, space.ErrNotPassed):
		return false
	case err != nil:
		h.fileFailed(c, err)
	}
	return true
}

// fileFailed answers an error of GetFile that came before any of the file.
func (h *Handlers) fileFailed(c *Call, err error) {
	// The reader left: not a failure, and nobody to answer. Returning would
	// count as an empty 200.
	if c.R.Context().Err() != nil {
		panic(http.ErrAbortHandler)
	}
	if errors.Is(err, space.ErrNotFound) {
		WriteError(c.W, http.StatusNotFound, "not_found", "No such file.")
		return
	}
	h.fail(c.W, err)
}

// longWrite is the writer a file is sent through (Options.LongWrite).
func (h *Handlers) longWrite(w http.ResponseWriter) http.ResponseWriter {
	if h.opt.LongWrite != nil {
		return h.opt.LongWrite(w)
	}
	return w
}

// opened tells the host that the file at rel is read or downloaded.
func (h *Handlers) opened(c *Call, rel string) {
	kind := DownloadFile
	if _, inline := inlineTypes[strings.ToLower(path.Ext(rel))]; inline {
		kind = ReadFile
	}
	h.host.Opened(c, Read{Kind: kind, Subject: rel})
}

func notModified(w http.ResponseWriter, tag string) {
	hdr := w.Header()
	hdr.Set("ETag", `"`+tag+`"`)
	hdr.Set("Cache-Control", "private, no-cache")
	w.WriteHeader(http.StatusNotModified)
}

// fileHeaders are the headers of a file that is sent. All of them are made
// here, from our own lists and the file's path: nothing of where the file came
// from. etag is its content id, "" for a file of the space's own folder.
func fileHeaders(hdr http.Header, rel, etag string) {
	ct, inline := inlineTypes[strings.ToLower(path.Ext(rel))]
	disposition := "inline"
	if !inline {
		ct, disposition = "application/octet-stream", "attachment"
	}
	hdr.Set("Content-Type", ct)
	// filename* carries any name safely (RFC 6266); no quoted form to escape.
	hdr.Set("Content-Disposition", disposition+"; filename*=UTF-8''"+filenameStar(space.GivenName(rel)))
	// A browser's PDF viewer does not start inside a sandboxed document, and a
	// PDF cannot run script in the page's origin, so it goes without the policy.
	if ct != "application/pdf" {
		hdr.Set("Content-Security-Policy", fileCSP)
	}
	hdr.Set("Cache-Control", "private, no-cache")
	if etag != "" {
		hdr.Set("ETag", `"`+etag+`"`)
	}
}

// NoneMatch reports whether an If-None-Match header names the tag (weakly, as
// RFC 9110 has it for If-None-Match), or is "*".
func NoneMatch(header, tag string) bool {
	for _, t := range strings.Split(header, ",") {
		t = strings.TrimSpace(t)
		if t == "*" || strings.TrimPrefix(t, "W/") == `"`+tag+`"` {
			return true
		}
	}
	return false
}

func (h *Handlers) PutAsset(c *Call) {
	id, ok := h.pageID(c)
	if !ok {
		return
	}
	name := c.R.URL.Query().Get("name")
	if strings.TrimSpace(name) == "" {
		WriteError(c.W, http.StatusBadRequest, "invalid", "Give the file's name in the name parameter.")
		return
	}
	max := h.host.FileLimit(c)
	// The declared length is judged first: a file that says it is too large is
	// refused before a byte of it is read.
	if n := c.R.ContentLength; n > max {
		TooLarge(c.W, max, n, name)
		return
	}
	// The server's read timeout is sized for JSON; a file over a slow link
	// needs longer. A failure to extend it only means the default applies.
	// The write deadline runs from when the request began, so it moves as well.
	rc := http.NewResponseController(c.W)
	_ = rc.SetReadDeadline(time.Now().Add(uploadTimeout))
	_ = rc.SetWriteDeadline(time.Now().Add(uploadTimeout + time.Minute))
	// The body goes to the space as a stream: what is held of it at a time
	// is a buffer, whatever its size.
	a, err := c.Space.Space.PutAssetFrom(h.host.Author(c), id, name, http.MaxBytesReader(c.W, c.R.Body, max), max,
		func(size int64) error { return h.host.Room(c, size) })
	if err != nil {
		var re *space.UploadReadError
		if errors.As(err, &re) {
			var tooBig *http.MaxBytesError
			if errors.As(err, &tooBig) {
				TooLarge(c.W, max, 0, name)
			} else {
				BodyFailed(c.W, err)
			}
			return
		}
		h.fail(c.W, err)
		return
	}
	status := http.StatusOK
	if a.Created {
		status = http.StatusCreated
	}
	WriteJSON(c.W, status, struct {
		Path string `json:"path"`
		Name string `json:"name"`
		Size int64  `json:"size"`
	}{"/" + a.Rel, a.Name, a.Size})
}

// uploadTimeout is how long the body of an upload may take to arrive.
const uploadTimeout = 10 * time.Minute
