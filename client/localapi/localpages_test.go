package localapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/ghpages/ghtest"
	"petalbook.app/core/client/localstate"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// The engine publishes to GitHub Pages the way the server does, with the person's own token.
func TestTheEnginePublishesToGitHubPages(t *testing.T) {
	t.Parallel()
	fake := ghtest.New(ghtest.Hooks{Authorize: func(r *http.Request, owner, name, need string) int {
		if r.Header.Get("Authorization") != "Bearer person-token" {
			return 401
		}
		return 0
	}})
	fake.AddRepo("tang", "site", false)
	srv := ghtest.Server(t, fake)

	sp := openSpaceTB(t)
	st, err := localstate.Open(context.Background(), filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	var token = "person-token"
	l, err := newLocal(context.Background(), LocalOptions{Space: sp, State: st, DraftIdle: time.Hour, DraftMax: 2 * time.Hour,
		Pages: &PagesOptions{API: srv.URL, Token: func(string) (string, error) { return token, nil }}}, localRoutes)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(l.Close)
	call := func(h func(*Call), method, body, id string) *httptest.ResponseRecorder {
		r := httptest.NewRequest(method, "/x", strings.NewReader(body))
		r.Header.Set("Content-Type", "application/json")
		r.SetPathValue("id", id)
		rec := httptest.NewRecorder()
		h(&Call{W: rec, R: r, Space: &Opened{Space: sp, ID: LocalSpaceID, Name: "Notes", CanManage: true}})
		return rec
	}
	pub, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Welcome"}}, Body: "hello $x$"})
	if err != nil {
		t.Fatal(err)
	}
	priv, _ := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Private"}}, Body: "TOPSECRET"})
	_ = priv
	target := func(repo string) string {
		return `{"site":false,"githubPages":{"repository":"` + repo + `","via":"user"},"slug":"","title":"Notes site","fields":[]}`
	}

	// The engine has no public address: no site target; and a target that cannot be pushed to is not kept.
	if rec := call(l.putPublishing, "PUT", `{"site":true,"slug":"x","fields":[]}`, ""); rec.Code != 409 {
		t.Fatalf("site: %d %s", rec.Code, rec.Body)
	}
	rec := call(l.putPublishing, "PUT", target("tang/nope"), "")
	var eb ErrorBody
	_ = json.Unmarshal(rec.Body.Bytes(), &eb)
	if rec.Code != 409 || eb.Error != "target_unreachable" || eb.Reason != "not_found" {
		t.Fatalf("unreachable: %d %s", rec.Code, rec.Body)
	}
	if sp.Publish() != nil {
		t.Fatal("a refused target was kept")
	}
	if rec := call(l.putPublishing, "PUT", target("tang/site"), ""); rec.Code != 200 {
		t.Fatalf("save: %d %s", rec.Code, rec.Body)
	}
	if rec := call(l.putPagePublish, "PUT", `{"publish":true}`, pub.ID); rec.Code != 200 {
		t.Fatalf("publish page: %d %s", rec.Code, rec.Body)
	}
	l.WaitPublishing()
	files := fake.Files("tang", "site", "gh-pages")
	if !strings.Contains(string(files["welcome/index.html"]), "hello") || files["index.html"] == nil || files["_static/katex.js"] == nil {
		t.Fatalf("files: %d", len(files))
	}
	for p, d := range files {
		if strings.Contains(string(d), "TOPSECRET") {
			t.Errorf("%s has a page that is not public", p)
		}
	}
	// A push now is one more commit only when something changed.
	before := len(fake.Commits("tang", "site", "gh-pages"))
	if rec := call(l.postPagesPublish, "POST", "", ""); rec.Code != 202 {
		t.Fatalf("publish now: %d %s", rec.Code, rec.Body)
	}
	l.WaitPublishing()
	if n := len(fake.Commits("tang", "site", "gh-pages")); n != before {
		t.Errorf("nothing changed, yet %d commits were made", n-before)
	}
	got := call(l.getPublishing, "GET", "", "")
	var ans PublishingResp
	_ = json.Unmarshal(got.Body.Bytes(), &ans)
	if ans.GithubPages == nil || ans.GithubPages.LastPush == nil || ans.GithubPages.LastError != nil || ans.Targets["site"] {
		t.Fatalf("%s", got.Body)
	}
	// Unpublishing removes its files with the push that follows.
	if rec := call(l.putPagePublish, "PUT", `{"publish":false}`, pub.ID); rec.Code != 200 {
		t.Fatalf("unpublish: %d %s", rec.Code, rec.Body)
	}
	l.WaitPublishing()
	if _, ok := fake.Files("tang", "site", "gh-pages")["welcome/index.html"]; ok {
		t.Error("an unpublished page stayed")
	}
	// No token: the failure is shown, and a target is not saved.
	token = ""
	if rec := call(l.putPublishing, "PUT", target("tang/other"), ""); rec.Code != 409 {
		t.Fatalf("no token: %d %s", rec.Code, rec.Body)
	}
}

type localPagesWorld struct {
	t     *testing.T
	fake  *ghtest.Fake
	sp    *space.Space
	l     *Local
	token string
}

func newLocalPagesWorld(t *testing.T) *localPagesWorld {
	t.Helper()
	w := &localPagesWorld{t: t, token: "person-token"}
	w.fake = ghtest.New(ghtest.Hooks{})
	w.fake.AddRepo("tang", "site", false)
	w.fake.AddRepo("tang", "other", false)
	srv := ghtest.Server(t, w.fake)
	w.sp = openSpaceTB(t)
	st, err := localstate.Open(context.Background(), filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	w.l, err = newLocal(context.Background(), LocalOptions{Space: w.sp, State: st, DraftIdle: time.Hour, DraftMax: 2 * time.Hour,
		Pages: &PagesOptions{API: srv.URL, Token: func(string) (string, error) { return w.token, nil }}}, localRoutes)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(w.l.Close)
	return w
}

func (w *localPagesWorld) call(h func(*Call), method, body, id string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, "/x", strings.NewReader(body))
	r.Header.Set("Content-Type", "application/json")
	r.SetPathValue("id", id)
	rec := httptest.NewRecorder()
	h(&Call{W: rec, R: r, Space: &Opened{Space: w.sp, ID: LocalSpaceID, Name: "Notes", CanManage: true}})
	return rec
}

func (w *localPagesWorld) target(repo string) {
	w.t.Helper()
	body := `{"site":false,"githubPages":{"repository":"` + repo + `","via":"user"},"slug":"","title":"Notes site","fields":[]}`
	if rec := w.call(w.l.putPublishing, "PUT", body, ""); rec.Code != 200 {
		w.t.Fatalf("save %s: %d %s", repo, rec.Code, rec.Body)
	}
	w.l.WaitPublishing()
}

func (w *localPagesWorld) page(title string) string {
	w.t.Helper()
	p, err := w.sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: title}}, Body: title + " text"})
	if err != nil {
		w.t.Fatal(err)
	}
	return p.ID
}

