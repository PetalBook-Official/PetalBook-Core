package phone

import (
	"cmp"
	"context"
	"errors"
	"net/http"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localapi"
)

// written are the routes by which the web app writes in a space that is kept.
// Everything else that changes something is the server's: a device can send pages,
// folders and attachments (files.go), and no settings or history.
var written = []string{
	"PUT /api/spaces/{space}/pages/{id}",
	"PUT /api/spaces/{space}/pages/{id}/draft",
	"DELETE /api/spaces/{space}/pages/{id}/draft",
	"POST /api/spaces/{space}/pages/{id}/commit",
	"PATCH /api/spaces/{space}/pages/{id}/props",
	"POST /api/spaces/{space}/pages",
	"POST /api/spaces/{space}/pages/{id}/move",
	"DELETE /api/spaces/{space}/pages/{id}",
	"POST /api/spaces/{space}/pages/batch",
	"POST /api/spaces/{space}/folders",
	"POST /api/spaces/{space}/folders/move",
	"DELETE /api/spaces/{space}/folders",
}

// added are the routes by which it adds an attachment (files.go).
var added = []string{
	"PUT /api/spaces/{space}/uploads/{upload}",
	"POST /api/spaces/{space}/pages/{id}/assets",
}

// onlineReads are read at the server only.
var onlineReads = []string{
	"GET /api/spaces/{space}/pages/{id}/history",
	"GET /api/spaces/{space}/pages/{id}/versions/{commit}",
}

// routes is what Handle asks: with Options.Writes the routes of a server that a
// device can answer, and those of the copies themselves; without it, where
// Handle lets only reading through, the engine's as they are.
func (e *Engine) routes() http.Handler {
	if !e.opt.Writes {
		return e.api
	}
	mux := http.NewServeMux()
	for _, p := range written {
		mux.HandleFunc(p, e.write)
	}
	mux.HandleFunc(added[0], e.files.take)
	mux.HandleFunc(added[1], e.files.addAsset)
	for _, p := range onlineReads {
		mux.HandleFunc(p, e.onlineOnly)
	}
	mux.HandleFunc("GET /api/copies", func(w http.ResponseWriter, _ *http.Request) {
		localapi.WriteJSON(w, http.StatusOK, e.State().View())
	})
	mux.HandleFunc("GET /api/copies/{space}/unsent", e.unsent)
	mux.HandleFunc("GET /api/copies/{space}/unsent/item", e.difference)
	mux.HandleFunc("POST /api/copies/{space}/unsent/seen", e.seen)
	mux.HandleFunc("GET /api/unsent", e.rest)
	mux.HandleFunc("POST /api/unsent/seen", e.seen)
	mux.HandleFunc("POST /api/copies/{space}/settle", e.settle)
	mux.HandleFunc("POST /api/copies/{space}/aside", e.aside)
	mux.HandleFunc("POST /api/copies/{space}/saved", e.saved)
	mux.HandleFunc("GET /api/storage", e.storage)
	mux.HandleFunc("DELETE /api/storage/attachments", e.clearAttachments)
	mux.HandleFunc("PUT /api/storage/attachments", e.limitAttachments)
	mux.HandleFunc("DELETE /api/storage/others/{id}", e.deleteOther)
	for _, p := range []string{"/", "/api/spaces/{space}/{rest...}"} {
		mux.HandleFunc(p, e.others)
	}
	return mux
}

// others reads what the engine has, and leaves every other write to the server.
func (e *Engine) others(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodGet || r.Method == http.MethodHead {
		e.api.ServeHTTP(w, r)
		return
	}
	e.onlineOnly(w, r)
}

// write lets a request through that the engine answers when the space may be
// written in. The space asks again under its lock (space.Options.WriteGate); a
// draft is in no file of it, and is refused here only.
func (e *Engine) write(w http.ResponseWriter, r *http.Request) {
	if err := e.copies.MayWrite(r.PathValue("space")); err != nil {
		localapi.WriteError(w, http.StatusForbidden, "no_permission", err.Error())
		return
	}
	e.api.ServeHTTP(w, r)
	e.copies.Recount(r.PathValue("space")) // a draft is no change the space tells of
}

