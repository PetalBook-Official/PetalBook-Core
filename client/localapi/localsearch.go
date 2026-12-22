package localapi

import (
	"crypto/rand"
	"net/http"

	"petalbook.app/core/client/drafts"
)

// searchRoute is GET /api/search in the engine.
var searchRoute = localRoute{"GET", "/api/search", localPerson, true, false, false, nil}

// searchState is what the engine's search keeps: the key of its cursors (made
// for the run of the engine) and the gate that holds the person's searches to
// one at a time.
type searchState struct {
	key  []byte
	gate SearchGate
}

func newSearchState() *searchState {
	k := make([]byte, 32)
	if _, err := rand.Read(k); err != nil {
		panic(err)
	}
	return &searchState{key: k}
}

// search is GET /api/search over the engine's spaces: the visited ones, the
// pinned ones, then the rest by name; with --space, the one space. None is
// archived, disabled or evicted here, and each is opened (it is a folder on
// this machine).
func (l *Local) search(c *Call) {
	v := c.R.URL.Query()
	q, err := CheckSearchQuery(v.Get("q"))
	if err != nil {
		l.h.fail(c.W, err)
		return
	}
	from, err := DecodeSearchCursor(l.searches.key, LocalUserID, q, v.Get("cursor"))
	if err != nil {
		l.h.fail(c.W, err)
		return
	}
	var resp SearchResp
	var draftsErr error
	werr := l.searches.gate.Do(c.R.Context(), LocalUserID, func() {
		list := l.spaces.List()
		cands := make([]SearchCandidate, len(list))
		for i, e := range list {
			cands[i] = SearchCandidate{SearchSpaceInfo: SearchSpaceInfo{ID: e.ID, Name: e.Name, Icon: l.spaceOf(e).Icon},
				VisitedAt: e.VisitedAt, PinnedAt: e.PinnedAt}
		}
		infos := OrderSearchSpaces(cands)
		var hits map[string][]drafts.Hit
		if c.OwnDrafts && l.drafts != nil {
			var ids []string
			for _, info := range infos[min(from, len(infos)):] {
				ids = append(ids, info.ID)
			}
			if hits, draftsErr = l.drafts.Search(c.R.Context(), c.UserID, ids, q, false); draftsErr != nil {
				return
			}
		}
		res := Search(c.R.Context(), SearchRun{Spaces: infos, Q: q, From: from, Drafts: hits, Open: l.spaces.Acquire,
			OnError: func(id string, err error) { l.opt.Logger.Warn("searching a space", "space", id, "err", err) }})
		resp = SearchResp{Groups: res.Groups, Searched: res.Searched, Total: res.Total,
			Next: EncodeSearchCursor(l.searches.key, LocalUserID, q, res.Position, res.Total)}
	})
	if werr != nil {
		return // the request ended while it waited
	}
	if draftsErr != nil {
		if c.R.Context().Err() != nil {
			return // the request ended while the drafts were read
		}
		l.h.fail(c.W, draftsErr)
		return
	}
	WriteJSON(c.W, http.StatusOK, resp)
}
