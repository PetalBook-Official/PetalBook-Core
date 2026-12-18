package space

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"unicode/utf8"

	"go.yaml.in/yaml/v4"

	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
)

// A space's publishing settings (docs/api.md, "Public pages") are the `publish`
// section of .petalbook/space.yml, so they travel with the space:
//
//	publish:
//	  site: true
//	  githubPages: null
//	  slug: handbook
//	  title: Team handbook
//	  home: 01JD3K8Q7Z
//	  fields: [tags]
//	  showFolders: false
//	  index: false
//	  theme: default
//
// Which pages are public is each page's own header (`publish`, `slug`); what the
// space says here is how they are served.

const (
	publishKey = "publish"
	// PublishThemeDefault is the one theme there is.
	PublishThemeDefault = "default"
	// MaxPublishSlug and MaxPublishTitle bound the space's public name and title.
	MaxPublishSlug  = 63
	MaxPublishTitle = 120
	// MaxPublishFields is the most header fields a space may list.
	MaxPublishFields = 20
)

// PublishConfig is the `publish` section of a space.
type PublishConfig struct {
	// Site: the pages are served by the server.
	Site bool `json:"site"`
	// GithubPages is the GitHub Pages target (kept as written; null for none).
	GithubPages any `json:"githubPages"`
	// Slug is the space's public name.
	Slug  string `json:"slug"`
	Title string `json:"title"`
	// Home is the id of the page shown at the space's address; nil for the list.
	Home        *string  `json:"home"`
	Fields      []string `json:"fields"`
	ShowFolders bool     `json:"showFolders"`
	Index       bool     `json:"index"`
	Theme       string   `json:"theme"`
}

// Normalised is the config with the defaults a section left out filled in. (Exported and used by the server: renamed in the server piece.)
func (c PublishConfig) Normalised() PublishConfig {
	if c.Theme == "" {
		c.Theme = PublishThemeDefault
	}
	if c.Fields == nil {
		c.Fields = []string{}
	}
	return c
}

// ValidPublishSlug says whether s is a space's public name: 1 to 63 characters
// of a-z, 0-9 and "-".
func ValidPublishSlug(s string) bool {
	if s == "" || len(s) > MaxPublishSlug {
		return false
	}
	for i := 0; i < len(s); i++ {
		c := s[i]
		if !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9' || c == '-') {
			return false
		}
	}
	return true
}

// CheckPublish refuses a section that cannot be written. A space whose
// publishing is off may have no slug yet; one that has it on needs one.
func CheckPublish(c PublishConfig) error {
	switch {
	case c.Slug != "" && !ValidPublishSlug(c.Slug):
		return invalidf("slug is 1 to %d characters of a-z, 0-9 and \"-\".", MaxPublishSlug)
	case c.Site && c.Slug == "":
		return invalidf("Give the slug the space is public under.")
	case !utf8.ValidString(c.Title) || utf8.RuneCountInString(c.Title) > MaxPublishTitle || strings.ContainsAny(c.Title, "\x00\n\r"):
		return invalidf("title is at most %d characters on one line.", MaxPublishTitle)
	case c.Home != nil && !page.ValidID(*c.Home):
		return invalidf("home is the id of a page, or null.")
	case c.Theme != "" && c.Theme != PublishThemeDefault:
		return invalidf("theme is %q.", PublishThemeDefault)
	case len(c.Fields) > MaxPublishFields:
		return invalidf("At most %d fields can be listed.", MaxPublishFields)
	}
	if _, err := ParseGithubPages(c.GithubPages); err != nil {
		return err
	}
	seen := map[string]bool{}
	for _, f := range c.Fields {
		if f == "" || len(f) > 256 || !utf8.ValidString(f) || strings.IndexFunc(f, func(r rune) bool { return r < 0x20 || r == 0x7f }) >= 0 {
			return invalidf("A field is the name of a header field.")
		}
		switch f {
		case "id", "publish", "slug", "cover_position", "icon", "color", "created", "source":
			return invalidf("%q cannot be listed.", f)
		}
		if seen[f] {
			return invalidf("%q is listed twice.", f)
		}
		seen[f] = true
	}
	return nil
}

