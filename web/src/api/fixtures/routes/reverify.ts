// Verifying again before a high-risk action (docs/api.md, "Re-verification for high-risk actions"): while the data says
// the session is stale, the high-risk routes answer 403 `reverify_required` with the ways the person has, and any one
// of the ways makes it fresh. The fixture keeps no clock: a test or the dev mock says when the session is stale, and
// `again` makes it stale after each high-risk action, so that every one of them can be seen asking. Changing the
// password asks for a verification made for it, every time, and uses it up, fresh session or not.

import type { ReverifyMethod, ReverifyPurpose, ReverifySignIn, ReverifyState } from '../../types.ts'
import type { AuthData, FixtureData } from '../data/model.ts'
import { Refusal, reply, type Route } from '../kit.ts'

export interface ReverifyRec {
  stale: boolean
  methods: ReverifyMethod[]
  addresses: string[]
  signin: ReverifySignIn[]
  // The session is stale again after each high-risk action.
  again: boolean
  // The code the mailed code is checked against, and how many wrong ones it has had.
  code: string
  tries: number
  // The purpose the last code or ceremony was begun for, and the one the session is verified for.
  begun?: ReverifyPurpose
  purpose?: ReverifyPurpose
}

export const reverifyData = (over: Partial<ReverifyRec> = {}): ReverifyRec => ({
  stale: true,
  methods: ['passkey', 'password', 'email'],
  addresses: ['admin@example.test'],
  signin: [],
  again: false,
  code: '123456',
  tries: 0,
  ...over,
})

// The routes the real server asks for a fresh session, by method and path (internal/api/stepup.go: `highRiskRoutes`, which
// always ask, and `highRiskInHandler`, which ask for some requests: the condition is the body's, or the data's).
type Ask = (body: any, d: FixtureData) => boolean
const always: Ask = () => true
const T = '/api/admin/tenants/[^/]+'
// A rule of signing in or of who may join: a looser one is a way in, a tighter one can shut people out.
const rule = (key: string) => key.startsWith('signin.') || key.startsWith('registration.')
// What changes how a person signs in, or where their mail goes (a name, a quota or the storage exemption does not).
const SIGN_IN_FIELDS = ['username', 'role', 'disabled', 'passkeyRequired', 'email', 'emailVerified', 'siteAdmin']
// The actions of a confirmed bulk request whose single twin asks (`bulkTwins` and `bulkHighRisk`).
const BULK_ASKS = ['delete_users', 'disable_users', 'enable_users', 'change_capabilities', 'set_emergency', 'export']
const makesAdmin = (b: any) => b?.role === 'admin' || b?.siteAdmin === true

