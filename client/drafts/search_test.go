package drafts

import (
	"bytes"
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log/slog"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/userstate"
)

// searchDrafts is a service over an empty state, with drafts stored straight
// into it: a search reads nothing else.
type searchDrafts struct {
	t   *testing.T
	st  DB
	svc *Service
	log *bytes.Buffer
}

func newSearchDrafts(t *testing.T, st DB) *searchDrafts {
	t.Helper()
	var buf bytes.Buffer
	svc, err := New(ctx, st, nil, Config{}, slog.New(slog.NewTextHandler(&buf, nil)))
	if err != nil {
		t.Fatal(err)
	}
	return &searchDrafts{t, st, svc, &buf}
}

// put stores a draft; the higher at is, the newer it is.
func (f *searchDrafts) put(user, spaceID, pageID string, at int, meta, body string) {
	f.t.Helper()
	d := userstate.Draft{SpaceID: spaceID, PageID: pageID, UserID: user, BaseRev: "r", Meta: meta, Body: body,
		Updated: time.Date(2026, 12, 1, 10, 0, at, 0, time.UTC)}
	if _, err := userstate.PutDraft(ctx, f.st.Q(), d, "", time.Minute, time.Hour); err != nil {
		f.t.Fatal(err)
	}
}

// found is what a search finds, as "space:page,page" in the order of spaces.
func found(hits map[string][]Hit) string {
	var out []string
	for space, hs := range hits {
		ids := make([]string, len(hs))
		for i, h := range hs {
			ids[i] = h.PageID
		}
		out = append(out, space+":"+strings.Join(ids, ","))
	}
	slices.Sort(out)
	return strings.Join(out, " ")
}

func TestSearchFindsAPersonsDraftsOfTheSpacesNamed(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newSearchDrafts(t, st)
		f.put("A", "S1", "P1", 1, `{"title":"Body"}`, "one needle\n")
		f.put("A", "S1", "P2", 2, `{"title":"needle","subtitle":"sub","source":["someone"]}`, "**more** text\n")
		f.put("A", "S1", "P3", 3, `{"title":"other"}`, "nothing\n")
		f.put("A", "S2", "P4", 4, `{}`, "# needle first line\n")
		f.put("A", "S3", "P5", 5, `{}`, "needle\n")
		f.put("B", "S1", "P6", 6, `{}`, "needle\n")
		hits, err := f.svc.Search(ctx, "A", []string{"S1", "S2", "S9"}, "needle", false)
		if err != nil || found(hits) != "S1:P2,P1 S2:P4" {
			t.Fatalf("%q %v", found(hits), err)
		}
		got := hits["S1"][0]
		if got.Label != (Label{Title: "needle", Label: "needle"}) || got.Subtitle != "sub" || !slices.Equal(got.Sources, []string{"someone"}) || got.Excerpt != "more text" {
			t.Fatalf("%+v", got)
		}
		if got := hits["S2"][0]; got.Label != (Label{Label: "needle first line", Untitled: true}) {
			t.Fatalf("%+v", got)
		}
		hits, err = f.svc.Search(ctx, "A", []string{"S1", "S2"}, "needle", true)
		if err != nil || found(hits) != "S1:P2" {
			t.Fatalf("titles: %q %v", found(hits), err)
		}
	})
}

func TestSearchSkipsADraftWhoseHeaderCannotBeReadAndSaysNoneOfIt(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newSearchDrafts(t, st)
		f.put("A", "S1", "P1", 1, `{"secretkey": needlesecret`, "secretbody needle\n")
		f.put("A", "S1", "P2", 2, `{}`, "needle\n")
		hits, err := f.svc.Search(ctx, "A", []string{"S1"}, "needle", false)
		if err != nil || found(hits) != "S1:P2" {
			t.Fatalf("%q %v", found(hits), err)
		}
		if log := f.log.String(); !strings.Contains(log, "P1") || strings.Contains(log, "secret") || strings.Contains(log, "needle") {
			t.Fatalf("log: %s", log)
		}
	})
}

func TestSearchReadsAtMostTwoHundredDrafts(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newSearchDrafts(t, st)
		for i := range MaxSearchDrafts + 1 {
			f.put("A", "S1", fmt.Sprintf("P%03d", i), i, `{}`, "needle\n")
		}
		c := &countingDB{DB: st}
		f.svc.db = c
		hits, err := f.svc.Search(ctx, "A", []string{"S1"}, "needle", false)
		if err != nil || len(hits["S1"]) != MaxSearchDrafts || strings.Contains(found(hits)+",", "P000,") {
			t.Fatalf("%d hits, %v", len(hits["S1"]), err)
		}
		if c.queries != 1 || c.rows != MaxSearchDrafts {
			t.Fatalf("%d queries, %d bodies", c.queries, c.rows)
		}
	})
}

