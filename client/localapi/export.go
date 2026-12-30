package localapi

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"

	"petalbook.app/core/engine/export"
	"petalbook.app/core/engine/locale"
	"petalbook.app/core/engine/space"
)

// exportGuard keeps a slow or stalled reader from holding an export's place
// (and the connection) for long. The server's own write deadline is sized for
// JSON, so an export has its own: each write must finish within Idle, and after
// Grace the average rate of the download must stay at or above MinRate (bytes a
// second); only the time the reader takes counts, not the time the export
// needs for its files (an attachment may have to be fetched). A download that is slow but alive is not cut; one that is stalled,
// or slower than the minimum for good, is.
type exportGuard struct {
	Idle    time.Duration
	Grace   time.Duration
	MinRate int64
}

var defaultExportGuard = exportGuard{Idle: 30 * time.Second, Grace: 30 * time.Second, MinRate: 64 << 10}

var errTooSlow = errors.New("export: the reader is too slow")

// guardWriter renews the write deadline before each write and ends a stream
// that is slower than the guard allows.
type guardWriter struct {
	w     io.Writer
	rc    *http.ResponseController
	g     exportGuard
	spent time.Duration // on writes, that is waiting for the reader
	n     int64
	// werr is the error of the connection (or the guard), kept apart from the
	// errors the export itself returns.
	werr error
}

func (g *guardWriter) Write(p []byte) (int, error) {
	if g.g.Idle > 0 {
		_ = g.rc.SetWriteDeadline(time.Now().Add(g.g.Idle))
	}
	start := time.Now()
	n, err := g.w.Write(p)
	g.spent += time.Since(start)
	g.n += int64(n)
	if err != nil {
		g.werr = err
		return n, err
	}
	if el := g.spent; g.g.MinRate > 0 && el > g.g.Grace && float64(g.n) < float64(g.g.MinRate)*el.Seconds() {
		g.werr = errTooSlow
		return n, errTooSlow
	}
	return n, nil
}

// ExportEvent is what the host is told of a finished export, for its audit.
type ExportEvent struct {
	// Scope is "page", "folder" or "space"; Page is the id of the page of a
	// page export, Folder the folder of a folder export ("" for a space).
	Scope  string
	Page   string
	Folder string
	Format string
	// Outcome is how the download ended: ExportComplete, ExportCut (the reader
	// went away or was too slow) or ExportFailed (the server could not finish).
	Outcome string
	// Files and Bytes are the plan's; Sent is what went out (less than the plan
	// when the download did not complete).
	Files int
	Bytes int64
	Sent  int64
	// Missing is how many attachments could not be included (the zip lists them).
	Missing int
}

// The outcomes of an export that began to be sent.
const (
	ExportComplete = "complete"
	ExportCut      = "cut"
	ExportFailed   = "failed"
)

// ExportKeeper is implemented by a Host that makes exports in the background
// and keeps them: ExportDays is how many days the file of one of the call's
// space is kept once made (0: it does not say). The engine has no such jobs.
type ExportKeeper interface {
	ExportDays(c *Call) int
}

// planAnswer is the body of the plan: the plan, and for one that is made in
// the background how long the file is kept.
type planAnswer struct {
	export.Plan
	Days int `json:"days,omitempty"`
}

