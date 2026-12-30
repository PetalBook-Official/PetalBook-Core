package localapi

import (
	"context"
	"errors"
	"net/http"

	"petalbook.app/core/engine/space"
)

// Attachments no page refers to (docs/api.md, "Attachments no page refers to"):
// the routes of the removal by hand and of the undoing. The listing is in the
// checks (unreferenced_attachment). The rules, the re-check at removal and the
// commit are the space's (engine/space/cleanup.go); these routes read the
// request, ask for the manage permission, tell the space which files drafts
// name, and write the answer.

// AttachmentsObserver is implemented by a Host that has more to do when files
// are removed by hand (the server writes the audit row, attachments_removed:
// count, bytes, commit). It is called after the removal, only when files went,
// with what was removed and the commit that removed them.
type AttachmentsObserver interface {
	AttachmentsRemoved(c *Call, removed []space.AttachmentFile, commit string)
}

// AttachmentsRestorer is implemented by a Host that has more to do when files
// are put back, with what was restored.
type AttachmentsRestorer interface {
	AttachmentsRestored(c *Call, restored []space.AttachmentFile)
}

type attachmentResp struct {
	Path  string `json:"path"`
	Bytes int64  `json:"bytes"`
}

func attachmentsOf(fs []space.AttachmentFile) []attachmentResp {
	out := make([]attachmentResp, len(fs))
	for i, f := range fs {
		out[i] = attachmentResp{f.Path, f.Bytes}
	}
	return out
}

// bindDrafts tells the space where the files that drafts name come from, for
// the checks, the cleanup and its dry run alike. A host without drafts has
// none to tell of.
func (h *Handlers) bindDrafts(c *Call) { h.bindDraftsOf(c.Space.Space, c.Space.ID) }

// bindDraftsOf is bindDrafts for a space known by its id (the automatic
// cleanup has no request).
func (h *Handlers) bindDraftsOf(sp *space.Space, id string) {
	if h.drafts == nil {
		return
	}
	sp.SetAssetRefSource(func(ctx context.Context) ([]string, error) {
		return h.drafts.AssetRefs(ctx, id)
	})
}

func mustManage(c *Call, what string) bool {
	if c.Space.CanManage {
		return true
	}
	WriteError(c.W, http.StatusForbidden, "forbidden", "Only those who manage the space may "+what+".")
	return false
}

// CleanupAttachments is POST …/attachments/cleanup: {"paths": […]} or
// {"all": true}, and "dryRun".
func (h *Handlers) CleanupAttachments(c *Call) {
	if !mustManage(c, "remove its attachments") {
		return
	}
	var req struct {
		Paths  []string `json:"paths"`
		All    bool     `json:"all"`
		DryRun bool     `json:"dryRun"`
	}
	if !h.readJSON(c.W, c.R, &req, false) {
		return
	}
	switch {
	case req.All && len(req.Paths) > 0:
		WriteError(c.W, http.StatusBadRequest, "invalid", "Give paths or all, not both.")
		return
	case !req.All && len(req.Paths) == 0:
		WriteError(c.W, http.StatusBadRequest, "invalid", "Give the paths to remove, or all.")
		return
	case len(req.Paths) > space.MaxCleanupPaths:
		WriteError(c.W, http.StatusBadRequest, "invalid", "At most 1000 files can be removed at once.")
		return
	}
	h.bindDrafts(c)
	res, err := c.Space.Space.RemoveUnreferencedAttachments(c.R.Context(), h.host.Author(c),
		space.CleanupInput{Paths: req.Paths, All: req.All, DryRun: req.DryRun})
	if err != nil {
		h.fail(c.W, err)
		return
	}
	kept := make([]struct {
		Path   string `json:"path"`
		Reason string `json:"reason"`
	}, len(res.Kept))
	for i, k := range res.Kept {
		kept[i].Path, kept[i].Reason = k.Path, k.Reason
	}
	var commit *string
	if res.Commit != "" {
		commit = &res.Commit
	}
	if !req.DryRun && len(res.Removed) > 0 {
		if o, ok := h.host.(AttachmentsObserver); ok {
			o.AttachmentsRemoved(c, res.Removed, res.Commit)
		}
	}
	WriteJSON(c.W, http.StatusOK, struct {
		Removed []attachmentResp `json:"removed"`
		Kept    any              `json:"kept"`
		Commit  *string          `json:"commit"`
		More    bool             `json:"more,omitempty"`
	}{attachmentsOf(res.Removed), kept, commit, res.More})
}