const HIGH_RISK: [string, RegExp, Ask][] = [
  ['POST', /^\/api\/admin\/announcements\/[^/]+\/send$/, always],
  // A person's own account.
  ['POST', /^\/api\/account\/password$/, always],
  ['POST', /^\/api\/account\/passkeys\/(begin|finish)$/, always],
  ['DELETE', /^\/api\/account\/passkeys\/[^/]+$/, always],
  ['POST', /^\/api\/account\/emails(\/primary)?$/, always],
  ['DELETE', /^\/api\/account\/emails\/[^/]+$/, always],
  ['POST', /^\/api\/account\/tokens$/, always],
  ['POST', /^\/api\/account\/deletion$/, always],
  ['PATCH', /^\/api\/account$/, (b) => typeof b?.email === 'string'],
  ['POST', /^\/api\/account\/links\/[^/]+\/start$/, (b) => b?.purpose === 'signin' || b?.purpose === undefined],
  ['DELETE', /^\/api\/account\/links\/[^/]+$/, always],
  ['POST', /^\/api\/oauth\/consent$/, (b) => b?.approve === true],
  // An organization's emergency accounts, its providers and its verified domains.
  ['PUT', new RegExp(`^${T}/members/[^/]+/emergency$`), always],
  ['DELETE', new RegExp(`^${T}/(providers|domains)/[^/]+$`), always],
  ['POST', new RegExp(`^${T}/providers$`), always],
  ['PATCH', new RegExp(`^${T}/providers/[^/]+$`), always],
  // Making, changing, deleting and giving an organization's custom role.
  ['POST', new RegExp(`^${T}/roles$`), always],
  ['PATCH', new RegExp(`^${T}/roles/[^/]+$`), always],
  ['DELETE', new RegExp(`^${T}/roles/[^/]+$`), always],
  ['PUT', new RegExp(`^${T}/roles/[^/]+/holders/[^/]+/[^/]+$`), always],
  ['DELETE', new RegExp(`^${T}/roles/[^/]+/holders/[^/]+/[^/]+$`), always],
  // What makes a way in for someone else: the site's mail, its providers and its security rules.
  ['PUT', /^\/api\/admin\/(mail|security)$/, always],
  // The keys that speak for the app to everybody's phone.
  ['PUT', /^\/api\/admin\/push$/, always],
  ['POST', /^\/api\/admin\/providers$/, always],
  ['PUT', /^\/api\/admin\/providers\/[^/]+$/, always],
  ['PATCH', /^\/api\/admin\/providers\/[^/]+$/, always],
  ['DELETE', /^\/api\/admin\/providers\/[^/]+$/, always],
  ['POST', /^\/api\/admin\/providers\/[^/]+\/manifest(\/retry)?$/, always],
  // An administrator acting on another person's account.
  ['POST', /^\/api\/users\/[^/]+\/(password|password-reset)$/, always],
  ['DELETE', /^\/api\/users\/[^/]+\/passkeys\/[^/]+$/, always],
  ['DELETE', /^\/api\/users\/[^/]+$/, always],
  ['PATCH', /^\/api\/users\/[^/]+$/, (b) => SIGN_IN_FIELDS.some((k) => b?.[k] !== undefined)],
  ['DELETE', /^\/api\/users\/[^/]+\/sessions(\/[^/]+)?$/, always],
  ['DELETE', /^\/api\/users\/[^/]+\/links\/[^/]+$/, always],
  // Making an account, or an administrator, makes a way in.
  ['POST', /^\/api\/admin\/users$/, always],
  ['POST', /^\/api\/invites$/, makesAdmin],
  [
    'POST',
    /^\/api\/admin\/members\/batch$/,
    (b) => !b?.dryRun && (b?.rows ?? []).some((r: any) => r?.role === 'admin'),
  ],
  ['PATCH', new RegExp(`^${T}/members/[^/]+$`), (b) => b?.role === 'admin' && b?.state !== 'suspended'],
  // Closing a report by disabling an account or giving it another username changes how a person signs in.
  [
    'POST',
    /^\/api\/admin\/reports\/close$/,
    (b) => ['clear_profile', 'disable_account'].some((a) => (b?.actions ?? []).includes(a)),
  ],
  // An export of spaces by the administration takes the data of many spaces out of the server.
  ['POST', /^\/api\/admin\/exports$/, () => true],
  // A person's own account data takes a copy of what the server holds about them out of it.
  ['POST', /^\/api\/account\/export$/, () => true],
  ['POST', /^\/api\/admin\/bulk$/, (b, d) => BULK_ASKS.includes(d.admin.confirms[b?.confirm]?.action)],
]
// A setting is high-risk by its key (a rule of signing in or of who may join), at the site and in an organization.
const SETTING = new RegExp(`^(?:/api/admin|${T})/settings/([^/]+)$`)

export const isHighRisk = (method: string, path: string, body: unknown, d?: FixtureData): boolean => {
  if (method === 'PUT') {
    const key = SETTING.exec(path)?.[1]
    if (key !== undefined) return rule(decodeURIComponent(key))
  }
  return HIGH_RISK.some(([m, re, when]) => m === method && re.test(path) && when(body, d as FixtureData))
}

// What asks for a verification made for it alone (the server's `highRiskPurpose`).
const purposeOf = (method: string, path: string): ReverifyPurpose | undefined =>
  method === 'POST' && path === '/api/account/password' ? 'password' : undefined

// For a purpose a provider is a way only where the account has no password.
const waysFor = (r: ReverifyRec, purpose?: ReverifyPurpose): Pick<ReverifyRec, 'methods' | 'signin'> =>
  purpose && r.methods.includes('password')
    ? { methods: r.methods.filter((m) => m !== 'signin'), signin: [] }
    : { methods: r.methods, signin: r.signin }

const stateOf = (r: ReverifyRec, purpose?: ReverifyPurpose): ReverifyState => {
  const seconds = purpose ? 300 : 600
  const fresh = purpose ? r.purpose === purpose : !r.stale
  return {
    fresh,
    ...(fresh ? { until: new Date(Date.now() + seconds * 1000).toISOString(), method: 'password' } : {}),
    windowSeconds: seconds,
    addresses: r.addresses,
    ...waysFor(r, purpose),
  }
}