func TestSearchReadsAtMostTwoMiBOfDrafts(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newSearchDrafts(t, st)
		big := "needle " + strings.Repeat("a ", 300<<10) // 600 KiB
		// Newest first: three fit, the fourth does not, the small one still does.
		f.put("A", "S1", "SMALL", 1, `{}`, "needle\n")
		f.put("A", "S1", "OLDEST", 2, `{}`, big)
		f.put("A", "S1", "B1", 3, `{}`, big)
		f.put("A", "S2", "B2", 4, `{}`, big)
		f.put("A", "S1", "B3", 5, `{}`, big)
		// Larger than all that may be read: passed over.
		f.put("A", "S1", "HUGE", 6, `{}`, "needle "+strings.Repeat("a ", 1100<<10))
		// A space that is not searched does not use up the limit.
		f.put("A", "S9", "AWAY", 7, `{}`, big)
		hits, err := f.svc.Search(ctx, "A", []string{"S1", "S2"}, "needle", false)
		if err != nil {
			t.Fatal(err)
		}
		for _, hs := range hits {
			slices.SortFunc(hs, func(a, b Hit) int { return strings.Compare(a.PageID, b.PageID) })
		}
		if found(hits) != "S1:B1,B3,SMALL S2:B2" {
			t.Fatalf("%q", found(hits))
		}
	})
}

// countingDB counts what a search asks of the state, and runs a step before
// each draft it reads.
type countingDB struct {
	DB
	queries, rows int
	before        func()
}

func (c *countingDB) Q() userstate.Q { return countedQ{c.DB.Q(), c} }

type countedQ struct {
	userstate.Q
	c *countingDB
}

func (q countedQ) Query(ctx context.Context, query string, args ...any) (*sql.Rows, error) {
	q.c.queries++
	return q.Q.Query(ctx, query, args...)
}

func (q countedQ) QueryRow(ctx context.Context, query string, args ...any) *sql.Row {
	q.c.rows++
	if q.c.before != nil {
		q.c.before()
	}
	return q.Q.QueryRow(ctx, query, args...)
}

func TestSearchCostsOneQueryWithNoDraftsAndNoneWithNothingToAsk(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newSearchDrafts(t, st)
		c := &countingDB{DB: st}
		f.svc.db = c
		hits, err := f.svc.Search(ctx, "A", []string{"S1"}, "needle", false)
		if err != nil || len(hits) != 0 || c.queries != 1 || c.rows != 0 {
			t.Fatalf("no drafts: %v %v, %d queries, %d rows", hits, err, c.queries, c.rows)
		}
		c.queries = 0
		for _, q := range []string{"", "，。"} {
			if _, err := f.svc.Search(ctx, "A", []string{"S1"}, q, false); err != nil {
				t.Fatal(err)
			}
		}
		if _, err := f.svc.Search(ctx, "A", nil, "needle", false); err != nil {
			t.Fatal(err)
		}
		if c.queries != 0 || c.rows != 0 {
			t.Fatalf("nothing to ask: %d queries, %d rows", c.queries, c.rows)
		}
	})
}

func TestSearchStopsBetweenDraftsWhenTheRequestEnds(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newSearchDrafts(t, st)
		for i := range 5 {
			f.put("A", "S1", fmt.Sprintf("P%d", i), i, `{}`, "needle\n")
		}
		c := &countingDB{DB: st}
		f.svc.db = c
		cctx, cancel := context.WithCancel(ctx)
		defer cancel()
		c.before = cancel
		if _, err := f.svc.Search(cctx, "A", []string{"S1"}, "needle", false); !errors.Is(err, context.Canceled) {
			t.Fatalf("%v", err)
		}
		if c.rows != 1 {
			t.Fatalf("%d drafts read", c.rows)
		}
	})
}

func TestSearchPassesOverADraftThatIsGoneSinceItWasListed(t *testing.T) {
	t.Parallel()
	eachState(t, func(t *testing.T, st DB) {
		f := newSearchDrafts(t, st)
		f.put("A", "S1", "P1", 1, `{}`, "needle\n")
		f.put("A", "S1", "P2", 2, `{}`, "needle\n")
		c := &countingDB{DB: st}
		f.svc.db = c
		c.before = func() {
			if err := userstate.DeleteDraft(ctx, st.Q(), "S1", "P1", "A"); err != nil {
				t.Fatal(err)
			}
		}
		hits, err := f.svc.Search(ctx, "A", []string{"S1"}, "needle", false)
		if err != nil || found(hits) != "S1:P2" {
			t.Fatalf("%q %v", found(hits), err)
		}
	})
}
