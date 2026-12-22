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

// Manual makes the service one that a test drives: no loop, and step is told
// where the work is.
func (s *Service) Manual(step func(name string)) { s.manual, s.step = true, step }

// Poll starts what is due, waits until all that follows is done, and says when
// it wants to be called again.
func (s *Service) Poll() time.Time {
	next := s.poll()
	s.wg.Wait()
	return next
}

// Shared is the last commit a copy and the server both have.
func (s *Service) Shared(id string) string { r, _ := s.row(id); return r.Shared }

// Pending says whether a change of a copy is on its way.
func (s *Service) Pending(id string) bool {
	snd, err := getSend(context.Background(), s.opt.DB.Q(), id)
	return err != nil || snd != nil
}

// Root is the folder of a copy.
func (s *Service) Root(id string) string { return s.root(id) }
