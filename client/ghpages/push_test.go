package ghpages_test

import (
	"bytes"
	"context"
	"errors"
	"io"
	"strings"
	"testing"

	"petalbook.app/core/client/ghpages"
	"petalbook.app/core/client/ghpages/ghtest"
	"petalbook.app/core/engine/publish"
)

type env struct {
	f *ghtest.Fake
	c *ghpages.Client
	t ghpages.Target
}

func setup(t *testing.T, empty bool) env {
	t.Helper()
	f := ghtest.New(ghtest.Hooks{})
	f.AddRepo("acme", "site", empty)
	s := ghtest.Server(t, f)
	return env{f, &ghpages.Client{API: s.URL, Token: "x"}, ghpages.Target{Owner: "acme", Repo: "site", Branch: "gh-pages"}}
}

func site(files map[string]string) *publish.Built {
	b := &publish.Built{}
	for p, d := range files {
		b.Files = append(b.Files, publish.File{Path: p, Data: []byte(d), Size: int64(len(d))})
		b.Bytes += int64(len(d))
	}
	return b
}

func push(t *testing.T, e env, b *publish.Built) ghpages.Result {
	t.Helper()
	r, err := ghpages.Push(context.Background(), e.c, e.t, b, ghpages.Options{Message: "Publish handbook at abc123", OpenAsset: func(rel string) (io.ReadCloser, error) {
		return io.NopCloser(strings.NewReader("ASSET:" + rel)), nil
	}})
	if err != nil {
		t.Fatalf("push: %v", err)
	}
	return r
}

func TestPushMakesTheBranchAndLaterPushesAddOneCommitEach(t *testing.T) {
	e := setup(t, false)
	r := push(t, e, site(map[string]string{"index.html": "one", "a/index.html": "A", ".nojekyll": ""}))
	if !r.Created || r.Changed != 3 {
		t.Fatalf("first push: %+v", r)
	}
	cs := e.f.Commits("acme", "site", "gh-pages")
	if len(cs) != 1 || len(cs[0].Parents) != 0 || cs[0].Message != "Publish handbook at abc123" {
		t.Fatalf("commits: %+v", cs)
	}
	files := e.f.Files("acme", "site", "gh-pages")
	if string(files["index.html"]) != "one" || string(files["a/index.html"]) != "A" || files[publish.ManifestName] == nil {
		t.Fatalf("files: %v", files)
	}
	if _, ok := files["README.md"]; ok {
		t.Error("the branch is made from nothing, not from the default branch")
	}
	// The default branch is untouched.
	if _, ok := e.f.Files("acme", "site", "main")["README.md"]; !ok {
		t.Error("main changed")
	}

	r = push(t, e, site(map[string]string{"index.html": "two", "a/index.html": "A", ".nojekyll": ""}))
	if r.Created || r.Changed != 1 || r.Unchanged {
		t.Fatalf("second push: %+v", r)
	}
	cs = e.f.Commits("acme", "site", "gh-pages")
	if len(cs) != 2 || cs[0].Parents[0] != cs[1].SHA {
		t.Fatalf("one commit on top: %+v", cs)
	}

	// Nothing differs: no commit.
	r = push(t, e, site(map[string]string{"index.html": "two", "a/index.html": "A", ".nojekyll": ""}))
	if !r.Unchanged || len(e.f.Commits("acme", "site", "gh-pages")) != 2 {
		t.Fatalf("unchanged push made a commit: %+v", r)
	}
}

func TestHandMadeFilesStayAndOnlyListedPathsAreRemoved(t *testing.T) {
	e := setup(t, false)
	push(t, e, site(map[string]string{"index.html": "1", "old/index.html": "old", "keep.txt": "mine-from-pb"}))
	e.f.Commit("acme", "site", "gh-pages", map[string][]byte{"hand.html": []byte("by hand"), "docs/readme.txt": []byte("x")}, nil, "by hand")
	push(t, e, site(map[string]string{"index.html": "2"}))
	files := e.f.Files("acme", "site", "gh-pages")
	if string(files["hand.html"]) != "by hand" || files["docs/readme.txt"] == nil {
		t.Errorf("a hand-made file was touched: %v", files)
	}
	for _, gone := range []string{"old/index.html", "keep.txt"} {
		if _, ok := files[gone]; ok {
			t.Errorf("%s should have been removed", gone)
		}
	}
	if string(files["index.html"]) != "2" {
		t.Error("index not replaced")
	}
	// A file a person made at a path the manifest does not list is never replaced or removed, even when it is later removed from the site.
	e.f.Commit("acme", "site", "gh-pages", map[string][]byte{"people.html": []byte("p")}, nil, "by hand")
	push(t, e, nil)
	files = e.f.Files("acme", "site", "gh-pages")
	if files["people.html"] == nil || files["hand.html"] == nil || files["index.html"] != nil {
		t.Errorf("a nil site removes what the manifest lists and nothing else: %v", files)
	}
}

