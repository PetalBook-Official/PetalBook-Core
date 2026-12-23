package localapi

import (
	"crypto/rand"
	"net/http"
	"strings"
)

// The headers by which a client tells an answer of ours from one a network in
// between gave in our place (docs/api.md, "Answers that never came").
const (
	// APIHeader is "1" on every answer under /api/, whatever its status.
	APIHeader = "PetalBook-API"
	// InstanceHeader names the running process: another value means that the
	// server was started again, and that it remembers no write from before.
	InstanceHeader = "PetalBook-Instance"
	// PingHeader is the value GET /api/ping was sent.
	PingHeader = "PetalBook-Ping"
	// RequestHeader is the id a client gives a write, the same one each time it
	// sends that write (Writes).
	RequestHeader = "PetalBook-Request"
	// RequestNumberHeader is the number a server gives the request it answers,
	// on every answer and, as "request", in every error body: what a person
	// quotes about a failure. It is not RequestHeader, the id of a write.
	RequestNumberHeader = "PetalBook-Request-Number"
)

// maxMark is the length of an id or a ping value.
const maxMark = 64

// Identity marks the answers of one running server.
type Identity struct{ instance string }

// NewIdentity is the identity of a server that starts now.
func NewIdentity() *Identity { return &Identity{instance: rand.Text()} }

// Mark sets the headers on the answer to a request under /api/. A host calls
// it before anything else looks at the request, so that refusals and errors
// carry them too.
func (i *Identity) Mark(w http.ResponseWriter, r *http.Request) {
	if strings.HasPrefix(r.URL.Path, "/api/") {
		w.Header().Set(APIHeader, "1")
		w.Header().Set(InstanceHeader, i.instance)
	}
}

// validMark says whether s may be an id or a ping value: 1 to 64 characters
// that need no quoting in a header or an address.
func validMark(s string) bool {
	if s == "" || len(s) > maxMark {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || strings.IndexByte("-._~", c) >= 0) {
			return false
		}
	}
	return true
}

// Ping is GET /api/ping?n=…: 204 with the value it was sent, which neither a
// stored answer nor another server can give. It reads nothing: no session, no
// database, no file.
func (h *Handlers) Ping(c *Call) {
	n := c.R.URL.Query().Get("n")
	if !validMark(n) {
		WriteError(c.W, http.StatusBadRequest, "invalid", "Give a random value in n: 1 to 64 letters, digits, or any of - . _ ~.")
		return
	}
	c.W.Header().Set(PingHeader, n)
	c.W.Header().Set("Cache-Control", "no-store")
	c.W.WriteHeader(http.StatusNoContent)
}
