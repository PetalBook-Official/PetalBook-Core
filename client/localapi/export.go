package localapi

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"petalbook.app/core/engine/export"
	"petalbook.app/core/engine/space"
)

// exportTimeout is how long the stream of one export may take: the server's own
// write deadline is sized for JSON, and the limits keep an export well inside
// this.
const exportTimeout = 10 * time.Minute

// ExportEvent is what the host is told of a finished export, for its audit.
type ExportEvent struct {
	// Scope is "page", "folder" or "space"; Page is the id of the page of a
	// page export, Folder the folder of a folder export ("" for a space).
	Scope  string
	Page   string
	Folder string
	Format string
	// Files and Bytes are the plan's; Sent is what went out (it may be less when
	// the connection was cut).
	Files int
	Bytes int64
	Sent  int64
}

// exportRequest reads the query of both export routes.
func exportRequest(c *Call) (export.Request, bool) {
	q := c.R.URL.Query()
	req := export.Request{Page: q.Get("page"), Folder: q.Get("folder"), Format: export.Format(q.Get("format")), Name: c.Space.Name}
	switch req.Format {
	case export.Markdown, export.HTML, export.Site:
	default:
		WriteError(c.W, http.StatusBadRequest, "invalid", "Give the format: md, html or site.")
		return req, false
	}
	if req.Page == "" && !q.Has("folder") {
		WriteError(c.W, http.StatusBadRequest, "invalid", "Give the page, or the folder (empty for the whole space).")
		return req, false
	}
	if req.Page != "" && q.Has("folder") {
		WriteError(c.W, http.StatusBadRequest, "invalid", "Give the page or the folder, not both.")
		return req, false
	}
	return req, true
}

// prepareExport checks what the host says of the caller and prepares the
// export; it answers the error itself and returns nil.
func (h *Handlers) prepareExport(c *Call) (*export.Export, export.Request, export.Limits) {
	req, ok := exportRequest(c)
	if !ok {
		return nil, req, export.Limits{}
	}
	lim, err := h.host.ExportAllowed(c)
	if err != nil {
		h.fail(c.W, err)
		return nil, req, lim
	}
	if c.Space.IndexOnly {
		WriteError(c.W, http.StatusConflict, "unavailable", "The space's files are not here right now, so it cannot be exported.")
		return nil, req, lim
	}
	ex, err := export.Prepare(c.R.Context(), c.Space.Space, req, lim)
	switch {
	case err == nil:
		return ex, req, lim
	case errors.Is(err, export.ErrFormat):
		WriteError(c.W, http.StatusBadRequest, "invalid", "That export is not available in this format: a page is Markdown or HTML, a folder or space Markdown or a site.")
	case errors.Is(err, export.ErrEmpty):
		WriteError(c.W, http.StatusNotFound, "not_found", "There are no pages to export there.")
	case errors.Is(err, space.ErrNotFound):
		WriteError(c.W, http.StatusNotFound, "not_found", "No such page or folder.")
	default:
		h.fail(c.W, err)
	}
	return nil, req, lim
}

// PlanExport is GET /api/spaces/{space}/export/plan: what an export would be.
func (h *Handlers) PlanExport(c *Call) {
	ex, _, _ := h.prepareExport(c)
	if ex == nil {
		return
	}
	if ex.Mode == export.ModeStream {
		// Whether a download could start now: the place is taken for no longer than this call.
		release, ok := h.host.ExportSlot(c)
		if !ok {
			h.busy(c)
			return
		}
		release()
	}
	WriteJSON(c.W, http.StatusOK, ex.Plan)
}

// busy answers an export that has no place among the exports being sent.
func (h *Handlers) busy(c *Call) {
	c.W.Header().Set("Retry-After", "30")
	WriteError(c.W, http.StatusTooManyRequests, "rate_limited", "Another export is being made. Try again in a moment.")
}

// GetExport is GET /api/spaces/{space}/export: the export, streamed.
func (h *Handlers) GetExport(c *Call) {
	ex, req, _ := h.prepareExport(c)
	if ex == nil {
		return
	}
	if ex.Mode != export.ModeStream {
		WriteJSON(c.W, http.StatusRequestEntityTooLarge, ErrorBody{Error: "export_too_large",
			Message: "This is too large to download directly (" + countText(ex.Files) + "). Large exports come later, in the background."})
		return
	}
	release, ok := h.host.ExportSlot(c)
	if !ok {
		h.busy(c)
		return
	}
	defer release()
	rc := http.NewResponseController(c.W)
	_ = rc.SetWriteDeadline(time.Now().Add(exportTimeout))
	hdr := c.W.Header()
	hdr.Set("Content-Type", ex.ContentType())
	hdr.Set("Content-Disposition", `attachment; filename="`+asciiFilename(ex.Filename)+`"; filename*=UTF-8''`+filenameStar(ex.Filename))
	hdr.Set("Cache-Control", "private, no-store")
	hdr.Set("X-Content-Type-Options", "nosniff")
	// Nothing is known of the length of a zip made as it is sent.
	cw := &countWriter{w: c.W}
	err := ex.Write(c.R.Context(), cw)
	if err != nil && cw.n == 0 {
		hdr.Del("Content-Disposition")
		hdr.Set("Content-Type", "application/json; charset=utf-8")
		h.fail(c.W, err)
		return
	}
	if err != nil {
		// The status is out: the connection is cut so the client sees a failed download.
		h.log.Warn("export stream failed", "space", c.Space.ID, "error", err)
		if !errors.Is(err, context.Canceled) {
			panic(http.ErrAbortHandler)
		}
		return
	}
	scope := "space"
	switch {
	case req.Page != "":
		scope = "page"
	case req.Folder != "":
		scope = "folder"
	}
	h.host.Exported(c, ExportEvent{Scope: scope, Page: req.Page, Folder: req.Folder, Format: string(req.Format), Files: ex.Files, Bytes: ex.Bytes, Sent: cw.n})
}

type countWriter struct {
	w http.ResponseWriter
	n int64
}

func (c *countWriter) Write(p []byte) (int, error) {
	n, err := c.w.Write(p)
	c.n += int64(n)
	return n, err
}

func countText(files int) string {
	if files == 1 {
		return "1 file"
	}
	return strconv.Itoa(files) + " files"
}

// asciiFilename is the plain filename= of an attachment: what is not plain
// ASCII, or would end the quoted string, is "_" (filename* carries the real name).
func asciiFilename(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r < 0x20 || r > 0x7e || r == '"' || r == '\\' || r == '%' || r == ';' {
			b.WriteByte('_')
			continue
		}
		b.WriteRune(r)
	}
	return b.String()
}
