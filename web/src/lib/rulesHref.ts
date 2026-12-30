// Where the links to the content rules lead for an organization (its slug): the operator's own page (`legal.rulesUrl`)
// when one is set, else the built-in /rules, which shows that organization's contact address, and without one the site's
// or the host's (docs/api.md, "Content rules and the contact address"). /rules forwards to the operator's page too, so
// a link drawn before the address is known leads there all the same.
export const rulesHref = (tenant?: string, url?: string): string =>
  url || (tenant ? `/rules?tenant=${encodeURIComponent(tenant)}` : '/rules')
