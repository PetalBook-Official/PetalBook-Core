package localapi

import (
	"context"
	"errors"
	"net/http"
	"time"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/space"
)

// The routes that make, rename and remove spaces: the engine's own, answered
// only by an engine that serves a data directory with several spaces
// (LocalOptions.Manage). They are not the server's routes of accounts mode,
// though they take the same bodies where the server has a route of the name.

// manageRoutes are the routes of a multi-space engine, which take the place
// of the 404 absentRoutes gives POST /api/spaces.
func (l *Local) manageRoutes() []localRoute {
	return []localRoute{
		{"POST", "/api/spaces", localPerson, false, false, false, func(_ *Handlers, c *Call) { l.createSpace(c) }},
		{"PATCH", "/api/spaces/{space}", localPerson, false, false, false, func(_ *Handlers, c *Call) { l.patchSpace(c) }},
		{"DELETE", "/api/spaces/{space}", localPerson, false, false, false, func(_ *Handlers, c *Call) { l.deleteSpace(c) }},
	}
}

// spaceOf is the Space the API lists for a registry entry.
func (l *Local) spaceOf(e spaces.Entry) Space {
	s := Space{ID: e.ID, Name: e.Name, Role: "owner", Permissions: localSpacePermissions, Personal: e.Personal,
		Sync: e.Sync, Inbox: e.Inbox, DirectRole: "owner", CanExport: true}
	if l.opt.KnownAttachmentTypes != nil {
		s.AttachmentTypes = l.opt.KnownAttachmentTypes(e.ID)
	}
	if e.PinnedAt != 0 {
		// Milliseconds: the order of pins made in one second.
		at := time.UnixMilli(e.PinnedAt).UTC().Format("2006-01-02T15:04:05.000Z")
		s.Pinned, s.PinnedAt = true, &at
	}
	if !e.VisitedAt.IsZero() {
		at := RFC3339(e.VisitedAt)
		s.VisitedAt = &at
	}
	if l.opt.Manage != nil {
		root := l.opt.Manage.Root(e)
		if !l.opt.Manage.Sealed() {
			s.Path = root
		}
		s.Managed = l.opt.Manage.Layout().Managed(e)
		s.Icon = SpaceIconOf(e.ID, space.IconAt(root))
	} else if l.opt.Space != nil && e.ID == LocalSpaceID {
		s.Icon = SpaceIconOf(e.ID, l.opt.Space.Icon())
	}
	return s
}

// pinRouteTable are the routes that pin and unpin a space for the person. A
// space of the engine is not opened for them: they read nothing of it.
var pinRouteTable = []localRoute{
	{"PUT", "/api/spaces/{space}/pin", localSpaceEntry, false, false, false, nil},
	{"DELETE", "/api/spaces/{space}/pin", localSpaceEntry, false, false, false, nil},
}

// pinRoutes are pinRouteTable with their handlers. An engine of one space
// (--space) has nothing to pin: it answers them as a route it does not have.
func (l *Local) pinRoutes() []localRoute {
	out := make([]localRoute, len(pinRouteTable))
	for i, rt := range pinRouteTable {
		pin := rt.method == "PUT"
		rt.h = func(_ *Handlers, c *Call) { l.pinSpace(c, pin) }
		out[i] = rt
	}
	return out
}

// pinSpace is PUT and DELETE /api/spaces/{space}/pin.
func (l *Local) pinSpace(c *Call, pin bool) {
	p, ok := l.spaces.(spaces.Pinner)
	if !ok {
		WriteError(c.W, http.StatusNotFound, "not_found", "No such endpoint.")
		return
	}
	id := c.R.PathValue("space")
	var err error
	if pin {
		err = p.Pin(c.R.Context(), id)
	} else {
		err = p.Unpin(c.R.Context(), id)
	}
	switch {
	case err == nil:
		c.W.WriteHeader(http.StatusNoContent)
	case errors.Is(err, spaces.ErrPinLimit):
		WriteJSON(c.W, http.StatusConflict, ErrorBody{Error: "pin_limit", Message: "As many spaces are pinned as may be; unpin one first.",
			Current: map[string]int{"max": spaces.MaxPinned}})
	default:
		l.manageFailed(c.W, err)
	}
}

// flushVisits writes the visits noted in memory, every minute and once more
// when the engine stops.
func (l *Local) flushVisits(ctx context.Context) {
	p, ok := l.spaces.(spaces.Pinner)
	if !ok {
		return
	}
	t := time.NewTicker(visitFlushEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			if err := p.FlushVisits(context.WithoutCancel(ctx)); err != nil {
				l.opt.Logger.Warn("writing the visits of the spaces", "err", err)
			}
			return
		case <-t.C:
			if err := p.FlushVisits(ctx); err != nil && ctx.Err() == nil {
				l.opt.Logger.Warn("writing the visits of the spaces", "err", err)
			}
		}
	}
}

