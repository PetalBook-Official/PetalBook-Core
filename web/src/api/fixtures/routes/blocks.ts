// Blocked people and the invitations to spaces that wait for the caller (docs/api.md, "Blocking, and invitations to a
// space"). The fixture keeps the contract's refusals that a page shows; the budget of lookups is for `fx.fail`.

import { MAX_BLOCKS, type BlockAnswer, type BlockList } from '../../blocksTypes.ts'
import type { SpaceInviteList } from '../../spaceInvitesTypes.ts'
import { blockedBy, directSpaces, stillOwns } from '../data/blocks.ts'
import { sharedSpace, type SpaceData } from '../data/model.ts'
import type { UserRec } from '../data/people.ts'
import { Refusal, reply, type Ctx, type Route } from '../kit.ts'
import { current } from './auth.ts'

function mine(c: Ctx): string {
  const me = c.data.auth.mode === 'accounts' && !c.data.auth.local ? current(c.data.auth) : undefined
  if (!me) throw new Refusal(404, 'not_found', 'No such endpoint.')
  if (c.headers?.get('petalbook-view-as')) throw new Refusal(403, 'view_as_read_only', 'A view as a person only reads.')
  return me.id
}

const ref = ({ id, username, name }: UserRec) => ({ id, username, name })
const userOf = (c: Ctx, id: string) => c.data.auth.users.find((u) => u.id === id)
const pageTitle = (s: SpaceData, page: string) => String(s.pages.find((p) => p.id === page)?.meta.title ?? '')

// The spaces and pages the two still have in common, as the answer to a block lists them.
function left(c: Ctx, me: string, other: string): Pick<BlockAnswer, 'shared' | 'pages'> {
  const d = c.data
  const rows = (space: string) => d.area.members[space] ?? []
  const onlyOwner = (space: string, id: string) =>
    rows(space).some((m) => m.userId === id && m.role === 'owner') &&
    rows(space).filter((m) => m.role === 'owner').length === 1
  const theirs = new Set(directSpaces(d, other).map((s) => s.info.id))
  const shared = directSpaces(d, me)
    .filter((s) => theirs.has(s.info.id) && !s.info.personal)
    .sort((a, b) => a.info.name.localeCompare(b.info.name))
    .slice(0, 200)
    .map((s) => ({
      id: s.info.id,
      name: s.info.name,
      canLeave: !onlyOwner(s.info.id, me),
      canRemove: s.info.permissions.includes('members') && !onlyOwner(s.info.id, other),
    }))
  const pages = d.spaces
    .concat(d.admin.otherSpaces)
    .flatMap((s) =>
      Object.entries(s.pageSharing ?? {}).flatMap(([page, rec]) =>
        rec.people?.some((x) => x.user === me && x.by === other)
          ? [{ space: s.info.id, page, title: pageTitle(s, page) }]
          : [],
      ),
    )
    .slice(0, 200)
  return { shared, pages }
}

function block(c: Ctx, me: string, other: string): BlockAnswer {
  if (other === me) throw new Refusal(400, 'invalid', 'Nobody can block themselves.')
  const u = userOf(c, other)
  if (!u) throw new Refusal(404, 'user_not_found', 'There is no such person.')
  const d = c.data
  let row = d.area.blocks.find((b) => b.by === me && b.user === other)
  if (!row) {
    if (d.area.blocks.filter((b) => b.by === me).length >= MAX_BLOCKS)
      throw new Refusal(409, 'blocks_full', 'Too many people are blocked.', { limit: MAX_BLOCKS })
    row = { by: me, user: other, at: new Date(c.now()).toISOString().replace(/\.\d{3}Z$/, 'Z') }
    d.area.blocks.unshift(row)
  }
  d.area.spaceInvites = d.area.spaceInvites.filter((i) => i.userId !== me || i.by !== other)
  return { block: { user: ref(u), created: row.at }, ...left(c, me, other) }
}

// The invitations to an address the caller has verified.
function byAddress(c: Ctx, me: string) {
  const u = userOf(c, me)
  if (!u?.emailVerified) return []
  return c.data.area.addressInvites.filter(
    (i) =>
      i.email === u.email.toLowerCase() &&
      i.expires > c.now() &&
      !i.declined &&
      !blockedBy(c.data, me, i.by) &&
      userOf(c, i.by)?.disabled === false &&
      stillOwns(c.data, i.space, i.by),
  )
}

const spaceNamed = (c: Ctx, id: string) => c.data.spaces.concat(c.data.admin.otherSpaces).find((s) => s.info.id === id)

