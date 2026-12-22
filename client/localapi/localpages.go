package localapi

import (
	"context"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/client/ghpages"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/publish"
	"petalbook.app/core/engine/space"
)

// Publishing to GitHub Pages from the engine (docs/api.md, "Public pages",
// "GitHub Pages"): the same static site as the server's (Core's
// engine/publish), pushed through the same Git Data API client, with the
// person's own connection. The engine has no public address of its own, so
// GitHub Pages is its only target. The routes are answered only by an engine
// that was given PagesOptions; a space that is not public anywhere answers as one
// with no target. Unlike the server, the engine pushes when asked
// (POST …/publishing/github-pages/publish) and after a page is made public or not:
// it has no quiet time to keep.

// PagesOptions let the engine publish to GitHub Pages.
type PagesOptions struct {
	// API is GitHub's API address (ghpages.DefaultAPI when empty).
	API string
	// HTTP is the client for it (a default when nil).
	HTTP *http.Client
	// Token is the person's own GitHub token for the space (the one it syncs
	// with); an error says there is none.
	Token func(spaceID string) (string, error)
	// Record keeps, for each space, what the engine wrote to GitHub (the engine's
	// own state: nothing is read back from the branch to learn it). Nil keeps it
	// in memory, which forgets it when the engine stops.
	Record PagesRecords
}

// PagesRecords is where the engine keeps the record of what it pushed.
type PagesRecords interface {
	Load(spaceID string) (PagesRecord, error)
	Save(spaceID string, r PagesRecord) error
}

// PagesRecord is where a space's files were pushed and what was written there:
// each path with the name of its content. Only these paths are ever replaced or
// removed, and only while the branch still holds what was written.
type PagesRecord struct {
	Repo   string                      `json:"repo"`
	Branch string                      `json:"branch"`
	Files  map[string]ghpages.Recorded `json:"files"`
}

type memoryRecords struct {
	mu sync.Mutex
	m  map[string]PagesRecord
}

func (r *memoryRecords) Load(id string) (PagesRecord, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.m[id], nil
}

func (r *memoryRecords) Save(id string, rec PagesRecord) error {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.m == nil {
		r.m = map[string]PagesRecord{}
	}
	r.m[id] = rec
	return nil
}

func (l *Local) records() PagesRecords {
	l.pagesMu.Lock()
	defer l.pagesMu.Unlock()
	if l.opt.Pages.Record == nil {
		l.opt.Pages.Record = &memoryRecords{}
	}
	return l.opt.Pages.Record
}

type pagesState struct {
	mu       sync.Mutex
	pushing  bool
	again    bool // a request came while a push ran: it runs once more after
	lastPush *lastPushResp
	lastErr  *lastErrorResp
	setting  PagesSettingResp
	since    time.Time
	attempts int64
}

// PagesSettingResp is GitHub's own Pages setting as the last push saw it.
type PagesSettingResp struct {
	State  string `json:"state"`
	URL    string `json:"url"`
	Branch string `json:"branch"`
}

type lastPushResp struct {
	At     string `json:"at"`
	Commit string `json:"commit"`
	Files  int64  `json:"files"`
	Bytes  int64  `json:"bytes"`
}

type lastErrorResp struct {
	At       string  `json:"at"`
	Code     string  `json:"code"`
	Message  string  `json:"message"`
	Since    string  `json:"since"`
	Attempts int64   `json:"attempts"`
	Next     *string `json:"next"`
}

// GithubPagesResp is the `githubPages` of the publishing answer.
type GithubPagesResp struct {
	Repository string           `json:"repository"`
	Branch     string           `json:"branch"`
	State      string           `json:"state"`
	LastPush   *lastPushResp    `json:"lastPush"`
	LastError  *lastErrorResp   `json:"lastError"`
	Pages      PagesSettingResp `json:"pages"`
}

// PublishingResp is the engine's answer to GET and PUT …/publishing: the server's
// shape, with no site target.
type PublishingResp struct {
	Publish      space.PublishConfig `json:"publish"`
	Targets      map[string]bool     `json:"targets"`
	Serving      bool                `json:"serving"`
	URL          string              `json:"url"`
	TakenDown    any                 `json:"takenDown"`
	NotPublished int                 `json:"notPublished"`
	Pages        []PublishedPageResp `json:"pages"`
	Next         string              `json:"next"`
	GithubPages  *GithubPagesResp    `json:"githubPages"`
}

