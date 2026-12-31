// Third-party apps and tokens (docs/api.md, "Third-party apps and tokens: who limits them, who disconnects them"): the person's connected
// apps, the administrators' lists and actions, the policy, and a space's managers'. What a connection can do now is
// worked out from the settings the data holds. `grants` of the administration are other people's and the signed-in
// person's are in the account, as the two lists of the API are read.

import type {
  AccessLevel,
  AdminGrant,
  AdminToken,
  ThirdPartyAppEntry,
  ThirdPartyAppsDoc,
  ThirdPartyPolicy,
  ThirdPartyPolicyKey,
  ThirdPartyPolicySetting,
  ThirdPartyReason,
  Disconnected,
  Grant,
  SpaceThirdParty,
  SpaceGrant,
} from '../../types.ts'
import { DEFAULT_TENANT } from '../data/admin.ts'
import { tenantOfId } from '../places.ts'
import { find, paged, Refusal, rfc3339, type Ctx, type Route } from '../kit.ts'
import { tenantSetting } from './admin.ts'

export const POLICY_KEYS: ThirdPartyPolicyKey[] = [
  'thirdParty.access',
  'tokens.access',
  'thirdParty.apps',
  'thirdParty.maxDays',
  'tokens.maxDays',
]
const LEVELS: AccessLevel[] = ['off', 'read', 'write']
export const stricter = (a: AccessLevel, b: AccessLevel) => (LEVELS.indexOf(a) <= LEVELS.indexOf(b) ? a : b)
const NO_APPS: ThirdPartyAppsDoc = { mode: 'any', allow: [], block: [] }
const DAY = 86_400_000

const A = (c: Ctx) => c.data.admin
const settingOf = (c: Ctx, key: ThirdPartyPolicyKey) => find(A(c).settings, (s) => s.key === key, 'the setting')
const ownOf = (c: Ctx, tenant: string, key: ThirdPartyPolicyKey) =>
  tenant === DEFAULT_TENANT ? null : (A(c).tenantRules[tenant]?.[key]?.value ?? null)

// What holds for an organization: its own value, never looser than the site's while the site asks for that.
function inTenant(c: Ctx, tenant: string, key: ThirdPartyPolicyKey): unknown {
  const s = settingOf(c, key)
  // The value of the site's rule for the organization stands in place of the site's.
  const site = A(c).tenantRules[tenant]?.[key]?.rules?.find((r) => r.inEffect)?.value ?? s.site.value
  const own = ownOf(c, tenant, key)
  if (own === null || s.site.lower.mode === 'lock') return site
  if (s.site.lower.mode !== 'tighten') return own
  if (key === 'thirdParty.access' || key === 'tokens.access') return stricter(own as AccessLevel, site as AccessLevel)
  return site === null ? own : Math.min(own as number, site as number)
}
export const levelIn = (c: Ctx, tenant: string, key: 'thirdParty.access' | 'tokens.access' = 'thirdParty.access') =>
  inTenant(c, tenant, key) as AccessLevel

// The document above an organization: the site's rule for it where one is in effect, the site's own otherwise.
const siteApps = (c: Ctx, tenant?: string) => {
  const rule = tenant ? A(c).tenantRules[tenant]?.['thirdParty.apps']?.rules?.find((r) => r.inEffect) : undefined
  return ((rule?.value ?? settingOf(c, 'thirdParty.apps').site.value) as ThirdPartyAppsDoc | null) ?? NO_APPS
}
const tenantApps = (c: Ctx, tenant: string) => ownOf(c, tenant, 'thirdParty.apps') as ThirdPartyAppsDoc | null

// Whether the site lets the app be connected in the organization at all.
export function siteRefuses(c: Ctx, tenant: string, app: string): boolean {
  const site = siteApps(c, tenant)
  return site.block.includes(app) || (site.mode === 'listed' && !site.allow.includes(app))
}

