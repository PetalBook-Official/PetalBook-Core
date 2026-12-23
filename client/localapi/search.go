package localapi

import (
	"cmp"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"petalbook.app/core/client/drafts"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/space"
)

// Searching every space (docs/api.md, "Searching every space"): the search of
// one space's index, run over an ordered list of spaces with a bounded cost.
// The engine answers GET /api/search with it, and the server uses the same
// code over the spaces a person may read, with its own list, its own way to
// get an index and its own key for the cursors.

const (
	// SearchPerSpace is the most results of one space in a group.
	SearchPerSpace = 5
	// SearchParallel is the most spaces searched at one time for a request.
	SearchParallel = 4
	// SearchBudget is how long a request goes on starting searches of spaces.
	SearchBudget = 1500 * time.Millisecond
	// SearchMinQuery and SearchMaxQuery bound q, in characters.
	SearchMinQuery, SearchMaxQuery = 2, 200
)

// SearchSpaceInfo is a space as a group names it.
type SearchSpaceInfo struct {
	ID   string     `json:"id"`
	Name string     `json:"name"`
	Icon *SpaceIcon `json:"icon"`
}

// SearchGroup is what one space has for the search: its best results, by
// relevance, and whether it has more.
type SearchGroup struct {
	Space SearchSpaceInfo `json:"space"`
	Items []SummaryResp   `json:"items"`
	More  bool            `json:"more"`
	// Drafts are pages that only the caller's own draft of them matches, at
	// most SearchPerSpace, apart from Items.
	Drafts []SummaryResp `json:"drafts,omitempty"`
}

// SearchSkipped counts the spaces a search did not look in, by why.
type SearchSkipped struct {
	Archived int `json:"archived"`
	Disabled int `json:"disabled"`
}

// SearchResp is the answer of GET /api/search.
type SearchResp struct {
	Groups []SearchGroup `json:"groups"`
	// Searched is how many of the Total spaces have been searched, counting
	// those of the earlier requests of the cursor.
	Searched int           `json:"searched"`
	Total    int           `json:"total"`
	Next     string        `json:"next"`
	Skipped  SearchSkipped `json:"skipped"`
}

// SearchRun is one search over a list of spaces.
type SearchRun struct {
	// Spaces are the spaces to search, in the order of the answer. A space the
	// caller cannot search (archived, disabled) is left out of it and counted
	// by the caller in the answer's Skipped.
	Spaces []SearchSpaceInfo
	// Open gives the space's index to search, and the release to call when
	// done. It must not open the space's repository or restore it: a *space.Space
	// opened with space.OpenIndexOnly does. An error leaves the space out of
	// the answer (it is counted as searched); OnError hears of it.
	Open func(ctx context.Context, id string) (*space.Space, func(), error)
	// Q is the text, already checked with CheckSearchQuery.
	Q string
	// From is the position in Spaces to start at (a cursor's, see
	// DecodeSearchCursor).
	From int
	// Drafts are the caller's own drafts that match Q, by space id (what
	// drafts.Service.Search answers for the spaces from From on, with Q and
	// not in titles only). The host sets it before it calls Search, only for a
	// caller who may read their drafts, and fails the request when it cannot;
	// nil has no group carry drafts.
	Drafts map[string][]drafts.Hit
	// Now is the clock (time.Now when nil) and Budget how long new searches
	// are started (SearchBudget when 0); Parallel is the most at once
	// (SearchParallel when 0). They are for tests.
	Now      func() time.Time
	Budget   time.Duration
	Parallel int
	// OnError is told of a space whose search failed. May be nil.
	OnError func(id string, err error)
	// step, if set, is called in the search of a space between the look at the
	// drafts' pages and the listing (tests).
	step func(id string)
}

// SearchResult is what Search found. Position is where the next request
// starts (== len(Spaces) when nothing is left).
type SearchResult struct {
	Groups   []SearchGroup
	Searched int
	Total    int
	Position int
}