// PublishedPageResp is a public page in the list.
type PublishedPageResp struct {
	ID    string `json:"id"`
	Title string `json:"title"`
	Slug  string `json:"slug"`
	URL   string `json:"url"`
}

func (l *Local) pagesRoutes() []localRoute {
	rts := []localRoute{
		{"GET", "/api/spaces/{space}/publishing", localSpace, false, false, false, func(_ *Handlers, c *Call) { l.getPublishing(c) }},
		{"PUT", "/api/spaces/{space}/publishing", localSpace, false, false, false, func(_ *Handlers, c *Call) { l.putPublishing(c) }},
		{"PUT", "/api/spaces/{space}/pages/{id}/publish", localSpace, false, false, false, func(_ *Handlers, c *Call) { l.putPagePublish(c) }},
		{"POST", "/api/spaces/{space}/publishing/github-pages/publish", localSpace, false, false, false, func(_ *Handlers, c *Call) { l.postPagesPublish(c) }},
	}
	for i := range rts {
		rts[i].h = l.notForCopies(rts[i].h)
	}
	return rts
}

// notForCopies refuses a route for a copy of a server's space: what is public
// of it is decided on the server, which publishes it.
func (l *Local) notForCopies(h func(*Handlers, *Call)) func(*Handlers, *Call) {
	return func(hs *Handlers, c *Call) {
		if e, ok := l.spaces.Get(c.Space.ID); ok && e.IsCopy() {
			WriteError(c.W, http.StatusForbidden, "forbidden", "This space is a copy of a space on a server; publish it there.")
			return
		}
		h(hs, c)
	}
}

func (l *Local) pagesOf(id string) *pagesState {
	l.pagesMu.Lock()
	defer l.pagesMu.Unlock()
	if l.pages == nil {
		l.pages = map[string]*pagesState{}
	}
	st := l.pages[id]
	if st == nil {
		st = &pagesState{}
		l.pages[id] = st
	}
	return st
}

// publicPages lists the pages whose header says they are public, in the order of their ids, with the slugs they get.
func publicPages(sp *space.Space) ([]publish.SitePage, error) {
	var asked []string
	var pages []*space.Page
	folder := ""
	cursor := ""
	for {
		res, err := sp.List(index.Query{Folder: &folder, Recursive: true, Limit: 200, Cursor: cursor, Sort: "created"})
		if err != nil {
			return nil, err
		}
		for _, it := range res.Items {
			p, err := sp.Get(it.ID)
			if err != nil {
				if errors.Is(err, space.ErrNotFound) {
					continue
				}
				return nil, err
			}
			if on, _ := space.Public(p.Meta); on {
				pages = append(pages, p)
				asked = append(asked, publish.BaseSlug(p.Meta))
			}
		}
		if res.Next == "" {
			break
		}
		cursor = res.Next
	}
	slugs := publish.AssignSlugs(asked)
	out := make([]publish.SitePage, len(pages))
	for i, p := range pages {
		upd := p.Updated
		if p.LastEditor != nil {
			upd = p.LastEditor.At
		}
		out[i] = publish.SitePage{ID: p.Meta.String("id"), Slug: slugs[i], Folder: p.Folder, Meta: p.Meta, Body: p.Body, Updated: upd}
		if out[i].ID == "" {
			out[i].ID = p.ID
		}
	}
	return out, nil
}

