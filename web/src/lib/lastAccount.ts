// The account that was signed in last in this browser, so that the sign-in page can offer it again when a session
// ended without the person signing out.
//
// Privacy, by design: it lives in this browser's localStorage and nowhere else. It holds the display name, the
// username, the email (it is the `login_hint` for a provider), the avatar address and how the person signed in last.
// Never a password, a token, a cookie value or anything else that proves who they are. Signing out on purpose
// forgets it (`api.logout`); a session that ended passively keeps it.

import type { DiscoveredSSO, ProviderKind, User } from '@/api/types'

// `email`: a code mailed to the address.
export type LastMethod =
  | { type: 'password' }
  | { type: 'passkey' }
  | { type: 'email' }
  | { type: 'sso'; kind: ProviderKind; slug: string; name: string }

export interface LastAccount {
  name: string
  username: string
  email: string
  avatarUrl?: string
  method: LastMethod
}

const KEY = 'petalbook.lastAccount'
// The method of a sign-in that goes through the provider's own page (and the address that led to an organization's):
// it is only known to this tab, and only until the person is back with a session.
const PENDING = 'petalbook.signinMethod'
const PENDING_MS = 15 * 60_000

const KINDS: readonly string[] = ['oidc', 'saml', 'github', 'oauth2']
const str = (v: unknown, max = 200): v is string => typeof v === 'string' && v.length <= max

function parseMethod(v: unknown): LastMethod | null {
  if (typeof v !== 'object' || v === null) return null
  const m = v as Record<string, unknown>
  if (m.type === 'password' || m.type === 'passkey' || m.type === 'email') return { type: m.type }
  if (m.type === 'sso' && str(m.kind, 10) && KINDS.includes(m.kind) && str(m.slug, 100) && m.slug && str(m.name))
    return { type: 'sso', kind: m.kind as ProviderKind, slug: m.slug, name: m.name }
  return null
}

// An address that is safe to put in an `<img>`: this site's own path (one `/` and then neither `/` nor `\`, which a
// browser reads as another host), or https. No whitespace, control character or backslash anywhere: browsers drop
// tabs and newlines from addresses, so `/\t/host` would be `//host`.
export const safeAvatar = (u: unknown): string | undefined =>
  str(u, 2000) && !/[\s\p{Cc}\\]/u.test(u) && (/^\/[^/]/.test(u) || /^https:\/\/[^/]/.test(u)) ? u : undefined

export function lastAccount(): LastAccount | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const v = JSON.parse(raw) as Record<string, unknown>
    const method = parseMethod(v.method)
    if (!method || !str(v.name) || !str(v.username, 100) || !v.username || !str(v.email, 254)) return null
    const avatarUrl = safeAvatar(v.avatarUrl)
    return { name: v.name, username: v.username, email: v.email, ...(avatarUrl ? { avatarUrl } : {}), method }
  } catch {
    return null
  }
}

function store(a: LastAccount) {
  try {
    const next = JSON.stringify(a)
    if (localStorage.getItem(KEY) !== next) localStorage.setItem(KEY, next)
  } catch {
    // Private windows and blocked storage: the page then simply does not offer the account.
  }
}

// What of a user is kept, with how they signed in. `avatarUrl` is for an account that has one.
export function rememberAccount(
  user: Pick<User, 'name' | 'username' | 'email'> & { avatarUrl?: string },
  method: LastMethod,
) {
  // A sign-in some other way: a provider's page that was left half way no longer stands for it.
  if (method.type !== 'sso') clearPendingMethod()
  const avatarUrl = safeAvatar(user.avatarUrl)
  store({
    name: user.name,
    username: user.username,
    email: user.email,
    ...(avatarUrl ? { avatarUrl } : {}),
    method,
  })
}

export function forgetLastAccount() {
  try {
    localStorage.removeItem(KEY)
    sessionStorage.removeItem(PENDING)
  } catch {
    // Nothing to forget where nothing can be kept.
  }
}

// The address that led to an organization's single sign-on, and where it signs in.
export interface PendingRoute {
  address: string
  sso: DiscoveredSSO
}

// What the sign-in page's own address said when the browser left it (as it was, not checked). A failure comes back
// without it.
const PAGE = ['return', 'tenant', 'other'] as const
export type PendingPage = Partial<Record<(typeof PAGE)[number], string>>
export const pageOf = (params: URLSearchParams): PendingPage =>
  Object.fromEntries(PAGE.flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : [])))

// Before the browser leaves for a provider's page: how this sign-in is going to happen, what the page's address said,
// and, for an organization's single sign-on, the address that led there, so that a failure comes back to that step.
export function setPendingMethod(m: LastMethod, page: PendingPage = {}, route?: PendingRoute) {
  try {
    sessionStorage.setItem(
      PENDING,
      JSON.stringify({ method: m, at: Date.now(), doc: performance.timeOrigin, page, ...(route ? { route } : {}) }),
    )
  } catch {
    // As above.
  }
}

