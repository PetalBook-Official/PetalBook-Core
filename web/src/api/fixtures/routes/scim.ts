// An organization's SCIM provisioning (docs/api.md, "Identity additions", "SCIM 2.0"): the console of the organization
// it acts in reads whether the feature is on, the address to give its identity provider and its tokens; makes one (the
// answer has the secret, once) and revokes one. A test or the demo marks a token as used by setting its `lastUsed`.

import type { CreatedScimToken, ScimState, ScimToken } from '../../types.ts'
import { actingTenant } from '../places.ts'
import { find, reply, remove, Refusal, rfc3339, type Ctx, type Route } from '../kit.ts'

export const MAX_SCIM_TOKENS = 5

// The organization the console acts in: the scope a site administrator is in, else the one the request names.
function tenantOf(c: Ctx): string {
  const scope = /^tenant:(.+)$/.exec(c.headers?.get('petalbook-scope') ?? '')?.[1]
  return scope ?? actingTenant(c)
}
const tokensOf = (c: Ctx): ScimToken[] => (c.data.admin.scimTokens[tenantOf(c)] ??= [])

// features.scim for the organization: its own value, else the site's.
function enabledFor(c: Ctx): boolean {
  const own = c.data.admin.tenantRules[tenantOf(c)]?.['features.scim']
  if (own && own.value !== null && own.value !== undefined) return own.value === true
  return c.data.admin.settings.find((s) => s.key === 'features.scim')?.site.value === true
}

export const scimRoutes: Route[] = [
  [
    'GET',
    '/api/admin/tenant/scim',
    (c): ScimState => {
      const tokens = tokensOf(c)
      const used = tokens.map((t) => t.lastUsed).filter((x): x is string => x !== null)
      return {
        enabled: enabledFor(c),
        endpoint: `https://${c.data.admin.serverHost || 'notes.example.com'}/scim/v2/`,
        tokens: tokens.map((t) => ({ ...t })),
        max: MAX_SCIM_TOKENS,
        lastSync: used.length ? used.sort().at(-1)! : null,
      }
    },
  ],
  [
    'POST',
    '/api/admin/tenant/scim/tokens',
    (c) => {
      const name = String(c.body.name ?? '').trim()
      if (name === '' || [...name].length > 80) throw new Refusal(400, 'invalid', 'A token name is 1 to 80 characters.')
      const mine = tokensOf(c)
      if (mine.length >= MAX_SCIM_TOKENS)
        throw new Refusal(409, 'scim_token_limit', 'An organization has at most five SCIM tokens.')
      // Ids a test can name: the next number after the largest there is.
      const id = `scim-${1 + Math.max(0, ...mine.map((t) => Number(/^scim-(\d+)$/.exec(t.id)?.[1] ?? 0)))}`
      const secret = `pbs_${(id.replace(/[^A-Za-z0-9]/g, '') + 'Q'.repeat(43)).slice(0, 43)}`
      const me = c.data.auth.users.find((u) => u.id === c.data.auth.signedIn) ?? c.data.auth.users[0]
      const t: ScimToken = {
        id,
        name,
        prefix: secret.slice(0, 12),
        createdBy: me?.username ?? '',
        created: rfc3339(c.now()),
        lastUsed: null,
      }
      mine.push(t)
      const made: CreatedScimToken = { ...t, token: secret }
      return reply(201, made)
    },
  ],
  [
    'DELETE',
    '/api/admin/tenant/scim/tokens/:id',
    (c) => {
      const mine = tokensOf(c)
      remove(
        mine,
        find(mine, (t) => t.id === c.params.id, 'the token'),
      )
      return reply(204)
    },
  ],
]