export function blockedBy(c: Ctx, tenant: string, app: string): 'site' | 'tenant' | null {
  if (siteApps(c, tenant).block.includes(app)) return 'site'
  return tenantApps(c, tenant)?.block.includes(app) ? 'tenant' : null
}
export function appAllowed(c: Ctx, tenant: string, app: string): boolean {
  if (blockedBy(c, tenant, app)) return false
  return [siteApps(c, tenant), tenantApps(c, tenant)].every((d) => d?.mode !== 'listed' || d.allow.includes(app))
}

export const maxDaysIn = (c: Ctx, tenant: string) => inTenant(c, tenant, 'thirdParty.maxDays') as number | null

// The most that can be approved for an app in a place, and why it is not everything.
export function mostFor(c: Ctx, tenant: string, app: string): { access: AccessLevel; reason?: ThirdPartyReason } {
  if (!appAllowed(c, tenant, app)) return { access: 'off', reason: 'app_not_allowed' }
  const access = levelIn(c, tenant)
  return access === 'write' ? { access } : { access, reason: access === 'off' ? 'third_party_off' : 'third_party_read' }
}
// The same for one space: its own level on top, and the right to take its content out.
export function mostInSpace(
  c: Ctx,
  space: { id: string; canExport: boolean },
  tenant: string,
  app: string,
): { access: AccessLevel; reason?: ThirdPartyReason } {
  const place = mostFor(c, tenant, app)
  if (!space.canExport) return { access: 'off', reason: 'export' }
  const own = c.data.area.spaceThirdParty[space.id]
  if (!own || stricter(own, place.access) === place.access) return place
  return { access: own, reason: own === 'off' ? 'third_party_off' : 'third_party_read' }
}

// The grant as it is answered: `effective`, `reason` and `ends` by the policy of now.
export function grantView<T extends Grant>(c: Ctx, g: T): T {
  const level = levelIn(c, g.tenant)
  const days = maxDaysIn(c, g.tenant)
  const ends = days === null ? null : rfc3339(Date.parse(g.created) + days * DAY)
  let effective = stricter(g.access, level)
  let reason: ThirdPartyReason | null =
    effective !== g.access ? (level === 'off' ? 'third_party_off' : 'third_party_read') : null
  if (!appAllowed(c, g.tenant, g.app)) [effective, reason] = ['off', 'app_not_allowed']
  else if (ends !== null && Date.parse(ends) <= c.now()) [effective, reason] = ['off', 'expired']
  // What the data itself says of it (sso, role, export) stands: the fixture has no rules that would work it out.
  if (reason === null && g.reason && ['sso', 'role', 'export'].includes(g.reason)) {
    ;[effective, reason] = [g.effective, g.reason]
  }
  const spaces = g.spaces.map((s) => {
    const own = c.data.area.spaceThirdParty[s.id]
    return { ...s, effective: own ? stricter(effective, own) : effective }
  })
  return { ...g, effective, reason, ends, spaces }
}

const mine = (c: Ctx): Grant[] => {
  const g = c.data.area.account.grants
  if (!g) throw new Refusal(404, 'not_found', 'no such endpoint')
  return g
}

// The organization a request of the administration is about; undefined across the site.
function scopeOf(c: Ctx): string | undefined {
  return c.query.get('tenant') ?? /^tenant:(.+)$/.exec(c.headers?.get('petalbook-scope') ?? '')?.[1]
}
const inScope = <T extends { tenant: string }>(c: Ctx, rows: T[]) => {
  const tenant = scopeOf(c)
  return tenant === undefined ? rows : rows.filter((r) => r.tenant === tenant)
}
const has = (q: string, ...texts: string[]) => texts.some((t) => t.toLowerCase().includes(q.toLowerCase()))
const people = (rows: { owner: { id: string } }[]) => new Set(rows.map((r) => r.owner.id)).size

function grantsOf(c: Ctx): AdminGrant[] {
  const q = c.query.get('q') ?? ''
  const app = c.query.get('app')
  const user = c.query.get('user')
  const space = c.query.get('space')
  return inScope(c, A(c).grants).filter(
    (g) =>
      (app === null || g.app === app) &&
      (!user || g.owner.id === user) &&
      (!space || g.spaces.some((s) => s.id === space)) &&
      (!q || has(q, g.owner.name, g.owner.username)),
  )
}

