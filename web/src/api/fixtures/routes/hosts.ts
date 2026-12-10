// An organisation's own addresses (docs/api.md, "An organisation's own address"): the organisation the console acts in
// lists its hosts, adds one (the answer shows the TXT record once), "Check now" finds the record when a test or the demo
// marked the host published (`publishedHosts`) and waits a minute after each check, and removes one.

import type { TenantHost, TenantHostList } from '../../types.ts'
import type { FixtureData } from '../data/model.ts'
import { codeFor } from './admin.ts'
import { actingTenant } from '../places.ts'
import { find, reply, remove, Refusal, rfc3339, type Ctx, type Route } from '../kit.ts'

export const MAX_HOSTS = 5

export function newHost(host: string, at: string, codeExpires: string): TenantHost {
  return {
    host,
    display: host,
    state: 'unverified',
    verifiedAt: null,
    missingSince: null,
    checkedAt: null,
    nextCheckAt: null,
    codeExpires,
    codeExpired: false,
    lastCheck: null,
    nextCheckAllowedAt: null,
    recordName: `_petalbook-host.${host}`,
    code: null,
    records: null,
    created: at,
    url: null,
  }
}

// The organisation the console acts in: the scope a site administrator is in, else the one the request names.
function tenantOf(c: Ctx): string {
  const scope = /^tenant:(.+)$/.exec(c.headers?.get('petalbook-scope') ?? '')?.[1]
  return scope ?? actingTenant(c)
}
const hostsOf = (c: Ctx): TenantHost[] => (c.data.admin.hosts[tenantOf(c)] ??= [])
const hostOf = (c: Ctx): TenantHost => {
  const key = decodeURIComponent(c.params.host).toLowerCase()
  return find(hostsOf(c), (h) => h.host === key, 'the host')
}
const listed = (h: TenantHost): TenantHost => ({ ...h, code: null, records: null })
// A host the server serves itself: the app's own, the site's wildcard base and what is under it.
function serverOwn(d: FixtureData, host: string): boolean {
  const { hostBase, serverHost } = d.admin
  return host === serverHost || (hostBase !== '' && (host === hostBase || host.endsWith(`.${hostBase}`)))
}

export const hostRoutes: Route[] = [
  [
    'GET',
    '/api/admin/tenant/hosts',
    (c): TenantHostList => {
      const a = c.data.admin
      const slug = a.tenants.find((t) => t.id === tenantOf(c))?.slug
      return {
        hosts: hostsOf(c).map(listed),
        slugHost: a.hostBase !== '' && slug ? `${slug}.${a.hostBase}` : null,
        base: a.hostBase || null,
        serverHost: a.serverHost || null,
        max: MAX_HOSTS,
      }
    },
  ],
  [
    'POST',
    '/api/admin/tenant/hosts',
    (c) => {
      const host = String(c.body.host ?? '')
        .trim()
        .toLowerCase()
        .replace(/\.$/, '')
      if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+(:\d{1,5})?$/.test(host))
        throw new Refusal(400, 'invalid', 'Not a host name.')
      const mine = hostsOf(c)
      if (mine.some((h) => h.host === host)) throw new Refusal(409, 'host_exists', 'Added already.')
      const held = Object.values(c.data.admin.hosts).some((list) => list.some((h) => h.host === host))
      if (held || serverOwn(c.data, host)) throw new Refusal(409, 'host_taken', 'That address is not available.')
      if (mine.length >= MAX_HOSTS) throw new Refusal(409, 'host_limit', 'An organization has at most 5 addresses.')
      const at = c.now()
      const h = newHost(host, rfc3339(at), rfc3339(at + 7 * 86_400_000))
      mine.push(h)
      mine.sort((x, y) => (x.host < y.host ? -1 : 1))
      const code = codeFor(host)
      return reply(201, { ...h, code, records: { txt: { name: h.recordName, value: `petalbook-host=${code}` } } })
    },
  ],
  [
    'POST',
    '/api/admin/tenant/hosts/:host/check',
    (c) => {
      const h = hostOf(c)
      const at = rfc3339(c.now())
      if (h.nextCheckAllowedAt && h.nextCheckAllowedAt > at)
        throw new Refusal(429, 'rate_limited', 'Checked a moment ago')
      if (h.state === 'unverified' && h.codeExpired) throw new Refusal(409, 'host_code_expired', 'The code expired')
      const found = c.data.admin.publishedHosts.includes(h.host)
      h.lastCheck = {
        at,
        by: 'manual',
        result: found ? 'found' : 'missing',
        via: found ? 'txt' : '',
        seen: [],
        error: '',
      }
      h.checkedAt = at
      h.nextCheckAllowedAt = rfc3339(c.now() + 60_000)
      if (found) {
        h.missingSince = null
        if (h.state !== 'verified') {
          h.state = 'verified'
          h.verifiedAt = at
          h.nextCheckAt = rfc3339(c.now() + 86_400_000)
          h.url = `https://${h.host}`
        }
      }
      return listed(h)
    },
  ],
  [
    'DELETE',
    '/api/admin/tenant/hosts/:host',
    (c) => {
      remove(hostsOf(c), hostOf(c))
      return reply(204)
    },
  ],
]
