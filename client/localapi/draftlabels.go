package localapi

import (
	"petalbook.app/core/client/drafts"
)

// What someone types into a page is a draft for up to a few minutes before it
// is the file, and the listings read the files through the index. So that a
// person's own listings name a page as they have just named it, every listing
// of pages puts the caller's own drafts' labels in place of the files' (the
// title, the label and whether it is untitled), for that caller alone: one
// query for the listing, whatever its length (drafts.Labels). The rest of a
// summary, the order of the listing, its cursor and what a search matches
// stay the file's.

// draftLabels are the labels of the caller's own drafts in the space, by page
// id, for a listing of n pages; nil when there are none, for an empty listing
// (no query then), and for a view as a person, which never reads the person's
// drafts.
func (h *Handlers) draftLabels(c *Call, n int) (map[string]drafts.Label, error) {
	if n == 0 || c.ViewAs || h.drafts == nil || c.UserID == "" || c.Space == nil {
		return nil, nil
	}
	return h.drafts.Labels(c.R.Context(), c.Space.ID, c.UserID)
}

// withDraftLabels puts the labels of the caller's drafts in the summaries of
// their pages.
func withDraftLabels(ss []SummaryResp, labels map[string]drafts.Label) {
	if len(labels) == 0 {
		return
	}
	for i := range ss {
		if l, ok := labels[ss[i].ID]; ok {
			ss[i].Title, ss[i].Label, ss[i].Untitled = l.Title, l.Label, l.Untitled
		}
	}
}
