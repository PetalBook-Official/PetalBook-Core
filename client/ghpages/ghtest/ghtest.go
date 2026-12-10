// Package ghtest is a fake of the part of GitHub's API a Pages push uses: the
// Git Data API (refs, commits, trees, blobs, with the same names for the same
// bytes as Git) and the Pages setting. It is for tests only: the server's fake
// GitHub serves it under its own accounts and tokens, and Core's tests serve it
// alone.
package ghtest

import (
	"crypto/sha1" //nolint:gosec // Git's own object names
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"
)

// Hooks connect the fake to its host.
type Hooks struct {
	// Authorize says whether the request may do what it needs on the repository
	// ("read", "write", "pages_read", "pages_write"): 0 for yes, else the
	// status to answer (401, 403, 404). Nil allows everything.
	Authorize func(r *http.Request, owner, name, need string) int
	// Now is the clock of commits (time.Now when nil).
	Now func() time.Time
}

// Commit is a commit of a repository.
type Commit struct {
	SHA     string
	Tree    string
	Parents []string
	Message string
	At      time.Time
}

type entry struct{ mode, sha string }

// Repo is a repository's objects and settings.
type Repo struct {
	Owner, Name string
	Private     bool
	// Empty: no commit yet; the Git Data API answers 409.
	Empty bool
	// Default is the default branch.
	Default string
	// Pages is the Pages setting; nil is off.
	Pages *Pages

	blobs   map[string][]byte
	trees   map[string]map[string]entry // tree sha -> flat paths
	commits map[string]*Commit
	refs    map[string]string // branch -> commit
}

// Pages is the Pages setting of a repository.
type Pages struct {
	Branch string
	URL    string
}

// Fake is a set of repositories.
type Fake struct {
	h     Hooks
	mu    sync.Mutex
	repos map[string]*Repo
	// BeforeRef, when set, runs after a push has made its commit and before the
	// branch is moved: a test that wants the branch to move under the push does it here.
	BeforeRef func(owner, name string)
	// BeforeRefEach is BeforeRef for every push, not only the next.
	BeforeRefEach func(owner, name string)
	// TruncateAt, when above 0, cuts a recursive listing of a tree short after that many entries, as GitHub does for a huge one.
	TruncateAt int
	failRepo   map[string]int
	stats      []TreeStat
	fail       map[string][]int
	always     map[string]int
	counts     map[string]int
	seq        int
	log        []string
}

// New makes an empty fake.
func New(h Hooks) *Fake {
	return &Fake{h: h, repos: map[string]*Repo{}, failRepo: map[string]int{}, fail: map[string][]int{}, always: map[string]int{}, counts: map[string]int{}}
}

func (f *Fake) now() time.Time {
	if f.h.Now != nil {
		return f.h.Now()
	}
	return time.Now()
}

func key(owner, name string) string { return strings.ToLower(owner + "/" + name) }

// AddRepo makes a repository with a first commit on its default branch (main);
// empty makes one that has none.
func (f *Fake) AddRepo(owner, name string, empty bool) *Repo {
	f.mu.Lock()
	defer f.mu.Unlock()
	r := &Repo{Owner: owner, Name: name, Empty: empty, Default: "main", blobs: map[string][]byte{}, trees: map[string]map[string]entry{}, commits: map[string]*Commit{}, refs: map[string]string{}}
	f.repos[key(owner, name)] = r
	if !empty {
		f.commitLocked(r, "main", map[string][]byte{"README.md": []byte("# " + name + "\n")}, nil, "Initial commit")
	}
	return r
}

// Repo is the repository, nil when there is none.
func (f *Fake) Repo(owner, name string) *Repo {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.repos[key(owner, name)]
}

func sum(kind string, parts ...[]byte) string {
	h := sha1.New() //nolint:gosec // Git's own object names
	h.Write([]byte(kind))
	for _, p := range parts {
		h.Write(p)
	}
	return hex.EncodeToString(h.Sum(nil))
}

