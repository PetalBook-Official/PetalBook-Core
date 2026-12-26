package phone

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localapi"
	"petalbook.app/core/engine/space"
)

// A file comes from the web app in parts: a request has its body in one piece, in
// memory and on Android as text, and a film would not fit. The parts are put
// together in a folder of the account; then the file is added to its page as a
// server does it. A file whose parts stop coming is let go.

const (
	// MaxPart is the most bytes of a file in one request.
	MaxPart = 2 << 20
	// uploadAge is how long a file waits for its next part.
	uploadAge = time.Hour
)

var uploadID = regexp.MustCompile(`^[a-z0-9-]{1,64}$`)

func (e *Engine) uploads() string { return filepath.Join(e.root, "uploads") }

// upload is the file the parts of an upload are in; "" for a name that is none.
func (e *Engine) upload(space, id string) string {
	if !uploadID.MatchString(id) {
		return ""
	}
	return filepath.Join(e.uploads(), space+"-"+id)
}

// mayAdd is copies.MayAdd for a space that is here, or answers the request.
func (e *Engine) mayAdd(ctx context.Context, w http.ResponseWriter, id string, size, toWrite int64) bool {
	if _, ok := e.mgr.Get(id); !ok {
		localapi.WriteError(w, http.StatusNotFound, "not_found", "No such space.")
		return false
	}
	err := e.copies.MayAdd(ctx, id, "", size, toWrite)
	var ro *copies.ReadOnlyError
	var large *space.FileTooLargeError
	switch {
	case err == nil:
		return true
	case errors.As(err, &ro):
		localapi.WriteError(w, http.StatusForbidden, "no_permission", err.Error())
	case errors.As(err, &large):
		localapi.TooLarge(w, large.Limit, size, "")
	case errors.Is(err, copies.ErrDiskFull):
		localapi.WriteError(w, http.StatusInsufficientStorage, localapi.CodeDeviceFull, "This device has no room left.")
	case errors.Is(err, copies.ErrFilesFull):
		localapi.WriteError(w, http.StatusInsufficientStorage, localapi.CodeDeviceFilesFull, "The files that wait to be sent take all the room for attachments on this device.")
	default:
		localapi.WriteError(w, http.StatusNotFound, "not_found", "No such space.")
	}
	return false
}

// takePart answers PUT /api/spaces/{space}/uploads/{upload}: a part of a file. The
// same part again, as after a lost answer, changes nothing.
func (e *Engine) takePart(w http.ResponseWriter, r *http.Request) {
	var in struct {
		At   int64  `json:"at"`
		Size int64  `json:"size"`
		Data []byte `json:"data"`
	}
	if !localapi.ReadJSON(w, r, &in, false, MaxPart*4/3+1<<10) {
		return
	}
	n, name := int64(len(in.Data)), e.upload(r.PathValue("space"), r.PathValue("upload"))
	if name == "" || n == 0 || n > MaxPart || in.At < 0 || in.At > in.Size-n {
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "That is no part of a file.")
		return
	}
	e.files.Lock()
	defer e.files.Unlock()
	// The parts, and then the file.
	if !e.mayAdd(r.Context(), w, r.PathValue("space"), in.Size, in.Size-in.At+in.Size) {
		os.Remove(name)
		return
	}
	have, err := e.keepPart(name, in.At, in.Data)
	switch {
	case errors.Is(err, errOtherPart):
		localapi.WriteError(w, http.StatusConflict, "conflict", "The part does not follow what is here of the file.")
	case err != nil:
		os.Remove(name)
		e.api.Fail(w, err)
	default:
		localapi.WriteJSON(w, http.StatusOK, map[string]int64{"have": have})
	}
}

var errOtherPart = errors.New("not the part that is expected")

// keepPart writes a part, and says how much there is of the file.
func (e *Engine) keepPart(name string, at int64, data []byte) (int64, error) {
	if at == 0 {
		if err := os.MkdirAll(e.uploads(), 0o700); err != nil {
			return 0, err
		}
		if list, err := os.ReadDir(e.uploads()); err == nil {
			for _, f := range list {
				if fi, err := f.Info(); err == nil && time.Since(fi.ModTime()) > uploadAge {
					os.Remove(filepath.Join(e.uploads(), f.Name()))
				}
			}
		}
	}
	flags := os.O_RDWR
	if at == 0 {
		flags |= os.O_CREATE
	}
	f, err := os.OpenFile(name, flags, 0o600)
	if errors.Is(err, fs.ErrNotExist) {
		return 0, errOtherPart
	} else if err != nil {
		return 0, err
	}
	defer f.Close()
	fi, err := f.Stat()
	if err != nil {
		return 0, err
	}
	have, end := fi.Size(), at+int64(len(data))
	switch {
	case have == at:
		if _, err := f.WriteAt(data, at); err != nil {
			return 0, err
		}
		return end, nil
	case have >= end:
		was := make([]byte, len(data))
		if _, err := f.ReadAt(was, at); err != nil && err != io.EOF {
			return 0, err
		}
		if bytes.Equal(was, data) {
			return have, nil
		}
	}
	return 0, errOtherPart
}

// addFile answers POST /api/spaces/{space}/pages/{id}/assets?name=, whose body
// names the upload and says how long the file is.
func (e *Engine) addFile(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Upload string `json:"upload"`
		Size   int64  `json:"size"`
	}
	if !localapi.ReadJSON(w, r, &in, false, 1<<10) {
		return
	}
	id := r.PathValue("space")
	name := e.upload(id, in.Upload)
	if name == "" || in.Size <= 0 {
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "Say which file it is, and how long.")
		return
	}
	e.files.Lock()
	defer e.files.Unlock()
	defer os.Remove(name)
	if !e.mayAdd(r.Context(), w, id, in.Size, in.Size) {
		return
	}
	f, err := os.Open(name)
	if err == nil {
		defer f.Close()
		var fi fs.FileInfo
		if fi, err = f.Stat(); err == nil && fi.Size() != in.Size {
			err = fmt.Errorf("%w: %d bytes of %d", fs.ErrNotExist, fi.Size(), in.Size)
		}
	}
	if errors.Is(err, fs.ErrNotExist) {
		localapi.WriteError(w, http.StatusConflict, "conflict", "The file is not here whole: send it again.")
		return
	} else if err != nil {
		e.api.Fail(w, err)
		return
	}
	whole := r.Clone(r.Context())
	whole.Body, whole.ContentLength = f, in.Size
	whole.Header.Set("Content-Type", "application/octet-stream")
	// Asked again, it is added again, which changes nothing.
	whole.Header.Del(localapi.RequestHeader)
	e.api.ServeHTTP(w, whole)
	e.copies.Recount(id)
}
