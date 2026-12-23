package localapi

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/client/localstate"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// countingState is a State that counts the queries that read the drafts.
type countingState struct {
	State
	drafts atomic.Int64
	mu     sync.Mutex
	seen   []draftQuery
	// onDrafts, if set, is called before each query that reads the drafts.
	onDrafts func()
}

// draftQuery is one query that read the drafts, with its arguments.
type draftQuery struct {
	sql  string
	args []any
}

// take returns the queries of the drafts since the last call.
func (s *countingState) take() []draftQuery {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := s.seen
	s.seen = nil
	return out
}

func (s *countingState) Q() userstate.Q { return countingQ{s.State.Q(), s} }

type countingQ struct {
	userstate.Q
	s *countingState
}

func (q countingQ) note(query string, args []any) {
	if strings.Contains(query, "FROM drafts") {
		q.s.drafts.Add(1)
		q.s.mu.Lock()
		q.s.seen = append(q.s.seen, draftQuery{query, args})
		q.s.mu.Unlock()
		if q.s.onDrafts != nil {
			q.s.onDrafts()
		}
	}
}

func (q countingQ) Query(ctx context.Context, query string, args ...any) (*sql.Rows, error) {
	q.note(query, args)
	return q.Q.Query(ctx, query, args...)
}

func (q countingQ) QueryRow(ctx context.Context, query string, args ...any) *sql.Row {
	q.note(query, args)
	return q.Q.QueryRow(ctx, query, args...)
}

// draftWorld is the engine's API on a space, with a state that counts the
// queries of the drafts, and calls of the handlers as any person.
type draftWorld struct {
	l     *Local
	sp    *space.Space
	state *countingState
}

func newDraftWorld(t testing.TB) *draftWorld {
	t.Helper()
	sp := openSpaceTB(t)
	st, err := localstate.Open(context.Background(), filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	cs := &countingState{State: st}
	l, err := newLocal(context.Background(), LocalOptions{Space: sp, State: cs, DraftIdle: time.Hour, DraftMax: 2 * time.Hour}, localRoutes)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(l.Close)
	return &draftWorld{l: l, sp: sp, state: cs}
}

func openSpaceTB(t testing.TB) *space.Space {
	t.Helper()
	sp, err := space.Open(space.Options{Root: filepath.Join(t.TempDir(), "space"), Name: "Notes", CommitIdle: time.Hour, CommitMax: 2 * time.Hour})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { sp.Close() })
	return sp
}

func (w *draftWorld) create(t testing.TB, folder, title, body string) *space.Page {
	t.Helper()
	var meta page.Meta
	if title != "" {
		meta = page.Meta{{Key: "title", Value: title}}
	}
	p, err := w.sp.Create(space.Author{}, space.CreateInput{Folder: folder, Meta: meta, Body: body})
	if err != nil {
		t.Fatal(err)
	}
	return p
}

// draft stores a person's draft of a page: title "" leaves the title out.
func (w *draftWorld) draft(t testing.TB, user string, p *space.Page, title, body string) {
	t.Helper()
	meta := page.Meta{{Key: "id", Value: p.ID}}
	if title != "" {
		meta = append(meta, page.Field{Key: "title", Value: title})
	}
	if _, err := w.l.drafts.Put(context.Background(), w.sp, LocalSpaceID, user, p.ID, "", p.Rev, meta, body); err != nil {
		t.Fatal(err)
	}
}

// call answers a request of the handler as user (a view as that person when viewAs).
func (w *draftWorld) call(t testing.TB, user string, viewAs bool, h func(*Handlers, *Call), target string, pathValues ...string) []byte {
	t.Helper()
	r := httptest.NewRequest("GET", target, nil)
	for i := 0; i+1 < len(pathValues); i += 2 {
		r.SetPathValue(pathValues[i], pathValues[i+1])
	}
	rec := httptest.NewRecorder()
	h(w.l.h, &Call{W: rec, R: r, UserID: user, OwnDrafts: !viewAs, Space: &Opened{Space: w.sp, ID: LocalSpaceID, Name: "Notes", CanManage: true}})
	if rec.Code != http.StatusOK {
		t.Fatalf("%s: %d %s", target, rec.Code, rec.Body)
	}
	return rec.Body.Bytes()
}

type listedPage struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	Label    string `json:"label"`
	Untitled bool   `json:"untitled"`
	Excerpt  string `json:"excerpt"`
}

func (w *draftWorld) list(t testing.TB, user string, viewAs bool, query string) (items, pinned []listedPage) {
	t.Helper()
	var out struct {
		Items  []listedPage `json:"items"`
		Pinned []listedPage `json:"pinned"`
	}
	if err := json.Unmarshal(w.call(t, user, viewAs, (*Handlers).ListPages, "/api/spaces/default/pages?"+query), &out); err != nil {
		t.Fatal(err)
	}
	return out.Items, out.Pinned
}