// visitFlushEvery is how often the visits noted in memory are written.
const visitFlushEvery = time.Minute

// createSpace is POST /api/spaces: {name, inbox?} makes a space of its own in
// the data directory; {path, name?, inbox?} makes an existing folder one.
func (l *Local) createSpace(c *Call) {
	var req struct {
		Name  string `json:"name"`
		Inbox string `json:"inbox"`
		Path  string `json:"path"`
		// Remote joins an existing repository: it is cloned into the new space.
		Remote *RemoteRequest `json:"remote"`
	}
	if !l.h.readJSON(c.W, c.R, &req, false) {
		return
	}
	var e spaces.Entry
	var err error
	switch {
	case req.Remote != nil && req.Path != "":
		WriteError(c.W, http.StatusBadRequest, "invalid", "A space is made of a folder or of a repository, not both.")
		return
	case req.Remote != nil && l.opt.Remote == nil:
		WriteError(c.W, http.StatusBadRequest, "invalid", "This engine does not sync spaces with a repository.")
		return
	case req.Remote != nil:
		e, err = l.opt.Remote.Join(c.R.Context(), req.Name, req.Inbox, req.Remote.connect())
		if err != nil {
			l.remoteFailed(c.W, err)
			return
		}
	case req.Path != "" && l.opt.Manage.Sealed():
		WriteError(c.W, http.StatusBadRequest, "invalid", "This engine keeps its spaces in folders of its own only.")
		return
	case req.Path != "":
		e, err = l.opt.Manage.Adopt(c.R.Context(), req.Path, req.Name, req.Inbox)
	default:
		e, err = l.opt.Manage.Create(c.R.Context(), req.Name, req.Inbox)
	}
	if err != nil {
		l.manageFailed(c.W, err)
		return
	}
	WriteJSON(c.W, http.StatusCreated, l.spaceOf(e))
}

// patchSpace is PATCH /api/spaces/{space}: {name?, inbox?}, at least one.
func (l *Local) patchSpace(c *Call) {
	var req struct {
		Name  *string `json:"name"`
		Inbox *string `json:"inbox"`
	}
	if !l.h.readJSON(c.W, c.R, &req, false) {
		return
	}
	if req.Name == nil && req.Inbox == nil {
		WriteError(c.W, http.StatusBadRequest, "invalid", "Give a name, an inbox, or both.")
		return
	}
	e, err := l.opt.Manage.Update(c.R.Context(), c.R.PathValue("space"), req.Name, req.Inbox)
	if err != nil {
		l.manageFailed(c.W, err)
		return
	}
	WriteJSON(c.W, http.StatusOK, l.spaceOf(e))
}

// deleteSpace is DELETE /api/spaces/{space}: the space is forgotten and its
// folder stays; ?files=delete deletes the folder too, for one the engine made.
// Where nobody can get at the folders (spaces.ServiceOptions.Sealed) it always goes.
func (l *Local) deleteSpace(c *Call) {
	deleteFiles := false
	switch c.R.URL.Query().Get("files") {
	case "":
	case "delete":
		deleteFiles = true
	default:
		WriteError(c.W, http.StatusBadRequest, "invalid", "files must be delete, or left out.")
		return
	}
	id := c.R.PathValue("space")
	l.leaves(id)
	if _, err := l.opt.Manage.Remove(c.R.Context(), id, deleteFiles); err != nil {
		l.stays(id)
		l.manageFailed(c.W, err)
		return
	}
	c.W.WriteHeader(http.StatusNoContent)
}

// manageFailed answers an error of the space service.
func (l *Local) manageFailed(w http.ResponseWriter, err error) {
	var inv *spaces.InvalidError
	switch {
	case errors.As(err, &inv):
		WriteError(w, http.StatusBadRequest, "invalid", inv.Msg)
	case errors.Is(err, spaces.ErrNotFound):
		WriteError(w, http.StatusNotFound, "not_found", "No such space.")
	case errors.Is(err, spaces.ErrPathTaken):
		WriteError(w, http.StatusConflict, "exists", "Another space is kept in that folder.")
	case errors.Is(err, spaces.ErrInUse):
		WriteError(w, http.StatusConflict, "in_use", "The space is in use; try again in a moment.")
	case errors.Is(err, spaces.ErrExternalPath):
		WriteError(w, http.StatusConflict, "external_path", "The space is kept in a folder of yours, not one the engine made; its files are left for you to delete.")
	default:
		l.acquireFailed(w, err)
	}
}
