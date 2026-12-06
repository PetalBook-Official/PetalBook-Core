package localapi

import (
	"context"
	"errors"
	"fmt"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// searchSpace is a real space with n pages that all say "needle".
func searchSpace(t *testing.T, n int) *space.Space {
	t.Helper()
	sp := openSpace(t)
	for i := 0; i < n; i++ {
		if _, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: fmt.Sprintf("Note %d", i)}}, Body: "a needle in it\n"}); err != nil {
			t.Fatal(err)
		}
	}
	return sp
}

func infos(n int) []SearchSpaceInfo {
	out := make([]SearchSpaceInfo, n)
	for i := range out {
		out[i] = SearchSpaceInfo{ID: fmt.Sprintf("s%02d", i), Name: fmt.Sprintf("Space %02d", i)}
	}
	return out
}

func TestSearchGroupsKeepTheOrderOfTheSpacesAndCapAtFive(t *testing.T) {
	t.Parallel()
	full, empty := searchSpace(t, 7), searchSpace(t, 0)
	open := func(_ context.Context, id string) (*space.Space, func(), error) {
		if id == "s01" {
			return empty, func() {}, nil
		}
		return full, func() {}, nil
	}
	res := Search(context.Background(), SearchRun{Spaces: infos(4), Q: "needle", Open: open})
	if res.Searched != 4 || res.Total != 4 || res.Position != 4 {
		t.Fatalf("%+v", res)
	}
	var got []string
	for _, g := range res.Groups {
		got = append(got, g.Space.ID)
		if len(g.Items) != SearchPerSpace || !g.More {
			t.Fatalf("%s: %d items, more %v", g.Space.ID, len(g.Items), g.More)
		}
	}
	if fmt.Sprint(got) != "[s00 s02 s03]" {
		t.Fatalf("groups %v", got)
	}
}

func TestSearchOfFewerThanFiveHasNoMore(t *testing.T) {
	t.Parallel()
	sp := searchSpace(t, 5)
	res := Search(context.Background(), SearchRun{Spaces: infos(1), Q: "needle", Open: func(context.Context, string) (*space.Space, func(), error) { return sp, func() {}, nil }})
	if len(res.Groups) != 1 || len(res.Groups[0].Items) != 5 || res.Groups[0].More {
		t.Fatalf("%+v", res.Groups)
	}
}

func TestSearchRunsAtMostFourAtATimeAndAllOfThem(t *testing.T) {
	t.Parallel()
	sp := searchSpace(t, 1)
	var now, peak, done atomic.Int32
	open := func(context.Context, string) (*space.Space, func(), error) {
		n := now.Add(1)
		for {
			p := peak.Load()
			if n <= p || peak.CompareAndSwap(p, n) {
				break
			}
		}
		time.Sleep(20 * time.Millisecond)
		return sp, func() { now.Add(-1); done.Add(1) }, nil
	}
	res := Search(context.Background(), SearchRun{Spaces: infos(12), Q: "needle", Open: open})
	if peak.Load() != SearchParallel || done.Load() != 12 || res.Searched != 12 || len(res.Groups) != 12 {
		t.Fatalf("peak %d done %d %+v", peak.Load(), done.Load(), res)
	}
}

func TestSearchStopsStartingAfterTheBudgetAndContinues(t *testing.T) {
	t.Parallel()
	sp := searchSpace(t, 1)
	var mu sync.Mutex
	clock := time.Unix(1000, 0)
	tick := func() time.Time { mu.Lock(); defer mu.Unlock(); return clock }
	// Each search takes 500 ms of the fake clock; one at a time, the budget of
	// 1.5 s starts three (at 0, 0.5 and 1.0; at 1.5 the budget is spent).
	var started []string
	open := func(_ context.Context, id string) (*space.Space, func(), error) {
		mu.Lock()
		started = append(started, id)
		clock = clock.Add(500 * time.Millisecond)
		mu.Unlock()
		return sp, func() {}, nil
	}
	run := SearchRun{Spaces: infos(10), Q: "needle", Open: open, Now: tick, Parallel: 1}
	res := Search(context.Background(), run)
	if res.Searched != 3 || res.Position != 3 || res.Total != 10 || len(res.Groups) != 3 {
		t.Fatalf("%+v started %v", res, started)
	}
	// The next request goes on where this one stopped.
	run.From = res.Position
	res = Search(context.Background(), run)
	if res.Position != 6 || res.Groups[0].Space.ID != "s03" {
		t.Fatalf("%+v", res)
	}
	// A budget that has passed still starts one space: it makes progress.
	run.From, run.Budget = 6, time.Nanosecond
	run.Now = func() time.Time { mu.Lock(); defer mu.Unlock(); clock = clock.Add(time.Second); return clock }
	if res = Search(context.Background(), run); res.Position != 7 {
		t.Fatalf("%+v", res)
	}
	run.From = 99
	if res = Search(context.Background(), run); res.Position != 10 || len(res.Groups) != 0 || res.Searched != 10 {
		t.Fatalf("past the end: %+v", res)
	}
}

