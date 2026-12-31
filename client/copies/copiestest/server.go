// Package copiestest is a server of copies for tests (petalbook.app/core/
// client/copies): real spaces behind the routes of docs/design/milestones/
// server-spaces-offline.md, 5.2, with faults put in where a test asks for them.
package copiestest

import (
	"archive/tar"
	"bytes"
	"compress/gzip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localapi"
	"petalbook.app/core/engine/filetypes"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

// The routes, as Next, Count and Requests name them.
const (
	Session    = "session"
	List       = "list"
	Info       = "info"
	Register   = "register"
	Unregister = "unregister"
	Heads      = "heads"
	Refs       = "refs"
	Pack       = "pack"
	StageHead  = "stage-head"
	Stage      = "stage"
	Apply      = "apply"
	Files      = "files"
	Changes    = "changes"
	Removed    = "removed"
)

// Fault is what one request meets. The zero Fault is none.
type Fault struct {
	// Status answers without doing anything: with a JSON error of Code, or
	// with HTML.
	Status     int
	Code, Path string
	HTML       bool
	RetryAfter int
	// Foreign gives the right answer without the mark of the server's answers.
	Foreign bool
	// Redirect answers a redirect to this address.
	Redirect string
	// Drop closes the connection: "before" anything is done, or "after" it was
	// done, without an answer.
	Drop string
	// Cut sends half of the answer and closes the connection.
	Cut bool
	// Body, when set, makes the answer that is sent of the right one.
	Body func([]byte) []byte
	// CutAt sends so many bytes of the answer and closes the connection, or sends
	// nothing more and leaves it open, with Stall.
	CutAt int
	Stall bool
	// Before runs before the request is looked at.
	Before func()
}

// Access is what a person may do with a space.
type Access struct {
	State string // as heads says it: "ok", "readonly", ...
	Role  string
	// Reason is how the access was lost, where State is "".
	Reason string
}

// Credential is a token the server knows.
type Credential struct {
	Person string
	// Ended refuses the token; Copies and Remove are what the refusal says
	// (Copies nil: nothing).
	Ended  bool
	Status int // 401 when 0
	Copies *string
	Remove []string
	// Spaces, when not nil, are the only ones the token reaches.
	Spaces []string
	tok    string
	// install is what this request names (copies.InstallHeader), or "".
	install string
}

// Space is a space of the server.
type Space struct {
	ID, Name string
	Root     string
	// Separate keeps the attachments outside the repository (Asset reads them).
	Separate bool
	MaxFile  int64
	// types is what may be attached (SetTypes); nil says nothing of it.
	types  []string
	assets *assetStore

	srv *Server
	mu  sync.RWMutex // held for reading while a request uses sp
	sp  *space.Space
}

// Server is the server.
type Server struct {
	*httptest.Server
	t    testing.TB
	mark *localapi.Identity

	mu       sync.Mutex
	spaces   map[string]*Space
	creds    map[string]*Credential
	access   map[[2]string]Access // person, space
	removals map[string]bool      // space
	removeOn map[[2]string]bool   // install, space
	keepers  map[[2]string]string // install, space: the token it was registered with
	headless string               // RefuseHeadsOf
	deleted  map[string]bool      // space
	applies  map[string]answered
	refuse   func([]Sent) *Fault
	sent     [][]Sent // Applied
	staged   map[string][]byte
	faults   map[string][]Fault
	always   map[string]Fault
	count    map[string]int
	in, out  int64
	unsent   map[string]int
	copies   map[string]string  // space -> install
	reached  map[[2]string]bool // token, space: registered with it
	keptBy   map[[2]string]bool // person, space: has, or had, a copy
	// FilesLimit is how many bytes of attachments one answer has at most; what
	// is beyond it is left out.
	FilesLimit int64
	confirms   []string
	clients    []string // PetalBook-Client of each request
	installs   []string // PetalBook-Install of each request
	seen       []string
	made       int
}

// New starts a server. Tokens are made with Token.
func New(t testing.TB) *Server {
	t.Helper()
	s := &Server{t: t, mark: localapi.NewIdentity(), deleted: map[string]bool{}, spaces: map[string]*Space{}, creds: map[string]*Credential{}, access: map[[2]string]Access{}, removals: map[string]bool{}, removeOn: map[[2]string]bool{}, keepers: map[[2]string]string{},
		applies: map[string]answered{}, staged: map[string][]byte{}, faults: map[string][]Fault{}, always: map[string]Fault{}, count: map[string]int{}, unsent: map[string]int{}, copies: map[string]string{},
		reached: map[[2]string]bool{}, keptBy: map[[2]string]bool{}, FilesLimit: 32 << 20}
	mux := http.NewServeMux()
	for pattern, r := range map[string]struct {
		name string
		h    func(http.ResponseWriter, *http.Request, *Credential)
	}{
		"GET /api/session":                          {Session, s.session},
		"GET /api/app/copies":                       {List, s.list},
		"POST /api/app/copies/heads":                {Heads, s.heads},
		"POST /api/app/copies/removed":              {Removed, s.removed},
		"GET /api/app/copies/{space}":               {Info, s.info},
		"PUT /api/app/copies/{space}":               {Register, s.register},
		"DELETE /api/app/copies/{space}":            {Unregister, s.unregister},
		"GET /api/app/git/{space}/info/refs":        {Refs, s.refs},
		"POST /api/app/git/{space}/git-upload-pack": {Pack, s.pack},
		"HEAD /api/app/blobs/{sha256}":              {StageHead, s.stageHead},
		"PUT /api/app/blobs/{sha256}":               {Stage, s.stage},
		"POST /api/app/spaces/{space}/apply":        {Apply, s.apply},
		"POST /api/app/spaces/{space}/files":        {Files, s.files},
		"GET /api/app/spaces/{space}/changes":       {Changes, s.changes},
	} {
		mux.HandleFunc(pattern, s.route(r.name, r.h))
	}
	s.Server = httptest.NewServer(mux)
	// The test's folder first: it is deleted after the last cleanup that was
	// added later, and Windows deletes no file that a space still has open.
	t.TempDir()
	t.Cleanup(func() {
		s.Server.CloseClientConnections()
		s.Server.Close()
		s.mu.Lock()
		defer s.mu.Unlock()
		for _, sp := range s.spaces {
			sp.sp.Close()
		}
	})
	return s
}

// Token makes a token of a person.
func (s *Server) Token(person string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	tok := "pbt_" + person + "_" + strconv.Itoa(s.made) + "_secret"
	s.made++ // never the name of a forgotten one
	s.creds[tok] = &Credential{Person: person, tok: tok}
	return tok
}

// Credential changes what the server knows of a token.
func (s *Server) Credential(tok string, f func(*Credential)) {
	s.mu.Lock()
	defer s.mu.Unlock()
	f(s.creds[tok])
}

// Forget makes a token unknown.
func (s *Server) Forget(tok string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.creds, tok)
}