function parseRoute(v: unknown): PendingRoute | null {
  if (typeof v !== 'object' || v === null) return null
  const { address, sso } = v as Record<string, unknown>
  if (!str(address, 254) || !address || typeof sso !== 'object' || sso === null) return null
  const s = sso as Record<string, unknown>
  const org = s.organization as { name?: unknown } | null | undefined
  if (!str(s.kind, 10) || !KINDS.includes(s.kind) || !str(s.slug, 100) || !s.slug) return null
  if (!str(s.name) || !str(s.icon) || !str(s.start, 2000) || typeof s.enforced !== 'boolean') return null
  return {
    address,
    sso: {
      slug: s.slug,
      kind: s.kind as ProviderKind,
      name: s.name,
      icon: s.icon,
      start: s.start,
      enforced: s.enforced,
      ...(org && str(org.name) ? { organization: { name: org.name } } : {}),
    },
  }
}

// What is pending, while it is recent. What is too old, or cannot be read, is removed: it may hold an address.
function readPending(now: number): Record<string, unknown> | null {
  const raw = sessionStorage.getItem(PENDING)
  if (raw === null) return null
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null
    if (typeof v?.at === 'number' && now - v.at <= PENDING_MS && now >= v.at) return v
  } catch {
    // Not what this page wrote.
  }
  sessionStorage.removeItem(PENDING)
  return null
}

// When the person is back without a session: the organization's single sign-on they had left for. It stays, for a
// page that is loaded again.
export function pendingRoute(now = Date.now()): PendingRoute | null {
  try {
    return parseRoute(readPending(now)?.route)
  } catch {
    return null
  }
}

export function pendingPage(now = Date.now()): PendingPage {
  try {
    const page = (readPending(now)?.page ?? {}) as Record<string, unknown>
    return Object.fromEntries(PAGE.flatMap((k) => (str(page[k], 4000) && page[k] ? [[k, page[k]]] : [])))
  } catch {
    return {}
  }
}

// Whether the browser's Back or Forward loaded this document after another one left for a provider. How a document was
// loaded stays true while the app goes from page to page, so this holds once: until `backWasShown`.
export function cameBack(): boolean {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
    return nav?.type === 'back_forward' && readPending(Date.now())?.doc !== performance.timeOrigin
  } catch {
    return false
  }
}

// The step was shown again after Back: in this document a later visit to the page is a new one. What is pending stays,
// for someone who goes Forward again.
export function backWasShown() {
  try {
    const v = readPending(Date.now())
    if (v) sessionStorage.setItem(PENDING, JSON.stringify({ ...v, doc: performance.timeOrigin }))
  } catch {
    // As above.
  }
}

// A sign-in that did not go through a provider's page succeeded: what was pending is not how it happened.
export function clearPendingMethod() {
  try {
    sessionStorage.removeItem(PENDING)
  } catch {
    // As above.
  }
}

// When the person is back with a session: the method that was pending, once, if it is recent.
export function takePendingMethod(now = Date.now()): LastMethod | null {
  try {
    const v = readPending(now)
    sessionStorage.removeItem(PENDING)
    return parseMethod(v?.method)
  } catch {
    return null
  }
}

// The session of this page's user is there: keep who it is. How they signed in is what was pending, or what was
// kept for the same username, or (a session that began some other way) a password.
export function noteSession(user: User) {
  const pending = takePendingMethod()
  const before = lastAccount()
  const method =
    pending ?? (before && before.username === user.username ? before.method : { type: 'password' as const })
  rememberAccount(
    {
      name: user.name,
      username: user.username,
      email: user.email,
      avatarUrl: before?.username === user.username ? before.avatarUrl : undefined,
    },
    method,
  )
}

// How an address signed in last on this device, password or a mailed code, so the address step does not mail a code
// to someone who signs in with their password. Kept apart from the account above, and kept when the person signs out
// (that is when the address step is shown): only a hash of the address, never the address, so the browser's storage
// does not list who signed in. One address, the last.
const WAY = 'petalbook.signinWay'
export type WayIn = 'password' | 'email'

// FNV-1a over the address as the page compares it (trimmed, lower case): enough to tell one address from another on
// one device; it proves nothing and is not meant to.
function addressHash(address: string): string {
  let h = 0x811c9dc5
  for (const ch of address.trim().toLowerCase()) {
    h ^= ch.codePointAt(0)!
    h = Math.imul(h, 0x01000193) >>> 0
  }
  return h.toString(16).padStart(8, '0')
}

export function rememberWayIn(address: string, way: WayIn) {
  if (!address.includes('@')) return
  try {
    localStorage.setItem(WAY, JSON.stringify({ a: addressHash(address), way }))
  } catch {
    // As above.
  }
}

// The way the address signed in last here, or null for another address (or none kept).
export function wayInFor(address: string): WayIn | null {
  try {
    const v = JSON.parse(localStorage.getItem(WAY) ?? 'null') as { a?: unknown; way?: unknown } | null
    if (!v || v.a !== addressHash(address)) return null
    return v.way === 'password' || v.way === 'email' ? v.way : null
  } catch {
    return null
  }
}