// The invitations that can be accepted now.
function open(c: Ctx, me: string) {
  return c.data.area.spaceInvites
    .filter(
      (i) =>
        i.userId === me &&
        !blockedBy(c.data, me, i.by) &&
        userOf(c, i.by)?.disabled === false &&
        stillOwns(c.data, i.space, i.by),
    )
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 200)
}

export const blockRoutes: Route[] = [
  // Stopping invitation mail: no sign-in, and `204` for any token.
  ['POST', '/api/mail/stop', () => reply(204)],
  [
    'GET',
    '/api/account/blocks',
    (c): BlockList => {
      const me = mine(c)
      return {
        blocks: c.data.area.blocks
          .filter((b) => b.by === me)
          .sort((a, b) => (a.at < b.at ? 1 : -1))
          .flatMap((b) => {
            const u = userOf(c, b.user)
            return u ? [{ user: ref(u), created: b.at }] : []
          }),
      }
    },
  ],
  ['PUT', '/api/account/blocks/:user', (c) => block(c, mine(c), c.params.user)],
  [
    'POST',
    '/api/account/blocks',
    (c) => {
      const me = mine(c)
      const text = String(c.body.user ?? '')
        .trim()
        .toLowerCase()
      if (!text.startsWith('@')) throw new Refusal(400, 'invalid', 'A whole username is needed.')
      const u = c.data.auth.users.find(
        (x) => x.username === text.slice(1) && (!x.disabled || blockedBy(c.data, me, x.id)),
      )
      // Whoever is on the caller's own list is answered as that, whatever became of the account.
      const own = !!u && blockedBy(c.data, me, u.id)
      if (!u || (!own && blockedBy(c.data, u.id, me)))
        throw new Refusal(404, 'user_not_found', 'There is no such person.')
      return block(c, me, u.id)
    },
  ],
  [
    'DELETE',
    '/api/account/blocks/:user',
    (c) => {
      const me = mine(c)
      c.data.area.blocks = c.data.area.blocks.filter((b) => b.by !== me || b.user !== c.params.user)
      return reply(204)
    },
  ],
  [
    'GET',
    '/api/account/space-invites',
    (c): SpaceInviteList => {
      const me = mine(c)
      return {
        invites: [
          ...open(c, me).map((i) => ({
            space: { id: i.space, name: i.name },
            role: i.role,
            by: ref(userOf(c, i.by)!),
            created: i.at,
          })),
          ...byAddress(c, me).map((i) => ({
            space: { id: i.space, name: spaceNamed(c, i.space)?.info.name ?? '' },
            role: i.role,
            by: ref(userOf(c, i.by)!),
            created: i.at,
            email: i.email,
          })),
        ],
      }
    },
  ],
  [
    'POST',
    '/api/account/space-invites/:space',
    (c) => {
      const me = mine(c)
      const d = c.data
      const space = c.params.space
      if (d.area.members[space]?.some((m) => m.userId === me)) return reply(204)
      const sent = byAddress(c, me).find((i) => i.space === space)
      const row =
        open(c, me).find((i) => i.space === space) ?? (sent && { ...sent, name: spaceNamed(c, space)?.info.name ?? '' })
      if (!row) throw new Refusal(404, 'not_found', 'There is no such invitation.')
      let s = d.spaces.find((x) => x.info.id === space)
      if (!s) {
        s = sharedSpace(d, row.role, row.name)
        s.info.id = space
        d.area.members[space] = [{ userId: row.by, role: 'owner' }]
      } else Object.assign(s.info, { role: row.role, directRole: row.role })
      ;(d.area.members[space] ??= []).push({ userId: me, role: row.role })
      // Only the address that was accepted goes; the others stay the inviter's, and are not shown again.
      d.area.spaceInvites = d.area.spaceInvites.filter((i) => i !== row)
      for (const other of byAddress(c, me).filter((i) => i.space === space && i !== sent)) other.declined = true
      d.area.addressInvites = d.area.addressInvites.filter((i) => i !== sent)
      return reply(204)
    },
  ],
  [
    'DELETE',
    '/api/account/space-invites/:space',
    (c) => {
      const me = mine(c)
      c.data.area.spaceInvites = c.data.area.spaceInvites.filter((i) => i.userId !== me || i.space !== c.params.space)
      for (const i of byAddress(c, me)) if (i.space === c.params.space) i.declined = true
      return reply(204)
    },
  ],
]