// CheckSearchQuery trims q and checks its length (2 to 200 characters).
func CheckSearchQuery(q string) (string, error) {
	q = strings.TrimSpace(q)
	if n := utf8.RuneCountInString(q); n < SearchMinQuery || n > SearchMaxQuery {
		return "", BadQuery("q must be " + strconv.Itoa(SearchMinQuery) + " to " + strconv.Itoa(SearchMaxQuery) + " characters.")
	}
	return q, nil
}

// SearchSpace runs the search of GET …/pages?q= in one space: its best
// results by relevance, SearchPerSpace at most, and whether there are more.
func SearchSpace(sp *space.Space, q string) ([]SummaryResp, bool, error) {
	res, err := sp.List(index.Query{Text: q, Limit: SearchPerSpace + 1})
	if err != nil {
		return nil, false, err
	}
	more := len(res.Items) > SearchPerSpace
	if more {
		res.Items = res.Items[:SearchPerSpace]
	}
	types, pins := sp.TypeResolver(), sp.PinResolver()
	items := make([]SummaryResp, len(res.Items))
	for i, it := range res.Items {
		items[i] = ToSummary(it, types)
		items[i].Pinned = pins.Pinned(it.Folder, it.ID)
	}
	return items, more, nil
}

// Search searches the spaces from run.From, at most run.Parallel at a time,
// and starts no new one once run.Budget has passed since it began (the first
// is always started, so a request makes progress). Searches that began are
// finished. The groups are in the order of run.Spaces, spaces with no match,
// saved or in run.Drafts, have none.
func Search(ctx context.Context, run SearchRun) SearchResult {
	now := run.Now
	if now == nil {
		now = time.Now
	}
	budget, par := run.Budget, run.Parallel
	if budget <= 0 {
		budget = SearchBudget
	}
	if par <= 0 {
		par = SearchParallel
	}
	total := len(run.Spaces)
	from := min(max(run.From, 0), total)
	deadline := now().Add(budget)
	groups := make([]*SearchGroup, total)
	var wg sync.WaitGroup
	sem := make(chan struct{}, par)
	pos := from
	for pos < total {
		if pos > from && !now().Before(deadline) {
			break
		}
		if ctx.Err() != nil {
			break
		}
		acquired := false
		select {
		case sem <- struct{}{}:
			acquired = true
		case <-ctx.Done():
		}
		if !acquired {
			break
		}
		// Waiting for a slot took time: the budget counts it.
		if pos > from && !now().Before(deadline) {
			<-sem
			break
		}
		i := pos
		pos++
		wg.Add(1)
		go func() {
			defer wg.Done()
			defer func() { <-sem }()
			groups[i] = run.one(ctx, run.Spaces[i])
		}()
	}
	wg.Wait()
	out := make([]SearchGroup, 0)
	for _, g := range groups {
		if g != nil {
			out = append(out, *g)
		}
	}
	return SearchResult{Groups: out, Searched: pos, Total: total, Position: pos}
}

func (run SearchRun) one(ctx context.Context, info SearchSpaceInfo) *SearchGroup {
	sp, release, err := run.Open(ctx, info.ID)
	if err != nil {
		if run.OnError != nil && ctx.Err() == nil {
			run.OnError(info.ID, err)
		}
		return nil
	}
	defer release()
	// The drafts' pages first: see draftRows.
	only, err := draftRows(sp, index.Query{Text: run.Q}, run.Drafts[info.ID])
	var (
		items []SummaryResp
		more  bool
	)
	if err == nil {
		if run.step != nil {
			run.step(info.ID)
		}
		items, more, err = SearchSpace(sp, run.Q)
	}
	if err != nil {
		if run.OnError != nil && ctx.Err() == nil {
			run.OnError(info.ID, err)
		}
		return nil
	}
	only = withoutListed(only, items)
	if len(only) > SearchPerSpace {
		only, more = only[:SearchPerSpace], true
	}
	if len(items) == 0 && len(only) == 0 {
		return nil
	}
	return &SearchGroup{Space: info, Items: items, More: more, Drafts: only}
}

// The cursor of a search is the position in the list of spaces and a MAC of
// the position, the caller and q under a key of the host's: one made for
// another person or another text is refused, and a client cannot make one.

