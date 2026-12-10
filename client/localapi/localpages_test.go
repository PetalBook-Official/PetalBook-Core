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
