package copies

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"strings"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

// The first copy of a space.
//
// Nobody can open it before it is whole: the space is registered in the last
// step, in the transaction that notes the commit it shares with the server. A
// crash at any point before leaves a row and maybe a folder, and the folder is
// made again from nothing. No move is noted for that: the files are on the disk
// before the last step.

// ErrDiskFull: the device has no room for the copy, or not enough to be left
// after it.
var ErrDiskFull = errors.New("there is not enough free space on this device for a copy")

// NamesError refuses a copy of a space with files that some systems cannot
// store.
type NamesError struct{ Paths []string }

func (e *NamesError) Error() string {
	return fmt.Sprintf("%d files have names that cannot be stored on every system; rename them on the web (%s)", len(e.Paths), strings.Join(e.Paths[:min(3, len(e.Paths))], ", "))
}

// errSpaceID: Options.SameIDs, and the server's id cannot be one here.
var errSpaceID = errors.New("the server's id of the space cannot be used on this device")

// Keep makes a copy of a space of the server and keeps it in step from then on.
// It answers once the copy is noted; it is made in the background (List says
// how far it is). A copy that is there already is answered as it is.
func (s *Service) Keep(ctx context.Context, accountID, spaceID string) (string, error) {
	ctx, done, err := s.begin(ctx)
	if err != nil {
		return "", err
	}
	defer done()
	s.mu.Lock()
	a := s.accounts[accountID]
	var creds []*credential
	if a != nil {
		for _, c := range a.creds {
			if !c.Ended {
				creds = append(creds, c)
			}
		}
	}
	s.mu.Unlock()
	if a == nil {
		return "", ErrNoAccount
	}
	if len(creds) == 0 {
		return "", noSignIn()
	}
	// The way that may write, when there are several.
	var best *credential
	var in Info
	var last error
	for _, c := range creds {
		i, err := c.up.Info(ctx, spaceID)
		if err != nil {
			last = err
			continue
		}
		if best == nil || i.Write && !in.Write {
			best, in = c, i
		}
	}
	if best == nil {
		return "", stopped(ctx, last)
	}
	return s.keep(ctx, a, best, in)
}

func (s *Service) keep(ctx context.Context, a *account, cred *credential, in Info) (string, error) {
	if id := s.copyOf(a.ID, in.Space); id != "" {
		s.poke()
		return id, nil
	}
	need := int64(spareDisk)
	if in.Known {
		switch {
		case s.opt.Stores != nil:
			need += in.RoomWithoutGit()
		case in.Assets == AssetsInSpace:
			need += in.Text + in.History + in.Attachments
		default:
			need += in.Text + in.History
		}
	}
	if free, err := s.opt.FreeDisk(s.opt.Layout.Dir); err == nil && free < need {
		return "", ErrDiskFull
	}
	branch := in.Branch
	if branch == "" {
		branch = spaces.DefaultBranch
	}
	if err := gitstore.ValidBranch(branch); err != nil {
		return "", err
	}
	id := in.Space
	if !s.opt.SameIDs {
		id = s.newID()
	} else if !page.ValidID(id) {
		return "", errSpaceID // it names folders here
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name = in.Space
	}
	state := row{ID: id, Account: a.ID, Space: in.Space, Credential: cred.ID, Name: name, Personal: in.Personal, Role: in.Role, Branch: branch,
		Assets: in.Assets, MaxFile: in.MaxFile, Types: in.AttachmentTypes, State: stateMaking, Created: s.now()}
	if state.Assets == "" {
		state.Assets = AssetsInSpace
	}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	if s.isLeaving(a) {
		return "", ErrNoAccount
	}
	if id := s.copyOf(a.ID, in.Space); id != "" {
		return id, nil
	}
	q := s.opt.DB.Q()
	if err := putCopy(context.WithoutCancel(ctx), q, state); err != nil {
		return "", err
	}
	c := newCopy(state)
	c.own = s.ownIn(id)
	s.mu.Lock()
	s.copies[state.ID] = c
	s.mu.Unlock()
	s.changed()
	s.poke()
	return state.ID, nil
}

func (s *Service) copyOf(account, spaceID string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	for id, c := range s.copies {
		if c.Account == account && c.Space == spaceID {
			return id
		}
	}
	return ""
}

// ChoosePersonal notes whether the person wants their own space on this device,
// and keeps it if so. Nothing is copied before it is called: the choice is the
// person's, made once for an account and never made again for them
// (Account.PersonalChosen). When it cannot be kept, for lack of room say, there
// is no choice yet.
func (s *Service) ChoosePersonal(ctx context.Context, accountID string, keep bool) error {
	s.mu.Lock()
	a := s.accounts[accountID]
	var creds []*credential
	if a != nil {
		for _, c := range a.creds {
			if !c.Ended {
				creds = append(creds, c)
			}
		}
	}
	s.mu.Unlock()
	if a == nil {
		return ErrNoAccount
	}
	if keep {
		id, err := personalOf(ctx, creds)
		if err == nil {
			_, err = s.Keep(ctx, accountID, id)
		}
		if err != nil {
			return err
		}
	}
	s.wmu.Lock()
	defer s.wmu.Unlock()
	if _, err := s.opt.DB.Q().Exec(context.WithoutCancel(ctx), `UPDATE accounts SET personal_done = 1 WHERE id = ?`, accountID); err != nil {
		return err
	}
	s.mu.Lock()
	a.PersonalChosen = true
	s.mu.Unlock()
	return nil
}

