// The address of the content rules for an organization (its slug): the page shows that organization's contact address,
// and without one the site's or the host's (docs/api.md, "Content rules and the contact address").
export const rulesHref = (tenant?: string): string =>
  tenant ? `/rules?tenant=${encodeURIComponent(tenant)}` : '/rules'
