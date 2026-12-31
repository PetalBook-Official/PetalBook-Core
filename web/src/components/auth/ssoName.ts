import type { DiscoveredSSO } from '@/api/types'

// The organization's name for "Sign in with {organization} SSO". A server that does not name it gives the provider's,
// which often says what it is already ("Acme SSO", "示例单点登录"): that is taken off, so the button says SSO once. The
// Latin words only where no Latin letter or digit stands before them: "Picasso" is a name.
export const ssoName = (sso: Pick<DiscoveredSSO, 'name' | 'organization'>): string =>
  sso.organization?.name ||
  sso.name
    .replace(/(^|[^a-z\d])(SSO|single sign-on)\s*$/i, '$1')
    .replace(/(单点登录|單一登入)\s*$/, '')
    .replace(/[\s-]+$/, '')
    .trim()