// ErrNoPersonal: no sign-in of the account reaches the person's own space.
var ErrNoPersonal = errors.New("this sign-in does not reach your personal space")

// personalOf is the server's id of the person's own space.
func personalOf(ctx context.Context, creds []*credential) (string, error) {
	if len(creds) == 0 {
		return "", noSignIn()
	}
	var last error
	for _, c := range creds {
		list, err := c.up.List(ctx)
		if err != nil {
			last = err
			continue
		}
		for _, in := range list {
			if in.Personal && (in.State == "" || in.State == HeadOK) {
				return in.Space, nil
			}
		}
	}
	if last != nil {
		return "", last
	}
	return "", ErrNoPersonal
}

// make makes a noted copy, or goes on where the last run stopped.
func (s *Service) make(ctx context.Context, id string) error {
	c, a := s.get(id)
	if c == nil {
		return ErrNoCopy
	}
	err := s.makeLocked(ctx, id, c, a)
	if err == nil {
		return nil
	}
	// With the copy let go: what follows may remove it.
	r, ok := s.row(id)
	if !ok || r.State != stateMaking || r.Removing != "" {
		return err
	}
	return s.notMade(ctx, r, err)
}

func (s *Service) makeLocked(ctx context.Context, id string, c *copyState, a *account) (err error) {
	select {
	case a.first <- struct{}{}:
		defer func() { <-a.first }()
	case <-ctx.Done():
		return ctx.Err()
	}
	ctx, done, err := s.hold(ctx, c)
	if err != nil {
		return err
	}
	defer done()
	defer func() { err = stopped(ctx, err) }()
	r, ok := s.row(id)
	if !ok || r.State != stateMaking || r.Removing != "" {
		return nil
	}
	cred := s.credOf(r)
	if cred == nil || cred.Ended {
		return noSignIn()
	}
	net, over := s.unmetered(ctx, c)
	defer over()
	if metered(net) && !s.allHere(ctx, id) {
		return errMetered
	}
	s.at("make:row")
	if err := cred.up.Register(ctx, r.Space, a.install, s.opt.Device); err != nil {
		return err
	}
	s.at("make:registered")
	tip, err := s.fill(ctx, net, r, a)
	if err != nil {
		return err
	}
	s.at("make:filled")
	now := s.now()
	r.State, r.Reason, r.Held, r.Shared, r.Looked, r.Synced = stateOK, "", nil, tip, tip, now
	s.wmu.Lock()
	defer s.wmu.Unlock()
	_, err = s.opt.Registry.InsertWith(context.WithoutCancel(ctx), spaces.Entry{ID: id, Name: r.Name, Inbox: s.opt.Inbox, Account: a.ID, Created: r.Created, Sync: spaces.SyncOK}, func(q userstate.Q) error {
		if err := putCopy(ctx, q, r); err != nil || !r.Personal {
			return err
		}
		_, err := q.Exec(ctx, `UPDATE accounts SET personal_done = 1 WHERE id = ?`, a.ID)
		return err
	})
	if err != nil {
		return err
	}
	dirty, sending := s.unsentAtStart(id) // of one before it (nothingYet)
	s.mu.Lock()
	c.row, c.dirty, c.sending = r, dirty, sending
	a.PersonalChosen = a.PersonalChosen || r.Personal
	s.mu.Unlock()
	tellOf(s.opt.Watch.Changed, id)
	s.at("make:done")
	s.log.Info("a copy of a server's space was made", "space", id)
	return nil
}

// notMade notes why a copy could not be made: what only a person can change
// ends the tries, and a space that may not be kept leaves no trace.
func (s *Service) notMade(ctx context.Context, r row, err error) error {
	var ne *NamesError
	var re *Refusal
	var ended *Ended
	switch {
	case errors.As(err, &ended):
		if a, cred := s.accountOf(r), s.credOf(r); a != nil && cred != nil && !cred.Ended {
			return s.ended(ctx, a, cred, ended)
		}
	case errors.As(err, &ne):
		var held []Held
		for _, p := range ne.Paths {
			held = append(held, Held{Path: p, Reason: HeldName})
		}
		s.removeFolder(r.ID)
		if uerr := s.update(ctx, r.ID, func(r *row) { r.Reason, r.Held = ReasonNames, held }, nil); uerr != nil {
			return uerr
		}
	case errors.Is(err, ErrDiskFull):
		if uerr := s.update(ctx, r.ID, func(r *row) { r.Reason = ReasonSpace }, nil); uerr != nil {
			return uerr
		}
	case errors.As(err, &re) && (re.Status == 403 || re.Status == 404):
		// Nobody has the copy yet. What one before it had not sent stays with it,
		// for the person to export or to delete, but for a removal that was asked for.
		if re.Code != SaysCopyRemoved && !s.nothingYet(r) && s.onlyHere(ctx, r) != "" {
			reason := re.Code
			if re.Status == 404 {
				reason = ReasonGone
			}
			return cmp.Or(s.update(ctx, r.ID, func(r *row) { r.stays(reason) }, nil), err)
		}
		if ferr := s.removeFolder(r.ID); ferr != nil {
			return ferr
		}
		if ferr := s.forget(ctx, r); ferr != nil {
			return ferr
		}
	}
	return err
}