func shown(ps []listedPage) string {
	var b []string
	for _, p := range ps {
		b = append(b, fmt.Sprintf("%s|%s|%v", p.Label, p.Title, p.Untitled))
	}
	return strings.Join(b, "; ")
}

// A listing shows the caller's own drafts' titles in place of the files'
// labels, for the caller alone: another person, and a view as the person, see
// the file. A draft without a title shows the first line of its body, as a
// file would. The order is the file's.
func TestAListingShowsTheCallersDraftTitles(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	const me, other = LocalUserID, "U2"
	blank := w.create(t, "A", "", "")           // a new page: "blank page" in the file
	old := w.create(t, "A", "Old", "text\n")    // titled in the file
	line := w.create(t, "A", "", "file line\n") // untitled, labeled by its first line
	elsewhere := w.create(t, "B", "", "")       // in another folder
	linker := w.create(t, "A", "", "[x]("+path.Base(blank.Path)+" \""+blank.ID+"\")\n")

	w.draft(t, me, blank, "新的标题", "")
	w.draft(t, me, line, "", "\n\n**Draft** line\nmore\n")
	w.draft(t, me, elsewhere, "Elsewhere", "")
	w.draft(t, me, linker, "Linker", "[x]("+path.Base(blank.Path)+" \""+blank.ID+"\")\n")
	w.draft(t, other, old, "Theirs", "text\n")

	byID := func(ps []listedPage) map[string]listedPage {
		m := map[string]listedPage{}
		for _, p := range ps {
			m[p.ID] = p
		}
		return m
	}

	// The author: the drafts' titles, and a body's first line for a draft without one.
	items, _ := w.list(t, me, false, "folder=A&sort=title")
	got := byID(items)
	if p := got[blank.ID]; p.Label != "新的标题" || p.Title != "新的标题" || p.Untitled {
		t.Errorf("the new page: %+v", p)
	}
	if p := got[line.ID]; p.Label != "Draft line" || p.Title != "" || !p.Untitled {
		t.Errorf("a draft with only a body: %+v", p)
	}
	if p := got[old.ID]; p.Label != "Old" || p.Title != "Old" || p.Untitled {
		t.Errorf("another person's draft shows to the author: %+v", p)
	}
	if p := got[line.ID]; p.Excerpt != "file line" {
		t.Errorf("the excerpt is the file's: %+v", p)
	}
	if _, ok := got[elsewhere.ID]; ok || len(items) != 4 {
		t.Errorf("the listing of A: %s", shown(items))
	}
	// Sorting by title is by the file's titles: untitled pages last, whatever the drafts say.
	if items[0].ID != old.ID {
		t.Errorf("the order is not the file's: %s", shown(items))
	}

	// Another person sees the files, and their own draft.
	got = byID(func() []listedPage { i, _ := w.list(t, other, false, "folder=A"); return i }())
	if p := got[blank.ID]; p.Label != "" || !p.Untitled {
		t.Errorf("another person sees the author's draft: %+v", p)
	}
	if p := got[old.ID]; p.Label != "Theirs" || p.Title != "Theirs" {
		t.Errorf("another person's own draft: %+v", p)
	}
	// A view as the person reads none of their drafts.
	got = byID(func() []listedPage { i, _ := w.list(t, me, true, "folder=A"); return i }())
	if p := got[blank.ID]; p.Label != "" || !p.Untitled {
		t.Errorf("a view as the person shows their draft: %+v", p)
	}

	// The other folder, search (matched by the file's text), the pinned section.
	items, _ = w.list(t, me, false, "folder=B")
	if len(items) != 1 || items[0].Label != "Elsewhere" {
		t.Errorf("folder B: %s", shown(items))
	}
	items, _ = w.list(t, me, false, "q=file")
	if len(items) != 1 || items[0].ID != line.ID || items[0].Label != "Draft line" {
		t.Errorf("search: %s", shown(items))
	}
	if items, _ = w.list(t, me, false, "q=Draft"); len(items) != 0 {
		t.Errorf("search matched a draft's text: %s", shown(items))
	}
	if _, err := w.sp.PinPage(space.Author{}, "A", blank.ID, ""); err != nil {
		t.Fatal(err)
	}
	items, pinned := w.list(t, me, false, "folder=A&pins=first")
	if len(pinned) != 1 || pinned[0].Label != "新的标题" || len(items) != 3 {
		t.Errorf("pins first: %s / %s", shown(pinned), shown(items))
	}

	// Favorites, the links of a page and its backlinks.
	if _, err := userstate.AddFavorite(context.Background(), w.state.Q(), me, LocalSpaceID, userstate.Favorite{Kind: "page", Target: blank.ID}, time.Now()); err != nil {
		t.Fatal(err)
	}
	var favs favoritesResp
	if err := json.Unmarshal(w.call(t, me, false, (*Handlers).GetFavorites, "/api/spaces/default/favorites"), &favs); err != nil {
		t.Fatal(err)
	}
	if len(favs.Items) != 1 || favs.Items[0].Name != "新的标题" {
		t.Errorf("favorites: %+v", favs.Items)
	}
	var links struct{ Items []linkResp }
	if err := json.Unmarshal(w.call(t, me, false, (*Handlers).GetLinks, "/api/spaces/default/pages/"+linker.ID+"/links", "id", linker.ID), &links); err != nil {
		t.Fatal(err)
	}
	if len(links.Items) != 1 || links.Items[0].Target == nil || links.Items[0].Target.Title != "新的标题" || links.Items[0].Target.Untitled {
		t.Errorf("links: %+v", links.Items)
	}
	var back struct{ Items []backlinkResp }
	if err := json.Unmarshal(w.call(t, me, false, (*Handlers).GetBacklinks, "/api/spaces/default/pages/"+blank.ID+"/backlinks", "id", blank.ID), &back); err != nil {
		t.Fatal(err)
	}
	if len(back.Items) != 1 || back.Items[0].Title != "Linker" || back.Items[0].Untitled {
		t.Errorf("backlinks: %+v", back.Items)
	}
}

