// What the official server says to everybody who is not signed in, as far as it is known when an app is built. This is
// the one place for it. It is compiled in only for an official build (`VITE_PETALBOOK_OFFICIAL=1 npm run build`,
// docs/design/apps.md §10); any other build has none of it. An app shows it where it was never told anything: what the
// page brought, what the server said last and its answer now all go before it (lib/beforeAnswer), so nothing here has
// to be released to change.
//
// Only what is known is written down: there is no contact address yet, and registration, password reset and codes by
// mail are left out until the server says that it offers them.

import type { AuthProviders, SiteLink } from '@/api/types'

const link = (id: 'help' | 'rules', url: string, places: SiteLink['places']): SiteLink => ({
  id,
  kind: id,
  names: { 'zh-CN': '', 'en-US': '' },
  icon: '',
  url,
  places,
})

/** Null in a build that is not official. (The condition is a constant of the build, so the rest is left out of it.) */
export function officialDefaults(): AuthProviders | null {
  if (import.meta.env.VITE_PETALBOOK_OFFICIAL !== '1') return null
  return {
    contact: '',
    links: [
      link('help', 'https://petalbook.app/docs/', { signIn: 'icon' }),
      link('rules', 'https://petalbook.app/docs/content-rules/', {}),
    ],
    providers: [
      { slug: 'github', kind: 'github', name: 'GitHub', icon: 'preset:github' },
      { slug: 'google', kind: 'oidc', name: 'Google', icon: 'preset:google' },
      { slug: 'apple', kind: 'oidc', name: 'Apple', icon: 'preset:apple' },
      { slug: 'microsoft', kind: 'oidc', name: 'Microsoft', icon: 'preset:microsoft' },
    ],
    loginMode: 'dual',
    local: true,
    sso: true,
    passkey: true,
    identifierFirst: true,
  }
}