const verified = (r: ReverifyRec, purpose?: ReverifyPurpose): ReverifyState => {
  r.stale = false
  if (purpose) r.purpose = purpose
  return stateOf(r, purpose)
}

const asked = (purpose: unknown): ReverifyPurpose | undefined => {
  if (purpose === undefined || purpose === '' || purpose === 'password') return purpose || undefined
  throw new Refusal(400, 'invalid', 'Purpose is password, or left out.')
}

// The refusal a high-risk request gets while the session is stale, or null.
export function stepUpRefusal(d: FixtureData, method: string, path: string, body: unknown): Refusal | null {
  if (!d.auth.signedIn) return null
  const purpose = purposeOf(method, path)
  // Who has just signed in with a temporary password is not asked for it again.
  if (purpose && d.auth.hold === 'password') return null
  const r = purpose ? need(d.auth) : d.auth.reverify
  if (!r || (purpose ? r.purpose === purpose : !r.stale || !isHighRisk(method, path, body, d))) return null
  return new Refusal(403, 'reverify_required', 'Verify yourself again to do this.', {
    ...(purpose ? { purpose } : {}),
    ...waysFor(r, purpose),
  })
}

// After a high-risk request that went through: stale again, when the data says so.
export function afterHighRisk(d: FixtureData, method: string, path: string, body: unknown, status: number): void {
  const r = d.auth.reverify
  if (r && status < 300 && purposeOf(method, path)) r.purpose = undefined
  if (r?.again && status < 300 && isHighRisk(method, path, body, d)) r.stale = true
}

const need = (a: AuthData): ReverifyRec => {
  if (!a.reverify) a.reverify = reverifyData({ stale: false })
  return a.reverify
}

export const reverifyRoutes: Route[] = [
  ['GET', '/api/session/reverify', (c) => stateOf(need(c.data.auth), asked(c.query.get('purpose') ?? undefined))],
  [
    'POST',
    '/api/session/reverify/password',
    (c) => {
      const r = need(c.data.auth)
      const purpose = asked(c.body.purpose)
      if (c.body.password === 'slow')
        return reply(429, { error: 'rate_limited', message: 'Too many tries.' }, { 'Retry-After': '20' })
      if (!c.body.password || c.body.password === 'wrong') throw new Refusal(403, 'reverify_failed')
      return verified(r, purpose)
    },
  ],
  [
    'POST',
    '/api/session/reverify/passkey/begin',
    (c) => {
      need(c.data.auth).begun = asked(c.body.purpose)
      return { ceremony: 'reverify', options: { publicKey: { challenge: 'AAAA', rpId: 'localhost', timeout: 60000 } } }
    },
  ],
  [
    'POST',
    '/api/session/reverify/passkey/finish',
    (c) => {
      const r = need(c.data.auth)
      return verified(r, r.begun)
    },
  ],
  [
    'POST',
    '/api/session/reverify/email/begin',
    (c) => {
      const r = need(c.data.auth)
      const to = c.body.address || r.addresses[0]
      if (!to) throw new Refusal(409, 'no_verified_email')
      r.begun = asked(c.body.purpose)
      r.tries = 0
      c.data.sent.mail.push({ to, kind: 'reverify_code', code: r.code })
      return reply(202, { sent: true, address: to, expires: new Date(Date.now() + 600_000).toISOString() })
    },
  ],
  [
    'POST',
    '/api/session/reverify/email/finish',
    (c) => {
      const r = need(c.data.auth)
      if (c.body.code !== r.code || r.tries >= 5) {
        r.tries++
        throw new Refusal(403, 'reverify_failed')
      }
      return verified(r, r.begun)
    },
  ],
  // At a linked provider, which the fixture is not: the address (or, in an app, the ticket), and a test says that the
  // person came back by setting `purpose`.
  [
    'POST',
    '/api/session/reverify/signin/start',
    (c) => {
      const r = need(c.data.auth)
      const purpose = asked(c.body.purpose)
      if (!purpose) throw new Refusal(400, 'invalid', 'Purpose is password.')
      if (!waysFor(r, purpose).signin.some((p) => p.slug === c.body.provider)) throw new Refusal(404, 'not_found')
      if (c.data.auth.client === 'app') return { link: 'ticket-1', provider: c.body.provider }
      return { url: `/api/auth/oidc/${c.body.provider}/callback?reverify=1` }
    },
  ],
]
