// What `GET /api/auth/providers` answers to somebody who is not signed in, read from something that was kept or written
// into the page: it becomes links and buttons, so only what reads as that answer is taken.

import type { AuthProviders, ProviderKind, PublicProvider } from '@/api/types'
import { readLinks } from './siteLinks'

/** The answer without the links and the contact: the ways to sign in. */
export type Ways = Omit<AuthProviders, 'links' | 'contact'>

const KINDS: readonly ProviderKind[] = ['oidc', 'saml', 'github', 'oauth2']
const MODES: readonly AuthProviders['loginMode'][] = ['dual', 'sso_first', 'sso_redirect', 'local_only']
const FLAGS = ['register', 'forgot', 'orgCreation', 'identifierFirst', 'ssoEntry', 'emailCode'] as const

export function readWays(value: unknown): Ways | null {
  const a = value as Partial<AuthProviders> | null | undefined
  if (!a || !Array.isArray(a.providers) || !MODES.includes(a.loginMode as AuthProviders['loginMode'])) return null
  const providers: PublicProvider[] = []
  for (const p of a.providers as Partial<PublicProvider>[]) {
    if (typeof p?.slug !== 'string' || typeof p.name !== 'string' || typeof p.icon !== 'string') return null
    if (!KINDS.includes(p.kind as ProviderKind)) return null
    const { slug, name, icon, native } = p
    providers.push({ slug, name, icon, kind: p.kind as ProviderKind, ...(native === 'apple' ? { native } : {}) })
  }
  const flags = Object.fromEntries(FLAGS.filter((k) => typeof a[k] === 'boolean').map((k) => [k, a[k]]))
  return {
    providers,
    loginMode: a.loginMode!,
    local: a.local === true,
    sso: a.sso === true,
    passkey: a.passkey === true,
    ...flags,
  }
}

export function readAnswer(value: unknown): AuthProviders | null {
  const a = value as Partial<AuthProviders> | null | undefined
  const ways = readWays(a)
  const links = readLinks(a?.links)
  return ways && links && typeof a?.contact === 'string' ? { ...ways, contact: a.contact, links } : null
}