func (l *Local) publishingAnswer(c *Call) PublishingResp {
	sp := c.Space.Space
	cfg := space.PublishConfig{Fields: []string{}, Theme: space.PublishThemeDefault}
	if p := sp.Publish(); p != nil {
		cfg = *p
	}
	out := PublishingResp{Publish: cfg, Targets: map[string]bool{"site": false, "githubPages": true}, Pages: []PublishedPageResp{}}
	g, _ := space.ParseGithubPages(cfg.GithubPages)
	if g == nil {
		return out
	}
	st := l.pagesOf(c.Space.ID)
	st.mu.Lock()
	defer st.mu.Unlock()
	state := "idle"
	if st.pushing {
		state = "pushing"
	}
	out.GithubPages = &GithubPagesResp{Repository: g.Repository, Branch: g.Branch, State: state, LastPush: st.lastPush, LastError: st.lastErr, Pages: st.setting}
	if pgs, err := publicPages(sp); err == nil {
		for _, p := range pgs {
			u := ""
			if st.setting.State == ghpages.PagesOn && st.setting.URL != "" {
				u = strings.TrimRight(st.setting.URL, "/") + "/" + escSlug(p.Slug) + "/"
			}
			out.Pages = append(out.Pages, PublishedPageResp{ID: p.ID, Title: p.Meta.Title(), Slug: p.Slug, URL: u})
		}
	}
	return out
}

func escSlug(s string) string {
	return strings.ReplaceAll(strings.ReplaceAll(s, "%", "%25"), " ", "%20")
}

func (l *Local) getPublishing(c *Call) { WriteJSON(c.W, http.StatusOK, l.publishingAnswer(c)) }

// putPublishing is PUT …/publishing: the section, whole. The engine has no site
// target (site must be false); a new GitHub Pages target is checked with the
// person's own token before it is kept.
func (l *Local) putPublishing(c *Call) {
	var req struct {
		Site        bool      `json:"site"`
		GithubPages any       `json:"githubPages"`
		Slug        string    `json:"slug"`
		Title       string    `json:"title"`
		Home        *string   `json:"home"`
		Fields      *[]string `json:"fields"`
		ShowFolders bool      `json:"showFolders"`
		Index       bool      `json:"index"`
		Theme       string    `json:"theme"`
	}
	if !l.h.readJSON(c.W, c.R, &req, false) {
		return
	}
	if req.Site {
		WriteError(c.W, http.StatusConflict, "setting_locked", "This engine has no public address of its own: publish to GitHub Pages.")
		return
	}
	cfg := space.PublishConfig{GithubPages: req.GithubPages, Slug: strings.TrimSpace(req.Slug), Title: strings.TrimSpace(req.Title), Home: req.Home,
		ShowFolders: req.ShowFolders, Index: req.Index, Theme: req.Theme}
	if req.Fields != nil {
		cfg.Fields = *req.Fields
	}
	g, err := space.ParseGithubPages(cfg.GithubPages)
	if err != nil {
		l.h.fail(c.W, err)
		return
	}
	cfg.GithubPages = nil
	if g != nil {
		cfg.GithubPages = g.Map()
		was, _ := space.ParseGithubPages(spacePublishTarget(c.Space.Space))
		if was == nil || !was.Equal(*g) {
			if cerr := l.checkPages(c.R.Context(), c.Space.ID, *g); cerr != nil {
				var ce *ghpages.CheckError
				reason := "unavailable"
				if errors.As(cerr, &ce) {
					reason = ce.Reason
				}
				WriteJSON(c.W, http.StatusConflict, ErrorBody{Error: "target_unreachable", Message: sentenceOf(cerr.Error()), Reason: reason})
				return
			}
		}
	}
	if _, err := c.Space.Space.SetPublish(space.Author{MaxFile: l.opt.MaxUpload}, &cfg); err != nil {
		l.h.fail(c.W, err)
		return
	}
	// A target turned off or changed takes the files from the old place; a new one is pushed to.
	if rec, _ := l.records().Load(c.Space.ID); rec.Repo != "" || g != nil {
		l.startPush(c.Space.ID, c.Space.Space)
	}
	WriteJSON(c.W, http.StatusOK, l.publishingAnswer(c))
}

func spacePublishTarget(sp *space.Space) any {
	if p := sp.Publish(); p != nil {
		return p.GithubPages
	}
	return nil
}

func sentenceOf(s string) string {
	s = strings.TrimSpace(s)
	if s != "" && !strings.HasSuffix(s, ".") {
		s += "."
	}
	return s
}