function apps(c: Ctx) {
  const tenant = scopeOf(c) ?? DEFAULT_TENANT
  const q = c.query.get('q') ?? ''
  const all = grantsOf({ ...c, query: new URLSearchParams(scopeOf(c) ? { tenant } : {}) })
  const byApp = new Map<string, AdminGrant[]>()
  for (const g of all) byApp.set(g.app, [...(byApp.get(g.app) ?? []), g])
  const user = c.query.get('user')
  const rows = [...byApp]
    .filter(
      ([app, list]) =>
        (!q || has(q, app, ...list.map((g) => g.client.name))) && (!user || list.some((g) => g.owner.id === user)),
    )
    .map(([app, list]) => {
      const names = new Map<string, number>()
      for (const g of list) names.set(g.client.name, (names.get(g.client.name) ?? 0) + 1)
      const used = list.map((g) => g.lastUsed).filter((x): x is string => x !== null)
      return {
        app,
        names: [...names]
          .sort((a, b) => b[1] - a[1])
          .slice(0, 3)
          .map(([n]) => n),
        people: people(list),
        grants: list.length,
        lastUsed: used.sort().at(-1) ?? null,
        allowed: appAllowed(c, tenant, app),
        blockedBy: blockedBy(c, tenant, app),
      }
    })
    .sort((a, b) => b.people - a.people || a.app.localeCompare(b.app))
  return { ...paged(rows, c.query), total: { apps: byApp.size, people: people(all), grants: all.length } }
}

function disconnect(c: Ctx): Disconnected {
  const { app, user, all, block } = c.body as { app?: string; user?: string; all?: boolean; block?: boolean }
  const given = [app !== undefined, user !== undefined, all === true].filter(Boolean).length
  if (given !== 1 && !(app !== undefined && user !== undefined && !all))
    throw new Refusal(400, 'invalid', 'exactly one of app, user and all, or app with user')
  if (block && app !== undefined) blockApp(c, app)
  const ended = inScope(c, A(c).grants).filter(
    (g) => (app === undefined || g.app === app) && (user === undefined || g.owner.id === user),
  )
  A(c).grants = A(c).grants.filter((g) => !ended.includes(g))
  return { ended: ended.length, people: people(ended), kept: 0 }
}

function blockApp(c: Ctx, app: string) {
  const tenant = scopeOf(c)
  if (tenant === undefined) {
    const s = settingOf(c, 'thirdParty.apps')
    const doc = (s.site.value as ThirdPartyAppsDoc | null) ?? NO_APPS
    if (!doc.block.includes(app)) s.site.value = { ...doc, block: [...doc.block, app] }
    return
  }
  const rules = (A(c).tenantRules[tenant] ??= {})
  const own = (rules['thirdParty.apps'] ??= { value: null, lower: null, inEffect: true, siteLocked: false })
  const doc = (own.value as ThirdPartyAppsDoc | null) ?? NO_APPS
  if (!doc.block.includes(app)) own.value = { ...doc, block: [...doc.block, app] }
}

function revokeTokens(c: Ctx): Disconnected {
  const { user, all } = c.body as { user?: string; all?: boolean }
  if ((user === undefined) === (all !== true)) throw new Refusal(400, 'invalid', 'exactly one of user and all')
  const ended = inScope(c, A(c).tokens).filter(
    (t) => t.state === 'active' && (user === undefined || t.owner.id === user),
  )
  for (const t of ended) revoke(c, t)
  return { ended: ended.length, people: people(ended), kept: 0 }
}
function revoke(c: Ctx, t: AdminToken) {
  t.state = 'revoked'
  t.revoked = rfc3339(c.now())
}