// exportRequest reads the query of both export routes.
func exportRequest(c *Call) (export.Request, bool) {
	q := c.R.URL.Query()
	req := export.Request{Page: q.Get("page"), Folder: q.Get("folder"), Format: export.Format(q.Get("format")), Name: c.Space.Name,
		Lang: locale.ResolveAcceptLanguage(c.R.Header.Get("Accept-Language"))}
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

// topOf reads top=0 of the query: a folder's Markdown without its top folder.
func topOf(c *Call, req *export.Request) bool {
	q := c.R.URL.Query()
	if !q.Has("top") {
		return true
	}
	if q.Get("top") != "0" || req.Page != "" || req.Format != export.Markdown {
		WriteError(c.W, http.StatusBadRequest, "invalid", "top is 0, for a folder as Markdown, or left out.")
		return false
	}
	req.NoTop = true
	return true
}

// startExport reads the request and asks the host whether the caller may. It
// answers the error itself and returns false.
func (h *Handlers) startExport(c *Call) (export.Request, export.Limits, bool) {
	req, ok := exportRequest(c)
	if !ok {
		return req, export.Limits{}, false
	}
	lim, err := h.host.ExportAllowed(c)
	if err != nil {
		h.fail(c.W, err)
		return req, lim, false
	}
	if c.Space.IndexOnly {
		WriteError(c.W, http.StatusConflict, "unavailable", "The space's files are not here right now, so it cannot be exported.")
		return req, lim, false
	}
	return req, lim, true
}

// prepareExport prepares the export; it must be called with a place taken
// (ExportSlot), since it reads the pages. It answers the error itself and
// returns nil.
func (h *Handlers) prepareExport(c *Call, req export.Request, lim export.Limits) *export.Export {
	ex, err := export.Prepare(c.R.Context(), c.Space.Space, req, lim)
	switch {
	case err == nil:
		return ex
	case errors.Is(err, export.ErrFormat):
		WriteError(c.W, http.StatusBadRequest, "invalid", "That export is not available in this format: a page is Markdown or HTML, a folder or space Markdown or a site.")
	case errors.Is(err, export.ErrEmpty):
		WriteError(c.W, http.StatusNotFound, "not_found", "There are no pages to export there.")
	case errors.Is(err, space.ErrNotFound):
		WriteError(c.W, http.StatusNotFound, "not_found", "No such page or folder.")
	case errors.Is(err, context.Canceled):
	default:
		h.fail(c.W, err)
	}
	return nil
}

// PlanExport is GET /api/spaces/{space}/export/plan: what an export would be.
// Finding out reads the pages, so the call has a place of its own among the
// plans being made (a small number), taken before anything is read.
func (h *Handlers) PlanExport(c *Call) {
	req, lim, ok := h.startExport(c)
	if !ok {
		return
	}
	release, ok := h.host.ExportSlot(c, true)
	if !ok {
		h.busy(c)
		return
	}
	defer release()
	ex := h.prepareExport(c, req, lim)
	if ex == nil {
		return
	}
	answer := planAnswer{Plan: ex.Plan}
	if k, ok := h.host.(ExportKeeper); ok && ex.Mode == export.ModeJob {
		answer.Days = k.ExportDays(c)
	}
	WriteJSON(c.W, http.StatusOK, answer)
}

// busy answers an export that has no place among the exports being made.
func (h *Handlers) busy(c *Call) {
	c.W.Header().Set("Retry-After", "30")
	WriteError(c.W, http.StatusTooManyRequests, "rate_limited", "Another export is being made. Try again in a moment.")
}

// GetExport is GET /api/spaces/{space}/export: the export, streamed.
func (h *Handlers) GetExport(c *Call) {
	req, lim, ok := h.startExport(c)
	if !ok || !topOf(c, &req) {
		return
	}
	release, ok := h.host.ExportSlot(c, false)
	if !ok {
		h.busy(c)
		return
	}
	defer release()
	ex := h.prepareExport(c, req, lim)
	if ex == nil {
		return
	}
	if ex.Mode != export.ModeStream {
		WriteJSON(c.W, http.StatusRequestEntityTooLarge, ErrorBody{Error: "export_too_large",
			Message: tooLargeText(req, ex, lim)})
		return
	}
	hdr := c.W.Header()
	hdr.Set("Content-Type", ex.ContentType())
	hdr.Set("Content-Disposition", `attachment; filename="`+asciiFilename(ex.Filename)+`"; filename*=UTF-8''`+filenameStar(ex.Filename))
	hdr.Set("Cache-Control", "private, no-store")
	hdr.Set("X-Content-Type-Options", "nosniff")
	// Nothing is known of the length of a zip made as it is sent.
	gw := &guardWriter{w: c.W, rc: http.NewResponseController(c.W), g: h.exportGuard}
	err := ex.Write(c.R.Context(), gw)
	if err == nil {
		h.exported(c, req, ex, gw.n, ExportComplete)
		return
	}
	if gw.n == 0 && gw.werr == nil && c.R.Context().Err() == nil {
		hdr.Del("Content-Disposition")
		hdr.Set("Content-Type", "application/json; charset=utf-8")
		// It started and failed before a byte went out: still a row, with nothing sent.
		h.exported(c, req, ex, 0, ExportFailed)
		h.fail(c.W, err)
		return
	}
	outcome := ExportFailed
	if gw.werr != nil || c.R.Context().Err() != nil {
		outcome = ExportCut
	}
	h.exported(c, req, ex, gw.n, outcome)
	h.log.Warn("export stream ended early", "space", c.Space.ID, "outcome", outcome, "sent", gw.n, "error", err)
	// The status is out: the connection is cut so that the client sees a failed download, not a short file.
	panic(http.ErrAbortHandler)
}

// exported tells the host how the download ended.
func (h *Handlers) exported(c *Call, req export.Request, ex *export.Export, sent int64, outcome string) {
	scope := "space"
	switch {
	case req.Page != "":
		scope = "page"
	case req.Folder != "":
		scope = "folder"
	}
	h.host.Exported(c, ExportEvent{Scope: scope, Page: req.Page, Folder: req.Folder, Format: string(req.Format), Outcome: outcome, Files: ex.Files, Bytes: ex.Bytes, Sent: sent, Missing: len(ex.Missing())})
}

// tooLargeText says why an export is not sent directly, and what to do: a page is
// not exported in the background by itself, but its folder is.
func tooLargeText(req export.Request, ex *export.Export, lim export.Limits) string {
	why := "This is too large to download directly (" + countText(ex.Files) + ")."
	if (lim.MaxFiles <= 0 || ex.Files <= lim.MaxFiles) && (lim.MaxBytes <= 0 || ex.Bytes <= lim.MaxBytes) {
		why = "Too many of its attachments are kept outside the server for a direct download (" + countText(ex.Files) + ")."
	}
	if req.Page != "" {
		return why + " Export the folder of the page in the background instead."
	}
	return why + " Prepare it in the background instead."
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
