package phone

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localapi"
	"petalbook.app/core/engine/filetypes"
	"petalbook.app/core/engine/space"
)

// A file comes from the web app in parts: a request has its body in one piece, in
// memory and on Android as text, and a film would not fit. The parts are put
// together in a folder of the engine's; then the route that the file is for answers as
// a server does it, with the file as its body. A file whose parts stop coming is let go.
// The answer is noted beside them for as long, and given again to who did not get it: by
// then the file waits to be sent, and there may be no room for it a second time, or an
// import would be made twice.

const (
	// MaxPart is the most bytes of a file in one request.
	MaxPart = 2 << 20
	// uploadAge is how long a file waits for its next part.
	uploadAge = time.Hour
)

var uploadID = regexp.MustCompile(`^[a-z0-9-]{1,64}$`)

// parts takes files in for an engine.
type parts struct {
	api *localapi.Local
	log *slog.Logger
	// file is where the parts of an upload to a space are put together.
	file func(space, upload string) string
	// may says whether a file of size bytes may be added to a space, with toWrite
	// still to be written for it, or answers the request. name is an attachment's,
	// "" for another file or when it is not said yet. A space that is not here is
	// refused by it, before anything is made of its name.
	may func(ctx context.Context, w http.ResponseWriter, space, name string, size, toWrite int64) bool
	// added is told of the space a file was for (nil for nobody).
	added func(space string)

	mu sync.Mutex // held while a part of a file, or a file, is taken in
}

func (e *Engine) uploads() string { return filepath.Join(e.root, "uploads") }

// upload is the file the parts of an upload are in; "" for a name that is none.
func (p *parts) upload(space, id string) string {
	if !uploadID.MatchString(id) {
		return ""
	}
	return p.file(space, id)
}

// addedExt ends the name of the file that has the answer to an upload that was added.
const addedExt = ".added"

// addedFile is that answer, and what it was to.
type addedFile struct {
	For    string          `json:"for"`
	Answer json.RawMessage `json:"answer"`
}