// A listing reads the caller's drafts in one query, however many pages it
// lists and whether or not there are drafts; a view as a person reads none.
func TestAListingReadsTheDraftsOnce(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	var ps []*space.Page
	for i := range 30 {
		ps = append(ps, w.create(t, "A", "", fmt.Sprintf("line %d\n", i)))
	}
	count := func(user string, viewAs bool) int64 {
		t.Helper()
		before := w.state.drafts.Load()
		w.list(t, user, viewAs, "folder=A&limit=200")
		return w.state.drafts.Load() - before
	}
	if n := count(LocalUserID, false); n != 1 {
		t.Errorf("no drafts: %d queries", n)
	}
	for _, p := range ps[:10] {
		w.draft(t, LocalUserID, p, "t "+p.ID, "")
	}
	if n := count(LocalUserID, false); n != 1 {
		t.Errorf("ten drafts: %d queries", n)
	}
	if n := count(LocalUserID, true); n != 0 {
		t.Errorf("a view as the person: %d queries", n)
	}
}

// What the drafts' labels add to a listing of 200 pages (the most a page of a
// listing holds) in a folder of 300: a view as the person reads no draft and
// costs what a listing cost before.
func BenchmarkAListingWithDraftLabels(b *testing.B) {
	w := newDraftWorld(b)
	var ps []*space.Page
	for i := range 300 {
		ps = append(ps, w.create(b, "A", "", fmt.Sprintf("line %d\n", i)))
	}
	run := func(name string, viewAs bool) {
		b.Run(name, func(b *testing.B) {
			for b.Loop() {
				w.list(b, LocalUserID, viewAs, "folder=A&limit=200")
			}
		})
	}
	run("without the drafts' labels", true)
	run("no drafts", false)
	for _, p := range ps[:10] {
		w.draft(b, LocalUserID, p, "t "+p.ID, strings.Repeat("text ", 2000))
	}
	run("ten drafts", false)
}

// ids are the page ids among a query's arguments (the first two are the space
// and the person).
func queriedIDs(t testing.TB, qs []draftQuery) map[string]bool {
	t.Helper()
	if len(qs) != 1 {
		t.Fatalf("%d queries of the drafts, want 1", len(qs))
	}
	if !strings.Contains(qs[0].sql, "space_id = ? AND user_id = ? AND page_id IN (") {
		t.Fatalf("the query is not by the listed pages: %s", qs[0].sql)
	}
	got := map[string]bool{}
	for _, a := range qs[0].args[2:] {
		got[a.(string)] = true
	}
	return got
}

