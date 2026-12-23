package localapi

import (
	"errors"
	"net/http"
	"time"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/space"
)

// The routes of a space's own repository (docs/api.md, "Your own repository
// (--data)"). They have the shapes of the server's "Remote repository" routes
// where there is one, and are answered only by an engine that serves a data
// directory (LocalOptions.Remote). Here the repository is not the truth: the
// space works by itself and syncs with it, merging page by page, so a PUT never
// answers 409 for two histories that both have content.

// remoteRoutes are the routes of a space that can sync.
func (l *Local) remoteRoutes() []localRoute {
	return []localRoute{
		{"GET", "/api/spaces/{space}/remote", localSpace, false, false, false, func(_ *Handlers, c *Call) { l.getRemote(c) }},
		{"PUT", "/api/spaces/{space}/remote", localSpace, false, false, false, func(_ *Handlers, c *Call) { l.putRemote(c) }},
		{"DELETE", "/api/spaces/{space}/remote", localSpace, false, false, false, func(_ *Handlers, c *Call) { l.deleteRemote(c) }},
		{"POST", "/api/spaces/{space}/remote/key", localSpace, false, false, false, func(_ *Handlers, c *Call) { l.postRemoteKey(c) }},
		{"POST", "/api/spaces/{space}/remote/sync", localSpace, false, false, false, func(_ *Handlers, c *Call) { l.postRemoteSync(c) }},
	}
}

// Remote is the body of the remote routes: the server's Remote, with the
// engine's `conflicts` and `result` besides.
type Remote struct {
	URL        string           `json:"url"`
	Branch     string           `json:"branch"`
	Provider   string           `json:"provider"`
	Credential RemoteCredential `json:"credential"`
	// State is ok, offline or error (the engine never pauses a space as
	// rewritten).
	State     string `json:"state"`
	LastSync  string `json:"lastSync,omitempty"`
	Error     string `json:"error"`
	ErrorCode string `json:"errorCode"`
	HostKey   string `json:"hostKey,omitempty"`
	Rewritten any    `json:"rewritten"`
	// Updates is how the space learns of changes on the remote: the engine has
	// no public address for a forge to post to, so it always polls.
	Updates RemoteUpdates `json:"updates"`
	// Conflicts is how many pages and files the last sync that had conflicts
	// kept in two versions; absent when there were none.
	Conflicts int `json:"conflicts,omitempty"`
	// Result is the last sync that moved something or had a conflict, since the
	// space was opened.
	Result *RemoteResult `json:"result,omitempty"`
}

// RemoteUpdates is the `updates` of a remote (docs/api.md, "Push notifications").
type RemoteUpdates struct {
	Mode         string `json:"mode"`
	Via          string `json:"via,omitempty"`
	LastDelivery string `json:"lastDelivery,omitempty"`
	Reason       string `json:"reason,omitempty"`
}

// RemoteCredential is the credential of a remote: never a secret. The engine's
// types are ssh and token only.
type RemoteCredential struct {
	Type        string `json:"type"`
	PublicKey   string `json:"publicKey,omitempty"`
	Fingerprint string `json:"fingerprint,omitempty"`
	Username    string `json:"username,omitempty"`
}

// RemoteResult is a SyncResult in API form.
type RemoteResult struct {
	// State is equal, pushed, pulled or merged.
	State string `json:"state"`
	// At is when the sync ended.
	At      string `json:"at"`
	Pushed  int    `json:"pushed"`
	Pulled  int    `json:"pulled"`
	Changed int    `json:"changed"`
	// ConflictPages is how many pages and files were changed on both sides and
	// kept in both versions.
	ConflictPages int `json:"conflictPages"`
	// Conflicts are the pages (id, path and what, with the conflict copy's id
	// and path); Files the other files, each with the path of its copy.
	Conflicts []RemoteConflict     `json:"conflicts"`
	Files     []RemoteFileConflict `json:"files"`
}

