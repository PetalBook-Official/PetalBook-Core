package localapi

// PublicHost is what a host that serves public pages adds to Host (docs/api.md,
// "Public pages"): the engine does not, and says no page is public.
type PublicHost interface {
	// PublicPages answers, for the call's space, where a page is public: the
	// function returns nil for a page that is not. It is nil when the space has
	// no public page, so a listing asks nothing per page.
	PublicPages(c *Call) func(id string) *PublicResp
}

// publicLookup is the host's answer for the call's space, nil for none.
func (h *Handlers) publicLookup(c *Call) func(id string) *PublicResp {
	ph, ok := h.host.(PublicHost)
	if !ok || c.Space == nil {
		return nil
	}
	return ph.PublicPages(c)
}

// withPublic fills the public address of a page, when it has one.
func (h *Handlers) withPublic(c *Call, r PageResp) PageResp {
	if look := h.publicLookup(c); look != nil {
		r.Public = look(r.ID)
	}
	return r
}
