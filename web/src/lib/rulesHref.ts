// Where the content rules are: the page the site's administrators named (docs/api.md, "Links"), else the built-in one. That
// one is for an organization (its slug): it shows that organization's contact address, and without one the site's or the
// host's (docs/api.md, "Content rules and the contact address").
export const rulesHref = (tenant?: string, address = ''): string =>
  address || (tenant ? `/rules?tenant=${encodeURIComponent(tenant)}` : '/rules')
