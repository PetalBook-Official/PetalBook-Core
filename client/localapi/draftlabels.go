package localapi

import (
	"petalbook.app/core/client/drafts"
)

// What someone types into a page is a draft for up to a few minutes before it
// is the file, and the listings read the files through the index. So that a
// person's own listings name a page as they have just named it, every listing
// of pages puts the caller's own drafts' labels in place of the files' (the
// title, the label and whether it is untitled), for that caller alone: one
// query for the listing, asking for the drafts of the pages it lists and no
// others (drafts.Labels). The rest of a
// summary, the order of the listing, its cursor and what a search matches
// stay the file's.

// draftLabels are the labels of the caller's own drafts of the listed pages
// in the space, by page id; nil when there are none, for no listed page (no
// query then), and for a view as a person, which never reads the person's
// drafts.
func (h *Handlers) draftLabels(c *Call, ids []string) (map[string]drafts.Label, error) {
	if len(ids) == 0 || c.ViewAs || h.drafts == nil || c.UserID == "" || c.Space == nil {
		return nil, nil
	}
	return h.drafts.Labels(c.R.Context(), c.Space.ID, c.UserID, ids)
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
