package space

import (
	"strings"
	"testing"

	"petalbook.app/core/engine/page"
)

func TestPublishSectionIsKeptInSpaceYML(t *testing.T) {
	t.Parallel()
	s := open(t)
	if s.Publish() != nil {
		t.Fatal("a new space has a section")
	}
	home := "01JD3K8Q7Z"
	got, err := s.SetPublish(Author{}, &PublishConfig{Site: true, Slug: "handbook", Title: "Team handbook", Home: &home, Fields: []string{"tags"}, Index: true})
	if err != nil {
		t.Fatal(err)
	}
	if got == nil || !got.Site || got.Slug != "handbook" || got.Theme != "default" || *got.Home != home || got.Fields[0] != "tags" || !got.Index {
		t.Fatalf("got %+v", got)
	}
	yml := iconYML(t, s)
	for _, want := range []string{"publish:", "site: true", "githubPages: null", "slug: handbook", "theme: default", "fields: [tags]"} {
		if !strings.Contains(yml, want) {
			t.Errorf("space.yml lacks %q:\n%s", want, yml)
		}
	}
	if _, err := s.SetPublish(Author{}, nil); err != nil || s.Publish() != nil {
		t.Fatalf("removing: %v", err)
	}
}

func TestPublishSectionChecks(t *testing.T) {
	t.Parallel()
	s := open(t)
	bad := []PublishConfig{
		{Site: true}, // no slug
		{Slug: "Big Letters"},
		{Slug: strings.Repeat("a", 64)},
		{Slug: "ok", Theme: "fancy"},
		{Slug: "ok", Fields: []string{"id"}},
		{Slug: "ok", Fields: []string{"a", "a"}},
		{Slug: "ok", Title: "two\nlines"},
	}
	for _, c := range bad {
		if _, err := s.SetPublish(Author{}, &c); err == nil {
			t.Errorf("%+v was accepted", c)
		}
	}
}

func TestSaveNeverChangesPublishFields(t *testing.T) {
	t.Parallel()
	s := open(t)
	p, err := s.Create(Author{}, CreateInput{Meta: page.Meta{{Key: "title", Value: "Intro"}}, Body: "hello"})
	if err != nil {
		t.Fatal(err)
	}
	// A page created with the fields asked for does not get them.
	q, err := s.Create(Author{}, CreateInput{Meta: page.Meta{{Key: "title", Value: "Born public"}, {Key: "publish", Value: true}, {Key: "slug", Value: "x"}}})
	if err != nil {
		t.Fatal(err)
	}
	if on, _ := Public(q.Meta); on {
		t.Fatal("a new page was made public by its header")
	}
	if v, _ := q.Meta.Get("slug"); v != "x" {
		t.Fatalf("a slug a page is made with is kept for when it is public: %v", q.Meta)
	}
	// A save that asks for it does not make it public ...
	p, err = s.Save(Author{}, p.ID, p.Rev, append(p.Meta.Clone(), page.Field{Key: "publish", Value: true}), "hello")
	if err != nil {
		t.Fatal(err)
	}
	if on, _ := Public(p.Meta); on {
		t.Fatal("a save made the page public")
	}
	// ... SetPublic does ...
	slug := "intro"
	p, err = s.SetPublic(Author{}, p.ID, true, &slug)
	if err != nil {
		t.Fatal(err)
	}
	if on, sl := Public(p.Meta); !on || sl != "intro" {
		t.Fatalf("meta %v", p.Meta)
	}
	// ... and a save that says nothing of it, or something else, leaves it.
	var meta page.Meta
	for _, f := range p.Meta {
		if f.Key != "publish" && f.Key != "slug" {
			meta = append(meta, f)
		}
	}
	meta = append(meta, page.Field{Key: "slug", Value: "other"})
	p, err = s.Save(Author{}, p.ID, p.Rev, meta, "changed")
	if err != nil {
		t.Fatal(err)
	}
	if on, sl := Public(p.Meta); !on || sl != "intro" {
		t.Fatalf("a save changed the fields: %v", p.Meta)
	}
	// Off keeps the slug.
	p, err = s.SetPublic(Author{}, p.ID, false, nil)
	if err != nil {
		t.Fatal(err)
	}
	if on, _ := Public(p.Meta); on || p.Meta.String("slug") != "intro" {
		t.Fatalf("off: %v", p.Meta)
	}
	if _, err := s.SetPublic(Author{}, p.ID, true, ptr("a/b")); err == nil {
		t.Error("a slug with a slash was accepted")
	}
}

func TestGithubPagesTarget(t *testing.T) {
	t.Parallel()
	g, err := ParseGithubPages(map[string]any{"repository": "acme/site", "via": "app"})
	if err != nil || g.Branch != "gh-pages" || g.Domain != nil || g.Owner() != "acme" || g.Name() != "site" {
		t.Fatalf("defaults: %+v %v", g, err)
	}
	if g, err := ParseGithubPages(nil); g != nil || err != nil {
		t.Fatalf("null is no target: %+v %v", g, err)
	}
	for _, bad := range []map[string]any{
		{"repository": "acme", "via": "app"},
		{"repository": "a/b/c", "via": "app"},
		{"repository": "acme/site", "via": "token"},
		{"repository": "acme/site"},
		{"repository": "acme/site", "via": "app", "branch": "a..b"},
		{"repository": "acme/site", "via": "app", "branch": "-x"},
		{"repository": "acme/site", "via": "app", "domain": "https://x.example.com"},
		{"repository": "acme/site", "via": "app", "domain": "nodot"},
		{"repository": "acme/site", "via": "app", "other": 1},
		{"repository": 5, "via": "app"},
	} {
		if _, err := ParseGithubPages(bad); err == nil {
			t.Errorf("%v was accepted", bad)
		}
	}
	if _, err := ParseGithubPages("acme/site"); err == nil {
		t.Error("a string is not a target")
	}
	s := open(t)
	d := "Docs.Example.com"
	_ = d
	cfg := PublishConfig{GithubPages: map[string]any{"repository": "acme/site", "branch": "gh-pages", "via": "user", "domain": "docs.example.com"}}
	got, err := s.SetPublish(Author{}, &cfg)
	if err != nil {
		t.Fatal(err)
	}
	if g, err := ParseGithubPages(got.GithubPages); err != nil || g == nil || g.Via != "user" || *g.Domain != "docs.example.com" {
		t.Fatalf("kept as written: %+v %v", got.GithubPages, err)
	}
	if _, err := s.SetPublish(Author{}, &PublishConfig{GithubPages: map[string]any{"repository": "nope"}}); err == nil {
		t.Error("a section with a bad target was written")
	}
}

func TestAPageSlugMayNotStartWithADot(t *testing.T) {
	t.Parallel()
	for _, bad := range []string{".git", ".github", ".nojekyll", ".hidden", ".", ".."} {
		if CheckPageSlug(bad) == nil {
			t.Errorf("%q was accepted", bad)
		}
	}
	if CheckPageSlug("a.b") != nil || CheckPageSlug("git") != nil {
		t.Error("an ordinary slug was refused")
	}
}