func (s *Service) accountOf(r row) *account {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.accounts[r.Account]
}

// fill makes the folder of a copy: every commit and folder of the space, and
// the contents of its files as they are now. It returns the commit. net is ctx for
// what is asked of the server (unmetered); with Git nothing is cut off.
func (s *Service) fill(ctx, net context.Context, r row, a *account) (string, error) {
	if s.opt.Stores != nil {
		return s.fillStore(ctx, net, r)
	}
	if free, err := s.opt.FreeDisk(s.opt.Layout.Dir); err == nil && free < lowDisk {
		return "", ErrDiskFull
	}
	if err := s.removeFolder(r.ID); err != nil {
		return "", err
	}
	root := s.root(r.ID)
	if err := os.MkdirAll(root, 0o755); err != nil {
		return "", err
	}
	u := s.dial(a.Origin, nil, a.install).Fetch(r.Space)
	st := gitstore.Open(gitstore.Options{Dir: root, Cred: s.gitToken(r.ID, u), NetTimeout: s.opt.NetTimeout, StallTimeout: s.opt.NetTimeout, AllowUnsafe: plain(a.Origin), Stop: s.stop, Flush: true})
	repo, ok := gitstore.Partial(st)
	if !ok {
		return "", errors.New("the repository backend has no partial clones")
	}
	if err := repo.Init(ctx, r.Branch); err != nil {
		return "", err
	}
	if err := repo.SetRemote(ctx, u); err != nil {
		return "", err
	}
	s.at("make:init")
	if err := repo.FetchFiltered(ctx, r.Branch, true); err != nil {
		return "", s.whyNot(ctx, r, err)
	}
	tip := repo.RemoteTip(ctx, r.Branch)
	if tip == "" {
		return "", errors.New("the server's space has no commit yet")
	}
	s.at("make:fetched")
	files, err := repo.TrackedFiles(ctx, tip)
	if err != nil {
		return "", err
	}
	if bad := badNames(files); len(bad) > 0 {
		return "", &NamesError{Paths: bad}
	}
	if err := repo.PrefetchMove(ctx, "", tip); err != nil {
		return "", s.whyNot(ctx, r, err)
	}
	s.at("make:contents")
	if err := repo.ResetHard(ctx, tip); err != nil {
		return "", err
	}
	// The next step says that the copy is whole, and from then on a file that is
	// not there is one the person deleted.
	if err := errors.Join(repo.FlushFiles(ctx, files, false), osfile.SyncDir(filepath.Dir(root))); err != nil {
		return "", err
	}
	return tip, nil
}

// badNames are the paths that not every system can store, and those that some
// take for one.
func badNames(files []string) []string {
	return append(page.UnportablePaths(files), sameNames(files)...)
}

// sameNames are the paths that a system which ignores case, or how a letter is
// composed, takes for one that came before.
func sameNames(files []string) (bad []string) {
	seen := map[string]string{}
	for _, p := range files {
		for q := p; q != "."; q = path.Dir(q) {
			k := page.NameKey(q)
			if had, ok := seen[k]; ok && had != q {
				bad = append(bad, p)
				break
			} else if ok {
				break // and the folders above it
			}
			seen[k] = q
		}
	}
	return bad
}

// removeFolder deletes what a copy that is not whole left behind.
func (s *Service) removeFolder(id string) error {
	err := errors.Join(s.disk.remove(s.root(id)), s.disk.remove(s.opt.Layout.StateDir(id)))
	if s.opt.Beside != nil {
		for _, dir := range s.opt.Beside(id) {
			err = errors.Join(err, s.disk.remove(dir))
		}
	}
	return err
}

// whyNot asks the server, in words this package can read, why Git failed: Git
// itself does not tell a refusal from a network that is gone. Only that answer
// is acted on.
func (s *Service) whyNot(ctx context.Context, r row, err error) error {
	if ctx.Err() != nil {
		return ctx.Err()
	}
	cred := s.credOf(r)
	if cred == nil {
		return err
	}
	if _, ierr := cred.up.Info(ctx, r.Space); ierr != nil {
		return ierr
	}
	return &Unavailable{Err: err}
}