// Delete makes a space one the server does not know, or knows again: it was
// deleted and brought back, or the server was restored from a backup older than
// the space and then from a newer one. Nothing else of it changes.
func (s *Server) Delete(spaceID string, on bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.deleted[spaceID] = on
}

// Grant says what a person may do with a space; "" takes their access away.
func (s *Server) Grant(person, spaceID, state string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.access[[2]string{person, spaceID}] = Access{State: state, Role: "member"}
}

// Unshare takes a person's access away and says how it was lost ("" for a server
// that does not say).
func (s *Server) Unshare(person, spaceID, reason string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.access[[2]string{person, spaceID}] = Access{Reason: reason}
}

// Remove asks for the removal of the copies of a space. As the design has it, a
// sign-in is told so in heads when a copy was registered with it, and in the
// refusal of whatever it does with the space then; registering is refused to
// everybody. GET knows nothing of it. A removal by RemoveOn reaches more.
func (s *Server) Remove(spaceID string, on bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.removals[spaceID] = on
}

// RemoveOn asks for the removal of the copy of one installation (Registered).
// Whatever names it (copies.InstallHeader) is told, by any sign-in, and no other
// one that is registered, whatever sign-in it shares with that one. What names none,
// or one that is not registered for the space, is told when all that were registered
// with its sign-in are to remove it. The refusal of a credential that has ended says
// it as well.
func (s *Server) RemoveOn(spaceID, install string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.removeOn[[2]string{install, spaceID}] = true
}

// removedOn says whether a removal by RemoveOn is told to a request. Hold mu.
func (s *Server) removedOn(tok, install, space string) bool {
	if _, ok := s.keepers[[2]string{install, space}]; ok {
		return s.removeOn[[2]string{install, space}]
	}
	all := false
	for k, with := range s.keepers {
		if k[1] == space && with == tok {
			if !s.removeOn[k] {
				return false
			}
			all = true
		}
	}
	return all
}

// RefuseHeadsOf has every question that names the space fail, as if a proxy could not
// pass it on; "" for none.
func (s *Server) RefuseHeadsOf(spaceID string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.headless = spaceID
}

// Next gives the next requests of a route these faults, one each.
func (s *Server) Next(route string, f ...Fault) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.faults[route] = append(s.faults[route], f...)
}

// Always gives every request of a route this fault, or every request there is
// for the route "", but for those that Next gives another; the zero Fault ends
// that.
func (s *Server) Always(route string, f Fault) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.always[route] = f
}

// Sent is a file of a change that a device sent.
type Sent struct {
	Path    string
	Deleted bool
}

// RefuseApply has f look at each change that was not made yet: nil takes it, and a
// Fault is the refusal, of which Status, Code and Path are used, or Status and HTML.
// nil for f ends it.
func (s *Server) RefuseApply(f func(files []Sent) *Fault) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.refuse = f
}

// Applied are the changes that were made since Reset, by their files.
func (s *Server) Applied() [][]Sent {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.sent)
}

// ForgetApplies drops the record of the applies, as the server does after a
// week; the commits stay.
func (s *Server) ForgetApplies() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.applies = map[string]answered{}
}

// DropStaged drops the staged files, as the server does after a day.
func (s *Server) DropStaged() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.staged = map[string][]byte{}
}

// Count is how many requests a route had since Reset; "" counts all.
func (s *Server) Count(route string) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	if route != "" {
		return s.count[route]
	}
	n := 0
	for _, c := range s.count {
		n += c
	}
	return n
}

// Bytes are the bytes of the requests and of the answers since Reset, without
// headers.
func (s *Server) Bytes() (in, out int64) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.in, s.out
}

// Reset starts Count and Bytes again.
func (s *Server) Reset() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.count, s.in, s.out = map[string]int{}, 0, 0
	s.sent = nil
}

// Unsent is the count last reported for a space, -1 before the first.
func (s *Server) Unsent(spaceID string) int {
	s.mu.Lock()
	defer s.mu.Unlock()
	if n, ok := s.unsent[spaceID]; ok {
		return n
	}
	return -1
}

// Registered is the install that keeps a copy of a space, "" for none.
func (s *Server) Registered(spaceID string) string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.copies[spaceID]
}

// Confirmed are the removals confirmed so far: space ids, and "*".
func (s *Server) Confirmed() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.confirms)
}