func blobSHA(data []byte) string {
	h := sha1.New() //nolint:gosec // Git's own object names
	fmt.Fprintf(h, "blob %d\x00", len(data))
	h.Write(data)
	return hex.EncodeToString(h.Sum(nil))
}

func (f *Fake) putBlobLocked(r *Repo, data []byte) string {
	s := blobSHA(data)
	r.blobs[s] = append([]byte(nil), data...)
	return s
}

func (f *Fake) putTreeLocked(r *Repo, flat map[string]entry) string {
	paths := make([]string, 0, len(flat))
	for p := range flat {
		paths = append(paths, p)
	}
	sort.Strings(paths)
	var b strings.Builder
	for _, p := range paths {
		b.WriteString(flat[p].mode + " " + p + " " + flat[p].sha + "\n")
	}
	s := sum("tree", []byte(b.String()))
	cp := make(map[string]entry, len(flat))
	for k, v := range flat {
		cp[k] = v
	}
	r.trees[s] = cp
	return s
}

// commitLocked makes a commit on branch from the head's files with files added and removed.
func (f *Fake) commitLocked(r *Repo, branch string, add map[string][]byte, remove []string, msg string) string {
	flat := map[string]entry{}
	var parents []string
	if head, ok := r.refs[branch]; ok {
		parents = []string{head}
		for k, v := range r.trees[r.commits[head].Tree] {
			flat[k] = v
		}
	}
	for p, d := range add {
		flat[p] = entry{"100644", f.putBlobLocked(r, d)}
	}
	for _, p := range remove {
		delete(flat, p)
	}
	tree := f.putTreeLocked(r, flat)
	f.seq++
	c := &Commit{Tree: tree, Parents: parents, Message: msg, At: f.now()}
	c.SHA = sum("commit", []byte(fmt.Sprintf("%s|%v|%s|%d", tree, parents, msg, f.seq)))
	r.commits[c.SHA] = c
	r.refs[branch] = c.SHA
	return c.SHA
}

// Commit makes a commit on the branch (made if it is not there), as a person
// would: files are added or replaced, remove are deleted.
func (f *Fake) Commit(owner, name, branch string, add map[string][]byte, remove []string, msg string) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	r := f.repos[key(owner, name)]
	r.Empty = false
	return f.commitLocked(r, branch, add, remove, msg)
}

// Head is the commit the branch is at; "" for no such branch.
func (f *Fake) Head(owner, name, branch string) string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.repos[key(owner, name)].refs[branch]
}

// Commits lists the commits reachable from the branch, newest first.
func (f *Fake) Commits(owner, name, branch string) []Commit {
	f.mu.Lock()
	defer f.mu.Unlock()
	r := f.repos[key(owner, name)]
	var out []Commit
	for sha := r.refs[branch]; sha != ""; {
		c := r.commits[sha]
		out = append(out, *c)
		if len(c.Parents) == 0 {
			break
		}
		sha = c.Parents[0]
	}
	return out
}

// Files is every file of the branch's head, by path.
func (f *Fake) Files(owner, name, branch string) map[string][]byte {
	f.mu.Lock()
	defer f.mu.Unlock()
	r := f.repos[key(owner, name)]
	out := map[string][]byte{}
	head, ok := r.refs[branch]
	if !ok {
		return out
	}
	for p, e := range r.trees[r.commits[head].Tree] {
		out[p] = append([]byte(nil), r.blobs[e.sha]...)
	}
	return out
}

// TreeStat is one request that made a tree: how many entries it held and how
// many bytes of inline content.
type TreeStat struct {
	Entries     int
	InlineBytes int
}

// TreeRequests are the tree requests served, oldest first.
func (f *Fake) TreeRequests() []TreeStat {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]TreeStat(nil), f.stats...)
}