// A listing asks for the drafts of the pages it lists and no others, so
// drafts left behind (of pages in other folders, held ones) cost it nothing.
func TestAListingReadsTheDraftsOfItsPagesOnly(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	var listed, elsewhere []*space.Page
	for i := range 6 {
		listed = append(listed, w.create(t, "A", "", fmt.Sprintf("line %d\n", i)))
		elsewhere = append(elsewhere, w.create(t, "B", "", fmt.Sprintf("other %d\n", i)))
	}
	for _, p := range elsewhere {
		w.draft(t, LocalUserID, p, "stays", "")
		if err := userstate.HoldDraft(context.Background(), w.state.Q(), LocalSpaceID, p.ID, LocalUserID, w.draftVersion(t, p)); err != nil {
			t.Fatal(err)
		}
	}
	w.draft(t, LocalUserID, listed[0], "Listed", "")
	w.state.take()

	items, _ := w.list(t, LocalUserID, false, "folder=A&limit=200")
	ids := queriedIDs(t, w.state.take())
	if len(ids) != len(listed) {
		t.Errorf("the query names %d pages, want %d", len(ids), len(listed))
	}
	for _, p := range listed {
		if !ids[p.ID] {
			t.Errorf("the query leaves out the listed page %s", p.ID)
		}
	}
	for _, p := range elsewhere {
		if ids[p.ID] {
			t.Errorf("the query names a page that is not listed: %s", p.ID)
		}
	}
	found := false
	for _, it := range items {
		if it.ID == listed[0].ID && it.Label == "Listed" {
			found = true
		}
	}
	if !found {
		t.Errorf("the draft's title is not shown: %s", shown(items))
	}

	// The pinned section is listed too.
	if _, err := w.sp.PinPage(space.Author{}, "B", elsewhere[0].ID, ""); err != nil {
		t.Fatal(err)
	}
	w.state.take()
	w.list(t, LocalUserID, false, "folder=B&pins=first")
	if ids := queriedIDs(t, w.state.take()); len(ids) != len(elsewhere) || !ids[elsewhere[0].ID] {
		t.Errorf("pins first: %v", ids)
	}
	// An empty listing asks for nothing.
	w.list(t, LocalUserID, false, "folder=Nowhere")
	if qs := w.state.take(); len(qs) != 0 {
		t.Errorf("an empty listing: %d queries", len(qs))
	}
}

// Favorites ask for the pages among them: not a folder, not a page that is gone.
func TestFavoritesReadTheDraftsOfTheirPagesOnly(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	p := w.create(t, "A", "", "line\n")
	other := w.create(t, "A", "", "other\n")
	w.draft(t, LocalUserID, other, "Not a favorite", "")
	add := func(f userstate.Favorite) {
		t.Helper()
		if _, err := userstate.AddFavorite(context.Background(), w.state.Q(), LocalUserID, LocalSpaceID, f, time.Now()); err != nil {
			t.Fatal(err)
		}
	}
	fav := func() favoritesResp {
		var favs favoritesResp
		if err := json.Unmarshal(w.call(t, LocalUserID, false, (*Handlers).GetFavorites, "/api/spaces/default/favorites"), &favs); err != nil {
			t.Fatal(err)
		}
		return favs
	}
	add(userstate.Favorite{Kind: "folder", Target: "A"})
	w.state.take()
	fav()
	if qs := w.state.take(); len(qs) != 0 {
		t.Errorf("only a folder: %d queries", len(qs))
	}
	add(userstate.Favorite{Kind: "page", Target: p.ID})
	w.state.take()
	fav()
	if ids := queriedIDs(t, w.state.take()); len(ids) != 1 || !ids[p.ID] {
		t.Errorf("favorites: %v", ids)
	}
}

// The links of a page and its backlinks ask for the pages they show.
func TestLinksReadTheDraftsOfTheirPagesOnly(t *testing.T) {
	t.Parallel()
	w := newDraftWorld(t)
	target := w.create(t, "A", "", "target\n")
	unrelated := w.create(t, "A", "", "unrelated\n")
	linker := w.create(t, "A", "", "[x]("+path.Base(target.Path)+" \""+target.ID+"\") and [gone](nowhere.md)\n")
	w.draft(t, LocalUserID, unrelated, "Unrelated", "")
	w.state.take()
	w.call(t, LocalUserID, false, (*Handlers).GetLinks, "/api/spaces/default/pages/"+linker.ID+"/links", "id", linker.ID)
	if ids := queriedIDs(t, w.state.take()); len(ids) != 1 || !ids[target.ID] {
		t.Errorf("links: %v", ids)
	}
	w.call(t, LocalUserID, false, (*Handlers).GetBacklinks, "/api/spaces/default/pages/"+target.ID+"/backlinks", "id", target.ID)
	if ids := queriedIDs(t, w.state.take()); len(ids) != 1 || !ids[linker.ID] {
		t.Errorf("backlinks: %v", ids)
	}
}

// draftVersion is the version of the local person's draft of a page.
func (w *draftWorld) draftVersion(t testing.TB, p *space.Page) string {
	t.Helper()
	d, err := userstate.GetDraft(context.Background(), w.state.State.Q(), LocalSpaceID, p.ID, LocalUserID)
	if err != nil {
		t.Fatal(err)
	}
	return d.Version
}
