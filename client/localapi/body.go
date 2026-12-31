package localapi

import (
	"bytes"
	"errors"
	"io"
	"mime"
	"net/http"
	"os"
	"time"
)

// BodyTimes are how long the JSON body of a signed-in person's request may
// take to arrive.
type BodyTimes struct {
	// Idle is the longest wait for the next byte (30 seconds when 0), Total the
	// longest for the whole body (2 minutes when 0).
	Idle, Total time.Duration
}

// jsonBody says whether the request sends JSON.
func jsonBody(r *http.Request) bool {
	mt, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
	return err == nil && mt == "application/json"
}

// PatientBody gives the JSON body of r the time a slow line needs: the server's
// own read timeout counts from the first byte of the request, and would refuse
// a long page that is still arriving. A host calls it once it knows who is
// asking; strangers keep the server's timeout, or they could hold connections
// open at no cost. The bodies of files are left to their handlers (PatientFile).
func PatientBody(w http.ResponseWriter, r *http.Request, t BodyTimes) {
	if jsonBody(r) {
		PatientFile(w, r, t)
	}
}

// PatientFile is PatientBody whatever the body is, for a handler that takes the bytes
// of a file and wants a sender who stopped to be noticed.
func PatientFile(w http.ResponseWriter, r *http.Request, t BodyTimes) {
	if r.Body == nil || r.Body == http.NoBody {
		return
	}
	if t.Idle <= 0 {
		t.Idle = 30 * time.Second
	}
	if t.Total <= 0 {
		t.Total = 2 * time.Minute
	}
	r.Body = &patientBody{ReadCloser: r.Body, rc: http.NewResponseController(w), idle: t.Idle, until: time.Now().Add(t.Total)}
}

type patientBody struct {
	io.ReadCloser
	rc    *http.ResponseController
	idle  time.Duration
	until time.Time
}

func (b *patientBody) Read(p []byte) (int, error) {
	at := time.Now().Add(b.idle)
	if at.After(b.until) {
		at = b.until
	}
	// A failure to move the deadline only means that the server's own applies.
	_ = b.rc.SetReadDeadline(at)
	n, err := b.ReadCloser.Read(p)
	if err == io.EOF {
		// The whole body is here. The connection is read on in the background, to
		// notice a caller who leaves: a deadline left behind would look like one,
		// and cancel a handler that takes long.
		_ = b.rc.SetReadDeadline(time.Time{})
	}
	return n, err
}

// BodyFailed answers a request whose body could not be read: 408 timeout when
// it did not arrive in time, which a client may send again, 400 otherwise.
func BodyFailed(w http.ResponseWriter, err error) {
	if errors.Is(err, os.ErrDeadlineExceeded) || errors.Is(err, errGaveWay) {
		WriteError(w, http.StatusRequestTimeout, "timeout", "The request did not arrive in time.")
		return
	}
	WriteError(w, http.StatusBadRequest, "invalid", "Could not read the request body.")
}

// heldBody is a body that was read already; ReadJSON takes it as it is instead
// of copying it.
type heldBody struct {
	*bytes.Reader
	raw []byte
}

func (*heldBody) Close() error { return nil }

func hold(raw []byte) *heldBody { return &heldBody{bytes.NewReader(raw), raw} }

// rest is what was not read of it yet.
func (b *heldBody) rest() []byte { return b.raw[len(b.raw)-b.Len():] }