func TestSearchLeavesOutASpaceThatFailsAndSaysSo(t *testing.T) {
	t.Parallel()
	sp := searchSpace(t, 1)
	var failed []string
	var mu sync.Mutex
	res := Search(context.Background(), SearchRun{Spaces: infos(3), Q: "needle",
		Open: func(_ context.Context, id string) (*space.Space, func(), error) {
			if id == "s01" {
				return nil, nil, errors.New("index unusable")
			}
			return sp, func() {}, nil
		},
		OnError: func(id string, _ error) { mu.Lock(); failed = append(failed, id); mu.Unlock() }})
	if len(res.Groups) != 2 || res.Searched != 3 || fmt.Sprint(failed) != "[s01]" {
		t.Fatalf("%+v %v", res, failed)
	}
}

func TestSearchStopsWhenTheRequestEnds(t *testing.T) {
	t.Parallel()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	res := Search(ctx, SearchRun{Spaces: infos(5), Q: "needle", Open: func(context.Context, string) (*space.Space, func(), error) {
		t.Error("a space was opened for a request that had ended")
		return nil, nil, errors.New("no")
	}})
	if res.Position != 0 || len(res.Groups) != 0 {
		t.Fatalf("%+v", res)
	}
}

func TestSearchCursorIsBoundToTheCallerAndTheTextAndTheKey(t *testing.T) {
	t.Parallel()
	key := []byte("0123456789abcdef0123456789abcdef")
	c := EncodeSearchCursor(key, "ann", "needle", 7, 10)
	if pos, err := DecodeSearchCursor(key, "ann", "needle", c); err != nil || pos != 7 {
		t.Fatalf("%d %v", pos, err)
	}
	for name, args := range map[string][3]string{
		"another caller": {"bob", "needle", c}, "another text": {"ann", "thread", c},
		"garbage": {"ann", "needle", "abc"}, "not base64": {"ann", "needle", "%%%"},
		"tampered": {"ann", "needle", c[:len(c)-2] + "AA"},
	} {
		if _, err := DecodeSearchCursor(key, args[0], args[1], args[2]); err == nil {
			t.Errorf("%s: accepted", name)
		} else {
			var bq BadQuery
			if !errors.As(err, &bq) {
				t.Errorf("%s: %T, want BadQuery (400 invalid)", name, err)
			}
		}
	}
	if _, err := DecodeSearchCursor([]byte("another key another key another!"), "ann", "needle", c); err == nil {
		t.Error("a cursor of another key was accepted")
	}
	// A caller and a text that run together are not the same as another pair.
	if a, b := EncodeSearchCursor(key, "ab", "c", 1, 2), EncodeSearchCursor(key, "a", "bc", 1, 2); a == b {
		t.Error("caller and q run together")
	}
	if EncodeSearchCursor(key, "ann", "needle", 10, 10) != "" {
		t.Error("a cursor at the end")
	}
	if pos, err := DecodeSearchCursor(key, "ann", "needle", ""); pos != 0 || err != nil {
		t.Errorf("no cursor: %d %v", pos, err)
	}
}

func TestCheckSearchQuery(t *testing.T) {
	t.Parallel()
	for _, q := range []string{"", " a ", string(make([]rune, 201))} {
		if _, err := CheckSearchQuery(q); err == nil {
			t.Errorf("%q accepted", q)
		}
	}
	if q, err := CheckSearchQuery("  你好 "); err != nil || q != "你好" {
		t.Errorf("%q %v", q, err)
	}
}

func TestOrderSearchSpaces(t *testing.T) {
	t.Parallel()
	at := time.Unix(5000, 0)
	c := func(id, name string, visited int, pinned int64) SearchCandidate {
		v := time.Time{}
		if visited != 0 {
			v = at.Add(time.Duration(visited) * time.Minute)
		}
		return SearchCandidate{SearchSpaceInfo: SearchSpaceInfo{ID: id, Name: name}, VisitedAt: v, PinnedAt: pinned}
	}
	got := OrderSearchSpaces([]SearchCandidate{
		c("1", "zeta", 0, 0), c("2", "Beta", 0, 0), c("3", "pin late", 0, 30), c("4", "old visit", 1, 0),
		c("5", "pin early", 0, 10), c("6", "new visit pinned", 9, 20), c("7", "alpha", 0, 0),
	})
	var ids string
	for _, g := range got {
		ids += g.ID
	}
	if ids != "6453721" {
		t.Fatalf("order %s", ids)
	}
}

func TestSearchGateHoldsOnePersonsRequestsInTurn(t *testing.T) {
	t.Parallel()
	var g SearchGate
	var in, peakAnn atomic.Int32
	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			g.Do(context.Background(), "ann", func() {
				if n := in.Add(1); n > peakAnn.Load() {
					peakAnn.Store(n)
				}
				time.Sleep(10 * time.Millisecond)
				in.Add(-1)
			})
		}()
	}
	// Another person is not held by Ann's requests.
	hold, release := make(chan struct{}), make(chan struct{})
	held := make(chan struct{})
	go func() {
		defer close(held)
		g.Do(context.Background(), "ann", func() { close(hold); <-release })
	}()
	<-hold
	ran := false
	if err := g.Do(context.Background(), "bob", func() { ran = true }); err != nil || !ran {
		t.Fatalf("bob: %v %v", ran, err)
	}
	// Ann's second waits, and gives up with its request.
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if err := g.Do(ctx, "ann", func() { t.Error("ran while the first held the gate") }); err == nil {
		t.Error("waiting did not end with the request")
	}
	close(release)
	wg.Wait()
	<-held
	if peakAnn.Load() != 1 {
		t.Fatalf("%d at once", peakAnn.Load())
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if len(g.locks) != 0 {
		t.Fatalf("locks left: %d", len(g.locks))
	}
}
