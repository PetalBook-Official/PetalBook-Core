package copies

import (
	"context"
	"database/sql"
	"errors"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/internal/osfile"
)

// NewUpstream is the server over HTTP.
func NewUpstream(origin string, cred Credential) Upstream {
	return newHTTPUpstream(context.Background(), origin, cred, http.DefaultTransport, time.Now)
}

// NewUpstreamWithin is NewUpstream with another patience, and with little room
// in the system for what is on its way, so that sent is nearly received.
func NewUpstreamWithin(origin string, cred Credential, idle time.Duration) Upstream {
	h := newHTTPUpstream(context.Background(), origin, cred, &http.Transport{DisableKeepAlives: true,
		DialContext: func(ctx context.Context, network, addr string) (net.Conn, error) {
			c, err := new(net.Dialer).DialContext(ctx, network, addr)
			if err == nil {
				err = c.(*net.TCPConn).SetWriteBuffer(64 << 10)
			}
			return c, err
		}}, time.Now)
	h.sendIdle, h.filesIdle = idle, idle
	return h
}

// SetSystem has the service take its system for another (runtime.GOOS).
func (s *Service) SetSystem(goos string) { s.system = goos }

// SetInUse has a service meet files that other programs have open, as a
// system does that deletes no such file and moves no folder with one in it.
func (o *Options) SetInUse(open func() []string) {
	errInUse := errors.New("the file is being used by another process")
	under := func(dir string) (in []string) {
		for _, f := range open() {
			if _, err := os.Lstat(f); err == nil && (f == dir || strings.HasPrefix(f, dir+string(filepath.Separator))) {
				in = append(in, f)
			}
		}
		return in
	}
	real := disk{rename: osfile.Rename, remove: spaces.RemoveAll}
	o.disk.rename = func(from, to string) error {
		if filepath.Dir(from) != filepath.Dir(to) {
			// The spaces may be on another disk, behind a link.
			return errors.New("the folders are not on the same disk")
		}
		if len(under(from)) > 0 {
			return errInUse
		}
		return real.rename(from, to)
	}
	o.disk.remove = func(dir string) error {
		held := under(dir)
		if len(held) == 0 {
			return real.remove(dir)
		}
		// All the rest goes.
		filepath.WalkDir(dir, func(p string, e os.DirEntry, err error) error {
			if err == nil && !e.IsDir() && !slices.Contains(held, p) {
				os.Remove(p)
			}
			return nil
		})
		return errInUse
	}
}

// Waiting is how many removals wait for the work on a copy to be over.
func (s *Service) Waiting(id string) int {
	c, _ := s.get(id)
	s.mu.Lock()
	defer s.mu.Unlock()
	return c.stopping
}

// SetRoomLeft takes n bytes from what a join is told is free.
func (s *Service) SetRoomLeft(n int64) { s.roomLeft = n }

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

// SetCacheLimit bounds the attachments kept of every account.
func (s *Service) SetCacheLimit(n int64) {
	for _, a := range s.accounts {
		a.cache.mu.Lock()
		a.cache.limit = n
		a.cache.mu.Unlock()
	}
}

// SetOwnLimit changes the app's own limit of every account.
func (s *Service) SetOwnLimit(n int64) {
	for _, a := range s.accounts {
		a.cache.base = n
	}
}

// ChooseAttachments is LimitAttachments, also with a limit that nobody may choose.
func (s *Service) ChooseAttachments(ctx context.Context, account string, limit *int64, days *int) (int64, AttachmentRoom, error) {
	return s.limitAttachments(ctx, account, limit, days)
}

// Cached says how many bytes of attachments an account keeps, and in how many
// files on the disk.
func (s *Service) Cached(account string) (bytes int64, files int) {
	c := s.accounts[account].cache
	c.mu.Lock()
	defer c.mu.Unlock()
	filepath.WalkDir(c.dir, func(_ string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() {
			files++
		}
		return nil
	})
	return c.total, files
}

// Woken says whether the loop was told to look again since the last call. Only for
// a service that a test drives.
func (s *Service) Woken() bool {
	select {
	case <-s.wake:
		return true
	default:
		return false
	}
}

// FullDisk has the attachments' rows find no room while full says so.
func (s *Service) FullDisk(full func() bool) {
	for _, a := range s.accounts {
		a.cache.db = fullDisk{a.cache.db, full}
	}
}

type fullDisk struct {
	DB
	full func() bool
}

func (f fullDisk) Tx(ctx context.Context, lock string, fn func(userstate.Q) error) error {
	if f.full() {
		return errors.New("database or disk is full")
	}
	return f.DB.Tx(ctx, lock, fn)
}

// AgreeNow is Agree of a person who was shown the copies as they are now.
func (s *Service) AgreeNow(t testing.TB, ids ...string) {
	t.Helper()
	for _, id := range ids {
		var seen Seen
		if s.opt.Stores != nil {
			if u, err := s.Unsent(t.Context(), id); err == nil {
				seen.Mark = u.Seen
			} else {
				seen.Unknown = true
			}
		} else {
			if err := s.opt.Manager.Retire(t.Context(), id); err != nil {
				t.Fatal(err)
			}
			mark, err := s.contents(t.Context(), id)
			s.opt.Manager.Restore(id)
			if err != nil {
				t.Fatal(err)
			}
			seen.Mark = mark
		}
		if err := s.Agree(t.Context(), id, seen); err != nil {
			t.Fatal(err)
		}
	}
}
