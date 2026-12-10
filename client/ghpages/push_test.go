package ghpages_test

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"strings"
	"testing"

	"petalbook.app/core/client/ghpages"
	"petalbook.app/core/client/ghpages/ghtest"
	"petalbook.app/core/engine/publish"
)

type env struct {
	f   *ghtest.Fake
	c   *ghpages.Client
	t   ghpages.Target
	rec map[string]ghpages.Recorded
	max int64
}

func setup(t *testing.T, empty bool) *env {
	t.Helper()
	f := ghtest.New(ghtest.Hooks{})
	f.AddRepo("acme", "site", empty)
	s := ghtest.Server(t, f)
	return &env{f: f, c: &ghpages.Client{API: s.URL, Token: "x"}, t: ghpages.Target{Owner: "acme", Repo: "site", Branch: "gh-pages"}, rec: map[string]ghpages.Recorded{}}
}

func site(files map[string]string) *publish.Built {
	b := &publish.Built{}
	for p, d := range files {
		b.Files = append(b.Files, publish.File{Path: p, Data: []byte(d), Size: int64(len(d)), Sha: publish.BlobSHA([]byte(d))})
		b.Bytes += int64(len(d))
	}
	return b
}

func (e *env) pushErr(b *publish.Built) (ghpages.Result, error) {
	r, err := ghpages.Push(context.Background(), e.c, e.t, b, ghpages.Options{Message: "Publish pages", Record: e.rec, MaxFile: e.max, OpenAsset: func(rel string) (io.ReadCloser, error) {
		return io.NopCloser(strings.NewReader("ASSET:" + rel)), nil
	}})
	if err == nil {
		e.rec = r.Written
	}
	return r, err
}

func push(t *testing.T, e *env, b *publish.Built) ghpages.Result {
	t.Helper()
	r, err := e.pushErr(b)
	if err != nil {
		t.Fatalf("push: %v", err)
	}
	return r
}

func conflictOf(r ghpages.Result, path string) string {
	for _, c := range r.Conflicts {
		if c.Path == path {
			return c.Reason
		}
	}
	return ""
}

func TestPushMakesTheBranchAndLaterPushesAddOneCommitEach(t *testing.T) {
	e := setup(t, false)
	r := push(t, e, site(map[string]string{"index.html": "one", "a/index.html": "A", ".nojekyll": ""}))
	if !r.Created || r.Changed != 3 || len(r.Written) != 3 {
		t.Fatalf("first push: %+v", r)
	}
	cs := e.f.Commits("acme", "site", "gh-pages")
	if len(cs) != 1 || len(cs[0].Parents) != 0 || cs[0].Message != "Publish pages" {
		t.Fatalf("commits: %+v", cs)
	}
	files := e.f.Files("acme", "site", "gh-pages")
	if string(files["index.html"]) != "one" || string(files["a/index.html"]) != "A" {
		t.Fatalf("files: %v", files)
	}
	if _, ok := files[".petalbook-pages.json"]; ok {
		t.Error("a manifest was written: the record is the server's, not the branch's")
	}
	if _, ok := files["README.md"]; ok {
		t.Error("the branch is made from nothing, not from the default branch")
	}
	r = push(t, e, site(map[string]string{"index.html": "two", "a/index.html": "A", ".nojekyll": ""}))
	if r.Created || r.Changed != 1 || r.Unchanged {
		t.Fatalf("second push: %+v", r)
	}
	cs = e.f.Commits("acme", "site", "gh-pages")
	if len(cs) != 2 || cs[0].Parents[0] != cs[1].SHA {
		t.Fatalf("one commit on top: %+v", cs)
	}
	r = push(t, e, site(map[string]string{"index.html": "two", "a/index.html": "A", ".nojekyll": ""}))
	if !r.Unchanged || len(e.f.Commits("acme", "site", "gh-pages")) != 2 {
		t.Fatalf("unchanged push made a commit: %+v", r)
	}
}

