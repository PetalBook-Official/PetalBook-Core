package localapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http/httptest"
	"net/url"
	"slices"
	"strings"
	"testing"

	"petalbook.app/core/client/drafts"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// draftRow is what a search answers of a page.
type draftRow struct {
	ID       string          `json:"id"`
	Folder   string          `json:"folder"`
	Title    string          `json:"title"`
	Label    string          `json:"label"`
	Untitled bool            `json:"untitled"`
	Subtitle string          `json:"subtitle"`
	Source   []string        `json:"source"`
	Excerpt  string          `json:"excerpt"`
	Tags     []string        `json:"tags"`
	Rev      string          `json:"rev"`
	Body     *string         `json:"body"`
	Pinned   bool            `json:"pinned"`
	Props    json.RawMessage `json:"props"`
}

type searched struct {
	Items  json.RawMessage `json:"items"`
	Next   string          `json:"next"`
	Drafts []draftRow      `json:"drafts"`
	raw    string
}

func (w *draftWorld) search(t testing.TB, query string) searched {
	t.Helper()
	out := w.call(t, LocalUserID, false, (*Handlers).ListPages, "/api/spaces/default/pages?"+query)
	var s searched
	if err := json.Unmarshal(out, &s); err != nil {
		t.Fatal(err)
	}
	s.raw = string(out)
	return s
}