// GetRemovedAttachments is GET …/attachments/removed: what a cleanup removed in
// the last 30 days, newest first.
func (h *Handlers) GetRemovedAttachments(c *Call) {
	if !mustManage(c, "see the attachments that were removed") {
		return
	}
	items, err := c.Space.Space.RemovedAttachments(c.R.Context())
	if err != nil {
		h.fail(c.W, err)
		return
	}
	type item struct {
		Path      string `json:"path"`
		Bytes     int64  `json:"bytes"`
		RemovedAt string `json:"removedAt"`
		RemovedBy string `json:"removedBy"`
		// null where it was removed without one (attachments outside a repository)
		Commit *string `json:"commit"`
	}
	out := make([]item, len(items))
	for i, it := range items {
		out[i] = item{it.Path, it.Bytes, RFC3339(it.RemovedAt), it.RemovedBy, nil}
		if it.Commit != "" {
			out[i].Commit = &it.Commit
		}
	}
	WriteJSON(c.W, http.StatusOK, struct {
		Items []item `json:"items"`
	}{out})
}

// restoreRoom asks for the room the files take once they are back: they count again then,
// as files that are uploaded. A path that was not removed is the restore's to refuse.
func (h *Handlers) restoreRoom(c *Call, paths []string) error {
	items, err := c.Space.Space.RemovedAttachments(c.R.Context())
	if err != nil {
		return err
	}
	want := make(map[string]bool, len(paths))
	for _, p := range paths {
		want[p] = true
	}
	var extra int64
	for _, it := range items { // the newest removal of a path first, which is the one that is undone
		if want[it.Path] {
			extra += it.Bytes
			delete(want, it.Path)
		}
	}
	if extra == 0 {
		return nil
	}
	return h.host.Room(c, extra)
}

// RestoreAttachments is POST …/attachments/restore: {"paths": […]}.
func (h *Handlers) RestoreAttachments(c *Call) {
	if !mustManage(c, "restore its attachments") {
		return
	}
	var req struct {
		Paths []string `json:"paths"`
	}
	if !h.readJSON(c.W, c.R, &req, false) {
		return
	}
	if len(req.Paths) == 0 || len(req.Paths) > space.MaxCleanupPaths {
		WriteError(c.W, http.StatusBadRequest, "invalid", "Give between 1 and 1000 paths to restore.")
		return
	}
	if err := h.restoreRoom(c, req.Paths); err != nil {
		h.fail(c.W, err)
		return
	}
	got, err := c.Space.Space.RestoreAttachments(c.R.Context(), h.host.Author(c), req.Paths)
	switch {
	case errors.Is(err, space.ErrNotFound):
		WriteError(c.W, http.StatusNotFound, "not_found", "A file was not removed from this space in the last 30 days, so it cannot be restored.")
		return
	case errors.Is(err, space.ErrExists):
		WriteError(c.W, http.StatusConflict, "exists", "A file is there again at one of the paths; nothing was restored.")
		return
	case err != nil:
		h.fail(c.W, err)
		return
	}
	if o, ok := h.host.(AttachmentsRestorer); ok {
		o.AttachmentsRestored(c, got)
	}
	WriteJSON(c.W, http.StatusOK, struct {
		Restored []attachmentResp `json:"restored"`
	}{attachmentsOf(got)})
}