func TestOnlyWhatTheRecordListsIsRemovedAndOnlyWhileItIsWhatWasWritten(t *testing.T) {
	e := setup(t, false)
	push(t, e, site(map[string]string{"index.html": "1", "old/index.html": "old", "edited/index.html": "mine"}))
	e.f.Commit("acme", "site", "gh-pages", map[string][]byte{"hand.html": []byte("by hand"), "edited/index.html": []byte("someone else's change")}, nil, "by hand")
	// The branch's own say of what the server wrote is never read: a file listing is no record.
	e.f.Commit("acme", "site", "gh-pages", map[string][]byte{".petalbook-pages.json": []byte(`{"version":1,"files":["hand.html"]}`)}, nil, "a forged manifest")
	r := push(t, e, site(map[string]string{"index.html": "2"}))
	files := e.f.Files("acme", "site", "gh-pages")
	if string(files["hand.html"]) != "by hand" || files[".petalbook-pages.json"] == nil {
		t.Fatalf("a file nobody wrote through the record was touched: %v", files)
	}
	if _, ok := files["old/index.html"]; ok {
		t.Error("a file written and unchanged should have been removed")
	}
	if string(files["edited/index.html"]) != "someone else's change" || conflictOf(r, "edited/index.html") != ghpages.ReasonChanged {
		t.Errorf("a file changed since it was written is left and reported: %v %+v", string(files["edited/index.html"]), r.Conflicts)
	}
	if _, kept := r.Written["edited/index.html"]; kept {
		t.Error("what is not the server's any more stays in its record")
	}
	// A nil site removes what the record lists, nothing else.
	push(t, e, nil)
	files = e.f.Files("acme", "site", "gh-pages")
	if files["hand.html"] == nil || files["index.html"] != nil {
		t.Errorf("%v", fileNames(files))
	}
}

func fileNames(m map[string][]byte) []string {
	var out []string
	for k := range m {
		out = append(out, k)
	}
	return out
}

func TestAFileThatIsInTheBranchAndNotInTheRecordIsNeverOverwritten(t *testing.T) {
	e := setup(t, false)
	e.f.Commit("acme", "site", "gh-pages", map[string][]byte{"index.html": []byte("their home"), "CNAME": []byte("theirs.example.com\n"), "foo/index.html": []byte("their foo"), "bar": []byte("a file where a folder is wanted")}, nil, "theirs")
	r := push(t, e, site(map[string]string{"index.html": "ours", "CNAME": "ours.example.com\n", "foo/index.html": "our foo", "bar/index.html": "our bar", "new/index.html": "new", ".nojekyll": ""}))
	files := e.f.Files("acme", "site", "gh-pages")
	for p, want := range map[string]string{"index.html": "their home", "CNAME": "theirs.example.com\n", "foo/index.html": "their foo", "bar": "a file where a folder is wanted"} {
		if string(files[p]) != want {
			t.Errorf("%s was overwritten: %q", p, files[p])
		}
	}
	for _, p := range []string{"index.html", "CNAME", "foo/index.html", "bar/index.html"} {
		if conflictOf(r, p) != ghpages.ReasonTaken {
			t.Errorf("%s is not reported: %+v", p, r.Conflicts)
		}
	}
	if string(files["new/index.html"]) != "new" || r.Written["new/index.html"].SHA == "" {
		t.Error("the rest was not pushed")
	}
}

func TestPushNeverForcesWhenTheBranchMoves(t *testing.T) {
	e := setup(t, false)
	push(t, e, site(map[string]string{"index.html": "1"}))
	e.f.BeforeRef = func(owner, name string) {
		e.f.Commit(owner, name, "gh-pages", map[string][]byte{"hand.html": []byte("h")}, nil, "someone pushed")
	}
	push(t, e, site(map[string]string{"index.html": "2"}))
	files := e.f.Files("acme", "site", "gh-pages")
	if string(files["hand.html"]) != "h" || string(files["index.html"]) != "2" {
		t.Fatalf("someone else's commit was lost or the push did not land: %v", files)
	}
	cs := e.f.Commits("acme", "site", "gh-pages")
	if len(cs) != 3 || cs[1].Message != "someone pushed" {
		t.Fatalf("history rewritten: %d", len(cs))
	}
}

func TestBinaryFilesGoThroughBlobsAndUnchangedOnesAreNotSentAgain(t *testing.T) {
	e := setup(t, false)
	b := site(map[string]string{"index.html": "x"})
	b.Files = append(b.Files, publish.File{Path: "assets/pic.png", Asset: "assets/pic.png", Size: 6})
	opts := func() ghpages.Options {
		return ghpages.Options{Record: e.rec, OpenAsset: func(rel string) (io.ReadCloser, error) {
			return io.NopCloser(bytes.NewReader([]byte{0xff, 0xfe, 0x00, 'p', 'n', 'g'})), nil
		}}
	}
	r, err := ghpages.Push(context.Background(), e.c, e.t, b, opts())
	if err != nil {
		t.Fatal(err)
	}
	e.rec = r.Written
	if got := e.f.Files("acme", "site", "gh-pages")["assets/pic.png"]; !bytes.Equal(got, []byte{0xff, 0xfe, 0x00, 'p', 'n', 'g'}) {
		t.Fatalf("binary: %v", got)
	}
	if e.f.Count("blob") != 1 {
		t.Errorf("one blob for the binary file, small text goes inline: %d", e.f.Count("blob"))
	}
	if _, err := ghpages.Push(context.Background(), e.c, e.t, b, opts()); err != nil {
		t.Fatal(err)
	}
	if e.f.Count("blob") != 1 || e.f.Count("tree") != 1 {
		t.Errorf("a second identical push sent blobs %d trees %d", e.f.Count("blob"), e.f.Count("tree"))
	}
}