// AddSpace makes a space, which the person may write.
func (s *Server) AddSpace(id, name, person string, separate bool) *Space {
	s.t.Helper()
	dir, err := filepath.EvalSymlinks(s.t.TempDir())
	if err != nil {
		s.t.Fatal(err)
	}
	sp := &Space{ID: id, Name: name, Root: filepath.Join(dir, "space"), Separate: separate, MaxFile: 25 << 20, srv: s}
	if separate {
		sp.assets = &assetStore{dir: s.t.TempDir(), files: map[string]space.AssetInfo{}}
	}
	sp.open(true)
	s.mu.Lock()
	s.spaces[id] = sp
	s.mu.Unlock()
	s.Grant(person, id, "ok")
	return sp
}

// LoseAsset is what a restore from an older backup does to a file kept apart.
func (p *Space) LoseAsset(rel string) {
	p.assets.mu.Lock()
	defer p.assets.mu.Unlock()
	delete(p.assets.files, rel)
}

// Asset is an attachment that is kept outside the repository, by its path in the
// space; nil when there is none.
func (p *Space) Asset(rel string) []byte {
	rel, ok := strings.CutPrefix(rel, "assets/")
	if !ok || p.assets == nil {
		return nil
	}
	if _, ok = p.assets.Lookup(rel); !ok {
		return nil
	}
	b, _ := os.ReadFile(filepath.Join(p.assets.dir, filepath.FromSlash(rel)))
	return b
}

// made says whether a commit holds the change.
func (p *Space) made(change string) bool {
	commit, err := p.sp.FindApplied(context.Background(), change, "")
	return err == nil && commit != ""
}

func (p *Space) open(first bool) {
	p.srv.t.Helper()
	o := space.Options{Root: p.Root, StateDir: p.Root + "-state", Identity: &space.Identity{SpaceID: p.ID},
		Committer: "Server <server@example.test>", Author: "Web <web@example.test>", CommitIdle: time.Hour, CommitMax: time.Hour, ClearStaleGitLocks: true}
	if first {
		o.Name = p.Name
	}
	sp, err := space.Open(o)
	if err != nil {
		p.srv.t.Fatalf("the server's space: %v", err)
	}
	if p.assets != nil {
		sp.SetAssets(p.assets)
	}
	p.sp = sp
	if err := sp.Flush(); err != nil {
		p.srv.t.Fatal(err)
	}
}

// Sp is the space itself, to be changed as people on the web change it.
func (p *Space) Sp() *space.Space { return p.sp }

// Tip commits what is pending and says where the space is.
func (p *Space) Tip() string {
	p.srv.t.Helper()
	if err := p.sp.Flush(); err != nil {
		p.srv.t.Fatal(err)
	}
	return p.git("rev-parse", "HEAD")
}

// Rewind puts the space back to an earlier commit, as a restore from a backup
// does: what came after is not in its repository's branch any more.
func (p *Space) Rewind(commit string) {
	p.srv.t.Helper()
	p.mu.Lock()
	defer p.mu.Unlock()
	if err := p.sp.Close(); err != nil {
		p.srv.t.Fatal(err)
	}
	p.git("reset", "--quiet", "--hard", commit)
	p.open(false)
}

// Outside changes the folder of the space while nothing has it open.
func (p *Space) Outside(f func(root string)) {
	p.srv.t.Helper()
	p.mu.Lock()
	defer p.mu.Unlock()
	if err := p.sp.Close(); err != nil {
		p.srv.t.Fatal(err)
	}
	f(p.Root)
	p.open(false)
}

// Assets are the files of a space that keeps its attachments apart.
func (p *Space) Assets() map[string]string {
	out := map[string]string{}
	p.assets.mu.Lock()
	defer p.assets.mu.Unlock()
	for rel := range p.assets.files {
		b, err := os.ReadFile(filepath.Join(p.assets.dir, filepath.FromSlash(rel)))
		if err != nil {
			p.srv.t.Error(err)
		}
		out[rel] = string(b)
	}
	return out
}

// SetTypes is the server's rule on attachments from now on: heads says the word
// of it, and apply refuses by it.
func (p *Space) SetTypes(types ...string) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.types = types
}

// PutAsset puts a file where a space with separate attachments keeps them.
func (p *Space) PutAsset(rel, content string) {
	p.srv.t.Helper()
	if err := p.assets.Put(context.Background(), []space.AssetFile{{Rel: rel, Data: []byte(content)}}, gitstore.Identity{}, gitstore.Identity{}); err != nil {
		p.srv.t.Fatal(err)
	}
}

// git runs git in the folder of the space, with the engine's own runner.
func (p *Space) git(args ...string) string {
	p.srv.t.Helper()
	out, _, err := gitstore.RunReal(context.Background(), gitstore.Cmd{Dir: p.Root, Args: args})
	if err != nil {
		p.srv.t.Fatal(err)
	}
	return strings.TrimSpace(out)
}

// has reports whether a commit is in the history of the space.
func (p *Space) has(commit string) bool {
	_, _, err := gitstore.RunReal(context.Background(), gitstore.Cmd{Dir: p.Root, Args: []string{"merge-base", "--is-ancestor", commit, "HEAD"}})
	return err == nil
}

// answer is an http.ResponseWriter that a fault can cut.
type answer struct {
	http.ResponseWriter
	n    int64
	hold *bytes.Buffer
	code int
}

func (a *answer) WriteHeader(c int) {
	if a.hold != nil {
		a.code = c
		return
	}
	a.ResponseWriter.WriteHeader(c)
}

func (a *answer) Write(b []byte) (int, error) {
	a.n += int64(len(b))
	if a.hold != nil {
		return a.hold.Write(b)
	}
	return a.ResponseWriter.Write(b)
}

type countReader struct {
	io.ReadCloser
	n int64
}