// onlineOnly refuses what is there when the space is asked of the server.
func (e *Engine) onlineOnly(w http.ResponseWriter, r *http.Request) {
	if id := r.PathValue("space"); id != "" {
		if _, ok := e.mgr.Get(id); !ok {
			localapi.WriteError(w, http.StatusNotFound, "not_found", "No such space.")
			return
		}
	}
	localapi.WriteError(w, http.StatusConflict, localapi.CodeOnlineOnly, "This is available when you are online.")
}

// unsent answers GET /api/copies/{space}/unsent.
func (e *Engine) unsent(w http.ResponseWriter, r *http.Request) {
	if u, ok := e.left(w, r); ok {
		localapi.WriteJSON(w, http.StatusOK, u)
	}
}

// difference answers GET /api/copies/{space}/unsent/item. It only looks.
func (e *Engine) difference(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	page, path := q.Get("page"), q.Get("path")
	if len(q["page"])+len(q["path"]) != 1 || page+path == "" {
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "Name either a page or a path.")
		return
	}
	d, err := e.copies.Difference(r.Context(), r.PathValue("space"), page, path)
	switch {
	case errors.Is(err, copies.ErrNoCopy):
		localapi.WriteError(w, http.StatusNotFound, "not_found", "No such space.")
	case errors.Is(err, copies.ErrNotUnsent):
		localapi.WriteError(w, http.StatusNotFound, "not_found", "Nothing of it is unsent.")
	case err != nil:
		e.opt.Logger.Error("a difference of what is not sent cannot be read", "space", r.PathValue("space"), "error", err)
		localapi.WriteError(w, http.StatusInternalServerError, "internal", "What is not sent cannot be read.")
	default:
		localapi.WriteJSON(w, http.StatusOK, d)
	}
}

// aside answers POST /api/copies/{space}/aside: the person was told how many texts
// are kept beside the copy.
func (e *Engine) aside(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Shown int `json:"shown"`
	}
	if !localapi.ReadJSON(w, r, &in, false, 1<<10) {
		return
	}
	if in.Shown < 0 {
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "Say how many were shown.")
		return
	}
	left, err := e.copies.ShowedAside(r.Context(), r.PathValue("space"), in.Shown)
	switch {
	case errors.Is(err, copies.ErrNoCopy):
		localapi.WriteError(w, http.StatusNotFound, "not_found", "No such space.")
	case err != nil:
		e.opt.Logger.Error("what is kept beside a space cannot be read", "space", r.PathValue("space"), "error", err)
		localapi.WriteError(w, http.StatusInternalServerError, "internal", "What is kept beside the space cannot be read.")
	default:
		localapi.WriteJSON(w, http.StatusOK, map[string]int{"aside": left})
	}
}

// saved answers POST /api/copies/{space}/saved: the page saved something in the space
// to the server, which is fetched now. It does not wait for that.
func (e *Engine) saved(w http.ResponseWriter, r *http.Request) {
	if err := e.copies.Saved(r.PathValue("space")); err != nil {
		localapi.WriteError(w, http.StatusNotFound, "not_found", "No such space.")
		return
	}
	localapi.WriteJSON(w, http.StatusOK, struct{}{})
}

// left is what is not sent of the space of a request, or answers it.
func (e *Engine) left(w http.ResponseWriter, r *http.Request) (copies.Unsent, bool) {
	u, err := e.copies.Unsent(r.Context(), r.PathValue("space"))
	switch {
	case errors.Is(err, copies.ErrNoCopy):
		localapi.WriteError(w, http.StatusNotFound, "not_found", "No such space.")
	case err != nil:
		e.opt.Logger.Error("what is not sent of a space cannot be read", "space", r.PathValue("space"), "error", err)
		localapi.WriteError(w, http.StatusInternalServerError, "internal", "What is not sent cannot be read.")
	}
	return u, err == nil
}

// Remaining is the answer to GET /api/unsent.
type Remaining struct {
	Files int    `json:"files"`
	Seen  string `json:"seen"`
}

// rest answers GET /api/unsent: what is unsent of spaces that are in no list.
func (e *Engine) rest(w http.ResponseWriter, r *http.Request) {
	n, seen, err := unlisted(e.root, e.copies)
	if err != nil {
		e.opt.Logger.Error("what is there of spaces that are not known cannot be read", "error", err)
		localapi.WriteError(w, http.StatusInternalServerError, "internal", "What is not sent cannot be read.")
		return
	}
	e.copies.Readable(r.Context(), copies.Rest)
	localapi.WriteJSON(w, http.StatusOK, Remaining{n, seen})
}

