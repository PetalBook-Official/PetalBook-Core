// A space open to its organization (docs/api.md, "Sharing: a space open to its organization"). The refusals are those a
// page has to show: the settings', the ones of a space without an organization, and an administrator who widens.

import type { OpenSpaceList } from '../../types.ts'
import {
  ACCESS,
  accessOfGeneral,
  accessOf,
  inList,
  isMember,
  openToOf,
  sharingOf,
  sharingRules,
  withSharing,
} from '../data/sharing.ts'
import type { SpaceData } from '../data/model.ts'
import { Refusal, reply, type Ctx, type Route } from '../kit.ts'
import { actingTenant, HOME_ID, membershipsOf, tenantOfSpace } from '../places.ts'
import { spaceOf } from './files.ts'

const MAX_ADDED = 1000

// The space, if the person can read it: a closed one they are no member of is not there.
function readable(c: Ctx): SpaceData {
  if (c.data.auth.mode === 'single' || c.data.auth.local) throw new Refusal(404, 'not_found', 'No such endpoint.')
  const s = spaceOf(c)
  if (!withSharing(c.data, s, s.info).permissions.length) throw new Refusal(404, 'not_found', 'No such space.')
  return s
}

// Puts an open space in the person's list; a member's is there already.
export function addToList(c: Ctx, s: SpaceData): void {
  if (isMember(s) || s.info.added) return
  if (c.data.spaces.filter((x) => x.info.added).length >= MAX_ADDED)
    throw new Refusal(409, 'list_limit', 'As many spaces are added as may be.', { current: { max: MAX_ADDED } })
  s.info.added = true
}

export const sharingRoutes: Route[] = [
  [
    'GET',
    '/api/spaces/open',
    (c): OpenSpaceList => {
      const here = actingTenant(c)
      const q = (c.query.get('q') ?? '').toLowerCase()
      const limit = Number(c.query.get('limit') ?? 50)
      const from = Number(c.query.get('cursor') || 0)
      const all =
        here === HOME_ID
          ? []
          : [...c.data.spaces, ...c.data.admin.otherSpaces]
              .filter((s) => tenantOfSpace(s) === here && !s.info.disabled && s.info.name.toLowerCase().includes(q))
              .sort((a, b) => a.info.name.localeCompare(b.info.name) || a.info.id.localeCompare(b.info.id))
      const spaces = all.flatMap((s) => {
        const access = accessOf(c.data, s)
        return access !== 'none'
          ? [{ id: s.info.id, name: s.info.name, icon: s.info.icon ?? null, access, listed: inList(c.data, s) }]
          : []
      })
      return {
        spaces: spaces.slice(from, from + limit),
        next: spaces.length > from + limit ? String(from + limit) : '',
      }
    },
  ],
  [
    'GET',
    '/api/spaces/:space',
    (c) => {
      const s = readable(c)
      // Neither a member nor let in by the organization: an administrator's way is the administration's routes. And
      // nothing of an organization the person is not active in, whatever role they still have in the space.
      const tenant = tenantOfSpace(s)
      const who = c.data.auth.signedIn
      const active =
        tenant === HOME_ID || (!!who && membershipsOf(c.data, who).some((m) => m.id === tenant && m.state === 'active'))
      // (The console's other spaces name their owner's role, not the person's.)
      const member = isMember(s) && !c.data.admin.otherSpaces.includes(s)
      if (!active || (!member && !openToOf(c.data, s))) throw new Refusal(404, 'not_found', 'No such space.')
      if (s.info.disabled) throw new Refusal(403, 'space_disabled', 'The space is disabled.')
      return { space: withSharing(c.data, s, s.info) }
    },
  ],
  [
    'PUT',
    '/api/spaces/:space/added',
    (c) => {
      addToList(c, readable(c))
      return reply(204, undefined)
    },
  ],
  [
    'DELETE',
    '/api/spaces/:space/added',
    (c) => {
      const s = readable(c)
      if (!isMember(s)) Object.assign(s.info, { added: false, pinned: false, pinnedAt: null })
      return reply(204, undefined)
    },
  ],
  ['GET', '/api/spaces/:space/sharing', (c) => sharingOf(c.data, readable(c))],
  [
    'PUT',
    '/api/spaces/:space/sharing',
    (c) => {
      const s = readable(c)
      const access = accessOfGeneral(c.body)
      if (!access) throw new Refusal(400, 'invalid', 'who and access are not a general access.')
      if (s.info.personal) throw new Refusal(409, 'personal_space', 'A personal space cannot be opened.')
      const now = sharingOf(c.data, s)
      if (!now.organization) throw new Refusal(409, 'no_organization', 'The space belongs to no organization.')
      const stored = accessOfGeneral(now.general)!
      if (access === stored) return now
      if (now.reason?.mode === 'lock')
        throw new Refusal(409, 'setting_locked', 'An administrator set this for every space.', { current: now })
      if (now.narrowOnly && ACCESS.indexOf(access) > ACCESS.indexOf(stored))
        throw new Refusal(403, 'takeover_required', 'An administrator takes the space over first.')
      if (!sharingRules(c.data, tenantOfSpace(s)).allowed.includes(access))
        throw new Refusal(409, 'setting_restricted', 'The settings do not allow this.', { current: now })
      s.access = access
      return sharingOf(c.data, s)
    },
  ],
]