func (c *countReader) Read(p []byte) (int, error) {
	n, err := c.ReadCloser.Read(p)
	c.n += int64(n)
	return n, err
}

func (s *Server) route(name string, h func(http.ResponseWriter, *http.Request, *Credential)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		s.count[name]++
		s.seen = append(s.seen, r.Method+" "+r.URL.String())
		s.clients = append(s.clients, r.Header.Get(copies.ClientHeader))
		s.installs = append(s.installs, r.Header.Get(copies.InstallHeader))
		f, ok := s.always[name]
		if !ok {
			f = s.always[""]
		}
		if q := s.faults[name]; len(q) > 0 {
			f, s.faults[name] = q[0], q[1:]
		}
		s.mu.Unlock()
		if f.Before != nil {
			f.Before()
		}
		body := &countReader{ReadCloser: r.Body}
		r.Body = body
		a := &answer{ResponseWriter: w}
		defer func() {
			s.mu.Lock()
			s.in += body.n
			s.out += a.n
			s.mu.Unlock()
		}()
		if !f.Foreign && !f.HTML && f.Redirect == "" {
			s.mark.Mark(w, r)
		}
		if f.RetryAfter > 0 {
			w.Header().Set("Retry-After", strconv.Itoa(f.RetryAfter))
		}
		switch {
		case f.Drop == "before":
			panic(http.ErrAbortHandler)
		case f.Redirect != "":
			http.Redirect(w, r, f.Redirect, http.StatusFound)
			return
		case f.HTML:
			foreignPage(w, f.Status)
			return
		case f.Status != 0:
			deny(w, f.Status, f.Code, f.Path)
			return
		}
		if f.Drop != "" || f.Cut || f.Body != nil || f.CutAt > 0 || f.Stall {
			a.hold = &bytes.Buffer{}
		}
		if c, ok := s.credential(a, r, name); ok {
			h(a, r, c)
		}
		if a.hold != nil && f.Drop == "" {
			b := a.hold.Bytes()
			if f.Body != nil {
				b = f.Body(b)
			}
			n := len(b)
			switch {
			case f.Cut:
				n /= 2
			case f.CutAt > 0:
				n = min(n, f.CutAt)
			}
			w.Header().Set("Content-Length", strconv.Itoa(len(b)))
			w.WriteHeader(max(a.code, 200))
			w.Write(b[:n])
			http.NewResponseController(w).Flush() // or a short half stays here, and the client asks again
			if f.Stall {
				<-r.Context().Done()
			}
			if n == len(b) && !f.Cut {
				return
			}
		}
		if a.hold != nil {
			panic(http.ErrAbortHandler)
		}
	}
}

// foreignPage answers as something between the device and the server does.
func foreignPage(w http.ResponseWriter, status int) {
	w.Header().Set("Content-Type", "text/html")
	w.WriteHeader(max(status, 200))
	io.WriteString(w, `<html><body>Sign in to the network. {"copies":"remove"}</body></html>`)
}