// EncodeSearchCursor is the cursor for a request that goes on at pos; "" when
// pos is the end of the list of total spaces.
func EncodeSearchCursor(key []byte, caller, q string, pos, total int) string {
	if pos >= total {
		return ""
	}
	var b [8]byte
	binary.BigEndian.PutUint64(b[:], uint64(pos))
	return base64.RawURLEncoding.EncodeToString(append(b[:], searchMAC(key, caller, q, b[:])...))
}

// DecodeSearchCursor is the position a cursor stands for, 0 for "". A cursor
// that is not one this host made for this caller and q is BadQuery (400
// invalid).
func DecodeSearchCursor(key []byte, caller, q, cursor string) (int, error) {
	if cursor == "" {
		return 0, nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(cursor)
	if err != nil || len(raw) != 8+sha256.Size/2 || !hmac.Equal(raw[8:], searchMAC(key, caller, q, raw[:8])) {
		return 0, BadQuery("Bad cursor.")
	}
	pos := binary.BigEndian.Uint64(raw[:8])
	if pos > 1<<31 {
		return 0, BadQuery("Bad cursor.")
	}
	return int(pos), nil
}

func searchMAC(key []byte, caller, q string, pos []byte) []byte {
	m := hmac.New(sha256.New, key)
	m.Write([]byte(strconv.Itoa(len(caller))))
	m.Write([]byte{0})
	m.Write([]byte(caller))
	m.Write([]byte{0})
	m.Write([]byte(q))
	m.Write([]byte{0})
	m.Write(pos)
	return m.Sum(nil)[:sha256.Size/2]
}

// SearchGate runs one caller's searches one at a time: a second request of
// the person waits for the first. Requests of other people are not held.
type SearchGate struct {
	mu    sync.Mutex
	locks map[string]*gateLock
}

type gateLock struct {
	ch   chan struct{}
	refs int
}

// Do runs fn once the caller's earlier searches are over; it returns ctx's
// error without running fn when ctx ends first.
func (g *SearchGate) Do(ctx context.Context, caller string, fn func()) error {
	g.mu.Lock()
	if g.locks == nil {
		g.locks = map[string]*gateLock{}
	}
	l := g.locks[caller]
	if l == nil {
		l = &gateLock{ch: make(chan struct{}, 1)}
		g.locks[caller] = l
	}
	l.refs++
	g.mu.Unlock()
	defer func() {
		g.mu.Lock()
		if l.refs--; l.refs == 0 {
			delete(g.locks, caller)
		}
		g.mu.Unlock()
	}()
	select {
	case l.ch <- struct{}{}:
	case <-ctx.Done():
		return ctx.Err()
	}
	defer func() { <-l.ch }()
	fn()
	return nil
}

// SearchCandidate is a space a person may search, with what orders it.
type SearchCandidate struct {
	SearchSpaceInfo
	// VisitedAt is when the person last opened the space (zero: never).
	VisitedAt time.Time
	// PinnedAt is when they pinned it, in milliseconds (0: not pinned).
	PinnedAt int64
}

// OrderSearchSpaces puts spaces in the order of a search: those the person
// visited, the most recent first; then their pinned ones, in the order they
// were pinned; then the rest by name (ties by id).
func OrderSearchSpaces(in []SearchCandidate) []SearchSpaceInfo {
	rank := func(c SearchCandidate) int {
		switch {
		case !c.VisitedAt.IsZero():
			return 0
		case c.PinnedAt != 0:
			return 1
		}
		return 2
	}
	s := append([]SearchCandidate(nil), in...)
	slices.SortStableFunc(s, func(a, b SearchCandidate) int {
		if ra, rb := rank(a), rank(b); ra != rb {
			return ra - rb
		}
		switch rank(a) {
		case 0:
			if c := b.VisitedAt.Compare(a.VisitedAt); c != 0 {
				return c
			}
		case 1:
			if c := cmp.Compare(a.PinnedAt, b.PinnedAt); c != 0 {
				return c
			}
		}
		if c := strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)); c != 0 {
			return c
		}
		return strings.Compare(a.ID, b.ID)
	})
	out := make([]SearchSpaceInfo, len(s))
	for i, c := range s {
		out[i] = c.SearchSpaceInfo
	}
	return out
}