func TestAPushNeverHoldsTheSiteAndNeverRendersWhatIsThereAlready(t *testing.T) {
	e := setup(t, false)
	const n = 1000
	rendered := 0
	b := &publish.Built{}
	mk := func(i int) publish.File {
		body := fmt.Sprintf("page %d %s", i, strings.Repeat("x", 2000))
		return publish.File{Path: fmt.Sprintf("p%04d/index.html", i), Size: int64(len(body)), Sha: publish.BlobSHA([]byte(body)), Gen: func() []byte { rendered++; return []byte(body) }}
	}
	for i := 0; i < n; i++ {
		b.Files = append(b.Files, mk(i))
	}
	big := strings.Repeat("big text ", 40000) // 360 KB: over the inline limit
	b.Files = append(b.Files, publish.File{Path: "big.txt", Data: []byte(big), Size: int64(len(big)), Sha: publish.BlobSHA([]byte(big))})
	push(t, e, b)
	if rendered != n {
		t.Fatalf("rendered %d", rendered)
	}
	stats := e.f.TreeRequests()
	if len(stats) < n/200 {
		t.Fatalf("%d tree requests for %d files: the entries were not sent in batches", len(stats), n)
	}
	for i, s := range stats {
		if s.Entries > 200 || s.InlineBytes > 1<<20+2100 {
			t.Errorf("tree request %d holds %d entries and %d bytes", i, s.Entries, s.InlineBytes)
		}
	}
	if e.f.Count("blob") != 1 {
		t.Errorf("a text file over 256 KiB is a blob of its own, made as the push goes: %d blobs", e.f.Count("blob"))
	}
	rendered = 0
	r := push(t, e, b)
	if !r.Unchanged || rendered != 0 {
		t.Errorf("a push of what is there rendered %d pages (%+v)", rendered, r)
	}
}

func TestAFileTooLargeIsLeftOutAndARemovalIsNeverBlockedBySize(t *testing.T) {
	e := setup(t, false)
	e.max = 10
	b := site(map[string]string{"index.html": "ok", "b/index.html": "bee"})
	b.Files = append(b.Files, publish.File{Path: "assets/huge.bin", Asset: "assets/huge.bin", Size: 150})
	r := push(t, e, b)
	if conflictOf(r, "assets/huge.bin") != ghpages.ReasonFileTooLarge {
		t.Fatalf("%+v", r.Conflicts)
	}
	files := e.f.Files("acme", "site", "gh-pages")
	if files["b/index.html"] == nil || files["assets/huge.bin"] != nil {
		t.Fatalf("%v", fileNames(files))
	}
	// B is unpublished while the site still has a file too large: B goes.
	b2 := site(map[string]string{"index.html": "ok"})
	b2.Files = append(b2.Files, publish.File{Path: "assets/huge.bin", Asset: "assets/huge.bin", Size: 150})
	b2.Bytes = ghpages.MaxSiteBytes * 2
	r = push(t, e, b2)
	if e.f.Files("acme", "site", "gh-pages")["b/index.html"] != nil || len(r.Removed) != 1 {
		t.Fatalf("a removal was blocked by size: %+v", r)
	}
}

