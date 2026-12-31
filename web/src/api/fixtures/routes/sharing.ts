// A space open to its organization (docs/api.md, "Sharing: a space open to its organization"). The refusals are those a
// page has to show: the settings', the ones of a space without an organization, and an administrator who widens.

import type { OpenSpaceList, PageOpeners } from '../../types.ts'
import {
  ACCESS,
  accessOfGeneral,
  accessOf,
  byLink,
  edits,
  inList,
  isMember,
  linkGives,
  sharingOf,
  sharingRules,
  withSharing,
} from '../data/sharing.ts'
import type { SpaceData } from '../data/model.ts'
import { newLink } from '../data/pageSharing.ts'
import { find, paged, Refusal, reply, rfc3339, type Ctx, type Route } from '../kit.ts'
import { actingTenant, HOME_ID, membershipsOf, tenantOfSpace } from '../places.ts'
import { spaceOf } from './files.ts'

const MAX_ADDED = 1000
const TEN_YEARS = 10 * 366 * 24 * 3600_000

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

// One of the routes of the space's link, as a page's: who manages the space, and an administrator only where it takes
// access away.
function ofLink(c: Ctx, narrows: boolean) {
  const s = readable(c)
  if (!withSharing(c.data, s, s.info).permissions.includes('manage'))
    throw new Refusal(403, 'no_permission', 'You need the manage permission for this.')
  if (!isMember(s) && !narrows)
    throw new Refusal(403, 'takeover_required', 'An administrator takes the space over first.')
  return { s, sharing: (s.sharing ??= { link: null, openers: [] }) }
}
function linkIn({ sharing }: ReturnType<typeof ofLink>) {
  if (!sharing.link) throw new Refusal(404, 'not_found', 'The space has no link.')
  return sharing.link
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
        // One open by its link is opened by its address, and is not an entry in everybody's list.
        return (access === 'read' || access === 'edit') && !byLink(s.access ?? 'none')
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
      const linked = linkGives(c.data, s, c.now()) !== 'none'
      if (!linked && (!active || (!member && accessOf(c.data, s) === 'none')))
        throw new Refusal(404, 'not_found', 'No such space.')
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
      if (!now.organization && c.body.who === 'organization')
        throw new Refusal(409, 'no_organization', 'The space belongs to no organization.')
      const stored = accessOfGeneral(now.general)!
      if (access === stored) return now
      if (now.reason?.mode === 'lock')
        throw new Refusal(409, 'setting_locked', 'An administrator set this for every space.', { current: now })
      const wider = ACCESS.indexOf(access) > ACCESS.indexOf(stored) || (edits(access) && !edits(stored))
      if (now.narrowOnly && wider)
        throw new Refusal(403, 'takeover_required', 'An administrator takes the space over first.')
      if ((byLink(access) || byLink(stored)) && !now.canLink && !now.narrowOnly)
        throw new Refusal(403, 'no_permission', 'You need the manage permission for this.')
      if (!sharingRules(c.data, tenantOfSpace(s)).allowed.includes(access))
        throw new Refusal(409, 'setting_restricted', 'The settings do not allow this.', { current: now })
      s.access = access
      const { link = null, openers = [] } = s.sharing ?? {}
      s.sharing = { link: byLink(access) ? (link ?? newLink(c.data)) : null, openers }
      return sharingOf(c.data, s)
    },
  ],
  [
    'PATCH',
    '/api/spaces/:space/sharing/link',
    (c) => {
      const t = ofLink(c, true)
      const { ends } = c.body as { ends?: string | null }
      const at = ends === null ? null : Date.parse(String(ends))
      if (at !== null && !(at > c.now() && at < c.now() + TEN_YEARS))
        throw new Refusal(400, 'invalid', 'ends is a moment to come within ten years, or null.')
      const link = linkIn(t)
      if (!isMember(t.s) && (at === null || (link.ends !== null && at > link.ends)))
        throw new Refusal(403, 'takeover_required', 'An administrator takes the space over first.')
      link.ends = at
      return sharingOf(c.data, t.s)
    },
  ],
  [
    'POST',
    '/api/spaces/:space/sharing/link/renew',
    (c) => {
      const t = ofLink(c, false)
      const { ends } = linkIn(t)
      t.sharing.link = newLink(c.data, ends !== null && ends > c.now() ? ends : null)
      return sharingOf(c.data, t.s)
    },
  ],
  [
    'GET',
    '/api/spaces/:space/sharing/opened',
    (c): PageOpeners => {
      const { link, openers } = ofLink(c, true).sharing
      const { items, next } = paged(
        openers.filter((o) => o.blocked || o.link === link?.id).sort((a, b) => b.at - a.at),
        c.query,
      )
      const people = items.map((o) => {
        const u = find(c.data.auth.users, (x) => x.id === o.user, 'the person')
        return { id: u.id, username: u.username, name: u.name, at: rfc3339(o.at), blocked: o.blocked }
      })
      return { people, next }
    },
  ],
  [
    'PUT',
    '/api/spaces/:space/sharing/blocked/:user',
    (c) => {
      const o = ofLink(c, true).sharing.openers.find((x) => x.user === c.params.user)
      if (!o) throw new Refusal(404, 'user_not_found', 'That person did not open the space.')
      o.blocked = true
      return reply(204)
    },
  ],
  [
    'DELETE',
    '/api/spaces/:space/sharing/blocked/:user',
    (c) => {
      const { sharing } = ofLink(c, false)
      sharing.openers = sharing.openers.filter((x) => x.user !== c.params.user || !x.blocked)
      return reply(204)
    },
  ],
  [
    'DELETE',
    '/api/shared/:space/me',
    (c) => {
      const who = c.data.auth.signedIn
      const s = [...c.data.spaces, ...c.data.admin.otherSpaces].find((x) => x.info.id === c.params.space)
      const o = s?.sharing?.openers.find((x) => x.user === who && !x.blocked)
      if (!s || !o) throw new Refusal(404, 'not_found', 'There is nothing here, or it is not shared with you.')
      s.sharing!.openers = s.sharing!.openers.filter((x) => x !== o)
      if (!isMember(s)) Object.assign(s.info, { added: false, pinned: false, pinnedAt: null })
      return reply(204)
    },
  ],
]