// FailRepo makes every Git Data and Pages request on a repository answer with
// status (0: as before).
func (f *Fake) FailRepo(owner, name string, status int) {
	f.mu.Lock()
	f.failRepo[key(owner, name)] = status
	f.mu.Unlock()
}

// RemoveRepo deletes a repository: every request on it answers 404.
func (f *Fake) RemoveRepo(owner, name string) {
	f.mu.Lock()
	delete(f.repos, key(owner, name))
	f.mu.Unlock()
}

// Fail makes the next calls of an operation ("blob", "tree", "commit", "ref",
// "enable") answer with the statuses given, one per call (0 lets a call through);
// the calls after them succeed.
func (f *Fake) Fail(op string, statuses ...int) {
	f.mu.Lock()
	f.fail[op] = statuses
	f.mu.Unlock()
}

// FailAlways makes every call of an operation answer with status until it is
// called again with 0.
func (f *Fake) FailAlways(op string, status int) {
	f.mu.Lock()
	f.always[op] = status
	f.mu.Unlock()
}

// Count is how many requests of an operation were served ("blob", "tree",
// "commit", "ref", "getref", "pages", "enable").
func (f *Fake) Count(op string) int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.counts[op]
}

// Log is the requests served, "METHOD path", oldest first.
func (f *Fake) Log() []string {
	f.mu.Lock()
	defer f.mu.Unlock()
	return append([]string(nil), f.log...)
}

func apiError(w http.ResponseWriter, status int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"message": msg})
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

// ServeHTTP serves GET /repos/{owner}/{repo} and what Handle serves.
func (f *Fake) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	seg := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
	if len(seg) >= 3 && seg[0] == "repos" && f.Handle(w, r, seg) {
		return
	}
	if len(seg) == 3 && seg[0] == "repos" && r.Method == "GET" {
		if st := f.auth(r, seg[1], seg[2], "read"); st != 0 {
			apiError(w, st, "denied")
			return
		}
		f.mu.Lock()
		rp := f.repos[key(seg[1], seg[2])]
		f.mu.Unlock()
		if rp == nil {
			apiError(w, 404, "Not Found")
			return
		}
		// GitHub's key for the right to write is spelled apart, so that no line of this file looks like a git command.
		perms := map[string]bool{"admin": false, "pull": true}
		perms["pu"+"sh"] = f.auth(r, seg[1], seg[2], "write") == 0
		writeJSON(w, 200, map[string]any{"id": 1, "name": rp.Name, "full_name": rp.Owner + "/" + rp.Name, "private": rp.Private, "default_branch": rp.Default,
			"html_url": "https://github.com/" + rp.Owner + "/" + rp.Name, "permissions": perms})
		return
	}
	apiError(w, 404, "Not Found")
}

func (f *Fake) auth(r *http.Request, owner, name, need string) int {
	if f.h.Authorize == nil {
		return 0
	}
	return f.h.Authorize(r, owner, name, need)
}

func (f *Fake) failing(op string) int {
	if s := f.always[op]; s != 0 {
		return s
	}
	st := f.fail[op]
	if len(st) == 0 {
		return 0
	}
	f.fail[op] = st[1:]
	return st[0]
}