func TestTurningTheTargetOffOrChangingTheRepositoryTakesTheOldFilesAway(t *testing.T) {
	t.Parallel()
	w := newLocalPagesWorld(t)
	w.target("tang/site")
	id := w.page("Welcome")
	if rec := w.call(w.l.putPagePublish, "PUT", `{"publish":true}`, id); rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	w.l.WaitPublishing()
	if w.fake.Files("tang", "site", "gh-pages")["welcome/index.html"] == nil {
		t.Fatal("not pushed")
	}
	if cs := w.fake.Commits("tang", "site", "gh-pages"); cs[0].Message != "Publish pages" {
		t.Errorf("the commit message is %q: it must name neither the space nor its commit", cs[0].Message)
	}
	w.fake.Commit("tang", "site", "gh-pages", map[string][]byte{"hand.html": []byte("mine")}, nil, "by hand")
	// Another repository: the files leave the old one, nothing of the person's does.
	w.target("tang/other")
	old := w.fake.Files("tang", "site", "gh-pages")
	if old["welcome/index.html"] != nil || old["index.html"] != nil || string(old["hand.html"]) != "mine" {
		t.Fatalf("old repository: %v", len(old))
	}
	if w.fake.Files("tang", "other", "gh-pages")["welcome/index.html"] == nil {
		t.Fatal("the new repository got nothing")
	}
	// The target off: the files go too.
	if rec := w.call(w.l.putPublishing, "PUT", `{"site":false,"githubPages":null,"slug":"","fields":[]}`, ""); rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	w.l.WaitPublishing()
	if f := w.fake.Files("tang", "other", "gh-pages"); f["welcome/index.html"] != nil || f["index.html"] != nil {
		t.Fatalf("the files stayed after the target was turned off: %v", len(f))
	}
}

func TestARequestWhileAPushRunsMakesItRunOnceMore(t *testing.T) {
	t.Parallel()
	w := newLocalPagesWorld(t)
	w.target("tang/site")
	first := w.page("First")
	entered := make(chan struct{})
	release := make(chan struct{})
	w.fake.BeforeRef = func(string, string) { close(entered); <-release }
	if rec := w.call(w.l.putPagePublish, "PUT", `{"publish":true}`, first); rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	<-entered
	second := w.page("Second")
	if rec := w.call(w.l.putPagePublish, "PUT", `{"publish":true}`, second); rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	close(release)
	w.l.WaitPublishing()
	files := w.fake.Files("tang", "site", "gh-pages")
	if files["first/index.html"] == nil || files["second/index.html"] == nil {
		t.Fatalf("a request made while a push ran was lost: %v", len(files))
	}
}