func publishOf(doc *yaml.Node) *PublishConfig {
	if doc == nil || len(doc.Content) == 0 {
		return nil
	}
	n, _ := mapValue(doc.Content[0], publishKey)
	if n == nil || n.Kind != yaml.MappingNode {
		return nil
	}
	var c PublishConfig
	eachPair(n, func(k string, v *yaml.Node, _ int) {
		str := func() string { t, _ := scalarText(v); return t }
		on := func() bool { return v != nil && v.Kind == yaml.ScalarNode && v.Value == "true" }
		switch k {
		case "site":
			c.Site = on()
		case "githubPages":
			if v != nil && v.Kind == yaml.MappingNode {
				var g any
				if v.Decode(&g) == nil {
					c.GithubPages = pubJSONable(g)
				}
			}
		case "slug":
			c.Slug = str()
		case "title":
			c.Title = str()
		case "home":
			if t := str(); page.ValidID(t) {
				c.Home = &t
			}
		case "fields":
			if v != nil && v.Kind == yaml.SequenceNode {
				for _, e := range v.Content {
					if t, ok := scalarText(deref(e)); ok && t != "" && len(c.Fields) < MaxPublishFields && !slices.Contains(c.Fields, t) {
						c.Fields = append(c.Fields, t)
					}
				}
			}
		case "showFolders":
			c.ShowFolders = on()
		case "index":
			c.Index = on()
		case "theme":
			c.Theme = str()
		}
	})
	if c.Slug != "" && !ValidPublishSlug(c.Slug) {
		c.Slug = ""
	}
	if c.Theme != PublishThemeDefault {
		c.Theme = PublishThemeDefault
	}
	out := c.Normalised()
	return &out
}

// jsonable turns what yaml decoded (maps keyed by anything) into what JSON holds.
func pubJSONable(v any) any {
	b, err := json.Marshal(v)
	if err != nil {
		return nil
	}
	var out any
	if json.Unmarshal(b, &out) != nil {
		return nil
	}
	return out
}

// Publish is the space's publishing section; nil when it has none.
func (s *Space) Publish() *PublishConfig {
	p := s.config().publish
	if p == nil {
		return nil
	}
	c := *p
	c.Fields = slices.Clone(p.Fields)
	return &c
}

// SetPublish writes the publishing section in one commit by by; nil takes it
// away. Nothing is written when the section is already as given.
func (s *Space) SetPublish(by Author, c *PublishConfig) (*PublishConfig, error) {
	var want *PublishConfig
	if c != nil {
		n := c.Normalised()
		if err := CheckPublish(n); err != nil {
			return nil, err
		}
		want = &n
	}
	if err := s.Writable(); err != nil {
		return nil, err
	}
	return mutate(s, by, func(tx *txn) (*PublishConfig, error) {
		err := s.editSpaceFile(tx, func(top *yaml.Node) (bool, error) {
			cur, at := mapValue(top, publishKey)
			if want == nil {
				if at < 0 && cur == nil {
					return false, nil
				}
				removeKey(top, publishKey)
				return true, nil
			}
			if at >= 0 && cur != nil && cur.Kind == yaml.MappingNode {
				if old := publishOf(&yaml.Node{Content: []*yaml.Node{top}}); old != nil && publishEqual(*old, *want) {
					return false, nil
				}
			}
			n := &yaml.Node{Kind: yaml.MappingNode, Tag: "!!map"}
			add := func(k string, v *yaml.Node) { n.Content = append(n.Content, textNode(k), v) }
			boolN := func(b bool) *yaml.Node {
				v := "false"
				if b {
					v = "true"
				}
				return &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!bool", Value: v}
			}
			null := &yaml.Node{Kind: yaml.ScalarNode, Tag: "!!null", Value: "null"}
			add("site", boolN(want.Site))
			if want.GithubPages != nil {
				g := &yaml.Node{}
				if err := g.Encode(want.GithubPages); err == nil && g.Kind == yaml.MappingNode {
					add("githubPages", g)
				} else {
					add("githubPages", null)
				}
			} else {
				add("githubPages", null)
			}
			if want.Slug != "" {
				add("slug", textNode(want.Slug))
			}
			if want.Title != "" {
				add("title", textNode(want.Title))
			}
			if want.Home != nil {
				add("home", textNode(*want.Home))
			} else {
				add("home", null)
			}
			seq := &yaml.Node{Kind: yaml.SequenceNode, Tag: "!!seq", Style: yaml.FlowStyle}
			for _, f := range want.Fields {
				seq.Content = append(seq.Content, textNode(f))
			}
			add("fields", seq)
			add("showFolders", boolN(want.ShowFolders))
			add("index", boolN(want.Index))
			add("theme", textNode(want.Theme))
			setKey(top, publishKey, n)
			return true, nil
		})
		if err != nil {
			return nil, err
		}
		return s.Publish(), nil
	})
}

