package localapi

import (
	"errors"
	"io/fs"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"petalbook.app/core/client/drafts"
	"petalbook.app/core/engine/filetypes"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/images"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/convert"
)

// CodeOnlineOnly refuses, with 409, what an engine on a phone leaves to the
// server (docs/api.md, "Kept spaces on a device").
const CodeOnlineOnly = "online_only"

// CodeDeviceFull refuses, with 507, a write that the engine's device has no room
// for (docs/api.md, "Errors").
const CodeDeviceFull = "device_full"

// CodeDeviceFilesFull refuses, with 507, a file on a device where those that wait
// to be sent take all the room that attachments may have.
const CodeDeviceFilesFull = "device_files_full"

// NewerMessage goes with 503 newer: a later version of the app made what the request
// needs, and this one leaves it as it is (docs/api.md, "Errors").
const NewerMessage = "A newer version of the app saved what is on this device. Update the app to open it."

// BadQuery is a listing parameter that cannot be used: 400 invalid.
type BadQuery string

func (e BadQuery) Error() string { return string(e) }

// draftConflict is the body of a draft's 409.
func draftConflict(dc *drafts.Conflict) DraftConflictBody {
	var draft *DraftResp
	if dc.Draft != nil {
		draft = ToDraftResp(dc.Draft)
	}
	return DraftConflictBody{Error: "conflict", Message: "The draft on the server is not the one you meant; here is what there is.",
		Draft: draft, Current: ToPage(dc.Current), Committed: ToCommittedResp(dc.Committed)}
}

