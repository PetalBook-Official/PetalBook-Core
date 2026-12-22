package copies

import (
	"context"
	"database/sql"
	"net/http"
	"path/filepath"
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

// Cut is the commit of the change that is on its way.
func (s *Service) Cut(id string) string {
	snd, err := getSend(context.Background(), s.opt.DB.Q(), id)
	if err != nil || snd == nil {
		return ""
	}
	return snd.Cut
}

// SetShared changes what a copy is said to share, as a file from another day
// would, also after the service closed.
func (s *Service) SetShared(id, commit string) {
	st, err := sql.Open("sqlite", filepath.Join(s.opt.Layout.Dir, "local.db"))
	if err == nil {
		_, err = st.Exec(`UPDATE copies SET shared = ? WHERE id = ?`, commit, id)
		st.Close()
	}
	if err != nil {
		panic(err)
	}
}

// SetPartFiles changes how many files go in one change.
func (s *Service) SetPartFiles(n int) { s.partFiles = n }
