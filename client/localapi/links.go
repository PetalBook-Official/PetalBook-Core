package localapi

import (
	"net/http"
)

type backlinkResp struct {
	ID       string `json:"id"`
	Path     string `json:"path"`
	Title    string `json:"title"`
	Untitled bool   `json:"untitled"`
	Excerpt  string `json:"excerpt"`
}

// getBacklinks lists the pages that link to a page.
func (h *Handlers) GetBacklinks(c *Call) {
	id, ok := h.pageID(c)
	if !ok {
		return
	}
	items, next, total, err := c.Space.Space.Backlinks(id, c.R.URL.Query().Get("cursor"))
	if err != nil {
		h.fail(c.W, err)
		return
	}
	ids := make([]string, len(items))
	for i, b := range items {
		ids[i] = b.ID
	}
	labels, err := h.draftLabels(c, ids)
	if err != nil {
		h.fail(c.W, err)
		return
	}
	out := make([]backlinkResp, len(items))
	for i, b := range items {
		out[i] = backlinkResp{ID: b.ID, Path: b.Path, Title: b.Title, Untitled: b.Untitled, Excerpt: b.Excerpt}
		if d, ok := labels[b.ID]; ok {
			out[i].Title, out[i].Untitled = d.Label, d.Untitled
		}
	}
	WriteJSON(c.W, http.StatusOK, struct {
		Items []backlinkResp `json:"items"`
		Next  string         `json:"next"`
		Total int            `json:"total"`
	}{out, next, total})
}

type linkTargetResp struct {
	ID       string `json:"id"`
	Path     string `json:"path"`
	Title    string `json:"title"`
	Untitled bool   `json:"untitled"`
}

type linkResp struct {
	Text   string `json:"text"`
	Path   string `json:"path"`
	ID     string `json:"id,omitempty"`
	Anchor string `json:"anchor,omitempty"`
	Broken bool   `json:"broken"`
	// AnchorBroken: the target has no heading of the anchor.
	AnchorBroken bool            `json:"anchorBroken,omitempty"`
	Target       *linkTargetResp `json:"target,omitempty"`
}

// getLinks lists the links of a page, each with the page it leads to now.
func (h *Handlers) GetLinks(c *Call) {
	id, ok := h.pageID(c)
	if !ok {
		return
	}
	ls, err := c.Space.Space.Links(id)
	if err != nil {
		h.fail(c.W, err)
		return
	}
	var ids []string
	for _, l := range ls {
		if l.Target != nil {
			ids = append(ids, l.Target.ID)
		}
	}
	labels, err := h.draftLabels(c, ids)
	if err != nil {
		h.fail(c.W, err)
		return
	}
	out := make([]linkResp, len(ls))
	for i, l := range ls {
		out[i] = linkResp{Text: l.Text, Path: l.Path, ID: l.ID, Anchor: l.Anchor, Broken: l.Target == nil, AnchorBroken: l.AnchorBroken}
		if t := l.Target; t != nil {
			out[i].Target = &linkTargetResp{ID: t.ID, Path: t.Path, Title: t.Title, Untitled: t.Untitled}
			if d, ok := labels[t.ID]; ok {
				out[i].Target.Title, out[i].Target.Untitled = d.Label, d.Untitled
			}
		}
	}
	WriteJSON(c.W, http.StatusOK, struct {
		Items []linkResp `json:"items"`
	}{out})
}

type headingResp struct {
	Level  int    `json:"level"`
	Text   string `json:"text"`
	Anchor string `json:"anchor"`
}

// GetHeadings lists the headings of a page, for picking one in a link.
func (h *Handlers) GetHeadings(c *Call) {
	id, ok := h.pageID(c)
	if !ok {
		return
	}
	hs, err := c.Space.Space.Headings(id)
	if err != nil {
		h.fail(c.W, err)
		return
	}
	out := make([]headingResp, len(hs))
	for i, x := range hs {
		out[i] = headingResp{Level: x.Level, Text: x.Text, Anchor: x.Anchor}
	}
	WriteJSON(c.W, http.StatusOK, struct {
		Items []headingResp `json:"items"`
	}{out})
}