// seen answers POST /api/copies/{space}/unsent/seen, and without a space that of
// rest: the person was shown this, and wants it deleted.
func (e *Engine) seen(w http.ResponseWriter, r *http.Request) {
	var in copies.Seen
	if !localapi.ReadJSON(w, r, &in, false, 1<<12) {
		return
	}
	if in.Unknown == (in.Mark != "") {
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "Say either what was shown or that nothing is known.")
		return
	}
	if err := e.copies.Agree(r.Context(), r.PathValue("space"), in); err != nil {
		localapi.WriteError(w, http.StatusNotFound, "not_found", "No such space.")
		return
	}
	localapi.WriteJSON(w, http.StatusOK, struct{}{})
}

// settle answers POST /api/copies/{space}/settle. What it says of the space is
// from the disk, after the sending: neither a number nor an error of a step
// before decides it.
func (e *Engine) settle(w http.ResponseWriter, r *http.Request) {
	ctx, id := r.Context(), r.PathValue("space")
	// Shown are the attachments that texts of the window show which are not here.
	var in struct {
		Shown []string `json:"shown"`
	}
	if !localapi.ReadJSON(w, r, &in, true, 1<<20) {
		return
	}
	if _, ok := e.left(w, r); !ok {
		return
	}
	readOnly := e.copies.MayWrite(id)
	if readOnly == nil {
		// One that is not written, since the page is another by now for example, is
		// found below.
		e.commitDrafts(ctx, id)
	}
	// What the server refused, and nothing shows any more, would keep the space here
	// for good: it goes before, not to be sent once more, and after, when it is refused now.
	letGo := func() {
		if err := e.copies.LetRefusedGo(ctx, id, in.Shown...); err != nil {
			e.opt.Logger.Warn("the attachments the server refused could not be looked at", "space", id, "error", err)
		}
	}
	letGo()
	synced := e.copies.SyncNow(ctx, id)
	letGo()
	why, err := e.copies.WouldLose(ctx, id)
	if errors.Is(err, copies.ErrNoCopy) {
		// It went meanwhile, as nothing was unsent or its organization had it
		// removed. There is nothing here to stay with.
		localapi.WriteJSON(w, http.StatusOK, Settled{Settled: true})
		return
	}
	u, ok := e.left(w, r)
	if !ok {
		return
	}
	out := Settled{Settled: synced == nil && err == nil && why == "" && len(u.Items) == 0, Unsent: len(u.Items)}
	if !out.Settled {
		out.Reason = notSettled(synced, cmp.Or(e.copies.MayWrite(id), readOnly), u)
		e.opt.Logger.Info("a space stays with the device", "space", id, "reason", out.Reason, "left", why, "error", errors.Join(synced, err))
	}
	localapi.WriteJSON(w, http.StatusOK, out)
}

// commitDrafts writes the drafts of a space to its files, so that they are sent.
// One that cannot be written stays, and is found by who looks whether something is
// left.
func (e *Engine) commitDrafts(ctx context.Context, id string) {
	if err := e.api.CommitDrafts(ctx, id); err != nil {
		e.opt.Logger.Warn("not every draft could be written to its file", "space", id, "error", err)
	}
}

// notSettled is the reason for a space that is not settled: what the person can
// do something about, or has to wait for.
func notSettled(synced, mayWrite error, u copies.Unsent) string {
	var ro *copies.ReadOnlyError
	var away *copies.Unavailable
	switch {
	case errors.Is(synced, ErrNotNow):
		return ReasonLocked
	case errors.Is(synced, ErrOtherPerson):
		return ReasonOtherPerson
	case errors.Is(synced, copies.ErrPaused):
		return ReasonPaused
	case errors.As(synced, &away) && away.Offline:
		return ReasonOffline
	case errors.As(mayWrite, &ro) && ro.Reason != "":
		return ro.Reason
	case errors.As(synced, &away):
		return ReasonWaiting
	case errors.Is(synced, copies.ErrDiskFull):
		return copies.ReasonSpace
	}
	for _, it := range u.Items {
		if it.Held != "" {
			return ReasonHeld
		}
	}
	if synced != nil && len(u.Items) == 0 {
		return copies.ReasonFailed
	}
	return ReasonUnsent
}