// RemoteConflict is one thing both sides did to a page that could not be combined.
type RemoteConflict struct {
	// Kind is body, header, path or name.
	Kind     string `json:"kind"`
	ID       string `json:"id"`
	Path     string `json:"path"`
	Field    string `json:"field,omitempty"`
	CopyID   string `json:"copyId,omitempty"`
	CopyPath string `json:"copyPath,omitempty"`
}

// RemoteFileConflict is a file that is not a page that both sides changed, or
// that made way for a folder of its name (Path; the file is at CopyPath).
type RemoteFileConflict struct {
	Path     string `json:"path"`
	CopyPath string `json:"copyPath"`
}

func resultOf(r *space.SyncResult, at time.Time) *RemoteResult {
	if r == nil {
		return nil
	}
	out := &RemoteResult{State: string(r.State), At: RFC3339(at), Pushed: r.Pushed, Pulled: r.Pulled, Changed: r.Changed,
		ConflictPages: r.ConflictPages, Conflicts: []RemoteConflict{}, Files: []RemoteFileConflict{}}
	for _, c := range r.Conflicts {
		out.Conflicts = append(out.Conflicts, RemoteConflict{Kind: string(c.Kind), ID: c.ID, Path: c.Path, Field: c.Field, CopyID: c.CopyID, CopyPath: c.CopyPath})
	}
	for _, f := range r.FileConflicts {
		out.Files = append(out.Files, RemoteFileConflict{Path: f.Path, CopyPath: f.CopyPath})
	}
	return out
}

func remoteOf(info spaces.RemoteInfo) Remote {
	out := Remote{URL: info.Config.URL, Branch: info.Config.Branch, Provider: "git", State: info.State, Error: info.Error,
		ErrorCode: info.ErrorCode, HostKey: info.HostKey, Rewritten: nil, Result: resultOf(info.Result, info.At),
		Updates: RemoteUpdates{Mode: "poll", Reason: "no_public_url"}}
	out.Credential = RemoteCredential{Type: info.Config.Credential}
	switch info.Config.Credential {
	case spaces.CredSSH:
		out.Credential.PublicKey, out.Credential.Fingerprint = info.Public, info.Fingerprint
	case spaces.CredToken:
		out.Credential.Username = info.TokenUser
	}
	if !info.LastSync.IsZero() {
		out.LastSync = RFC3339(info.LastSync)
	}
	if info.Result != nil {
		out.Conflicts = info.Result.ConflictPages
	}
	return out
}

// RemoteRequest is the body of PUT …/remote, and the `remote` of POST /api/spaces.
type RemoteRequest struct {
	URL        string `json:"url"`
	Branch     string `json:"branch"`
	Credential struct {
		Type     string `json:"type"`
		Username string `json:"username"`
		Token    string `json:"token"`
	} `json:"credential"`
}

func (r RemoteRequest) connect() spaces.ConnectRequest {
	return spaces.ConnectRequest{URL: r.URL, Branch: r.Branch, Type: r.Credential.Type, Token: r.Credential.Token, Username: r.Credential.Username}
}

// getRemote is GET …/remote: the remote, or 404 for a space that is local.
func (l *Local) getRemote(c *Call) {
	info, ok := l.opt.Remote.Info(c.Space.ID, c.Space.Space)
	if !ok {
		WriteError(c.W, http.StatusNotFound, "not_found", "The space is not connected to a repository.")
		return
	}
	WriteJSON(c.W, http.StatusOK, remoteOf(info))
}

// putRemote is PUT …/remote: connects the space, or changes its repository or
// credential, and syncs once before it answers.
func (l *Local) putRemote(c *Call) {
	var req RemoteRequest
	if !l.h.readJSON(c.W, c.R, &req, false) {
		return
	}
	info, err := l.opt.Remote.Connect(c.R.Context(), c.Space.ID, c.Space.Space, req.connect())
	if err != nil {
		l.remoteFailed(c.W, err)
		return
	}
	WriteJSON(c.W, http.StatusOK, remoteOf(info))
}

