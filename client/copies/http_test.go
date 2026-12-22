package copies_test

import (
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"reflect"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
)

// secret is a credential of tests: its tokens in turn, the last for ever.
type secret struct{ toks []string }

func (s *secret) ID() string   { return "cred1" }
func (s *secret) Kind() string { return copies.CredentialToken }
func (s *secret) Token(_ context.Context, fresh bool) (string, error) {
	if fresh && len(s.toks) > 1 {
		s.toks = s.toks[1:]
	}
	return s.toks[0], nil
}

func TestUpstreamAnswers(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Notes", "bo", false)
	tok := srv.Token("bo")
	up := copies.NewUpstream(srv.URL, &secret{[]string{tok}})
	if s, err := up.Session(ctx); err != nil || s.Person != "bo" {
		t.Errorf("%+v %v", s, err)
	}
	if l, err := up.List(ctx); err != nil || len(l) != 1 || l[0].Name != "Notes" || !l[0].Write || l[0].Text == 0 || l[0].Assets != copies.AssetsInSpace {
		t.Errorf("%+v %v", l, err)
	}
	if err := up.Register(ctx, sp.ID, "install1", "laptop"); err != nil || srv.Registered(sp.ID) != "install1" {
		t.Errorf("%v", err)
	}
	h, err := up.Heads(ctx, []copies.Ask{{Space: sp.ID, Unsent: 3}, {Space: "OTHER"}})
	if want := []copies.Head{{Space: sp.ID, Tip: sp.Tip(), Role: "member", State: copies.HeadOK}, {Space: "OTHER", State: copies.HeadGone}}; err != nil || !reflect.DeepEqual(h, want) || srv.Unsent(sp.ID) != 3 {
		t.Errorf("%+v %v", h, err)
	}
	var re *copies.Refusal
	if _, err := up.Info(ctx, "OTHER"); !errors.As(err, &re) || re.Status != 404 {
		t.Errorf("a space that is not there: %v", err)
	}

	// Staged once, not twice.
	sum := "2c26b46b68ffc68ff99b453c1d30413413422d706483bfa0f98a5e886266e7ae"
	open := func() (io.ReadCloser, error) { return io.NopCloser(strings.NewReader("foo")), nil }
	for range 2 {
		if err := up.Stage(ctx, sum, 3, open); err != nil {
			t.Fatal(err)
		}
	}
	if n := srv.Count(copiestest.Stage); n != 1 {
		t.Errorf("sent %d times", n)
	}
	base := sp.Tip()
	a, err := up.Apply(ctx, sp.ID, copies.Change{ID: "c1", Base: base, Files: []copies.ChangeFile{
		{Path: "N.md", ID: "AAAAAAAAA1", Data: []byte("---\nid: AAAAAAAAA1\ntitle: N\n---\nn\n")}, {Path: "assets/x/foo.txt", SHA256: sum}}})
	if err != nil || a.Tip != sp.Tip() || a.Written != 2 {
		t.Fatalf("%+v %v", a, err)
	}
	if _, err := up.Apply(ctx, sp.ID, copies.Change{ID: "c2", Base: base, Files: []copies.ChangeFile{{Path: ".petalbook/x.yml", SHA256: sum}}}); !errors.As(err, &re) || re.Status != 400 || re.Path != ".petalbook/x.yml" {
		t.Errorf("a refused file: %v", err)
	}
	got := map[string]string{}
	if err := up.Files(ctx, sp.ID, []string{"x/foo.txt", "x/none"}, func(p string, _ int64, r io.Reader) error {
		b, err := io.ReadAll(r)
		got[p] = string(b)
		return err
	}); err != nil || !reflect.DeepEqual(got, map[string]string{"x/foo.txt": "foo"}) {
		t.Errorf("%v %v", got, err)
	}
	for _, s := range srv.Seen() {
		if strings.Contains(s, tok) {
			t.Errorf("the token is in an address: %s", s)
		}
	}
}

