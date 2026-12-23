// The person's own sign-ins (docs/api.md, "Client information"): the list a person's page of the administration has as
// well. The request is one of them.

import type { AccountSession, PersonSession } from '../../types.ts'
import { clientOf } from '../clients.ts'
import { reply, Refusal, rfc3339, type Ctx, type Route } from '../kit.ts'
import { current } from './auth.ts'

function mine(c: Ctx): PersonSession[] {
  const u = current(c.data.auth)
  if (!u) throw new Refusal(401, 'unauthenticated', 'sign in first')
  const rec = (c.data.admin.people[u.id] ??= { sessions: [], links: [], passkeys: [] })
  if (!rec.sessions.some((s) => s.current)) {
    const at = rfc3339(c.now())
    rec.sessions.unshift({
      id: 'current',
      client: clientOf(c.headers),
      userAgent: c.headers?.get('user-agent') ?? '',
      method: 'password',
      created: at,
      lastUsed: at,
      current: true,
    })
  }
  return rec.sessions
}

const view = (s: PersonSession): AccountSession => ({
  id: s.id,
  client: s.client ?? null,
  userAgent: s.userAgent,
  method: s.method,
  created: s.created,
  lastUsed: s.lastUsed,
  current: s.current === true,
})

export const sessionRoutes: Route[] = [
  [
    'GET',
    '/api/account/sessions',
    (c) => ({
      sessions: mine(c)
        .map(view)
        .sort((a, b) => b.lastUsed.localeCompare(a.lastUsed)),
    }),
  ],
  [
    'DELETE',
    '/api/account/sessions',
    (c) => {
      const all = mine(c)
      const ended = all.filter((s) => !s.current).length
      all.splice(0, all.length, ...all.filter((s) => s.current))
      return { ended }
    },
  ],
  [
    'DELETE',
    '/api/account/sessions/:id',
    (c) => {
      const all = mine(c)
      const at = all.findIndex((s) => s.id === c.params.id)
      if (at < 0) throw new Refusal(404, 'not_found', 'There is no such session.')
      if (all[at].current) c.data.auth.signedIn = null
      all.splice(at, 1)
      return reply(204)
    },
  ],
]