function policy(c: Ctx): ThirdPartyPolicy {
  const tenant = c.query.get('tenant') ?? undefined
  const entries = (doc: ThirdPartyAppsDoc | null, by: ThirdPartyAppEntry['by']): ThirdPartyAppEntry[] =>
    (['allow', 'block'] as const).flatMap((list) => (doc?.[list] ?? []).map((app) => ({ app, list, by })))
  const settings = POLICY_KEYS.map((key): ThirdPartyPolicySetting => {
    const def = settingOf(c, key)
    const row = tenant ? tenantSetting(c, tenant, def) : null
    return {
      key,
      kind: def.kind,
      ...(def.choices ? { choices: def.choices } : {}),
      site: { value: def.site.value, lower: def.site.lower },
      tenant: row?.tenant ?? null,
      effective: tenant ? inTenant(c, tenant, key) : def.site.value,
      ...(row?.reason ? { reason: row.reason } : {}),
      editable: tenant !== DEFAULT_TENANT && !(row?.reason?.mode === 'lock'),
      ...(key === 'thirdParty.apps'
        ? {
            entries: [
              ...entries(siteApps(c, tenant), 'site'),
              ...entries(tenant ? tenantApps(c, tenant) : null, 'tenant'),
            ],
            ...(tenant ? { limit: { mode: siteApps(c, tenant).mode } } : {}),
          }
        : {}),
    }
  })
  return { settings }
}

// --- a space's managers ---

function spaceGrantsOf(c: Ctx): { grant: AdminGrant; from: 'admin' | 'mine' }[] {
  const id = c.params.space
  const me = c.data.auth.users.find((u) => u.id === c.data.auth.signedIn) ?? c.data.auth.users[0]
  const named = (g: Grant) => g.spaces.some((s) => s.id === id)
  return [
    ...(c.data.area.account.grants ?? []).filter(named).map((g) => ({
      grant: { ...g, owner: { id: me?.id ?? '', username: me?.username ?? '', name: me?.name ?? '' } },
      from: 'mine' as const,
    })),
    ...A(c)
      .grants.filter(named)
      .map((grant) => ({ grant, from: 'admin' as const })),
  ]
}

function spaceThirdParty(c: Ctx): SpaceThirdParty {
  const id = c.params.space
  const tenant = tenantOfId(c.data, id)
  const max = levelIn(c, tenant)
  const value = c.data.area.spaceThirdParty[id] ?? null
  const rows = spaceGrantsOf(c)
  return {
    access: {
      value,
      effective: value ? stricter(value, max) : max,
      max,
      by: ownOf(c, tenant, 'thirdParty.access') !== null ? 'tenant' : 'site',
      locked: settingOf(c, 'thirdParty.access').site.lower.mode === 'lock',
    },
    people: people(rows.map((r) => r.grant)),
    grants: rows.length,
  }
}

// Takes the space out of the grants that are picked; one left with no space ends.
function takeOut(c: Ctx, picked: (g: Grant) => boolean): { removed: number } {
  const id = c.params.space
  let removed = 0
  const without = <T extends Grant>(list: T[]) =>
    list.flatMap((g) => {
      if (!picked(g) || !g.spaces.some((s) => s.id === id)) return [g]
      removed++
      const spaces = g.spaces.filter((s) => s.id !== id)
      return spaces.length ? [{ ...g, spaces }] : []
    })
  A(c).grants = without(A(c).grants)
  if (c.data.area.account.grants) c.data.area.account.grants = without(c.data.area.account.grants)
  return { removed }
}