// What is not an answer of the server never looks like one.
func TestUpstreamTrustsOnlyTheServersOwnAnswers(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	elsewhere := make(chan http.Header, 9)
	other := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		elsewhere <- r.Header
		io.WriteString(w, "{}")
	}))
	t.Cleanup(other.Close)
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Notes", "bo", false)
	up := copies.NewUpstream(srv.URL, &secret{[]string{srv.Token("bo")}})
	for name, c := range map[string]struct {
		f     copiestest.Fault
		off   bool
		after time.Duration
	}{
		"a page of a network's own":        {f: copiestest.Fault{HTML: true}, off: true},
		"a page that refuses":              {f: copiestest.Fault{HTML: true, Status: 401}, off: true},
		"a page that says not found":       {f: copiestest.Fault{HTML: true, Status: 404}, off: true},
		"an answer without the mark":       {f: copiestest.Fault{Foreign: true}, off: true},
		"a refusal without the mark":       {f: copiestest.Fault{Foreign: true, Status: 401}, off: true},
		"another refusal without the mark": {f: copiestest.Fault{Foreign: true, Status: 404}, off: true},
		"a redirect":                       {f: copiestest.Fault{Redirect: other.URL}, off: true},
		"half an answer":                   {f: copiestest.Fault{Cut: true}, off: true},
		"no answer":                        {f: copiestest.Fault{Drop: "before"}, off: true},
		"an answer lost":                   {f: copiestest.Fault{Drop: "after"}, off: true},
		"too often":                        {f: copiestest.Fault{Status: 429, RetryAfter: 7}, after: 7 * time.Second},
		"a proxy's page":                   {f: copiestest.Fault{HTML: true, Status: 502, RetryAfter: 9}, after: 9 * time.Second},
	} {
		srv.Next(copiestest.Heads, c.f)
		_, err := up.Heads(ctx, []copies.Ask{{Space: sp.ID}})
		var u *copies.Unavailable
		if !errors.As(err, &u) || u.Offline != c.off || u.RetryAfter != c.after {
			t.Errorf("%s: %#v", name, err)
		}
	}
	if len(elsewhere) != 0 {
		t.Errorf("a redirect was followed, with %v", <-elsewhere)
	}
}

func TestUpstreamCredentialEnds(t *testing.T) {
	t.Parallel()
	ctx := context.Background()
	srv := copiestest.New(t)
	tok, next := srv.Token("bo"), srv.Token("bo")
	str := func(s string) *string { return &s }
	up := copies.NewUpstream(srv.URL, &secret{[]string{tok}})
	for _, c := range []struct {
		status int
		copies *string
		remove []string
		want   string
	}{{401, str("keep"), nil, "keep"}, {403, str("release"), []string{"S1"}, "release"}, {401, nil, nil, ""}} {
		srv.Credential(tok, func(k *copiestest.Credential) {
			k.Ended, k.Status, k.Copies, k.Remove = true, c.status, c.copies, c.remove
		})
		var e *copies.Ended
		if _, err := up.List(ctx); !errors.As(err, &e) || e.Copies != c.want || !reflect.DeepEqual(e.Remove, c.remove) {
			t.Errorf("%+v: %#v", c, err)
		}
	}
	srv.Forget(tok)
	var e *copies.Ended
	if _, err := up.List(ctx); !errors.As(err, &e) || e.Copies != "" || e.Remove != nil {
		t.Errorf("an unknown token: %#v", err)
	}
	// A source that has another token is asked for it, once.
	up = copies.NewUpstream(srv.URL, &secret{[]string{tok, next}})
	if _, err := up.List(ctx); err != nil {
		t.Errorf("a fresh token was not used: %v", err)
	}
	// An error never shows the token.
	srv.Server.Close()
	if _, err := up.List(ctx); err == nil || strings.Contains(err.Error(), next) {
		t.Errorf("%v", err)
	}
}

func TestParseOrigin(t *testing.T) {
	t.Parallel()
	for in, want := range map[string]string{"https://Notes.example.test/": "https://notes.example.test", "http://127.0.0.1:8080": "http://127.0.0.1:8080",
		"http://notes.example.test": "", "notes.example.test": "", "https://a:b@x.test": "", "https://x.test/path": "", "file:///x": "", "https://x.test?a=b": ""} {
		if got, err := copies.ParseOrigin(in, false); got != want || (err == nil) != (want != "") {
			t.Errorf("%q: %q %v", in, got, err)
		}
	}
}
