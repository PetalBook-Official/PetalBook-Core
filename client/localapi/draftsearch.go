package localapi

import (
	"slices"

	"petalbook.app/core/client/drafts"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/space"
)

// A search also finds what only the caller's own draft of a page says
// (docs/api.md, "Drafts: in search"). Those pages are answered apart from the
// saved ones, which stay exactly as they are without a draft.
//
// The reads are in this order: the drafts, then which of their pages the files
// do not match, then the saved results, and last the pages that are among
// those are dropped. A commit writes the file and its index row before it
// deletes the draft, so a commit between two reads can give a page twice,
// which the last step removes, and never not at all.

// draftRows are the rows of the pages of hits that the index has, that meet
// the conditions of q and whose files do not match its text, in the order of
// hits: the draft's names, subtitle, sources and excerpt, and the rest of the
// file.
func draftRows(sp *space.Space, q index.Query, hits []drafts.Hit) ([]SummaryResp, error) {
	if len(hits) == 0 {
		return nil, nil
	}
	ids := make([]string, len(hits))
	byID := make(map[string]drafts.Hit, len(hits))
	for i, h := range hits {
		ids[i], byID[h.PageID] = h.PageID, h
	}
	sums, err := sp.Unmatched(q, ids)
	if err != nil {
		return nil, err
	}
	types, pins := sp.TypeResolver(), sp.PinResolver()
	out := make([]SummaryResp, len(sums))
	for i, it := range sums {
		h := byID[it.ID]
		it.Title, it.Label, it.Untitled = h.Label.Title, h.Label.Label, h.Label.Untitled
		it.Subtitle, it.Sources, it.Excerpt = h.Subtitle, h.Sources, h.Excerpt
		out[i] = ToSummary(it, types)
		out[i].Pinned = pins.Pinned(it.Folder, it.ID)
	}
	return out, nil
}

// withoutListed drops the rows of the pages that are among the saved results.
func withoutListed(rows, items []SummaryResp) []SummaryResp {
	if len(rows) == 0 {
		return rows
	}
	listed := make(map[string]bool, len(items))
	for _, it := range items {
		listed[it.ID] = true
	}
	return slices.DeleteFunc(rows, func(r SummaryResp) bool { return listed[r.ID] })
}

// draftMatches are draftRows of a listing's search, for a caller who may read
// their drafts: only with words to search for, and only on the first page.
func (h *Handlers) draftMatches(c *Call, q index.Query) ([]SummaryResp, error) {
	if !c.OwnDrafts || h.drafts == nil || c.UserID == "" || c.Space == nil || q.Text == "" || q.Cursor != "" {
		return nil, nil
	}
	hits, err := h.drafts.Search(c.R.Context(), c.UserID, []string{c.Space.ID}, q.Text, q.TitleOnly)
	if err != nil {
		return nil, err
	}
	h.searchRead(1)
	rows, err := draftRows(c.Space.Space, q, hits[c.Space.ID])
	if err != nil {
		return nil, err
	}
	h.searchRead(2)
	return rows, nil
}

func (h *Handlers) searchRead(n int) {
	if h.searchStep != nil {
		h.searchStep(n)
	}
}