func TestPushNeverForcesWhenTheBranchMoves(t *testing.T) {
	e := setup(t, false)
	push(t, e, site(map[string]string{"index.html": "1"}))
	e.f.BeforeRef = func(owner, name string) {
		e.f.Commit(owner, name, "gh-pages", map[string][]byte{"hand.html": []byte("h")}, nil, "someone pushed")
	}
	r := push(t, e, site(map[string]string{"index.html": "2"}))
	files := e.f.Files("acme", "site", "gh-pages")
	if string(files["hand.html"]) != "h" || string(files["index.html"]) != "2" {
		t.Fatalf("someone else's commit was lost or the push did not land: %v (%+v)", files, r)
	}
	cs := e.f.Commits("acme", "site", "gh-pages")
	if len(cs) != 3 || cs[1].Message != "someone pushed" {
		var ms []string
		for _, c := range cs {
			ms = append(ms, c.Message)
		}
		t.Fatalf("history rewritten: %v", ms)
	}
}

func TestBinaryFilesGoThroughBlobsAndUnchangedOnesAreNotSentAgain(t *testing.T) {
	e := setup(t, false)
	b := site(map[string]string{"index.html": "x"})
	b.Files = append(b.Files, publish.File{Path: "assets/pic.png", Asset: "assets/pic.png", Size: 14})
	e.c.UserAgent = "test"
	opts := ghpages.Options{OpenAsset: func(rel string) (io.ReadCloser, error) {
		return io.NopCloser(bytes.NewReader([]byte{0xff, 0xfe, 0x00, 'p', 'n', 'g'})), nil
	}}
	if _, err := ghpages.Push(context.Background(), e.c, e.t, b, opts); err != nil {
		t.Fatal(err)
	}
	if got := e.f.Files("acme", "site", "gh-pages")["assets/pic.png"]; !bytes.Equal(got, []byte{0xff, 0xfe, 0x00, 'p', 'n', 'g'}) {
		t.Fatalf("binary: %v", got)
	}
	if e.f.Count("blob") != 1 {
		t.Errorf("one blob for the binary file, text goes inline: %d", e.f.Count("blob"))
	}
	if _, err := ghpages.Push(context.Background(), e.c, e.t, b, opts); err != nil {
		t.Fatal(err)
	}
	if e.f.Count("blob") != 1 || e.f.Count("tree") != 1 {
		t.Errorf("a second identical push sent blobs %d trees %d", e.f.Count("blob"), e.f.Count("tree"))
	}
}

func TestTooLargeIsRefusedBeforeAnythingIsSent(t *testing.T) {
	e := setup(t, false)
	b := site(map[string]string{"index.html": "x"})
	b.Bytes = ghpages.MaxSiteBytes + 1
	if _, err := ghpages.Push(context.Background(), e.c, e.t, b, ghpages.Options{}); !errors.Is(err, ghpages.ErrTooLarge) {
		t.Fatalf("err = %v", err)
	}
	if len(e.f.Log()) != 0 {
		t.Errorf("requests were made: %v", e.f.Log())
	}
}

func TestEmptyPushOfNothingMakesNoBranch(t *testing.T) {
	e := setup(t, false)
	r := push(t, e, nil)
	if !r.Unchanged || e.f.Head("acme", "site", "gh-pages") != "" {
		t.Fatalf("a removal where nothing was written made a branch: %+v", r)
	}
}

func TestCheckReasons(t *testing.T) {
	e := setup(t, false)
	ctx := context.Background()
	if err := ghpages.Check(ctx, e.c, e.t); err != nil {
		t.Fatalf("a repository with a default branch: %v", err)
	}
	reason := func(err error) string {
		var ce *ghpages.CheckError
		if errors.As(err, &ce) {
			return ce.Reason
		}
		return "none"
	}
	if got := reason(ghpages.Check(ctx, e.c, ghpages.Target{Owner: "acme", Repo: "nope", Branch: "gh-pages"})); got != ghpages.ReasonNotFound {
		t.Errorf("missing repository: %s", got)
	}
	e2 := setup(t, true)
	if got := reason(ghpages.Check(ctx, e2.c, e2.t)); got != ghpages.ReasonEmpty {
		t.Errorf("empty repository: %s", got)
	}
}

func TestEnsurePages(t *testing.T) {
	e := setup(t, false)
	ctx := context.Background()
	push(t, e, site(map[string]string{"index.html": "x"}))
	info, err := ghpages.EnsurePages(ctx, e.c, e.t)
	if err != nil || info.State != ghpages.PagesOn || !info.Enabled || info.URL != "https://acme.github.io/site/" || info.Branch != "gh-pages" {
		t.Fatalf("turned on: %+v %v", info, err)
	}
	info, err = ghpages.EnsurePages(ctx, e.c, e.t)
	if err != nil || info.State != ghpages.PagesOn || info.Enabled {
		t.Fatalf("already on is left alone: %+v %v", info, err)
	}
	e3 := setup(t, false)
	push(t, e3, site(map[string]string{"index.html": "x"}))
	e3.f.FailAlways("enable", 403)
	info, err = ghpages.EnsurePages(ctx, e3.c, e3.t)
	if err != nil || info.State != ghpages.PagesOff {
		t.Fatalf("no permission: %+v %v", info, err)
	}
}