func (s searched) items(t testing.TB) []draftRow {
	t.Helper()
	var out []draftRow
	if err := json.Unmarshal(s.Items, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func rowIDs(rows []draftRow) []string {
	out := []string{}
	for _, r := range rows {
		out = append(out, r.ID)
	}
	return out
}

// redraft replaces the person's draft of a page, keeping the title of its file.
func (w *draftWorld) redraft(t testing.TB, p *space.Page, body string) {
	t.Helper()
	d, err := userstate.GetDraft(context.Background(), w.state.State.Q(), LocalSpaceID, p.ID, LocalUserID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := w.l.drafts.Put(context.Background(), w.sp, LocalSpaceID, LocalUserID, p.ID, d.Version, p.Rev, p.Meta, body); err != nil {
		t.Fatal(err)
	}
}

func TestASearchAnswersTheDraftOnlyPagesApart(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	w.create(t, "A", "Saved", "a needle\n")
	p := w.create(t, "A/B", "Plain", "nothing\n")
	if _, err := w.sp.Update(space.Author{}, p.ID, p.Rev, func(m page.Meta, body string) (page.Meta, string, error) {
		return append(m, page.Field{Key: "tags", Value: []any{"t"}}), body, nil
	}); err != nil {
		t.Fatal(err)
	}
	p, err := w.sp.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	meta := page.Meta{{Key: "id", Value: p.ID}, {Key: "title", Value: "Drafted"}, {Key: "subtitle", Value: "under"}, {Key: "source", Value: []any{"someone"}}}
	if _, err := w.l.drafts.Put(context.Background(), w.sp, LocalSpaceID, LocalUserID, p.ID, "", p.Rev, meta, "the **needle** typed\n"); err != nil {
		t.Fatal(err)
	}
	s := w.search(t, "q=needle&props=1")
	if len(s.Drafts) != 1 || len(s.items(t)) != 1 {
		t.Fatalf("%s", s.raw)
	}
	got := s.Drafts[0]
	// The draft's words over the file's everything else.
	if got.ID != p.ID || got.Title != "Drafted" || got.Label != "Drafted" || got.Untitled || got.Subtitle != "under" ||
		!slices.Equal(got.Source, []string{"someone"}) || got.Excerpt != "the needle typed" ||
		got.Folder != "A/B" || !slices.Equal(got.Tags, []string{"t"}) || got.Rev != p.Rev || got.Props == nil || got.Body != nil {
		t.Fatalf("%+v", got)
	}
	// Filters are judged by the file, in=title by the draft's title.
	for query, want := range map[string]int{
		"q=needle&folder=A&recursive=true": 1,
		"q=needle&folder=A":                0,
		"q=needle&folder=A%2FB":            1,
		"q=needle&tag=t":                   1,
		"q=needle&tag=u":                   0,
		"q=needle&updatedFrom=2000-01-01":  1,
		"q=needle&updatedTo=2000-01-01":    0,
		"q=needle&createdFrom=2261-01-01":  0,
		"q=needle&in=title":                0,
		"q=drafted&in=title":               1,
		"q=plain":                          0,
		"q=%21":                            0,
		"q=needle&sort=title":              1,
		"q=needle&limit=1":                 1,
	} {
		if s := w.search(t, query); len(s.Drafts) != want {
			t.Errorf("%s: %s", query, s.raw)
		}
	}
	// The field is absent when there is none, and no body is given with body=1.
	if s := w.search(t, "q=absent"); strings.Contains(s.raw, `"drafts"`) {
		t.Errorf("%s", s.raw)
	}
	if s := w.search(t, "q=needle&body=1"); len(s.Drafts) != 1 || s.Drafts[0].Body != nil || s.items(t)[0].Body == nil {
		t.Errorf("%s", s.raw)
	}
}

// items and next are what they are without the draft, whatever the order.
func TestADraftHitChangesNothingOfTheSavedResults(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	var ps []*space.Page
	for i := range 5 {
		ps = append(ps, w.create(t, "A", fmt.Sprintf("Note %d", i), strings.Repeat("needle ", i+1)+"gone\n"))
	}
	other := w.create(t, "A", "Other", "nothing\n")
	folder := "A"
	cur, err := w.sp.Views(space.ViewScope{Folder: &folder})
	if err != nil {
		t.Fatal(err)
	}
	views, err := w.sp.PutViews(space.Author{}, space.ViewScope{Folder: &folder}, cur.Rev, []space.View{{Name: "mine", Layout: "list", Sort: "manual", Order: []string{ps[2].ID, ps[0].ID}}})
	if err != nil {
		t.Fatal(err)
	}
	queries := []string{"q=needle", "q=needle&sort=title", "q=needle&sort=-updated", "q=needle&sort=created", "q=needle&sort=prop:status",
		"q=needle&folder=A&sort=manual&view=" + url.QueryEscape(views.Views[0].ID)}
	// every page of every listing: what is saved, without the drafts field.
	all := func() (out []string, drafted int) {
		for _, q := range queries {
			cursor := ""
			for n := 0; ; n++ {
				s := w.search(t, q+"&limit=2&cursor="+url.QueryEscape(cursor))
				if n > 0 && s.Drafts != nil {
					t.Errorf("%s: drafts on a later page: %s", q, s.raw)
				}
				drafted += len(s.Drafts)
				out = append(out, q, string(s.Items), s.Next)
				if cursor = s.Next; cursor == "" {
					break
				}
			}
		}
		return out, drafted
	}
	before, n := all()
	if n != 0 {
		t.Fatalf("%d draft rows with no draft", n)
	}
	w.draft(t, LocalUserID, other, "Other", "needle needle needle needle needle needle\n")
	// Words removed in the draft are still found by the file, at the same rank.
	w.draft(t, LocalUserID, ps[1], "Note 1", "needle needle gone\n")
	w.redraft(t, ps[1], "emptied\n")
	after, n := all()
	if n != len(queries) {
		t.Fatalf("%d draft rows", n)
	}
	if !slices.Equal(before, after) {
		t.Errorf("saved results changed:\n%v\n%v", before, after)
	}
	if s := w.search(t, "q=gone"); len(s.items(t)) != 5 || s.Drafts != nil {
		t.Errorf("%s", s.raw)
	}
}

func TestASearchFollowsTheLifeOfADraft(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	ctx := context.Background()
	p := w.create(t, "A", "Page", "nothing\n")
	at := func(q string) (items, rows []draftRow) {
		t.Helper()
		s := w.search(t, "q="+q)
		return s.items(t), s.Drafts
	}
	w.draft(t, LocalUserID, p, "Page", "first\n")
	if _, rows := at("first"); len(rows) != 1 {
		t.Fatal("not found by the draft")
	}
	w.redraft(t, p, "second\n")
	if _, rows := at("first"); len(rows) != 0 {
		t.Error("the replaced text is found")
	}
	if _, rows := at("second"); len(rows) != 1 {
		t.Error("the new text is not found")
	}
	// Moved: found at its new place.
	if _, err := w.sp.Move(space.Author{}, p.ID, "B"); err != nil {
		t.Fatal(err)
	}
	if _, rows := at("second"); len(rows) != 1 || rows[0].Folder != "B" {
		t.Errorf("moved: %+v", rows)
	}
	// Committed: an ordinary hit.
	if _, err := w.l.drafts.Commit(ctx, w.sp, LocalSpaceID, LocalUserID, p.ID, w.draftVersion(t, p)); err != nil {
		t.Fatal(err)
	}
	if items, rows := at("second"); len(items) != 1 || len(rows) != 0 {
		t.Errorf("committed: %+v %+v", items, rows)
	}
	// Discarded: no hit.
	p, err := w.sp.Get(p.ID)
	if err != nil {
		t.Fatal(err)
	}
	w.draft(t, LocalUserID, p, "Page", "third\n")
	if err := w.l.drafts.Delete(ctx, w.sp, LocalSpaceID, p.ID, LocalUserID, "", ""); err != nil {
		t.Fatal(err)
	}
	if _, rows := at("third"); len(rows) != 0 {
		t.Error("a discarded draft is found")
	}
	// Deleted: not found, even while its draft is still there.
	w.draft(t, LocalUserID, p, "Page", "fourth\n")
	if err := w.sp.Delete(space.Author{}, p.ID); err != nil {
		t.Fatal(err)
	}
	if items, rows := at("fourth"); len(items) != 0 || len(rows) != 0 {
		t.Errorf("deleted: %+v %+v", items, rows)
	}
}

// A commit between any two of the reads of a search (the drafts, which pages
// their files match, the listing) leaves the page in the answer exactly once.
func TestACommitDuringASearchGivesThePageOnce(t *testing.T) {
	t.Parallel()
	for step := 1; step <= 2; step++ {
		w := newDraftWorld(t)
		p := w.create(t, "A", "Page", "nothing\n")
		w.draft(t, LocalUserID, p, "Page", "needle\n")
		version := w.draftVersion(t, p)
		done := false
		w.l.h.searchStep = func(n int) {
			if n != step {
				return
			}
			done = true
			if _, err := w.l.drafts.Commit(context.Background(), w.sp, LocalSpaceID, LocalUserID, p.ID, version); err != nil {
				t.Fatal(err)
			}
		}
		s := w.search(t, "q=needle")
		if got := append(rowIDs(s.items(t)), rowIDs(s.Drafts)...); !done || !slices.Equal(got, []string{p.ID}) {
			t.Errorf("a commit after read %d: %v %s", step, done, s.raw)
		}
	}
}

// The same of a search of every space, whose reads are in SearchRun.one: a
// commit before the look at the drafts' pages, and one between it and the
// listing.
func TestACommitDuringASearchOfEverySpaceGivesThePageOnce(t *testing.T) {
	t.Parallel()
	for _, at := range []string{"before the drafts' pages are looked at", "before the listing"} {
		w := newDraftWorld(t)
		p := w.create(t, "A", "Page", "nothing\n")
		w.draft(t, LocalUserID, p, "Page", "needle\n")
		version := w.draftVersion(t, p)
		hits, err := w.l.drafts.Search(context.Background(), LocalUserID, []string{LocalSpaceID}, "needle", false)
		if err != nil || len(hits[LocalSpaceID]) != 1 {
			t.Fatalf("%v %v", hits, err)
		}
		commits := 0
		commit := func(when string) {
			if when != at {
				return
			}
			commits++
			if _, err := w.l.drafts.Commit(context.Background(), w.sp, LocalSpaceID, LocalUserID, p.ID, version); err != nil {
				t.Error(err)
			}
		}
		res := Search(context.Background(), SearchRun{Spaces: []SearchSpaceInfo{{ID: LocalSpaceID}}, Q: "needle", Drafts: hits,
			Open: func(context.Context, string) (*space.Space, func(), error) {
				commit("before the drafts' pages are looked at")
				return w.sp, func() {}, nil
			},
			step: func(string) { commit("before the listing") }})
		var got []string
		for _, g := range res.Groups {
			for _, r := range append(slices.Clone(g.Items), g.Drafts...) {
				got = append(got, r.ID)
			}
		}
		if commits != 1 || !slices.Equal(got, []string{p.ID}) {
			t.Errorf("a commit %s (%d): the page is there %d times, want once", at, commits, len(got))
		}
	}
}

// A search whose request ends (somebody typed on) is not a failure: nothing is
// answered and nothing logged, at whichever read of the drafts it ends.
func TestASearchThatIsCanceledIsNotAFailure(t *testing.T) {
	t.Parallel()
	for _, c := range []struct {
		name, target string
		drafted      bool
		reads        int // of the drafts, when the request goes on to its end
		h            func(*Local, *Call)
	}{
		{"a space, no draft", "/api/spaces/default/pages?q=needle", false, 2, func(l *Local, c *Call) { l.h.ListPages(c) }},
		{"a space", "/api/spaces/default/pages?q=needle", true, 3, func(l *Local, c *Call) { l.h.ListPages(c) }},
		{"every space, no draft", "/api/search?q=needle", false, 1, (*Local).search},
		{"every space", "/api/search?q=needle", true, 2, (*Local).search},
	} {
		w := newDraftWorld(t)
		w.create(t, "A", "Saved", "needle\n")
		if c.drafted {
			w.draft(t, LocalUserID, w.create(t, "A", "Page", "nothing\n"), "Page", "needle\n")
		}
		var log bytes.Buffer
		w.l.h.log = slog.New(slog.NewTextHandler(&log, nil))
		w.l.opt.Logger = w.l.h.log
		for end := 1; end <= c.reads; end++ {
			ctx, cancel := context.WithCancel(context.Background())
			n := 0
			w.state.onDrafts = func() {
				if n++; n == end {
					cancel()
				}
			}
			rec := httptest.NewRecorder()
			c.h(w.l, &Call{W: rec, R: httptest.NewRequest("GET", c.target, nil).WithContext(ctx), UserID: LocalUserID, OwnDrafts: true,
				Space: &Opened{Space: w.sp, ID: LocalSpaceID, Name: "Notes", CanManage: true}})
			cancel()
			if n != end || rec.Body.Len() != 0 || log.Len() != 0 {
				t.Errorf("%s, ended at read %d of %d: %d %s, log: %s", c.name, end, n, rec.Code, rec.Body, log.String())
			}
			log.Reset()
		}
	}
}

func TestASearchReadsTheDraftsOnlyForItsFirstPageOfWords(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	for range 3 {
		w.create(t, "A", "needle", "x\n")
	}
	// The queries of the drafts that are by person alone: a search's.
	byPerson := func(query string) int {
		w.state.take()
		w.search(t, query)
		n := 0
		for _, q := range w.state.take() {
			if strings.HasSuffix(q.sql, "FROM drafts WHERE user_id = ?") {
				n++
			}
		}
		return n
	}
	if n := byPerson("q=needle"); n != 1 {
		t.Errorf("a search: %d", n)
	}
	next := w.search(t, "q=needle&limit=1").Next
	for _, q := range []string{"", "folder=A", "q=", "q=%20", "q=needle&limit=1&cursor=" + url.QueryEscape(next)} {
		if n := byPerson(q); n != 0 {
			t.Errorf("%q: %d", q, n)
		}
	}
}

// The groups of a search of every space: at most five drafts of each, apart
// from its saved pages, and more says there are more; a space where only
// drafts match has a group.
func TestAllSpacesSearchGroupsCarryDrafts(t *testing.T) {
	t.Parallel()
	saved, empty := searchSpace(t, 2), searchSpace(t, 0)
	// Pages whose files do not match, for the drafts to be of.
	hits := func(sp *space.Space, n int) []drafts.Hit {
		var out []drafts.Hit
		for i := range n {
			p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: fmt.Sprintf("P%d", i)}}, Body: "x\n"})
			if err != nil {
				t.Fatal(err)
			}
			out = append(out, drafts.Hit{PageID: p.ID, Label: drafts.Label{Label: fmt.Sprint(i), Untitled: true}, Excerpt: "typed needle"})
		}
		return out
	}
	matching, _, err := SearchSpace(saved, "needle")
	if err != nil {
		t.Fatal(err)
	}
	six := hits(saved, 6)
	only := hits(empty, 5)
	// A page its file matches, and one that is not there, are left out.
	with := append([]drafts.Hit{{PageID: matching[0].ID}, {PageID: "MHSS1NGPAG"}}, six...)
	open := func(_ context.Context, id string) (*space.Space, func(), error) {
		if id == "s00" {
			return saved, func() {}, nil
		}
		return empty, func() {}, nil
	}
	res := Search(context.Background(), SearchRun{Spaces: infos(3), Q: "needle", Open: open,
		Drafts: map[string][]drafts.Hit{"s00": with, "s01": only}})
	if len(res.Groups) != 2 {
		t.Fatalf("%+v", res.Groups)
	}
	a, b := res.Groups[0], res.Groups[1]
	if len(a.Items) != 2 || !a.More || len(a.Drafts) != 5 || a.Drafts[0].ID != six[0].PageID || a.Drafts[4].ID != six[4].PageID ||
		a.Drafts[0].Label != "0" || !a.Drafts[0].Untitled || a.Drafts[0].Title != "" || a.Drafts[0].Excerpt != "typed needle" {
		t.Fatalf("%+v", a)
	}
	if len(b.Items) != 0 || b.Items == nil || b.More || len(b.Drafts) != 5 {
		t.Fatalf("%+v", b)
	}
	out, err := json.Marshal(Search(context.Background(), SearchRun{Spaces: infos(1), Q: "needle", Open: open}))
	if err != nil || strings.Contains(strings.ToLower(string(out)), `"drafts"`) {
		t.Fatalf("%s %v", out, err)
	}
}

// GET /api/search of the engine searches the person's drafts.
func TestTheEnginesSearchFindsDrafts(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	p := w.create(t, "A", "Page", "nothing\n")
	w.draft(t, LocalUserID, p, "Page", "needle\n")
	ask := func(own bool) string {
		return string(w.call(t, LocalUserID, !own, func(_ *Handlers, c *Call) { w.l.search(c) }, "/api/search?q=needle"))
	}
	var resp SearchResp
	if err := json.Unmarshal([]byte(ask(true)), &resp); err != nil {
		t.Fatal(err)
	}
	if len(resp.Groups) != 1 || len(resp.Groups[0].Drafts) != 1 || resp.Groups[0].Drafts[0].ID != p.ID || len(resp.Groups[0].Items) != 0 {
		t.Fatalf("%+v", resp)
	}
	if out := ask(false); !strings.Contains(out, `"groups":[]`) {
		t.Fatalf("%s", out)
	}
}