func (l *Local) client(spaceID string) (*ghpages.Client, error) {
	tok, err := l.opt.Pages.Token(spaceID)
	if err != nil || tok == "" {
		return nil, &ghpages.CheckError{Reason: "not_connected", Msg: "no GitHub token is kept for this space: connect it to a repository with a token first"}
	}
	return &ghpages.Client{API: l.opt.Pages.API, Token: tok, HTTP: l.opt.Pages.HTTP, UserAgent: "PetalBook"}, nil
}

func (l *Local) checkPages(ctx context.Context, spaceID string, g space.GithubPagesConfig) error {
	cl, err := l.client(spaceID)
	if err != nil {
		return err
	}
	return ghpages.Check(ctx, cl, ghpages.Target{Owner: g.Owner(), Repo: g.Name(), Branch: g.Branch})
}

// putPagePublish is PUT …/pages/{id}/publish: the header's publish (and slug), in a commit; the pages are pushed after.
func (l *Local) putPagePublish(c *Call) {
	var req struct {
		Publish *bool   `json:"publish"`
		Slug    *string `json:"slug"`
	}
	if !l.h.readJSON(c.W, c.R, &req, false) {
		return
	}
	if req.Publish == nil {
		WriteError(c.W, http.StatusBadRequest, "invalid", "Say whether the page is public: publish is true or false.")
		return
	}
	g, _ := space.ParseGithubPages(spacePublishTarget(c.Space.Space))
	if *req.Publish && g == nil {
		WriteError(c.W, http.StatusConflict, "publishing_off", "Publishing is off for this space: turn on a target in its publishing settings first.")
		return
	}
	var slug *string
	if req.Slug != nil {
		t := strings.TrimSpace(*req.Slug)
		slug = &t
	}
	id := c.R.PathValue("id")
	p, err := c.Space.Space.SetPublic(space.Author{MaxFile: l.opt.MaxUpload}, id, *req.Publish, slug)
	if err != nil {
		l.h.fail(c.W, err)
		return
	}
	out := struct {
		Publish bool   `json:"publish"`
		Slug    string `json:"slug"`
		URL     string `json:"url"`
	}{Publish: *req.Publish}
	if *req.Publish {
		pgs, _ := publicPages(c.Space.Space)
		for _, sp := range pgs {
			if sp.ID == id {
				out.Slug = sp.Slug
			}
		}
	} else {
		out.Slug = p.Meta.String("slug")
	}
	if g != nil {
		l.startPush(c.Space.ID, c.Space.Space)
	}
	WriteJSON(c.W, http.StatusOK, out)
}

func (l *Local) postPagesPublish(c *Call) {
	g, _ := space.ParseGithubPages(spacePublishTarget(c.Space.Space))
	if g == nil {
		WriteError(c.W, http.StatusConflict, "publishing_off", "Publishing is off for this space: turn on a target in its publishing settings first.")
		return
	}
	l.startPush(c.Space.ID, c.Space.Space)
	WriteJSON(c.W, http.StatusAccepted, l.publishingAnswer(c).GithubPages)
}

func (l *Local) siteSpec(id string, sp *space.Space, g space.GithubPagesConfig, pgs []publish.SitePage) publish.SiteSpec {
	cfg := sp.Publish()
	spec := publish.SiteSpec{Title: g.Name(), Pages: pgs, Domain: ""}
	if cfg != nil {
		if cfg.Title != "" {
			spec.Title = cfg.Title
		}
		spec.Index, spec.ShowFolders, spec.Fields = cfg.Index, cfg.ShowFolders, cfg.Fields
		if cfg.Home != nil {
			spec.Home = *cfg.Home
		}
	}
	if g.Domain != nil {
		spec.Domain = *g.Domain
		spec.BaseURL = "https://" + *g.Domain + "/"
	}
	spec.AssetSize = func(rel string) (int64, bool) {
		f, st, err := sp.OpenFile(rel)
		if err != nil {
			return 0, false
		}
		defer f.Close()
		return st.Size(), true
	}
	return spec
}

