// A group's own administrators (docs/api.md, "Group administrators"): the person at the keyboard reads and changes
// the people of a group they administer, and sees the spaces it is in. A person who is not in the group is told it is
// not there; a member who does not administer it, that they may not. Synced groups take no people by hand.

import type { MyGroup } from '../../types.ts'
import { Refusal, reply, type Ctx, type Route } from '../kit.ts'
import { current } from './auth.ts'
import { groupPerson, groupView } from './admin.ts'
import type { GroupRec } from '../data/admin.ts'
import type { UserRec } from '../data/people.ts'
import { paged } from '../kit.ts'

const me = (c: Ctx) => {
  const u = current(c.data.auth)
  if (!u) throw new Refusal(401, 'unauthenticated', 'sign in first')
  return u
}

// The group of the path, for its administrator.
function mine(c: Ctx): GroupRec {
  const u = me(c)
  const g = c.data.admin.groups.find((x) => x.id === c.params.id)
  if (!g || !g.members.includes(u.id)) throw new Refusal(404, 'not_found', 'There is no such group.')
  if (!g.adminIds.includes(u.id)) throw new Refusal(403, 'forbidden', 'You do not administer this group.')
  return g
}

// groups.adminsAppoint: the site's value (the organization's own rules are not modelled here).
const appoints = (c: Ctx): boolean =>
  c.data.admin.settings.find((s) => s.key === 'groups.adminsAppoint')?.site.value === true

const userOf = (c: Ctx, id: string): UserRec => {
  const u = c.data.auth.users.find((x) => x.id === id)
  if (!u) throw new Refusal(404, 'not_found', 'There is no such user.')
  return u
}

export const groupAdminRoutes: Route[] = [
  ['GET', '/api/groups/:id', (c): MyGroup => ({ ...groupView(mine(c)), appoint: appoints(c) })],
  [
    'GET',
    '/api/groups/:id/members',
    (c) => {
      const g = mine(c)
      const q = (c.query.get('q') ?? '').toLowerCase()
      const rows = g.members
        .map((id) => c.data.auth.users.find((u) => u.id === id))
        .filter((u): u is UserRec => !!u && `${u.username} ${u.name}`.toLowerCase().includes(q))
        .map((u) => groupPerson(g, u))
      return paged(rows, c.query, 50)
    },
  ],
  [
    'POST',
    '/api/groups/:id/members',
    (c) => {
      const g = mine(c)
      if (g.source === 'synced')
        throw new Refusal(
          409,
          'group_synced',
          'The people of a synced group come from sign-in and cannot be changed by hand.',
        )
      const ids = c.body.userIds as string[]
      for (const id of ids) userOf(c, id)
      const fresh = ids.filter((id, i) => !g.members.includes(id) && ids.indexOf(id) === i)
      g.members.push(...fresh)
      return { added: fresh.length, already: ids.length - fresh.length }
    },
  ],
  [
    'PATCH',
    '/api/groups/:id/members/:user',
    (c) => {
      const g = mine(c)
      const self = me(c).id === c.params.user
      if (!g.members.includes(c.params.user)) throw new Refusal(404, 'not_found', 'That user is not in this group.')
      if ((self && c.body.admin === true) || (!self && !appoints(c)))
        throw new Refusal(403, 'forbidden', "Only the organisation's administrators appoint a group's administrators.")
      const u = userOf(c, c.params.user)
      g.adminIds = g.adminIds.filter((id) => id !== u.id)
      if (c.body.admin === true) g.adminIds.push(u.id)
      return groupPerson(g, u)
    },
  ],
  [
    'DELETE',
    '/api/groups/:id/members/:user',
    (c) => {
      const g = mine(c)
      if (g.source === 'synced')
        throw new Refusal(
          409,
          'group_synced',
          'The people of a synced group come from sign-in and cannot be changed by hand.',
        )
      if (!g.members.includes(c.params.user)) throw new Refusal(404, 'not_found', 'That user is not in this group.')
      if (c.params.user !== me(c).id && g.adminIds.includes(c.params.user) && !appoints(c))
        throw new Refusal(403, 'forbidden', "Only the organisation's administrators change a group's administrators.")
      g.members = g.members.filter((id) => id !== c.params.user)
      g.adminIds = g.adminIds.filter((id) => id !== c.params.user)
      return reply(204)
    },
  ],
  ['GET', '/api/groups/:id/spaces', (c) => paged(mine(c).spaceRefs, c.query, 50)],
]