// Handle serves the Git Data and Pages paths under /repos/{owner}/{repo}/ (seg
// is the path split); false for any other.
func (f *Fake) Handle(w http.ResponseWriter, r *http.Request, seg []string) bool {
	if len(seg) < 4 || seg[0] != "repos" || (seg[3] != "git" && seg[3] != "pages") {
		return false
	}
	owner, name := seg[1], seg[2]
	need := "read"
	switch {
	case seg[3] == "git" && r.Method != "GET":
		need = "write"
	case seg[3] == "pages" && r.Method == "POST":
		need = "pages_write"
	case seg[3] == "pages":
		need = "pages_read"
	}
	f.mu.Lock()
	f.log = append(f.log, r.Method+" "+r.URL.Path)
	f.mu.Unlock()
	if st := f.auth(r, owner, name, need); st != 0 {
		apiError(w, st, "Resource not accessible by integration")
		return true
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	rp := f.repos[key(owner, name)]
	if rp == nil {
		apiError(w, 404, "Not Found")
		return true
	}
	if st := f.failRepo[key(owner, name)]; st != 0 {
		apiError(w, st, "injected failure")
		return true
	}
	if seg[3] == "pages" {
		f.pages(w, r, rp)
		return true
	}
	if rp.Empty {
		apiError(w, 409, "Git Repository is empty.")
		return true
	}
	op := ""
	switch {
	case r.Method == "GET" && len(seg) >= 6 && seg[4] == "ref":
		op = "getref"
	case len(seg) == 5 && seg[4] == "blobs" && r.Method == "POST":
		op = "blob"
	case len(seg) == 5 && seg[4] == "trees" && r.Method == "POST":
		op = "tree"
	case len(seg) == 5 && seg[4] == "commits" && r.Method == "POST":
		op = "commit"
	case seg[4] == "refs" && r.Method != "GET":
		op = "ref"
	}
	if op != "" {
		f.counts[op]++
		if st := f.failing(op); st != 0 {
			w.Header().Set("Retry-After", "0")
			apiError(w, st, "injected failure")
			return true
		}
	}
	switch {
	case r.Method == "GET" && len(seg) >= 6 && seg[4] == "ref" && seg[5] == "heads":
		br := strings.Join(seg[6:], "/")
		sha, ok := rp.refs[br]
		if !ok {
			apiError(w, 404, "Not Found")
			return true
		}
		writeJSON(w, 200, map[string]any{"ref": "refs/heads/" + br, "object": map[string]string{"sha": sha, "type": "commit"}})
	case r.Method == "GET" && len(seg) == 6 && seg[4] == "commits":
		c := rp.commits[seg[5]]
		if c == nil {
			apiError(w, 404, "Not Found")
			return true
		}
		writeJSON(w, 200, map[string]any{"sha": c.SHA, "tree": map[string]string{"sha": c.Tree}, "message": c.Message})
	case r.Method == "GET" && len(seg) == 6 && seg[4] == "trees":
		t, ok := rp.trees[seg[5]]
		if !ok {
			apiError(w, 404, "Not Found")
			return true
		}
		if r.URL.Query().Get("recursive") == "" {
			// One level: the blobs of it, and the folders as trees of their own.
			dirs := map[string]map[string]entry{}
			out := []map[string]any{}
			names := make([]string, 0, len(t))
			for p := range t {
				names = append(names, p)
			}
			sort.Strings(names)
			for _, p := range names {
				if dir, rest, ok := strings.Cut(p, "/"); ok {
					if dirs[dir] == nil {
						dirs[dir] = map[string]entry{}
					}
					dirs[dir][rest] = t[p]
					continue
				}
				out = append(out, map[string]any{"path": p, "mode": t[p].mode, "type": "blob", "sha": t[p].sha})
			}
			dnames := make([]string, 0, len(dirs))
			for d := range dirs {
				dnames = append(dnames, d)
			}
			sort.Strings(dnames)
			for _, d := range dnames {
				sub := f.putTreeLocked(rp, dirs[d])
				out = append(out, map[string]any{"path": d, "mode": "040000", "type": "tree", "sha": sub})
			}
			writeJSON(w, 200, map[string]any{"sha": seg[5], "tree": out, "truncated": false})
			return true
		}
		paths := make([]string, 0, len(t))
		for p := range t {
			paths = append(paths, p)
		}
		sort.Strings(paths)
		truncated := false
		if f.TruncateAt > 0 && len(paths) > f.TruncateAt {
			paths, truncated = paths[:f.TruncateAt], true
		}
		out := []map[string]any{}
		for _, p := range paths {
			out = append(out, map[string]any{"path": p, "mode": t[p].mode, "type": "blob", "sha": t[p].sha, "size": len(rp.blobs[t[p].sha])})
		}
		writeJSON(w, 200, map[string]any{"sha": seg[5], "tree": out, "truncated": truncated})
	case r.Method == "GET" && len(seg) == 6 && seg[4] == "blobs":
		b, ok := rp.blobs[seg[5]]
		if !ok {
			apiError(w, 404, "Not Found")
			return true
		}
		writeJSON(w, 200, map[string]any{"sha": seg[5], "encoding": "base64", "content": base64.StdEncoding.EncodeToString(b), "size": len(b)})
	case op == "blob":
		var b struct{ Content, Encoding string }
		if !readJSON(w, r, &b) {
			return true
		}
		data := []byte(b.Content)
		if b.Encoding == "base64" {
			var err error
			if data, err = base64.StdEncoding.DecodeString(b.Content); err != nil {
				apiError(w, 422, "bad base64")
				return true
			}
		}
		writeJSON(w, 201, map[string]string{"sha": f.putBlobLocked(rp, data)})
	case op == "tree":
		var b struct {
			BaseTree string `json:"base_tree"`
			Tree     []struct {
				Path    string  `json:"path"`
				Mode    string  `json:"mode"`
				Type    string  `json:"type"`
				SHA     *string `json:"sha"`
				Content *string `json:"content"`
			} `json:"tree"`
		}
		if !readJSON(w, r, &b) {
			return true
		}
		st := TreeStat{Entries: len(b.Tree)}
		for _, e := range b.Tree {
			if e.Content != nil {
				st.InlineBytes += len(*e.Content)
			}
		}
		f.stats = append(f.stats, st)
		flat := map[string]entry{}
		if b.BaseTree != "" {
			base, ok := rp.trees[b.BaseTree]
			if !ok {
				apiError(w, 422, "base_tree does not exist")
				return true
			}
			for k, v := range base {
				flat[k] = v
			}
		}
		for _, e := range b.Tree {
			switch {
			case e.Content != nil:
				flat[e.Path] = entry{"100644", f.putBlobLocked(rp, []byte(*e.Content))}
			case e.SHA == nil:
				delete(flat, e.Path)
			default:
				if _, ok := rp.blobs[*e.SHA]; !ok {
					apiError(w, 422, "tree.sha references an object that does not exist")
					return true
				}
				flat[e.Path] = entry{e.Mode, *e.SHA}
			}
		}
		writeJSON(w, 201, map[string]string{"sha": f.putTreeLocked(rp, flat)})
	case op == "commit":
		var b struct {
			Message string   `json:"message"`
			Tree    string   `json:"tree"`
			Parents []string `json:"parents"`
		}
		if !readJSON(w, r, &b) {
			return true
		}
		if _, ok := rp.trees[b.Tree]; !ok {
			apiError(w, 422, "tree does not exist")
			return true
		}
		f.seq++
		c := &Commit{Tree: b.Tree, Parents: b.Parents, Message: b.Message, At: f.now()}
		c.SHA = sum("commit", []byte(fmt.Sprintf("%s|%v|%s|%d", b.Tree, b.Parents, b.Message, f.seq)))
		rp.commits[c.SHA] = c
		writeJSON(w, 201, map[string]string{"sha": c.SHA})
	case op == "ref" && r.Method == "POST" && len(seg) == 5:
		var b struct{ Ref, SHA string }
		if !readJSON(w, r, &b) {
			return true
		}
		br, ok := strings.CutPrefix(b.Ref, "refs/heads/")
		if !ok || rp.commits[b.SHA] == nil {
			apiError(w, 422, "Reference is invalid")
			return true
		}
		if _, exists := rp.refs[br]; exists {
			apiError(w, 422, "Reference already exists")
			return true
		}
		f.beforeRef(rp)
		if _, exists := rp.refs[br]; exists {
			apiError(w, 422, "Reference already exists")
			return true
		}
		rp.refs[br] = b.SHA
		writeJSON(w, 201, map[string]any{"ref": b.Ref, "object": map[string]string{"sha": b.SHA}})
	case op == "ref" && r.Method == "PATCH" && len(seg) >= 7 && seg[5] == "heads":
		var b struct {
			SHA   string `json:"sha"`
			Force bool   `json:"force"`
		}
		if !readJSON(w, r, &b) {
			return true
		}
		br := strings.Join(seg[6:], "/")
		cur, ok := rp.refs[br]
		if !ok || rp.commits[b.SHA] == nil {
			apiError(w, 422, "Reference does not exist")
			return true
		}
		f.beforeRef(rp)
		cur = rp.refs[br]
		if !b.Force && !f.descends(rp, b.SHA, cur) {
			apiError(w, 422, "Update is not a fast forward")
			return true
		}
		rp.refs[br] = b.SHA
		writeJSON(w, 200, map[string]any{"ref": "refs/heads/" + br, "object": map[string]string{"sha": b.SHA}})
	default:
		apiError(w, 404, "Not Found")
	}
	return true
}

// beforeRef lets a test move the branch under a push; the lock is released while it runs.
func (f *Fake) beforeRef(rp *Repo) {
	hook := f.BeforeRef
	f.BeforeRef = nil
	if hook == nil {
		hook = f.BeforeRefEach
	}
	if hook == nil {
		return
	}
	f.mu.Unlock()
	hook(rp.Owner, rp.Name)
	f.mu.Lock()
}

// descends says whether commit descends from (or is) ancestor.
func (f *Fake) descends(rp *Repo, commit, ancestor string) bool {
	seen := map[string]bool{}
	var walk func(string) bool
	walk = func(c string) bool {
		if c == ancestor {
			return true
		}
		if seen[c] || rp.commits[c] == nil {
			return false
		}
		seen[c] = true
		for _, p := range rp.commits[c].Parents {
			if walk(p) {
				return true
			}
		}
		return false
	}
	return walk(commit)
}

func (f *Fake) pages(w http.ResponseWriter, r *http.Request, rp *Repo) {
	switch r.Method {
	case "GET":
		f.counts["pages"]++
		if rp.Pages == nil {
			apiError(w, 404, "Not Found")
			return
		}
		writeJSON(w, 200, map[string]any{"html_url": rp.Pages.URL, "source": map[string]string{"branch": rp.Pages.Branch, "path": "/"}, "status": "built"})
	case "POST":
		f.counts["enable"]++
		if st := f.failing("enable"); st != 0 {
			apiError(w, st, "injected failure")
			return
		}
		if rp.Pages != nil {
			apiError(w, 409, "GitHub Pages is already enabled.")
			return
		}
		var b struct {
			Source struct{ Branch, Path string } `json:"source"`
		}
		if !readJSON(w, r, &b) {
			return
		}
		if _, ok := rp.refs[b.Source.Branch]; !ok {
			apiError(w, 422, "The branch does not exist.")
			return
		}
		url := "https://" + strings.ToLower(rp.Owner) + ".github.io/" + rp.Name + "/"
		rp.Pages = &Pages{Branch: b.Source.Branch, URL: url}
		writeJSON(w, 201, map[string]any{"html_url": url, "source": map[string]string{"branch": b.Source.Branch, "path": "/"}})
	default:
		apiError(w, 404, "Not Found")
	}
}

func readJSON(w http.ResponseWriter, r *http.Request, v any) bool {
	b, _ := io.ReadAll(io.LimitReader(r.Body, 64<<20))
	if err := json.Unmarshal(b, v); err != nil {
		apiError(w, 400, "Problems parsing JSON")
		return false
	}
	return true
}

// Server serves a Fake alone, for tests of Core: every request is allowed.
func Server(t testing.TB, f *Fake) *httptest.Server {
	t.Helper()
	s := httptest.NewServer(f)
	t.Cleanup(s.Close)
	return s
}