// Fail answers err: the errors of the engine packages and of this one, each
// with its status and code, and anything else as a 500 that is logged. A host
// answers its own error types first (Host.Fail) and hands the rest here.
//
// The cases are in the order the server's one switch had them in before it
// was split in two; the host's cases, which came first or between these, now
// all come first. No error matches both a case of the host and an earlier case
// here (none of the engine's errors wraps a server error, and the server's
// wrap only their own), so the split answers every error as the one switch did.
// A draft's conflict, which was among the host's cases, came before all of
// these, and still does.
func Fail(w http.ResponseWriter, err error, log *slog.Logger) {
	var (
		inv   *space.InvalidError
		bre   *space.BulkRefusedError
		bq    BadQuery
		ce    *space.ConflictError
		tce   *space.TypeConflictError
		tpce  *space.TemplateConflictError
		tple  *space.TemplateError
		fixe  *space.FixError
		vce   *space.ViewsConflictError
		tce2  *space.TagChangedError
		tee   *space.TagExistsError
		tle   *space.TagTooLargeError
		tve   *space.TagViewsFullError
		pce   *space.PinsConflictError
		ple   *space.PinLimitError
		ue    *space.UnavailableError
		urle  *gitstore.URLError
		hoste *gitstore.HostError
		ftl   *space.FileTooLargeError
		nc    *space.NotCachedError
		kind  *filetypes.NotAllowedError
		other *filetypes.ContentError
		coded *CodedError
		dc    *drafts.Conflict
		itl   images.ErrTooLarge
		ro    interface{ ReadOnly() string } // copies.ReadOnlyError
	)
	switch {
	case errors.As(err, &dc):
		WriteJSON(w, http.StatusConflict, draftConflict(dc))
	case errors.As(err, &itl):
		what, reason := "The image is larger than "+SizeText(itl.Limit)+", the most an image may be.", "bytes"
		if itl.Pixels {
			what, reason = "The image has more than 40 million pixels, the most one may have.", "pixels"
		}
		limit := itl.Limit
		WriteJSON(w, http.StatusRequestEntityTooLarge, ErrorBody{Error: "image_too_large", Message: what, Limit: &limit, Reason: reason})
	case errors.Is(err, images.ErrType):
		WriteError(w, http.StatusUnsupportedMediaType, "image_type", "The image must be a PNG, JPEG, WebP or GIF.")
	case errors.Is(err, images.ErrInvalid):
		WriteError(w, http.StatusUnprocessableEntity, "image_invalid", "The image could not be read.")
	case errors.As(err, &ftl):
		var size int64
		if ftl.Size > 0 {
			size = ftl.Size
		}
		TooLarge(w, ftl.Limit, size, ftl.Name)
	case errors.As(err, &kind):
		TypeNotAllowed(w, kind)
	case errors.As(err, &other):
		WriteJSON(w, http.StatusUnsupportedMediaType, ContentMismatchBody(other))
	case errors.As(err, &nc):
		retry := "60"
		if nc.Fetching {
			retry = "5"
		}
		if nc.RetryAfter > 0 {
			// Whole seconds, rounded up.
			retry = strconv.FormatInt(int64((nc.RetryAfter-1)/time.Second)+1, 10)
		}
		w.Header().Set("Retry-After", retry)
		f := nc.Fetching
		WriteJSON(w, http.StatusServiceUnavailable, ErrorBody{Error: "not_cached", Message: nc.Error(), Fetching: &f})
	case errors.As(err, &coded):
		WriteCoded(w, coded)
	case errors.As(err, &ro):
		WriteError(w, http.StatusForbidden, "no_permission", err.Error())
	case errors.Is(err, space.ErrServerKeeps):
		WriteError(w, http.StatusConflict, CodeOnlineOnly, "This is available when you are online.")
	case errors.Is(err, convert.ErrNewer): // whichever file it was, and also inside an UnavailableError
		WriteError(w, http.StatusServiceUnavailable, "newer", NewerMessage)
	case errors.As(err, &ue):
		WriteError(w, http.StatusServiceUnavailable, "unavailable", ue.Msg)
	case errors.As(err, &urle):
		WriteError(w, http.StatusBadRequest, "invalid", urle.Msg)
	case errors.As(err, &hoste):
		WriteError(w, http.StatusForbidden, "forbidden", hoste.Error())
	case errors.Is(err, space.ErrNoRemote):
		WriteError(w, http.StatusNotFound, "not_found", "This space has no remote repository.")
	case errors.Is(err, space.ErrDiverged):
		WriteError(w, http.StatusConflict, "conflict", "Both the space and the repository have content of their own, and the server will not merge two histories; make a new space for that repository.")
	case errors.Is(err, space.ErrNotTip), errors.Is(err, space.ErrNothingToAccept):
		WriteError(w, http.StatusConflict, "conflict", err.Error())
	case errors.Is(err, space.ErrClosed):
		WriteError(w, http.StatusInternalServerError, "internal", "The server is shutting down; try again when it is back.")
	case errors.Is(err, space.ErrNoVersion):
		WriteError(w, http.StatusNotFound, "not_found", "That commit is not a version of this page.")
	case errors.Is(err, space.ErrNoFolder):
		WriteError(w, http.StatusNotFound, "not_found", "No such folder.")
	case errors.Is(err, space.ErrNotEmpty):
		WriteError(w, http.StatusConflict, "conflict", "The folder holds pages; remove them first, or ask for them to go with it.")
	case errors.Is(err, space.ErrNotFound):
		WriteError(w, http.StatusNotFound, "not_found", "No such page.")
	case errors.Is(err, space.ErrNewerFormat):
		WriteError(w, http.StatusConflict, "page_format_newer", "This page was made by a newer version of PetalBook, and this version cannot change it.")
	case errors.Is(err, space.ErrExists), errors.Is(err, fs.ErrExist):
		WriteError(w, http.StatusConflict, "exists", "It already exists.")
	case errors.As(err, &bre):
		pages := make([]RefusedPage, len(bre.Pages))
		for i, p := range bre.Pages {
			pages[i] = RefusedPage{ID: p.ID, Reason: p.Reason}
		}
		WriteJSON(w, http.StatusUnprocessableEntity, ErrorBody{Error: "invalid", Message: bre.Error(), Pages: pages})
	case errors.As(err, &vce):
		WriteJSON(w, http.StatusConflict, ViewsConflict(vce))
	case errors.As(err, &tce2):
		WriteJSON(w, http.StatusConflict, ErrorBody{Error: "tag_changed", Message: "The tag is on another number of pages than you were shown; here is the number now.", Current: map[string]int{"pages": tce2.Pages}})
	case errors.As(err, &tee):
		WriteJSON(w, http.StatusConflict, ErrorBody{Error: "exists", Message: "A tag with that name exists; say to merge into it.", Current: map[string]int{"pages": tee.Pages}})
	case errors.As(err, &tle):
		WriteJSON(w, http.StatusConflict, ErrorBody{Error: "too_large", Message: "The tag is on more pages than one change may rewrite.", Current: map[string]int{"pages": tle.Pages, "max": tle.Max}})
	case errors.As(err, &tve):
		WriteError(w, http.StatusConflict, "views_full", "The two tags have more saved views together than a tag may have.")
	case errors.As(err, &pce):
		WriteJSON(w, http.StatusConflict, ErrorBody{Error: "conflict", Message: "The pins changed since you opened them; here is how they are now.", Current: ToPins("", pce.Current)})
	case errors.As(err, &ple):
		WriteJSON(w, http.StatusConflict, ErrorBody{Error: "pin_limit", Message: "The folder has as many pinned pages as it may.", Current: map[string]int{"max": ple.Max}})
	case errors.As(err, &fixe):
		WriteJSON(w, http.StatusBadRequest, ErrorBody{Error: fixe.Code, Message: fixe.Msg})
	case errors.As(err, &tple):
		WriteJSON(w, http.StatusBadRequest, ErrorBody{Error: tple.Code, Message: tple.Msg})
	case errors.As(err, &tpce):
		body := ErrorBody{Error: "conflict", Message: "The template changed since you opened it, or is not there; here is how it is now."}
		if tpce.Current != nil {
			body.Current = ToTemplate(*tpce.Current, true)
		}
		WriteJSON(w, http.StatusConflict, body)
	case errors.As(err, &tce):
		body := ErrorBody{Error: "conflict", Message: "The type changed since you opened it, or is not there; here is how it is now."}
		if tce.Current != nil {
			body.Current = ToType(*tce.Current)
		}
		WriteJSON(w, http.StatusConflict, body)
	case errors.As(err, &ce):
		WriteJSON(w, http.StatusConflict, ErrorBody{Error: "conflict",
			Message: "The page changed since you opened it; here is the current version.", Current: ToPage(ce.Current)})
	case errors.As(err, &bq):
		WriteError(w, http.StatusBadRequest, "invalid", bq.Error())
	case errors.As(err, &inv):
		if inv.Code != "" {
			WriteCoded(w, &CodedError{Code: inv.Code, Msg: inv.Msg})
			break
		}
		WriteError(w, http.StatusBadRequest, "invalid", inv.Msg)
	case errors.Is(err, index.ErrInvalidQuery):
		WriteError(w, http.StatusBadRequest, "invalid", strings.TrimPrefix(err.Error(), index.ErrInvalidQuery.Error()+": "))
	default:
		log.Error("request failed", "error", err)
		WriteError(w, http.StatusInternalServerError, "internal", "Something went wrong on the server.")
	}
}
