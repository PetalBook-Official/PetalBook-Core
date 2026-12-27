package phone

import (
	"context"
	"errors"
	"net/http"
	"path/filepath"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/diskuse"
	"petalbook.app/core/client/localapi"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/space"
)

// How much room the kept spaces take (docs/api.md, "The room a device gives"), and the
// removal of the attachments that were fetched. A space itself is removed by
// Engine.Drop, which looks whether anything is only here; nothing of this file does
// more than ask the cache to let go of what the server has too.

// meter measures the kept spaces. beside are the folders with what is only here.
func (e *Engine) meter(ctx context.Context, lay spaces.Layout, beside func(id string) []string) *diskuse.Meter {
	var base []diskuse.Folder
	for _, name := range []string{"local.db", "local.db-wal", "local.db-shm"} {
		base = append(base, diskuse.Folder{Path: filepath.Join(e.root, name)})
	}
	return diskuse.New(ctx, diskuse.Options{Store: e.state, Logger: e.opt.Logger, Base: append(base, diskuse.Folder{Path: e.uploads(), FilesOnly: true}),
		Busy: func() bool { return e.copies.Paused() || e.copies.Making() },
		Spaces: func() (ids []string) {
			for _, c := range e.copies.List() {
				if c.State != copies.StateMaking && c.State != copies.StateRemoving {
					ids = append(ids, c.ID)
				}
			}
			return ids
		},
		Parts: func(id string) diskuse.Parts {
			root := lay.Root(spaces.Entry{ID: id})
			// In a copy without Git only an attachment that is not sent is in its folder.
			only := []diskuse.Folder{{Path: filepath.Join(root, space.AssetsDir), FilesOnly: true}}
			for _, dir := range beside(id) {
				only = append(only, diskuse.Folder{Path: dir, FilesOnly: true})
			}
			return diskuse.Parts{Bytes: []diskuse.Folder{{Path: root, Skip: []string{space.AssetsDir}}, {Path: lay.StateDir(id)}}, OnlyHere: only}
		}})
}

// storage answers GET /api/storage.
func (e *Engine) storage(w http.ResponseWriter, _ *http.Request) {
	rep := e.room.Look()
	files, _ := e.copies.Attachments(e.account)
	out := localapi.Storage{Measuring: rep.Measuring, Base: rep.Base, Device: localapi.DeviceOf(e.root, e.opt.FreeDisk), Spaces: []localapi.StorageSpace{},
		Attachments: &localapi.StorageAttachments{Bytes: files.Bytes, Removable: files.Removable, Limit: files.Limit, KeepDays: files.KeepDays}}
	for _, c := range e.copies.List() {
		n := files.Spaces[c.Space]
		sp := localapi.StorageSpace{Space: c.ID, Attachments: &n}
		size, ok := rep.Spaces[c.ID]
		if ok {
			sp.Bytes, sp.OnlyHere = &size.Bytes, &size.OnlyHere
		}
		out.Add(sp, size.At)
	}
	localapi.WriteJSON(w, http.StatusOK, out)
}

// Freed is the answer to DELETE /api/storage/attachments.
type Freed struct {
	Freed int64 `json:"freed"`
	Kept  int64 `json:"kept"`
}

// clearAttachments answers it.
func (e *Engine) clearAttachments(w http.ResponseWriter, r *http.Request) {
	freed, kept, err := e.copies.RemoveAttachments(r.Context(), e.account)
	if err != nil {
		e.notRemoved(w, r, err)
		return
	}
	localapi.WriteJSON(w, http.StatusOK, Freed{freed, kept})
}

func (e *Engine) notRemoved(w http.ResponseWriter, r *http.Request, err error) {
	if errors.Is(err, copies.ErrPaused) || errors.Is(err, copies.ErrNoAccount) || r.Context().Err() != nil {
		localapi.WriteError(w, http.StatusServiceUnavailable, ReasonPaused, "The app is in the background or is being closed. Nothing more is removed now.")
		return
	}
	e.opt.Logger.Error("the downloaded attachments could not be removed", "error", err)
	localapi.WriteError(w, http.StatusInternalServerError, "internal", "The downloaded attachments could not all be removed.")
}

// Limited is the answer to PUT /api/storage/attachments: what holds now, and what is free
// by it.
type Limited struct {
	Limit    int64 `json:"limit"`
	KeepDays int   `json:"keepDays"`
	Freed
}

// limitAttachments answers it.
func (e *Engine) limitAttachments(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Limit    *int64 `json:"limit"`
		KeepDays *int   `json:"keepDays"`
	}
	if !localapi.ReadJSON(w, r, &in, false, 1<<10) {
		return
	}
	freed, now, err := e.copies.LimitAttachments(r.Context(), e.account, in.Limit, in.KeepDays)
	switch {
	case errors.Is(err, copies.ErrAttachmentChoice):
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "The limit is 0 or at least 100 MiB in bytes, and the days are from 0 to 3650.")
	case err != nil:
		e.notRemoved(w, r, err)
	default:
		localapi.WriteJSON(w, http.StatusOK, Limited{now.Limit, now.KeepDays, Freed{freed, now.Bytes}})
	}
}
