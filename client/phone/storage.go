package phone

import (
	"context"
	"errors"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/diskuse"
	"petalbook.app/core/client/localapi"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/space"
)

// How much room the kept spaces take (docs/api.md, "The room a device gives"), and the
// removal of the attachments that were fetched. A space itself is removed by
// Engine.Drop, which looks whether anything is only here; nothing of this file does
// more than ask the cache to let go of what the server has too. The folders that
// other accounts left beside this one are counted too, and one is deleted when the
// person asks for it, with what was not sent.

// otherPrefix begins the id under which the folder of another account is measured.
// No space's id has a "/".
const otherPrefix = "account/"

// otherAccounts are the ids of the accounts that have a folder beside this one. A
// folder that is marked is only to be deleted, and one that was renamed is no
// account's: neither is listed. No file of theirs is opened.
func (e *Engine) otherAccounts() []string {
	out := []string{}
	dir := filepath.Dir(e.root)
	list, err := os.ReadDir(dir)
	if err != nil {
		e.opt.Logger.Warn("the folders of other accounts cannot be listed", "error", err)
		return out
	}
	for _, d := range list {
		// (A link is no folder here.)
		if !d.IsDir() || d.Name() == e.account || !isAccountID(d.Name()) {
			continue
		}
		if _, err := os.Lstat(filepath.Join(dir, d.Name(), markName)); errors.Is(err, fs.ErrNotExist) {
			out = append(out, d.Name())
		}
	}
	return out
}

// removeEntry is os.Remove, but for a test.
var removeEntry = os.Remove

// removeUntil removes the folder dir, one file at a time, and ends early with ctx.
// freed is what those that went took. Whatever does not go by itself is left to
// removeTree, which cannot be ended.
func removeUntil(ctx context.Context, dir string) (freed int64, err error) {
	var remove func(path string, isDir bool)
	remove = func(path string, isDir bool) {
		if isDir {
			list, _ := os.ReadDir(path) // what cannot be read is removeTree's
			for _, d := range list {
				if ctx.Err() != nil {
					return
				}
				remove(filepath.Join(path, d.Name()), d.IsDir())
			}
		}
		if ctx.Err() != nil {
			return
		}
		n, _ := diskuse.Measure(context.WithoutCancel(ctx), []diskuse.Folder{{Path: path}})
		if removeEntry(path) == nil {
			freed += n
		}
	}
	remove(dir, true)
	if err := ctx.Err(); err != nil {
		return freed, err
	}
	return freed, removeTree(dir)
}

// measuresOther, a test's, is told that a walk of another account's folder begins.
var measuresOther = func(id string) {}

// isAccountID says whether name has the form of copies.AccountID.
func isAccountID(name string) bool {
	return len(name) == 16 && strings.Trim(name, "0123456789abcdef") == ""
}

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
			for _, id := range e.otherAccounts() {
				ids = append(ids, otherPrefix+id)
			}
			return ids
		},
		Parts: func(id string) diskuse.Parts {
			if other, ok := strings.CutPrefix(id, otherPrefix); ok {
				measuresOther(other)
				dir := filepath.Join(filepath.Dir(e.root), other)
				if _, err := os.Lstat(filepath.Join(dir, markName)); err == nil {
					return diskuse.Parts{} // it is being deleted
				}
				return diskuse.Parts{Bytes: []diskuse.Folder{{Path: dir}}}
			}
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
	out.Others = []localapi.StorageOther{}
	for _, id := range e.otherAccounts() {
		o := localapi.StorageOther{ID: id}
		if size, ok := rep.Spaces[otherPrefix+id]; ok {
			o.Bytes = &size.Bytes
		}
		out.Others = append(out.Others, o)
	}
	localapi.WriteJSON(w, http.StatusOK, out)
}

// FreedOther is the answer to DELETE /api/storage/others/{id}.
type FreedOther struct {
	Freed int64 `json:"freed"`
}

// deleteOther answers DELETE /api/storage/others/{id}. What that account has not
// sent is lost, so the request has to say so. A close of the engine does not wait
// for it: before the folder is marked nothing is removed, and once it has its
// other name what is left is the next open's.
func (e *Engine) deleteOther(w http.ResponseWriter, r *http.Request) {
	paused := func() {
		localapi.WriteError(w, http.StatusServiceUnavailable, ReasonPaused, "The app is in the background or is being closed. Nothing is removed now.")
	}
	if r.URL.Query().Get("unsent") != "delete" {
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "Say that what is not sent is to be deleted.")
		return
	}
	if e.copies.Paused() {
		paused()
		return
	}
	// Only an id that the list gives: no path, and never the own folder.
	id := r.PathValue("id")
	listed := func() bool {
		if slices.Contains(e.otherAccounts(), id) {
			return true
		}
		localapi.WriteError(w, http.StatusNotFound, "not_found", "No such content.")
		return false
	}
	if !listed() {
		return
	}
	root := filepath.Join(filepath.Dir(e.root), id)
	if !claim(root) {
		localapi.WriteError(w, http.StatusConflict, "conflict", "This content is in use.")
		return
	}
	defer release(root)
	if !listed() { // signed out before it was claimed
		return
	}
	// ctx ends with the engine too: the request itself does not at once (handle).
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	defer context.AfterFunc(e.stop, cancel)()
	key := otherPrefix + id
	e.room.Stop(key)
	size, known := e.room.Look().Spaces[key]
	if !known {
		n, err := diskuse.Measure(ctx, []diskuse.Folder{{Path: root}})
		if ctx.Err() == nil && err != nil {
			e.opt.Logger.Warn("how much room another account takes could not be measured", "error", err)
		}
		size.Bytes = n
	}
	if ctx.Err() != nil || e.stop.Err() != nil {
		paused()
		return
	}
	failed := func(err error) {
		e.opt.Logger.Error("what another account left could not be removed", "error", err)
		localapi.WriteError(w, http.StatusInternalServerError, "internal", "This content could not be removed.")
	}
	if err := markGone(root); err != nil {
		failed(err)
		return
	}
	// Again: a round that began before the mark may walk it, and on Windows what
	// is open is not renamed. A later one finds the mark (meter).
	e.room.Stop(key)
	step("held")
	away, err := setAside(root)
	if away == "" {
		failed(err)
		return
	}
	freed := int64(0)
	if err == nil {
		freed, err = removeUntil(e.stop, away)
	}
	switch {
	case err == nil:
		freed = size.Bytes
	case e.stop.Err() != nil:
		// Closing: what went was counted, and nothing is walked to know it.
		freed = min(freed, size.Bytes)
	default:
		// Renamed, so it is nobody's, and the next open deletes the rest.
		e.opt.Logger.Warn("not all files that another account left could be deleted; the next start tries again", "error", err)
		rest, err := diskuse.Measure(context.WithoutCancel(r.Context()), []diskuse.Folder{{Path: away}})
		if err != nil {
			e.opt.Logger.Warn("how much is left of another account could not be measured", "error", err)
		}
		freed = max(size.Bytes-rest, 0)
	}
	e.room.Forget(key)
	localapi.WriteJSON(w, http.StatusOK, FreedOther{freed})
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