// mayAdd is copies.MayAdd for a space that is here, or answers the request.
func (e *Engine) mayAdd(ctx context.Context, w http.ResponseWriter, id, name string, size, toWrite int64) bool {
	if _, ok := e.mgr.Get(id); !ok {
		localapi.WriteError(w, http.StatusNotFound, "not_found", "No such space.")
		return false
	}
	err := e.copies.MayAdd(ctx, id, name, size, toWrite)
	var ro *copies.ReadOnlyError
	var large *space.FileTooLargeError
	var kind *filetypes.NotAllowedError
	switch {
	case err == nil:
		return true
	case errors.As(err, &ro):
		localapi.WriteError(w, http.StatusForbidden, "no_permission", err.Error())
	case errors.As(err, &kind):
		localapi.TypeNotAllowed(w, kind)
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

// take answers PUT /api/spaces/{space}/uploads/{upload}: a part of a file. The
// same part again, as after a lost answer, changes nothing.
func (p *parts) take(w http.ResponseWriter, r *http.Request) {
	var in struct {
		At   int64  `json:"at"`
		Size int64  `json:"size"`
		Data []byte `json:"data"`
		// Name is an attachment's, with its first part, so that a type that is
		// not allowed is refused before the rest is sent.
		Name string `json:"name"`
	}
	if !localapi.ReadJSON(w, r, &in, false, MaxPart*4/3+1<<10) {
		return
	}
	n, name := int64(len(in.Data)), p.upload(r.PathValue("space"), r.PathValue("upload"))
	if name == "" || n == 0 || n > MaxPart || in.At < 0 || in.At > in.Size-n {
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "That is no part of a file.")
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	// The parts, and then the file.
	if !p.may(r.Context(), w, r.PathValue("space"), in.Name, in.Size, in.Size-in.At+in.Size) {
		os.Remove(name)
		return
	}
	if in.At == 0 {
		os.Remove(name + addedExt)
	}
	have, err := p.keep(name, in.At, in.Data)
	switch {
	case errors.Is(err, errOtherPart):
		localapi.WriteError(w, http.StatusConflict, "conflict", "The part does not follow what is here of the file.")
	case err != nil:
		os.Remove(name)
		p.api.Fail(w, err)
	default:
		localapi.WriteJSON(w, http.StatusOK, map[string]int64{"have": have})
	}
}

var errOtherPart = errors.New("not the part that is expected")

// keep writes a part, and says how much there is of the file.
func (p *parts) keep(name string, at int64, data []byte) (int64, error) {
	if at == 0 {
		dir := filepath.Dir(name)
		if err := os.MkdirAll(dir, 0o700); err != nil {
			return 0, err
		}
		p.drop(dir, false)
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

// drop deletes the uploads in dir that nobody goes on with. After a start that is all of
// them, but for the answers.
func (p *parts) drop(dir string, start bool) {
	list, err := os.ReadDir(dir)
	if err != nil {
		return // there are none
	}
	for _, f := range list {
		if fi, err := f.Info(); err == nil && (time.Since(fi.ModTime()) > uploadAge || start && !strings.HasSuffix(f.Name(), addedExt)) {
			os.Remove(filepath.Join(dir, f.Name()))
		}
	}
}

// addAsset answers POST /api/spaces/{space}/pages/{id}/assets?name=.
func (p *parts) addAsset(w http.ResponseWriter, r *http.Request) {
	p.add(w, r, r.PathValue("id")+"?"+r.URL.Query().Get("name"), "application/octet-stream", r.URL.Query().Get("name"))
}

// add answers a route that takes a file, whose body names the upload and says how long
// the file is: the route gets the file, of this type. what says which request it is, for
// the same one sent again.
// name is an attachment's, "" for another file.
func (p *parts) add(w http.ResponseWriter, r *http.Request, what, as, name string) {
	var in struct {
		Upload string `json:"upload"`
		Size   int64  `json:"size"`
	}
	if !localapi.ReadJSON(w, r, &in, false, 1<<10) {
		return
	}
	id := r.PathValue("space")
	at := p.upload(id, in.Upload)
	if at == "" || in.Size <= 0 {
		localapi.WriteError(w, http.StatusBadRequest, "invalid", "Say which file it is, and how long.")
		return
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	defer os.Remove(at)
	var was addedFile
	if data, err := os.ReadFile(at + addedExt); err == nil && json.Unmarshal(data, &was) == nil && was.For == what {
		localapi.WriteJSON(w, http.StatusOK, was.Answer)
		return
	}
	if !p.may(r.Context(), w, id, name, in.Size, in.Size) {
		return
	}
	f, err := os.Open(at)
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
		p.api.Fail(w, err)
		return
	}
	whole := r.Clone(r.Context())
	whole.Body, whole.ContentLength = f, in.Size
	whole.Header.Set("Content-Type", as)
	whole.Header.Del(localapi.RequestHeader)
	said := &heard{ResponseWriter: w, status: http.StatusOK}
	p.api.ServeHTTP(said, whole)
	if said.status == http.StatusOK || said.status == http.StatusCreated {
		if data, err := json.Marshal(addedFile{For: what, Answer: said.body.Bytes()}); err == nil {
			err = os.WriteFile(at+addedExt, data, 0o600)
			if err != nil {
				p.log.Warn("the answer to an upload could not be noted", "space", id, "error", err)
			}
		}
	}
	if p.added != nil {
		p.added(id)
	}
	w.WriteHeader(said.status)
	w.Write(said.body.Bytes())
}

// heard keeps an answer back.
type heard struct {
	http.ResponseWriter
	status int
	body   bytes.Buffer
}

func (h *heard) WriteHeader(status int)      { h.status = status }
func (h *heard) Write(b []byte) (int, error) { return h.body.Write(b) }

// inParts is a route of the local pages that takes a file in parts, and no bytes.
func inParts(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if mt, _, _ := mime.ParseMediaType(r.Header.Get("Content-Type")); mt != "application/json" {
			localapi.WriteError(w, http.StatusUnsupportedMediaType, "invalid", "Send the file in parts, and then its upload as application/json.")
			return
		}
		h(w, r)
	}
}

// putIcon answers PUT /api/spaces/{space}/icon of the local pages: an image comes in
// parts, an emoji or the name of an icon as it does everywhere.
func (l *Local) putIcon(w http.ResponseWriter, r *http.Request) {
	data, err := io.ReadAll(io.LimitReader(r.Body, 64<<10)) // more is none of the three
	if err != nil {
		l.api.Fail(w, err)
		return
	}
	r.Body, r.ContentLength = io.NopCloser(bytes.NewReader(data)), int64(len(data))
	var in struct {
		Upload *string `json:"upload"`
	}
	if json.Unmarshal(data, &in) == nil && in.Upload != nil {
		l.files.add(w, r, "icon", "image/png", "") // what it is, its bytes say
	} else {
		l.api.ServeHTTP(w, r)
	}
}
