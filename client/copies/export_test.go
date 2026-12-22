package copies

import (
	"context"
	"net/http"
	"time"
)

// NewUpstream is the server over HTTP.
func NewUpstream(origin string, cred Credential) Upstream {
	return newHTTPUpstream(context.Background(), origin, cred, http.DefaultTransport, time.Now)
}