// startPush pushes the space's public pages in the background, one push at a
// time per space; a request that comes while one runs makes it run once more
// when it ends, so that what changed meanwhile is not missed.
func (l *Local) startPush(id string, sp *space.Space) {
	st := l.pagesOf(id)
	st.mu.Lock()
	if st.pushing {
		st.again = true
		st.mu.Unlock()
		return
	}
	st.pushing = true
	st.mu.Unlock()
	l.pushWG.Add(1)
	go func() {
		defer l.pushWG.Done()
		for {
			err := l.pushOnce(id, sp)
			st.mu.Lock()
			now := time.Now()
			if err != nil {
				if st.since.IsZero() {
					st.since = now
				}
				st.attempts++
				code, msg := "unavailable", err.Error()
				st.lastErr = &lastErrorResp{At: RFC3339(now), Code: code, Message: msg, Since: RFC3339(st.since), Attempts: st.attempts}
			} else {
				st.lastErr, st.since, st.attempts = nil, time.Time{}, 0
			}
			if st.again {
				st.again = false
				st.mu.Unlock()
				continue
			}
			st.pushing = false
			st.mu.Unlock()
			return
		}
	}()
}

// pushOnce brings GitHub to what the space says: the files the record lists are
// taken from a place the space no longer publishes to, then the site is pushed
// to the one it does.
func (l *Local) pushOnce(id string, sp *space.Space) error {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer cancel()
	recs := l.records()
	rec, err := recs.Load(id)
	if err != nil {
		return err
	}
	var g *space.GithubPagesConfig
	if cfg := sp.Publish(); cfg != nil {
		g, _ = space.ParseGithubPages(cfg.GithubPages)
	}
	if rec.Repo != "" && (g == nil || !strings.EqualFold(g.Repository, rec.Repo) || g.Branch != rec.Branch) {
		cl, err := l.client(id)
		if err != nil {
			return err
		}
		owner, name, _ := strings.Cut(rec.Repo, "/")
		res, err := ghpages.Push(ctx, cl, ghpages.Target{Owner: owner, Repo: name, Branch: rec.Branch}, nil, ghpages.Options{Message: "Publish pages", Record: rec.Files, Pending: func(in map[string]ghpages.Recorded) error {
			return recs.Save(id, PagesRecord{Repo: rec.Repo, Branch: rec.Branch, Files: in})
		}})
		if err != nil {
			if !ghpages.IsStatus(err, 404) {
				return err
			}
			// The repository is gone: nothing is left there to take away.
		}
		_ = res
		rec = PagesRecord{}
		if err := recs.Save(id, rec); err != nil {
			return err
		}
	}
	if g == nil {
		return nil
	}
	cl, err := l.client(id)
	if err != nil {
		return err
	}
	pgs, err := publicPages(sp)
	if err != nil {
		return err
	}
	built := publish.BuildSite(l.siteSpec(id, sp, *g, pgs))
	t := ghpages.Target{Owner: g.Owner(), Repo: g.Name(), Branch: g.Branch}
	res, err := ghpages.Push(ctx, cl, t, built, ghpages.Options{Message: "Publish pages", Record: rec.Files, Pending: func(in map[string]ghpages.Recorded) error {
		return recs.Save(id, PagesRecord{Repo: g.Repository, Branch: g.Branch, Files: in})
	}, OpenAsset: func(rel string) (io.ReadCloser, error) {
		f, _, err := sp.OpenFile(rel)
		if err != nil {
			return nil, err
		}
		return f, nil
	}})
	if err != nil {
		return err
	}
	if err := recs.Save(id, PagesRecord{Repo: g.Repository, Branch: g.Branch, Files: res.Written}); err != nil {
		return err
	}
	info, perr := ghpages.EnsurePages(ctx, cl, t)
	if perr != nil {
		info = ghpages.PagesInfo{State: ghpages.PagesUnknown}
	}
	st := l.pagesOf(id)
	st.mu.Lock()
	st.lastPush = &lastPushResp{At: RFC3339(time.Now()), Commit: res.Commit, Files: int64(res.Files), Bytes: res.Bytes}
	st.setting = PagesSettingResp{State: info.State, URL: info.URL, Branch: info.Branch}
	st.mu.Unlock()
	return nil
}

// WaitPublishing returns when the pushes under way are done (for tests and shutdown).
func (l *Local) WaitPublishing() { l.pushWG.Wait() }