export const thirdPartyRoutes: Route[] = [
  // --- the person's own ---
  ['GET', '/api/account/grants', (c) => ({ grants: mine(c).map((g) => grantView(c, g)) })],
  [
    'PATCH',
    '/api/account/grants/:id',
    (c) => {
      const g = find(mine(c), (x) => x.id === c.params.id, 'the grant')
      const { access, spaces } = c.body as { access?: 'read' | 'write'; spaces?: string[] }
      if (access !== undefined && access !== 'read' && access !== g.access)
        throw new Refusal(400, 'invalid', 'a grant can only be made smaller')
      if (spaces && (spaces.length === 0 || spaces.some((id) => !g.spaces.some((s) => s.id === id))))
        throw new Refusal(400, 'invalid', 'a grant can only be made smaller, and keeps a space')
      if (access) g.access = access
      if (spaces) g.spaces = g.spaces.filter((s) => spaces.includes(s.id))
      return grantView(c, g)
    },
  ],
  [
    'DELETE',
    '/api/account/grants',
    (c) => {
      const before = mine(c)
      const app = c.query.get('app')
      const left = app === null ? [] : before.filter((g) => g.app !== app)
      c.data.area.account.grants = left
      return { ended: before.length - left.length }
    },
  ],
  [
    'DELETE',
    '/api/account/grants/:id',
    (c) => {
      const a = c.data.area.account
      a.grants = (a.grants ?? []).filter((g) => g.id !== c.params.id)
    },
  ],

  // --- the administrators ---
  ['GET', '/api/admin/third-party/policy', policy],
  ['GET', '/api/admin/third-party/apps', apps],
  ['POST', '/api/admin/third-party/disconnect', disconnect],
  [
    'GET',
    '/api/admin/grants',
    (c) =>
      paged(
        grantsOf(c).map((g) => grantView(c, g)),
        c.query,
      ),
  ],
  [
    'DELETE',
    '/api/admin/grants/:id',
    (c) => {
      find(A(c).grants, (g) => g.id === c.params.id, 'the grant')
      A(c).grants = A(c).grants.filter((g) => g.id !== c.params.id)
    },
  ],
  ['GET', '/api/admin/tokens', (c) => paged(inScope(c, A(c).tokens), c.query)],
  ['POST', '/api/admin/tokens/revoke', revokeTokens],
  [
    'DELETE',
    '/api/admin/tokens/:id',
    (c) =>
      revoke(
        c,
        find(A(c).tokens, (x) => x.id === c.params.id, 'the token'),
      ),
  ],

  // --- a space's managers ---
  ['GET', '/api/spaces/:space/third-party', spaceThirdParty],
  [
    'PUT',
    '/api/spaces/:space/third-party/access',
    (c) => {
      const value = c.body.value as AccessLevel | null
      // A lock takes no value of a space's own; taking one away is accepted.
      if (value !== null && spaceThirdParty(c).access.locked)
        throw new Refusal(409, 'setting_locked', 'thirdParty.access is locked for spaces.')
      if (value !== null && stricter(value, levelIn(c, tenantOfId(c.data, c.params.space))) !== value)
        throw new Refusal(409, 'setting_restricted', 'thirdParty.access: at most what the organization allows')
      if (value === null) delete c.data.area.spaceThirdParty[c.params.space]
      else c.data.area.spaceThirdParty[c.params.space] = value
      return spaceThirdParty(c)
    },
  ],
  [
    'GET',
    '/api/spaces/:space/third-party/grants',
    (c) => {
      const q = c.query.get('q') ?? ''
      const app = c.query.get('app')
      const rows = spaceGrantsOf(c)
        .map((r) => grantView(c, r.grant))
        .filter((g) => (!app || g.app === app) && (!q || has(q, g.app, g.client.name, g.owner.name)))
      const out: SpaceGrant[] = rows.map((g) => ({
        id: g.id,
        app: g.app,
        client: { name: g.client.name },
        owner: { id: g.owner.id, name: g.owner.name || g.owner.username },
        access: g.access,
        effective: g.spaces.find((s) => s.id === c.params.space)?.effective ?? g.effective,
        lastUsed: g.lastUsed,
      }))
      return { ...paged(out, c.query), total: out.length }
    },
  ],
  ['DELETE', '/api/spaces/:space/third-party/grants/:id', (c) => takeOut(c, (g) => g.id === c.params.id)],
  [
    'DELETE',
    '/api/spaces/:space/third-party/grants',
    (c) => {
      const app = c.query.get('app')
      if (app === null && c.query.get('all') !== 'true') throw new Refusal(400, 'invalid', 'app or all=true')
      return takeOut(c, (g) => app === null || g.app === app)
    },
  ],
]