func TestATruncatedListingIsReadFolderByFolder(t *testing.T) {
	e := setup(t, false)
	e.f.Commit("acme", "site", "gh-pages", map[string][]byte{"a/x.html": []byte("1"), "a/b/y.html": []byte("2"), "c.html": []byte("3"), "index.html": []byte("theirs"), "d/e/f/z.html": []byte("4")}, nil, "theirs")
	e.f.TruncateAt = 2
	r := push(t, e, site(map[string]string{"index.html": "ours", "a/b/y.html": "ours", "new.html": "n"}))
	if conflictOf(r, "index.html") != ghpages.ReasonTaken || conflictOf(r, "a/b/y.html") != ghpages.ReasonTaken {
		t.Fatalf("a listing that was cut short hid files: %+v", r.Conflicts)
	}
	files := e.f.Files("acme", "site", "gh-pages")
	if string(files["index.html"]) != "theirs" || string(files["new.html"]) != "n" || files["d/e/f/z.html"] == nil {
		t.Fatalf("%v", fileNames(files))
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

func TestAFileThatWasThereAlreadyIsAdoptedAndNeverRemoved(t *testing.T) {
	e := setup(t, false)
	e.f.Commit("acme", "site", "gh-pages", map[string][]byte{".nojekyll": {}, "CNAME": []byte("docs.example.com\n")}, nil, "by hand")
	r := push(t, e, site(map[string]string{"index.html": "x", ".nojekyll": "", "CNAME": "docs.example.com\n"}))
	if !r.Written[".nojekyll"].Adopted || !r.Written["CNAME"].Adopted || r.Written["index.html"].Adopted {
		t.Fatalf("%+v", r.Written)
	}
	if conflictOf(r, "CNAME") != "" {
		t.Errorf("identical bytes are no conflict: %+v", r.Conflicts)
	}
	push(t, e, nil)
	files := e.f.Files("acme", "site", "gh-pages")
	if string(files["CNAME"]) != "docs.example.com\n" {
		t.Errorf("an adopted file was removed: %v", fileNames(files))
	}
	if _, ok := files[".nojekyll"]; !ok {
		t.Error("an adopted file was removed: .nojekyll")
	}
	if _, ok := files["index.html"]; ok {
		t.Error("what the server wrote stayed")
	}
	if len(e.rec) != 0 {
		t.Errorf("the record keeps %v", e.rec)
	}
}

func TestTheRecordHoldsTheContentThatWasSentNotTheFirstRendering(t *testing.T) {
	e := setup(t, false)
	first := []byte("first rendering")
	second := []byte("second rendering, different")
	calls := 0
	b := &publish.Built{Files: []publish.File{{Path: "a/index.html", Size: int64(len(first)), Sha: publish.BlobSHA(first), Gen: func() []byte {
		calls++
		return second
	}}}}
	r := push(t, e, b)
	if calls != 1 {
		t.Fatalf("rendered %d times", calls)
	}
	if got := r.Written["a/index.html"].SHA; got != publish.BlobSHA(second) {
		t.Errorf("the record names %s, the bytes sent are %s", got, publish.BlobSHA(second))
	}
	if string(e.f.Files("acme", "site", "gh-pages")["a/index.html"]) != string(second) {
		t.Fatal("not sent")
	}
	// What is removed later is found by that name: the file goes.
	push(t, e, nil)
	if _, ok := e.f.Files("acme", "site", "gh-pages")["a/index.html"]; ok {
		t.Error("a file written from a second rendering could not be removed")
	}
}

func TestThePendingRecordIsGivenBeforeTheBranchMoves(t *testing.T) {
	e := setup(t, false)
	push(t, e, site(map[string]string{"old/index.html": "old", "keep.html": "k"}))
	before := e.f.Head("acme", "site", "gh-pages")
	var got map[string]ghpages.Recorded
	moved := "?"
	r, err := ghpages.Push(context.Background(), e.c, e.t, site(map[string]string{"keep.html": "k", "new/index.html": "n"}), ghpages.Options{Record: e.rec,
		Pending: func(in map[string]ghpages.Recorded) error {
			got = in
			moved = e.f.Head("acme", "site", "gh-pages")
			return nil
		}})
	if err != nil {
		t.Fatal(err)
	}
	if moved != before {
		t.Error("the branch had moved when the pending record was given")
	}
	// It lists what was there and what is new: a path about to be removed is still in it.
	for _, p := range []string{"old/index.html", "keep.html", "new/index.html"} {
		if _, ok := got[p]; !ok {
			t.Errorf("%s is not in the pending record", p)
		}
	}
	if _, gone := r.Written["old/index.html"]; gone {
		t.Error("the final record has a removed file")
	}
	// A record that cannot be kept stops the push before the branch moves.
	head := e.f.Head("acme", "site", "gh-pages")
	_, err = ghpages.Push(context.Background(), e.c, e.t, site(map[string]string{"x/index.html": "x"}), ghpages.Options{Record: r.Written,
		Pending: func(map[string]ghpages.Recorded) error { return errors.New("no room") }})
	if err == nil || e.f.Head("acme", "site", "gh-pages") != head {
		t.Fatalf("the branch moved though the record could not be kept: %v", err)
	}
}