func publishEqual(a, b PublishConfig) bool {
	aj, _ := json.Marshal(a.Normalised())
	bj, _ := json.Marshal(b.Normalised())
	return string(aj) == string(bj)
}

// isPublishKey says whether a header key is one of the two that make a page
// public: only SetPublic changes them.
func isPublishKey(key string) bool { return key == "publish" || key == "slug" }

// Public is whether a header says the page is public, and the slug it gives.
func Public(m page.Meta) (on bool, slug string) {
	if v, ok := m.Get("publish"); ok {
		on, _ = v.(bool)
	}
	if on {
		slug = strings.TrimSpace(m.String("slug"))
	}
	return on, slug
}

// SetPublic marks a page public or not, in one commit by by: it sets `publish`
// and, when slug is not nil, `slug` (an empty one removes it). Turning a page
// off keeps its slug, so that turning it on again gives the same address. It is
// the only change that touches those two fields.
func (s *Space) SetPublic(by Author, id string, on bool, slug *string) (*Page, error) {
	if slug != nil && *slug != "" {
		if err := CheckPageSlug(*slug); err != nil {
			return nil, err
		}
	}
	set := page.Meta{}
	var unset []string
	if on {
		set = append(set, page.Field{Key: "publish", Value: true})
	} else {
		unset = append(unset, "publish")
	}
	if slug != nil {
		if *slug == "" {
			unset = append(unset, "slug")
		} else {
			set = append(set, page.Field{Key: "slug", Value: *slug})
		}
	}
	for try := 0; ; try++ {
		cur, err := s.Get(id)
		if err != nil {
			return nil, err
		}
		p, err := s.patchProps(by, id, cur.Rev, set, unset, nil)
		var ce *ConflictError
		if errors.As(err, &ce) && try < 3 {
			continue
		}
		return p, err
	}
}

// CheckPageSlug refuses a slug that cannot be an address: 1 to 100 characters
// of any script, none of them a space, a control character or one of "/?#%\".
func CheckPageSlug(slug string) error {
	if slug == "" || utf8.RuneCountInString(slug) > 100 || !utf8.ValidString(slug) || strings.HasPrefix(slug, ".") ||
		strings.IndexFunc(slug, func(r rune) bool {
			return r <= 0x20 || r == 0x7f || strings.ContainsRune(`/\?#%"<>`, r)
		}) >= 0 {
		return invalidf("slug is 1 to 100 characters with no space, slash or other punctuation of an address.")
	}
	return nil
}

// Summaries are the listing rows of the pages with these ids (at most 500), by
// id, from the index in one query; an id that is not indexed is not in the answer.
func (s *Space) Summaries(ids []string) (map[string]index.Summary, error) {
	return s.idx.Summaries(ids)
}

// DefaultPagesBranch is the branch GitHub Pages is pushed to when none is named.
const DefaultPagesBranch = "gh-pages"

// GithubPagesConfig is the `githubPages` target of a space's publish section: a
// repository that is not the space's own remote, the branch the site is pushed
// to, whose credential reaches it (the GitHub App's installation, or the
// person's own connection), and an optional custom domain.
type GithubPagesConfig struct {
	Repository string  `json:"repository"`
	Branch     string  `json:"branch"`
	Via        string  `json:"via"`
	Domain     *string `json:"domain"`
}

// Owner and Name split Repository.
func (g GithubPagesConfig) Owner() string { o, _, _ := strings.Cut(g.Repository, "/"); return o }
func (g GithubPagesConfig) Name() string  { _, n, _ := strings.Cut(g.Repository, "/"); return n }