// deleteRemote is DELETE …/remote: the space becomes local again.
func (l *Local) deleteRemote(c *Call) {
	if err := l.opt.Remote.Disconnect(c.R.Context(), c.Space.ID, c.Space.Space); err != nil {
		l.remoteFailed(c.W, err)
		return
	}
	c.W.WriteHeader(http.StatusNoContent)
}

// postRemoteKey is POST …/remote/key: makes the space's key (or returns the one
// it has); {"rotate": true} replaces it while no connection uses it.
func (l *Local) postRemoteKey(c *Call) {
	var req struct {
		Rotate bool `json:"rotate"`
	}
	if !l.h.readJSON(c.W, c.R, &req, true) {
		return
	}
	pub, fp, err := l.opt.Remote.Key(c.Space.ID, req.Rotate)
	if err != nil {
		l.remoteFailed(c.W, err)
		return
	}
	WriteJSON(c.W, http.StatusOK, struct {
		PublicKey   string `json:"publicKey"`
		Fingerprint string `json:"fingerprint"`
	}{pub, fp})
}

// postRemoteSync is POST …/remote/sync: syncs now and answers the remote, with
// what the sync did in `result`.
func (l *Local) postRemoteSync(c *Call) {
	info, res, err := l.opt.Remote.SyncNow(c.R.Context(), c.Space.ID, c.Space.Space)
	if err != nil {
		l.remoteFailed(c.W, err)
		return
	}
	out := remoteOf(info)
	// This sync's own result, equal or not.
	out.Result = resultOf(&res, time.Now())
	if res.ConflictPages > 0 {
		out.Conflicts = res.ConflictPages
	}
	WriteJSON(c.W, http.StatusOK, out)
}

// remoteFailed answers an error of the remote routes. A sync's failure keeps
// its own code (its text is the web app's); an offline repository is
// `unavailable`, with what could not be reached in the message.
func (l *Local) remoteFailed(w http.ResponseWriter, err error) {
	var inv *spaces.InvalidError
	var se *space.SyncError
	switch {
	case errors.As(err, &inv):
		WriteError(w, http.StatusBadRequest, "invalid", inv.Msg)
	case errors.Is(err, spaces.ErrNotConnected):
		WriteError(w, http.StatusNotFound, "not_found", "The space is not connected to a repository.")
	case errors.Is(err, spaces.ErrKeyInUse):
		WriteError(w, http.StatusConflict, "conflict", "The space is connected with this key; disconnect it before making a new one.")
	case errors.As(err, &se):
		switch se.Code {
		case space.SyncOffline:
			WriteError(w, http.StatusServiceUnavailable, "unavailable", se.Msg)
		case space.SyncUnrelated:
			WriteError(w, http.StatusConflict, "sync_unrelated", se.Msg)
		case space.SyncAuth:
			WriteError(w, http.StatusConflict, "sync_auth", se.Msg)
		case space.SyncHostKey:
			WriteError(w, http.StatusConflict, "sync_hostkey", se.Msg)
		case space.SyncDirty:
			WriteError(w, http.StatusConflict, "sync_dirty", se.Msg)
		case space.SyncBusy:
			WriteError(w, http.StatusConflict, "sync_busy", se.Msg)
		case space.SyncCase:
			WriteError(w, http.StatusConflict, "sync_case", se.Msg)
		case space.SyncMoved:
			WriteError(w, http.StatusConflict, "sync_moved", se.Msg)
		case space.SyncNoBranch:
			WriteError(w, http.StatusConflict, "sync_nobranch", se.Msg)
		default:
			WriteError(w, http.StatusBadGateway, "sync_failed", se.Msg)
		}
	case errors.Is(err, space.ErrClosed), errors.Is(err, spaces.ErrClosed):
		WriteError(w, http.StatusServiceUnavailable, "unavailable", "The engine is shutting down; try again when it is back.")
	case errors.Is(err, spaces.ErrNotFound):
		WriteError(w, http.StatusNotFound, "not_found", "No such space.")
	default:
		l.h.fail(w, err)
	}
}
