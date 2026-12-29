// Agreeing again to changed terms (docs/api.md, "Agreeing again to changed terms"): what a layer's `legal.version`
// asks of its people, the refusal of every request until they agree, the agreeing, and the administrators' counts.
// The settings are the ones the console edits (admin settings and a tenant's rules), so a version put there is in
// force at once.

import type { TermsCounts } from '../../types.ts'
import type { FixtureData } from '../data/model.ts'
import { actingTenant, currentTenantOf, HOME_ID, membershipsOf, tenantOfId } from '../places.ts'
import { Refusal, type Ctx, type Route } from '../kit.ts'

export interface TermsLayer {
  layer: string
  version: string
  termsUrl: string
  privacyUrl: string
}

const text = (v: unknown) => (typeof v === 'string' ? v : '')

// What a layer asks now: its version and links. The site's are the site layer's values; an organization's its own
// (a version it does not set asks nothing).
export function termsOf(d: FixtureData, layer: string): TermsLayer {
  const site = (key: string) => text(d.admin.settings.find((s) => s.key === key)?.site.value)
  if (layer === 'site')
    return {
      layer,
      version: site('legal.version'),
      termsUrl: site('legal.termsUrl'),
      privacyUrl: site('legal.privacyUrl'),
    }
  const own = (key: string) => {
    const r = d.admin.tenantRules[layer]?.[key]
    return r && r.inEffect && r.value != null ? text(r.value) : ''
  }
  return {
    layer,
    version: own('legal.version'),
    termsUrl: own('legal.termsUrl') || site('legal.termsUrl'),
    privacyUrl: own('legal.privacyUrl') || site('legal.privacyUrl'),
  }
}

// What the routes a person who has not agreed may still use: reading the account, agreeing, the session and the meta
// reads, and signing out.
const FREE = /^(GET \/api\/(account|session|meta)|POST \/api\/(account\/terms|logout|app\/.+))$/

const agreed = (d: FixtureData, user: string, layer: string) => d.auth.termsAgreed[user]?.[layer] ?? ''

// The refusal of a request by a person who has not agreed to the terms of the layer it acts in: the site's first (it
// blocks every context), then the organization's the request acts in.
export function termsRefusal(
  d: FixtureData,
  method: string,
  path: string,
  header: string | null | undefined,
): Refusal | null {
  const who = d.auth.signedIn
  if (d.auth.mode !== 'accounts' || !who || FREE.test(`${method} ${path}`)) return null
  const layers = ['site']
  try {
    const space = /^\/api\/spaces\/([^/]+)/.exec(path)?.[1]
    const acting = d.auth.scoped ?? (space ? tenantOfId(d, decodeURIComponent(space)) : currentTenantOf(d, who, header))
    if (acting !== HOME_ID && membershipsOf(d, who).some((m) => m.id === acting && m.state === 'active'))
      layers.push(acting)
  } catch {
    // A tenant that is not theirs: the route answers that.
  }
  for (const layer of layers) {
    const due = termsDue(d, who, layer)
    if (due) return new Refusal(403, 'terms_required', 'Agree to the terms first.', { ...due })
  }
  return null
}

// The terms of a layer that a person has not agreed to.
export function termsDue(d: FixtureData, who: string, layer: string): TermsLayer | null {
  const t = termsOf(d, layer)
  return t.version !== '' && agreed(d, who, layer) !== t.version ? t : null
}

// The layer an administration request acts in: a tenant's scope, else the organization the request names, else the site.
function layerOf(c: Ctx): string {
  const scope = /^tenant:(.+)$/.exec(c.headers?.get('petalbook-scope') ?? '')?.[1]
  if (scope) return scope
  const acting = actingTenant(c)
  return c.headers?.get('x-petalbook-tenant') && acting !== HOME_ID ? acting : 'site'
}

export const termsRoutes: Route[] = [
  [
    'GET',
    '/api/admin/terms',
    (c): TermsCounts => {
      const d = c.data
      const layer = layerOf(c)
      const { version } = termsOf(d, layer)
      const people =
        layer === 'site' || d.admin.tenants.find((t) => t.id === layer)?.default
          ? d.auth.users.map((u) => u.id)
          : (d.admin.members[layer] ?? []).filter((m) => m.state === 'active').map((m) => m.userId)
      const accepted = version === '' ? 0 : people.filter((id) => agreed(d, id, layer) === version).length
      return { version, accepted, pending: version === '' ? 0 : people.length - accepted }
    },
  ],
  [
    'POST',
    '/api/account/terms',
    (c) => {
      const d = c.data
      const who = d.auth.signedIn
      if (!who) throw new Refusal(401, 'unauthenticated', 'Sign in first.')
      const { layer, version } = c.body as { layer?: unknown; version?: unknown }
      const mine = layer === 'site' || membershipsOf(d, who).some((m) => m.id === layer && m.state === 'active')
      if (typeof layer !== 'string' || typeof version !== 'string' || !mine)
        throw new Refusal(400, 'invalid', 'layer and version name terms of this person.')
      if (termsOf(d, layer).version !== version)
        throw new Refusal(409, 'conflict', 'The terms changed; read them again.')
      ;(d.auth.termsAgreed[who] ??= {})[layer] = version
      return { layer, version, at: new Date(c.now()).toISOString() }
    },
  ],
]