func (s *Server) credential(w http.ResponseWriter, r *http.Request, name string) (*Credential, bool) {
	tok := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
	if name == Refs || name == Pack {
		var ok bool
		if _, tok, ok = r.BasicAuth(); !ok {
			w.Header().Set("WWW-Authenticate", `Basic realm="PetalBook"`)
			deny(w, http.StatusUnauthorized, "unauthorized", "")
			return nil, false
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	c := s.creds[tok]
	if c == nil {
		deny(w, http.StatusUnauthorized, "unauthorized", "")
		return nil, false
	}
	if c.Ended && name != Removed {
		st := c.Status
		if st == 0 {
			st = http.StatusUnauthorized
		}
		m := map[string]any{"error": "token_ended", "message": "The token has ended."}
		if c.Copies != nil {
			m["copies"] = *c.Copies
		}
		remove := slices.Clone(c.Remove)
		for k := range s.removeOn {
			if !slices.Contains(remove, k[1]) && s.removedOn(tok, r.Header.Get(copies.InstallHeader), k[1]) {
				remove = append(remove, k[1])
			}
		}
		if remove != nil {
			m["remove"] = remove
		}
		writeJSON(w, st, m)
		return nil, false
	}
	cp := *c
	cp.install = r.Header.Get(copies.InstallHeader)
	return &cp, true
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	json.NewEncoder(w).Encode(v)
}

func deny(w http.ResponseWriter, status int, code, path string) {
	if code == "" {
		code = "failed"
	}
	m := map[string]any{"error": code, "message": "Refused."}
	if path != "" {
		m["path"] = path
	}
	writeJSON(w, status, m)
}

func (s *Server) session(w http.ResponseWriter, _ *http.Request, c *Credential) {
	writeJSON(w, 200, map[string]any{"user": map[string]any{"id": c.Person, "displayName": c.Person}})
}

// reach is the space and what the credential may do with it. A removal that was
// asked for is said whatever became of the space and of the person's access.
func (s *Server) reach(id string, c *Credential) (*Space, Access) {
	sp, a := s.granted(id, c)
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.removals[id] && s.reached[[2]string{c.tok, id}] || s.removedOn(c.tok, c.install, id) {
		a.State = "remove"
	}
	return sp, a
}

// granted is reach without a word of a removal. That a space exists is said only
// to somebody who has a copy of it; to anybody else it is one the server does
// not know.
func (s *Server) granted(id string, c *Credential) (*Space, Access) {
	s.mu.Lock()
	defer s.mu.Unlock()
	sp, a := s.spaces[id], s.access[[2]string{c.Person, id}]
	if sp == nil || s.deleted[id] {
		return nil, Access{State: "gone"}
	}
	if a.State == "" || c.Spaces != nil && !slices.Contains(c.Spaces, id) {
		if s.keptBy[[2]string{c.Person, id}] {
			return nil, Access{State: "unshared", Reason: a.Reason}
		}
		return nil, Access{State: "gone"}
	}
	return sp, a
}

// enter is reach for a route that needs the space, which it holds.
func (s *Server) enter(w http.ResponseWriter, r *http.Request, c *Credential, write bool) (*Space, func(), bool) {
	sp, a := s.reach(r.PathValue("space"), c)
	return s.enterAs(w, sp, a, write)
}

func (s *Server) enterAs(w http.ResponseWriter, sp *Space, a Access, write bool) (*Space, func(), bool) {
	switch {
	case a.State == "gone", a.State == "unshared":
		deny(w, http.StatusNotFound, "not_found", "")
	case a.State == "remove":
		deny(w, http.StatusForbidden, "copy_removed", "")
	case a.State == "disabled":
		deny(w, http.StatusForbidden, "space_disabled", "")
	case a.State == "restoring":
		w.Header().Set("Retry-After", "30")
		deny(w, http.StatusServiceUnavailable, "restoring", "")
	case a.State == "off" && !write:
		deny(w, http.StatusForbidden, "feature_off", "")
	case a.State == "readonly" && write:
		deny(w, http.StatusForbidden, "no_permission", "")
	default:
		sp.mu.RLock()
		return sp, sp.mu.RUnlock, true
	}
	return nil, nil, false
}

func (s *Server) describe(sp *Space, a Access) map[string]any {
	where := "space"
	if sp.Separate {
		where = "repository"
	}
	m := map[string]any{"id": sp.ID, "name": sp.Name, "branch": "main", "role": a.Role, "state": a.State, "attachments": where, "maxFileBytes": sp.MaxFile,
		"personal": strings.HasPrefix(sp.ID, "PERSONAL"), "permissions": map[string]any{"read": true, "write": a.State == "ok"},
		"sizes": map[string]any{"text": 1000, "attachments": 0, "history": 1000}}
	if sp.types != nil {
		m["attachmentTypes"] = filetypes.Expand(sp.types)
	}
	return m
}

func (s *Server) list(w http.ResponseWriter, _ *http.Request, c *Credential) {
	s.mu.Lock()
	var ids []string
	for id := range s.spaces {
		ids = append(ids, id)
	}
	s.mu.Unlock()
	slices.Sort(ids)
	out := []any{}
	for _, id := range ids {
		if sp, a := s.granted(id, c); sp != nil {
			out = append(out, s.describe(sp, a))
		}
	}
	writeJSON(w, 200, map[string]any{"copies": out})
}

func (s *Server) info(w http.ResponseWriter, r *http.Request, c *Credential) {
	sp, a := s.granted(r.PathValue("space"), c)
	sp, done, ok := s.enterAs(w, sp, a, false)
	if !ok {
		return
	}
	defer done()
	writeJSON(w, 200, s.describe(sp, a))
}

func (s *Server) register(w http.ResponseWriter, r *http.Request, c *Credential) {
	var in struct{ Install, DeviceName string }
	json.NewDecoder(r.Body).Decode(&in)
	sp, a := s.granted(r.PathValue("space"), c)
	s.mu.Lock()
	if id := r.PathValue("space"); s.removals[id] || s.removeOn[[2]string{in.Install, id}] {
		a.State = "remove"
	}
	s.mu.Unlock()
	sp, done, ok := s.enterAs(w, sp, a, false)
	if !ok {
		return
	}
	defer done()
	s.mu.Lock()
	s.copies[sp.ID] = in.Install
	s.keepers[[2]string{in.Install, sp.ID}] = c.tok
	s.reached[[2]string{c.tok, sp.ID}] = true
	s.keptBy[[2]string{c.Person, sp.ID}] = true
	s.mu.Unlock()
	writeJSON(w, 200, map[string]any{})
}

func (s *Server) unregister(w http.ResponseWriter, r *http.Request, c *Credential) {
	var in struct{ Install string }
	json.NewDecoder(r.Body).Decode(&in)
	s.mu.Lock()
	if k := [2]string{in.Install, r.PathValue("space")}; !s.removeOn[k] {
		delete(s.keepers, k)
	}
	delete(s.copies, r.PathValue("space"))
	s.mu.Unlock()
	writeJSON(w, 200, map[string]any{})
}

func (s *Server) removed(w http.ResponseWriter, r *http.Request, _ *Credential) {
	var in struct {
		Install string
		Spaces  []string
		All     bool
	}
	json.NewDecoder(r.Body).Decode(&in)
	s.mu.Lock()
	if in.All {
		s.confirms = append(s.confirms, "*")
	}
	s.confirms = append(s.confirms, in.Spaces...)
	s.mu.Unlock()
	writeJSON(w, 200, map[string]any{})
}

func (s *Server) heads(w http.ResponseWriter, r *http.Request, c *Credential) {
	var in struct {
		Spaces []struct {
			ID     string
			Unsent int
		}
	}
	if json.NewDecoder(r.Body).Decode(&in) != nil || len(in.Spaces) > 100 {
		deny(w, 400, "invalid", "")
		return
	}
	s.mu.Lock()
	refused := s.headless
	s.mu.Unlock()
	for _, q := range in.Spaces {
		if q.ID == refused {
			deny(w, 500, "", "") // as a Fault with a status does
			return
		}
	}
	out := []any{}
	for _, q := range in.Spaces {
		sp, a := s.reach(q.ID, c)
		m := map[string]any{"id": q.ID, "tip": nil, "role": a.Role, "state": a.State}
		if sp != nil && a.State == "ok" {
			sp.mu.RLock()
			if sp.types != nil {
				m["rules"] = fmt.Sprintf("%d %v", sp.MaxFile, sp.types)
			}
			sp.mu.RUnlock()
		}
		if a.Reason != "" {
			m["reason"] = a.Reason
		}
		if sp != nil && a.State != "restoring" {
			sp.mu.RLock()
			if err := sp.sp.Flush(); err == nil {
				if head, err := os.ReadFile(filepath.Join(sp.Root, ".git", "refs", "heads", "main")); err == nil {
					m["tip"] = strings.TrimSpace(string(head))
				} else { // packed
					m["tip"] = sp.git("rev-parse", "refs/heads/main")
				}
			}
			sp.mu.RUnlock()
			s.mu.Lock()
			s.unsent[q.ID] = q.Unsent
			s.mu.Unlock()
		}
		out = append(out, m)
	}
	writeJSON(w, 200, map[string]any{"spaces": out})
}

func (s *Server) refs(w http.ResponseWriter, r *http.Request, c *Credential) {
	sp, done, ok := s.enter(w, r, c, false)
	if !ok {
		return
	}
	defer done()
	w.Header().Set("Content-Type", "application/x-git-upload-pack-advertisement")
	if err := sp.sp.ServeRefs(r.Context(), r.Header.Get("Git-Protocol"), w); err != nil {
		deny(w, 400, "protocol", "")
	}
}

func (s *Server) pack(w http.ResponseWriter, r *http.Request, c *Credential) {
	sp, done, ok := s.enter(w, r, c, false)
	if !ok {
		return
	}
	defer done()
	body := io.Reader(r.Body)
	if r.Header.Get("Content-Encoding") == "gzip" {
		z, err := gzip.NewReader(body)
		if err != nil {
			deny(w, 400, "invalid", "")
			return
		}
		body = z
	}
	sp.sp.Flush()
	w.Header().Set("Content-Type", "application/x-git-upload-pack-result")
	if err := sp.sp.ServeFetch(r.Context(), body, w); err != nil {
		panic(http.ErrAbortHandler)
	}
}

func (s *Server) stageHead(w http.ResponseWriter, r *http.Request, _ *Credential) {
	s.mu.Lock()
	_, ok := s.staged[r.PathValue("sha256")]
	s.mu.Unlock()
	if !ok {
		w.WriteHeader(http.StatusNotFound)
	}
}

func (s *Server) stage(w http.ResponseWriter, r *http.Request, _ *Credential) {
	b, err := io.ReadAll(r.Body)
	if err != nil {
		return
	}
	sum := sha256.Sum256(b)
	if hex.EncodeToString(sum[:]) != r.PathValue("sha256") {
		deny(w, 400, "invalid", "")
		return
	}
	s.mu.Lock()
	s.staged[r.PathValue("sha256")] = b
	s.mu.Unlock()
	w.WriteHeader(http.StatusOK)
}

// sentFile is a file of an apply.
type sentFile struct {
	Page, Path, SHA256 string
	Content            *string
	Deleted            bool
	Base               *struct{ Commit, Path, Blob, Change, Content string }
}

// answered is the answer to a change, and what the change was.
type answered struct {
	of   string
	body []byte
}

// at is where the file is or, for a deletion, was.
func (f *sentFile) at() string {
	if f.Deleted && f.Base != nil {
		return f.Base.Path
	}
	return f.Path
}

// meant is what a change says, whatever the order of its files and whether a
// content that is the base's was sent with it: an honest repeat is the same.
// Attachments are left out, as the engine leaves them out.
func meant(files []sentFile) string {
	var of []string
	for _, f := range files {
		if strings.HasPrefix(f.at(), "assets/") {
			continue
		}
		what, base := "", []string(nil)
		if b := f.Base; b != nil {
			blob := b.Blob
			if b.Change != "" {
				blob = gitstore.BlobID([]byte(b.Content))
			}
			what, base = blob, []string{b.Commit, b.Path, blob, b.Change}
		}
		at := f.Path
		switch {
		case f.Deleted:
			at, what = "", ""
		case f.Content != nil:
			what = gitstore.BlobID([]byte(*f.Content))
		case f.SHA256 != "":
			what = "sha256 " + f.SHA256
		}
		line, _ := json.Marshal([]any{f.Page, at, f.Deleted, what, base})
		of = append(of, string(line))
	}
	slices.Sort(of)
	return strings.Join(of, "\n")
}

func (s *Server) apply(w http.ResponseWriter, r *http.Request, c *Credential) {
	sp, done, ok := s.enter(w, r, c, true)
	if !ok {
		return
	}
	defer done()
	var in struct {
		Form   int
		Change string
		Files  []sentFile
	}
	if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
		deny(w, 400, "invalid", "")
		return
	}
	if in.Form != copies.ApplyForm {
		deny(w, 400, "form_unknown", "")
		return
	}
	key := sp.ID + "/" + c.Person + "/" + in.Change
	s.mu.Lock()
	was := s.applies[key]
	s.mu.Unlock()
	of := meant(in.Files)
	if was.body != nil {
		// The answer that was kept holds while its commit is there: a server put
		// back to an older state may still have the answer, and not the text.
		var a struct{ Commit string }
		if json.Unmarshal(was.body, &a) != nil || !sp.has(a.Commit) {
			was.body = nil
		}
	}
	if was.body != nil {
		if was.of != of {
			deny(w, 409, "conflict", "")
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(was.body)
		return
	}
	var sent []Sent
	for _, f := range in.Files {
		sent = append(sent, Sent{Path: f.at(), Deleted: f.Deleted})
	}
	s.mu.Lock()
	refuse := s.refuse
	s.mu.Unlock()
	if refuse != nil {
		if no := refuse(sent); no != nil && no.HTML {
			w.Header().Del(localapi.APIHeader)
			foreignPage(w, no.Status)
			return
		} else if no != nil {
			deny(w, no.Status, no.Code, no.Path)
			return
		}
	}
	var files []space.ApplyFile
	var assets []space.AssetFile
	var noBase []any
	apart := map[int]string{} // the attachments the space does not keep itself, by their place
	moved := map[string]bool{}
	for i, f := range in.Files {
		a := space.ApplyFile{Page: f.Page, Path: f.Path, Delete: f.Deleted}
		if f.Content != nil {
			a.Data = []byte(*f.Content)
		}
		if b := f.Base; b != nil {
			a.Base = &space.ApplyBase{Commit: b.Commit, Path: b.Path, Blob: b.Blob, Change: b.Change, Content: []byte(b.Content)}
		}
		if f.SHA256 != "" {
			s.mu.Lock()
			b, ok := s.staged[f.SHA256]
			s.mu.Unlock()
			if !ok {
				deny(w, 400, "blob_unknown", f.Path)
				return
			}
			a.Data = b
			if int64(len(b)) > sp.MaxFile {
				deny(w, http.StatusRequestEntityTooLarge, "file_too_large", f.Path)
				return
			}
		}
		at := f.at()
		// As the server: an attachment with new bytes is judged by its type.
		moves := f.Base != nil && (a.Data == nil || f.Base.Blob == gitstore.BlobID(a.Data))
		if strings.HasPrefix(at, "assets/") && !f.Deleted && a.Data != nil && !moves && !sp.made(in.Change) && !filetypes.Allows(sp.types, filetypes.Ext(at)) {
			writeJSON(w, 415, map[string]any{"error": copies.SaysType, "message": "Refused.", "path": at, "type": filetypes.Ext(at), "allowed": filetypes.Expand(sp.types)})
			return
		}
		if strings.HasPrefix(at, "assets/") && !f.Deleted && a.Data != nil && !moves && !sp.made(in.Change) && filetypes.CheckContent(sp.types, at, a.Data) != nil {
			writeJSON(w, 415, map[string]any{"error": copies.SaysContent, "message": "Refused.", "path": at, "type": filetypes.Ext(at)})
			return
		}
		if rel, ok := strings.CutPrefix(at, "assets/"); ok && sp.Separate {
			if !space.ValidAssetPath(at) {
				deny(w, 400, "invalid", at)
				return
			}
			apart[i] = at
			if f.Deleted {
				continue
			}
			if f.Content == nil && f.SHA256 == "" { // it only moved
				if f.Base == nil || moved[f.Base.Path] {
					deny(w, 400, "invalid", at)
					return
				}
				moved[f.Base.Path] = true
				from, _ := sp.assets.Lookup(strings.TrimPrefix(f.Base.Path, "assets/"))
				if from.ID == "" || from.ID != f.Base.Blob {
					noBase = append(noBase, map[string]any{"page": f.Page, "path": f.Path})
					continue
				}
				a.Data = sp.Asset(f.Base.Path)
			}
			if slices.ContainsFunc(assets, func(f space.AssetFile) bool { return f.Rel == rel }) {
				deny(w, 400, "invalid", at)
				return
			}
			assets = append(assets, space.AssetFile{Rel: rel, Data: a.Data})
			continue
		}
		if strings.HasPrefix(at, "assets/") && !f.Deleted && f.Base == nil && a.Data != nil {
			// Another attachment is never put aside for it either; a change that was
			// made already is answered.
			if had, err := os.ReadFile(filepath.Join(sp.Root, filepath.FromSlash(at))); err == nil && !bytes.Equal(had, a.Data) && !sp.made(in.Change) {
				deny(w, 409, "conflict", at)
				return
			}
		}
		files = append(files, a)
	}
	if len(noBase) > 0 {
		writeJSON(w, 409, map[string]any{"error": "base_unknown", "message": "Refused.", "files": noBase})
		return
	}
	for _, f := range assets { // all of them are looked at before the first is stored
		if had, ok := sp.assets.Lookup(f.Rel); ok && had.ID != gitstore.BlobID(f.Data) {
			deny(w, 409, "conflict", "assets/"+f.Rel)
			return
		}
	}
	if len(assets) > 0 {
		if err := sp.assets.Put(r.Context(), assets, gitstore.Identity{}, gitstore.Identity{}); err != nil {
			deny(w, 409, "conflict", "")
			return
		}
	}
	res, err := sp.sp.Apply(r.Context(), space.Author{Name: c.Person, Email: c.Person + "@example.test", MaxFile: sp.MaxFile}, in.Change, files)
	var ae *space.ApplyError
	var large *space.FileTooLargeError
	var bases *space.BasesError
	switch {
	case errors.As(err, &bases):
		named := []any{}
		for _, f := range bases.Files {
			named = append(named, map[string]any{"page": f.Page, "path": f.Path})
		}
		writeJSON(w, 409, map[string]any{"error": "base_unknown", "message": "Refused.", "files": named})
	case errors.Is(err, space.ErrApplyReused):
		deny(w, 409, "conflict", "")
	case errors.Is(err, space.ErrApplyTooLarge):
		deny(w, 413, "change_too_large", "")
	case errors.As(err, &large):
		deny(w, 413, "file_too_large", large.Name)
	case errors.As(err, &ae):
		deny(w, 400, "invalid", ae.Path)
	case err != nil:
		s.t.Logf("the server's apply: %v", err)
		deny(w, 503, "unavailable", "")
	default:
		conflicts := []any{}
		for _, x := range res.Conflicts {
			conflicts = append(conflicts, map[string]any{"kind": x.Kind, "page": x.ID, "path": x.Path, "copyPage": x.CopyID, "copyPath": x.CopyPath})
		}
		for _, x := range res.FileConflicts {
			conflicts = append(conflicts, map[string]any{"kind": "file", "path": x.Path, "copyPath": x.CopyPath})
		}
		out := []any{}
		rest := res.Files
		for i := range in.Files {
			if at, ok := apart[i]; ok {
				// As it is there now: a deletion leaves it to the cleanup of what no
				// page shows.
				had, there := sp.assets.Lookup(strings.TrimPrefix(at, "assets/"))
				out = append(out, map[string]any{"page": "", "path": at, "blob": had.ID, "deleted": !there})
				continue
			}
			f := rest[0]
			rest = rest[1:]
			m := map[string]any{"page": f.Page, "path": f.Path, "blob": f.Blob, "deleted": f.Deleted}
			if f.Text != nil {
				m["content"] = string(f.Text)
			}
			out = append(out, m)
		}
		b, _ := json.Marshal(map[string]any{"commit": res.Commit, "files": out, "conflicts": conflicts, "written": res.Written})
		s.mu.Lock()
		s.applies[key] = answered{of, b}
		s.sent = append(s.sent, sent)
		s.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		w.Write(b)
	}
}

// changes gives a device without Git what changed.
func (s *Server) changes(w http.ResponseWriter, r *http.Request, c *Credential) {
	sp, done, ok := s.enter(w, r, c, false)
	if !ok {
		return
	}
	defer done()
	q := r.URL.Query()
	list := func(name string) []string {
		return strings.FieldsFunc(q.Get(name), func(c rune) bool { return c == ',' })
	}
	if v := q.Get("contents"); v != "" && v != "all" && v != "none" {
		deny(w, 400, "invalid", "")
		return
	}
	sp.sp.Flush()
	w.Header().Set("Content-Type", space.ChangesType)
	a := &counted{w: w}
	err := sp.sp.Changes(r.Context(), space.ChangesRequest{Since: q.Get("since"), At: q.Get("at"), After: q.Get("after"),
		NoText: q.Get("contents") == "none", Ask: list("ask"), Change: q.Get("change"), Also: list("also")}, a)
	switch {
	case err == nil:
	case a.n > 0:
		panic(http.ErrAbortHandler)
	case errors.Is(err, space.ErrChangesRequest):
		deny(w, 400, "invalid", "")
	case errors.Is(err, space.ErrChangesAt):
		deny(w, 409, "at_unknown", "")
	default:
		s.t.Logf("the server's changes: %v", err)
		deny(w, 503, "unavailable", "")
	}
}

// counted says whether anything was written.
type counted struct {
	w io.Writer
	n int
}

func (c *counted) Write(b []byte) (int, error) {
	n, err := c.w.Write(b)
	c.n += n
	return n, err
}

func (s *Server) files(w http.ResponseWriter, r *http.Request, c *Credential) {
	sp, done, ok := s.enter(w, r, c, false)
	if !ok {
		return
	}
	defer done()
	var in struct{ Paths []string }
	json.NewDecoder(r.Body).Decode(&in)
	w.Header().Set("Content-Type", "application/x-tar")
	tw := tar.NewWriter(w)
	defer tw.Close()
	var sent int64
	for _, p := range in.Paths {
		f, st, err := sp.sp.OpenFile("assets/" + p)
		if sp.assets != nil {
			f, _, err = sp.assets.Open(r.Context(), p)
			if err == nil {
				st, err = f.Stat()
			}
		}
		if err != nil {
			continue
		}
		if sent > 0 && sent+st.Size() > s.FilesLimit {
			f.Close()
			continue
		}
		sent += st.Size()
		tw.WriteHeader(&tar.Header{Typeflag: tar.TypeReg, Name: p, Size: st.Size(), Mode: 0o644})
		io.Copy(tw, f)
		f.Close()
	}
}

// assetStore is the attachments of a space that keeps them apart.
type assetStore struct {
	dir   string
	mu    sync.Mutex
	files map[string]space.AssetInfo
}

func (a *assetStore) Lookup(rel string) (space.AssetInfo, bool) {
	a.mu.Lock()
	defer a.mu.Unlock()
	i, ok := a.files[rel]
	return i, ok
}

func (a *assetStore) Open(_ context.Context, rel string) (*os.File, space.AssetInfo, error) {
	i, ok := a.Lookup(rel)
	if !ok {
		return nil, i, space.ErrNotFound
	}
	f, err := os.Open(filepath.Join(a.dir, filepath.FromSlash(rel)))
	return f, i, err
}

func (a *assetStore) Direct() bool { return true }

func (a *assetStore) Put(_ context.Context, files []space.AssetFile, _, _ gitstore.Identity) error {
	a.mu.Lock()
	defer a.mu.Unlock()
	for _, f := range files {
		data := f.Data
		if data == nil {
			var err error
			if data, err = os.ReadFile(f.Path); err != nil {
				return err
			}
		}
		id := gitstore.BlobID(data)
		if was, ok := a.files[f.Rel]; ok && was.ID != id {
			return space.ErrExists
		}
		p := filepath.Join(a.dir, filepath.FromSlash(f.Rel))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(p, data, 0o644); err != nil {
			return err
		}
		a.files[f.Rel] = space.AssetInfo{ID: id, Size: int64(len(data))}
	}
	return nil
}

// Clients are what the requests said of their app, in their order.
func (s *Server) Clients() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.clients)
}

// Installs are the installations that the requests named, in their order.
func (s *Server) Installs() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.installs)
}

// Seen are the requests so far, "METHOD address".
func (s *Server) Seen() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Clone(s.seen)
}
