package localapi

import (
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"strconv"
	"strings"

	"petalbook.app/core/engine/space"
)

// A file of an attachment repository that the backend passes through without
// storing it (space.AssetPasser): the bytes go out as they arrive, so
// http.ServeContent, which needs the whole file to seek in, is not used.

// Passing is a file that ServePassed is asked for.
type Passing struct {
	From space.AssetPasser
	Rel  string // below assets/, as From takes it
	// ID is the id of the file's contents when it is known before asking
	// From, "" when it is not.
	ID string
	// Headers sets the caller's headers of an answer: what kind of file it
	// is and how it may be cached. It is called once, just before the status
	// is written: 200 or 206 (the file), 304, 412 (a precondition: caching
	// headers only) or 416. ETag, Accept-Ranges, Content-Length and
	// Content-Range are not its business.
	Headers func(h http.Header, status int)
	// Report, when set, is told what From answered when it failed, as it
	// was: for a log, or a repository's state. Not of a request that ended.
	Report func(error)
}

// ServePassed answers a GET or HEAD of a file that From passes through:
// If-Match, If-None-Match and If-Range against the content id, one byte range,
// and the file as it arrives. w is the writer the bytes go through, paced and
// counted as the caller wants them; the caller has checked who may read.
//
// nil: the request is answered. An error: nothing was written and no header
// was set, and the answer is the caller's: space.ErrNotPassed (read the file
// the other way), space.ErrNotFound, *space.NotCachedError or
// *space.UnavailableError, none of them wrapping what From met.
//
// It panics with http.ErrAbortHandler, which the caller must let through, when
// the request ends before an answer, and when the file fails after its first
// byte went out: the connection is cut, so that what arrived is not taken for
// the whole.
func ServePassed(w http.ResponseWriter, r *http.Request, p Passing) error {
	// The context ends with the answer, and when the reader leaves.
	ctx, cancel := context.WithCancel(r.Context())
	defer cancel()
	// The rules of RFC 9110: preconditions first; one range; If-Range is
	// compared strongly.
	want, ranged := parseRange(r.Header.Get("Range"))
	ifRange := r.Header.Get("If-Range")
	stale := func(id string) bool { return ranged && ifRange != "" && ifRange != `"`+id+`"` }
	whole := func() { want, ranged = space.AssetRange{}, false }
	answer := func(status int, id string) {
		if status != http.StatusRequestedRangeNotSatisfiable {
			w.Header().Set("ETag", `"`+id+`"`)
		}
		p.Headers(w.Header(), status)
		w.WriteHeader(status)
	}
	// precondition answers 412 or 304 when the request asks for it.
	precondition := func(id string) bool {
		if m := r.Header.Get("If-Match"); m != "" && !match(m, id) {
			answer(http.StatusPreconditionFailed, id)
			return true
		}
		if NoneMatch(r.Header.Get("If-None-Match"), id) {
			answer(http.StatusNotModified, id)
			return true
		}
		return false
	}
	// fail is the error of anything before the first byte.
	fail := func(err error) error {
		if errors.Is(err, space.ErrNotPassed) {
			return space.ErrNotPassed
		}
		if r.Context().Err() != nil {
			panic(http.ErrAbortHandler)
		}
		if p.Report != nil && !errors.Is(err, space.ErrNotFound) {
			p.Report(err)
		}
		return passError(err)
	}
	if p.ID != "" {
		if precondition(p.ID) {
			return nil
		}
		// Ask for the whole file at once, not for a part to throw away.
		if stale(p.ID) {
			whole()
		}
	}

	head := r.Method == http.MethodHead
	var (
		part *space.AssetPart
		info space.AssetInfo
	)
	release := func() {
		if part != nil {
			part.Body.Close()
			part = nil
		}
	}
	defer release()
	for {
		var err error
		var outside *space.AssetRangeError
		if head {
			info, err = p.From.StatPart(ctx, p.Rel)
		} else if part, err = p.From.OpenPart(ctx, p.Rel, want); err == nil {
			info = space.AssetInfo{ID: part.ID, Size: part.Size}
		}
		if errors.As(err, &outside) {
			info = space.AssetInfo{ID: outside.ID, Size: outside.Size}
		} else if err != nil {
			return fail(err)
		}
		// The id may not have been known before asking, or have changed.
		if precondition(info.ID) {
			return nil
		}
		if stale(info.ID) {
			whole()
			if !head {
				// Closed before the next: a reader holds one at a time.
				release()
				continue
			}
		}
		if outside != nil {
			rangeNotSatisfiable(w, p, outside.Size)
			return nil
		}
		break
	}

	var start, length int64
	if head {
		var ok bool
		if start, length, ok = want.Resolve(info.Size); !ok {
			rangeNotSatisfiable(w, p, info.Size)
			return nil
		}
	} else {
		start, length = part.Start, part.Length
	}
	if info.Size < 0 || start < 0 || length < 0 || start > info.Size-length {
		return fail(fmt.Errorf("attachment passed through: bytes %d+%d of %d", start, length, info.Size))
	}

	var body *exactReader
	var buf []byte // the only one, whatever the size of the file
	got := 0
	if !head {
		// The first piece is read before the status is written, so that a
		// failure up to here is answered like any other.
		body = &exactReader{r: part.Body, left: length}
		buf = make([]byte, 32<<10)
		var err error
		for got == 0 && err == nil {
			got, err = body.Read(buf)
		}
		if err != nil && (err != io.EOF || int64(got) != length) {
			return fail(err)
		}
	}

	hdr := w.Header()
	hdr.Set("Accept-Ranges", "bytes")
	hdr.Set("Content-Length", strconv.FormatInt(length, 10))
	status := http.StatusOK
	// An empty file has no ranges.
	if ranged && info.Size > 0 {
		status = http.StatusPartialContent
		hdr.Set("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, start+length-1, info.Size))
	}
	answer(status, info.ID)
	if head {
		return nil
	}
	n := int64(got)
	_, err := w.Write(buf[:got])
	if err == nil {
		var more int64
		// Not by w's ReadFrom: it would take new buffers as it goes.
		more, err = io.CopyBuffer(struct{ io.Writer }{w}, struct{ io.Reader }{body}, buf)
		n += more
	}
	if err != nil || n != length {
		// Only what From failed at is reported, not a reader that went away.
		if body.err != nil && r.Context().Err() == nil && p.Report != nil {
			p.Report(body.err)
		}
		panic(http.ErrAbortHandler)
	}
	return nil
}

// passError is err as the answer may say it: of the kinds Fail knows, without
// what is underneath, so that a host's error gives neither its text nor its
// status to the reader.
func passError(err error) error {
	var (
		nc *space.NotCachedError
		ue *space.UnavailableError
	)
	switch {
	case errors.Is(err, space.ErrNotFound):
		return space.ErrNotFound
	case errors.As(err, &nc):
		return &space.NotCachedError{Fetching: nc.Fetching, RetryAfter: nc.RetryAfter, Msg: nc.Msg}
	case errors.As(err, &ue):
		return &space.UnavailableError{Msg: ue.Msg}
	}
	return &space.UnavailableError{Msg: "The attachment could not be read from where it is kept."}
}

// match reports whether an If-Match header names the tag. RFC 9110 compares
// strongly here: a weak tag never matches.
func match(header, tag string) bool {
	for _, t := range strings.Split(header, ",") {
		if t = strings.TrimSpace(t); t == "*" || t == `"`+tag+`"` {
			return true
		}
	}
	return false
}

// exactReader gives the left bytes of r, and the last of them only once r has
// said that it ends there: contents that turn out wrong at their end do not
// reach the reader whole. An r that ends early or goes on is an error.
type exactReader struct {
	r    io.Reader
	left int64
	done bool
	err  error // why it failed
}

func (e *exactReader) Read(p []byte) (n int, err error) {
	defer func() {
		if err != nil && err != io.EOF {
			e.err = err
		}
	}()
	if e.done {
		return 0, io.EOF
	}
	if int64(len(p)) > e.left {
		p = p[:e.left]
	}
	if e.left > 0 {
		n, err = e.r.Read(p)
		e.left -= int64(n)
		if e.left > 0 {
			if err == io.EOF {
				err = io.ErrUnexpectedEOF
			}
			return n, err
		}
		if err == io.EOF {
			e.done = true
			return n, io.EOF
		}
		if err != nil {
			return 0, err
		}
	}
	var one [1]byte
	for {
		m, err := e.r.Read(one[:])
		switch {
		case m > 0:
			return 0, errors.New("the contents are longer than the file")
		case err == io.EOF:
			e.done = true
			return n, io.EOF
		case err != nil:
			return 0, err
		}
	}
}

// parseRange reads a Range header that asks for one range of bytes. ok is
// false, and the range the whole file, for none, for several and for one that
// cannot be read.
func parseRange(header string) (r space.AssetRange, ok bool) {
	unit, set, found := strings.Cut(header, "=")
	if !found || !strings.EqualFold(strings.TrimSpace(unit), "bytes") {
		return r, false
	}
	var spec string
	for _, s := range strings.Split(set, ",") {
		if s = strings.TrimSpace(s); s == "" {
			continue
		}
		if spec != "" {
			return r, false
		}
		spec = s
	}
	first, last, found := strings.Cut(spec, "-")
	if !found {
		return r, false
	}
	// A number too large for an int64 is past the end of any file.
	number := func(s string) (int64, bool) {
		if s == "" || strings.Trim(s, "0123456789") != "" {
			return 0, false
		}
		n, err := strconv.ParseInt(s, 10, 64)
		if err != nil {
			n = math.MaxInt64
		}
		return n, true
	}
	if first == "" {
		n, ok := number(last)
		if !ok {
			return r, false
		}
		return space.AssetRange{Kind: space.AssetSuffix, N: n}, true
	}
	from, ok := number(first)
	if !ok {
		return r, false
	}
	if last == "" {
		return space.AssetRange{Kind: space.AssetFrom, From: from}, true
	}
	to, ok := number(last)
	if !ok || to < from {
		return r, false
	}
	return space.AssetRange{Kind: space.AssetSpan, From: from, To: to}, true
}

// rangeNotSatisfiable answers 416 with the size the file has.
func rangeNotSatisfiable(w http.ResponseWriter, p Passing, size int64) {
	hdr := w.Header()
	hdr.Set("Accept-Ranges", "bytes")
	hdr.Set("Content-Range", "bytes */"+strconv.FormatInt(size, 10))
	hdr.Set("Content-Length", "0")
	p.Headers(hdr, http.StatusRequestedRangeNotSatisfiable)
	w.WriteHeader(http.StatusRequestedRangeNotSatisfiable)
}
