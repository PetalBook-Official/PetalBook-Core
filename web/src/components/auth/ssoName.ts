import type { DiscoveredSSO } from '@/api/types'

// The organization's name for "Sign in with {organization} SSO". A server that does not name it gives the provider's,
// which often says what it is already ("Acme SSO", "示例单点登录"): that is taken off, so the button says SSO once.
export const ssoName = (sso: Pick<DiscoveredSSO, 'name' | 'organization'>): string =>
  sso.organization?.name || sso.name.replace(/[\s-]*(SSO|single sign-on|单点登录)\s*$/i, '').trim()