// Map is the config as the section keeps it.
func (g GithubPagesConfig) Map() map[string]any {
	var d any
	if g.Domain != nil {
		d = *g.Domain
	}
	return map[string]any{"repository": g.Repository, "branch": g.Branch, "via": g.Via, "domain": d}
}

// Equal says whether two targets are the same.
func (g GithubPagesConfig) Equal(o GithubPagesConfig) bool {
	return strings.EqualFold(g.Repository, o.Repository) && g.Branch == o.Branch && g.Via == o.Via &&
		(g.Domain == nil && o.Domain == nil || g.Domain != nil && o.Domain != nil && *g.Domain == *o.Domain)
}

// ParseGithubPages reads what the section holds under githubPages (as written
// in JSON or YAML): nil for none, else the target with the branch's default
// filled in; an *InvalidError for anything that is not a target.
func ParseGithubPages(v any) (*GithubPagesConfig, error) {
	if v == nil {
		return nil, nil
	}
	m, ok := v.(map[string]any)
	if !ok {
		return nil, invalidf("githubPages is null or {repository, branch, via, domain}.")
	}
	var g GithubPagesConfig
	for k, val := range m {
		switch k {
		case "repository", "branch", "via":
			t, ok := val.(string)
			if !ok {
				return nil, invalidf("githubPages.%s is text.", k)
			}
			t = strings.TrimSpace(t)
			switch k {
			case "repository":
				g.Repository = t
			case "branch":
				g.Branch = t
			default:
				g.Via = t
			}
		case "domain":
			switch d := val.(type) {
			case nil:
			case string:
				d = strings.ToLower(strings.TrimSpace(d))
				if d != "" {
					g.Domain = &d
				}
			default:
				return nil, invalidf("githubPages.domain is a host name or null.")
			}
		default:
			return nil, invalidf("githubPages has no %q.", k)
		}
	}
	if g.Branch == "" {
		g.Branch = DefaultPagesBranch
	}
	switch {
	case !validRepository(g.Repository):
		return nil, invalidf("githubPages.repository is owner/name.")
	case !validBranch(g.Branch):
		return nil, invalidf("githubPages.branch is not a branch name Git allows.")
	case g.Via != "app" && g.Via != "user":
		return nil, invalidf("githubPages.via is \"app\" or \"user\".")
	case g.Domain != nil && !validDomain(*g.Domain):
		return nil, invalidf("githubPages.domain is a host name such as docs.example.com.")
	}
	return &g, nil
}

func validRepository(s string) bool {
	owner, name, ok := strings.Cut(s, "/")
	if !ok || owner == "" || len(owner) > 39 || name == "" || len(name) > 100 || name == "." || name == ".." || strings.Contains(name, "/") {
		return false
	}
	for _, r := range owner {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-') {
			return false
		}
	}
	for _, r := range name {
		if !(r >= 'a' && r <= 'z' || r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '-' || r == '_' || r == '.') {
			return false
		}
	}
	return true
}

func validBranch(b string) bool {
	if b == "" || len(b) > 200 || strings.HasPrefix(b, "/") || strings.HasPrefix(b, "-") || strings.HasSuffix(b, "/") || strings.HasSuffix(b, ".") ||
		strings.HasSuffix(b, ".lock") || strings.Contains(b, "..") || strings.Contains(b, "//") || strings.Contains(b, "@{") || b == "@" {
		return false
	}
	for _, seg := range strings.Split(b, "/") {
		if strings.HasPrefix(seg, ".") || strings.HasSuffix(seg, ".lock") {
			return false
		}
	}
	return strings.IndexFunc(b, func(r rune) bool { return r <= 0x20 || r == 0x7f || strings.ContainsRune("~^:?*[\\", r) }) < 0
}

func validDomain(d string) bool {
	if len(d) > 253 || !strings.Contains(d, ".") {
		return false
	}
	for _, label := range strings.Split(d, ".") {
		if label == "" || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for _, r := range label {
			if !(r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-') {
				return false
			}
		}
	}
	return true
}

// HeadCommit is the commit the space is at ("" before its first), for what
// says which commit it was made from.
func (s *Space) HeadCommit(ctx context.Context) string { return s.cm.git.r().Head(ctx) }
