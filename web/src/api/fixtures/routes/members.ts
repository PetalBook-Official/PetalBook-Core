// Who is in a space, and the groups in it; the search for people and groups to add; adding in a batch. No rule about who
// may change what or about the last owner: a test that needs a refusal says so with `fx.fail`.

import type {
  AddressInvite,
  EffectiveMember,
  GroupMember,
  Member,
  MemberInvite,
  MembersResponse,
  Permission,
  RoleRef,
  SpaceRole,
} from '../../types.ts'
import type { BatchRowOut, InvitedAnswer } from '../../peopleTypes.ts'
import { current } from './auth.ts'
import type { AreaData } from '../data/area.ts'
import type { FixtureData, SpaceData } from '../data/model.ts'
import type { UserRec } from '../data/people.ts'
import { blockedBy, homeSearch, invitesTo, stillOwns } from '../data/blocks.ts'
import { openToOf } from '../data/sharing.ts'
import { newId, Refusal, remove, reply, rfc3339, type Ctx, type Route } from '../kit.ts'
import { actingTenant, HOME_ID } from '../places.ts'
import { spaceOf } from './files.ts'
import { permissionsOfKeys } from './roles.ts'

const BUILT_IN_PERMISSIONS: Record<SpaceRole, Permission[]> = {
  owner: ['read', 'write', 'members', 'manage'],
  editor: ['read', 'write'],
  viewer: ['read'],
}
// What a role gives: a built-in one's set, or the permissions of a space role of any organization (an id that matches
// no role gives nothing, as on the server).
function permissionsOf(d: FixtureData, role: RoleRef): Permission[] {
  if (role in BUILT_IN_PERMISSIONS) return BUILT_IN_PERMISSIONS[role as SpaceRole]
  for (const list of Object.values(d.admin.roles)) {
    const r = list.find((x) => x.id === role && x.scope === 'space')
    if (r) return permissionsOfKeys(r.keys)
  }
  return []
}
// The name of a space role, beside its id as the server says it; nothing for a built-in role, "" and an id of no role.
function nameOf(d: FixtureData, role: RoleRef): string | undefined {
  if (role === '' || role in BUILT_IN_PERMISSIONS) return undefined
  for (const list of Object.values(d.admin.roles)) {
    const r = list.find((x) => x.id === role && x.scope === 'space')
    if (r) return r.name
  }
  return undefined
}
// `{ [key]: name }` when there is a name, else nothing (the server leaves the field out).
const named = (key: string, name: string | undefined) => (name === undefined ? {} : { [key]: name })

// The more it gives, the stronger it is (the union a real server works out is not needed by what the pages show).
const strength = (d: FixtureData, role: RoleRef) => permissionsOf(d, role).length
const strongest = (d: FixtureData, a: RoleRef, b: RoleRef): RoleRef =>
  a === '' ? b : b === '' ? a : strength(d, a) >= strength(d, b) ? a : b
const rank = (d: FixtureData, role: RoleRef) => 5 - strength(d, role)

const meOf = (d: FixtureData) => current(d.auth)
const userOf = (d: FixtureData, id: string) => d.auth.users.find((u) => u.id === id)
const sameTenant = (d: FixtureData, u: UserRec) => u.tenant?.id === (meOf(d)?.tenant?.id ?? u.tenant?.id)

// The direct members of a space: what is kept for it, else the signed-in person alone.
function direct(d: FixtureData, s: SpaceData): AreaData['members'][string] {
  return (d.area.members[s.info.id] ??= [{ userId: meOf(d)?.id ?? '', role: s.info.directRole || 'owner' }])
}
const groupsIn = (d: FixtureData, s: SpaceData) => (d.area.spaceGroups[s.info.id] ??= [])

// The role the person has through the groups of the space.
function viaGroups(d: FixtureData, s: SpaceData, userId: string): RoleRef {
  let role: RoleRef = ''
  for (const g of groupsIn(d, s)) {
    const group = d.admin.groups.find((x) => x.id === g.groupId)
    if (group?.members.includes(userId)) role = strongest(d, role, g.role)
  }
  return role
}

// Keeps the space's own record of the signed-in person's role in step with what is stored for it.
function syncInfo(d: FixtureData, s: SpaceData) {
  const me = meOf(d)
  const mine = direct(d, s).find((m) => m.userId === me?.id)
  const via = me ? viaGroups(d, s, me.id) : ''
  const role = strongest(d, mine?.role ?? '', via)
  Object.assign(s.info, {
    directRole: mine?.role ?? '',
    viaGroups: via !== '',
    role,
    permissions: permissionsOf(d, role),
  })
  delete s.info.roleName
  delete s.info.directRoleName
  Object.assign(s.info, named('roleName', nameOf(d, role)), named('directRoleName', nameOf(d, mine?.role ?? '')))
}

function memberOf(d: FixtureData, s: SpaceData, row: { userId: string; role: RoleRef }, full = true): Member {
  const u = userOf(d, row.userId)
  const via = viaGroups(d, s, row.userId)
  const effective = strongest(d, row.role, via)
  return {
    userId: row.userId,
    username: u?.username ?? '',
    name: u?.name ?? '',
    role: row.role,
    ...named('roleName', nameOf(d, row.role)),
    permissions: permissionsOf(d, row.role),
    you: row.userId === meOf(d)?.id,
    // Only the list says how the groups add to the role.
    ...(full
      ? {
          viaGroups: via !== '',
          effectiveRole: effective,
          ...named('effectiveRoleName', nameOf(d, effective)),
          effectivePermissions: permissionsOf(d, effective),
        }
      : {}),
  }
}

function groupMember(d: FixtureData, g: { groupId: string; role: RoleRef }): GroupMember {
  const group = d.admin.groups.find((x) => x.id === g.groupId)
  const me = meOf(d)
  return {
    groupId: g.groupId,
    name: group?.name ?? '',
    source: group?.source ?? 'local',
    role: g.role,
    ...named('roleName', nameOf(d, g.role)),
    permissions: permissionsOf(d, g.role),
    people: group?.members.length ?? 0,
    yours: !!me && !!group?.members.includes(me.id),
  }
}

const personRef = ({ id, username, name }: UserRec) => ({ id, username, name })

const invitedTo = (d: FixtureData, s: SpaceData, userId: string) =>
  d.area.spaceInvites.find((i) => i.space === s.info.id && i.userId === userId && stillOwns(d, i.space, i.by))

function invite(c: Ctx, s: SpaceData, userId: string, role: RoleRef) {
  c.data.area.spaceInvites = c.data.area.spaceInvites.filter((i) => i.space !== s.info.id || i.userId !== userId)
  c.data.area.spaceInvites.unshift({
    space: s.info.id,
    name: s.info.name,
    userId,
    role: role as SpaceRole,
    by: meOf(c.data)?.id ?? '',
    at: rfc3339(c.now()),
  })
}

const DAY = 86_400_000
// Between the mails of one invitation, and how many there are in all.
const RESEND_MS = 600_000
const SENDS = 5

function addressRow(d: FixtureData, x: AreaData['addressInvites'][number], now: number): AddressInvite {
  const by = userOf(d, x.by)
  const ended = x.expires <= now
  return {
    id: x.id,
    email: x.email,
    role: x.role,
    by: by ? personRef(by) : null,
    created: x.at,
    state: ended ? 'ended' : 'waiting',
    expires: rfc3339(x.expires),
    resend: ended || x.sent >= SENDS ? null : rfc3339(x.last + RESEND_MS),
  }
}

// An invitation that ended stays in the list for 30 days more.
const listed = (d: FixtureData, s: SpaceData, now: number) =>
  d.area.addressInvites.filter((x) => x.space === s.info.id && x.expires + 30 * DAY > now)

// The open invitations as GET members says them: those that wait first, then newest first; only for who manages members.
function invitedList(d: FixtureData, s: SpaceData, now: number): MemberInvite[] {
  if (!invitesTo(d, s) || !s.info.permissions.includes('members')) return []
  const people = d.area.spaceInvites
    .filter((i) => i.space === s.info.id && stillOwns(d, i.space, i.by))
    .flatMap((i) => {
      const u = userOf(d, i.userId)
      const by = userOf(d, i.by)
      return u ? [{ user: personRef(u), role: i.role, by: by ? personRef(by) : null, created: i.at }] : []
    })
  const ended = (i: MemberInvite) => ('state' in i && i.state === 'ended' ? 1 : 0)
  return [...people, ...listed(d, s, now).map((x) => addressRow(d, x, now))].sort(
    (a, b) => ended(a) - ended(b) || b.created.localeCompare(a.created),
  )
}
const matches = (u: { username?: string; name?: string }, q: string) =>
  (u.username ?? '').toLowerCase().includes(q.toLowerCase()) || (u.name ?? '').toLowerCase().includes(q.toLowerCase())

function batchRow(
  c: Ctx,
  s: SpaceData,
  row: { user?: string; role?: string },
  i: number,
  seen: Set<string>,
): BatchRowOut {
  const name = String(row.user ?? '').trim()
  const role = row.role || 'editor'
  const out = (status: BatchRowOut['status'], u?: UserRec): BatchRowOut => ({
    row: i + 1,
    user: name,
    role,
    status,
    ...(u ? { userId: u.id, username: u.username, name: u.name } : {}),
  })
  if (!name) return out('invalid')
  if (invitesTo(c.data, s) && !name.startsWith('@') && name.includes('@'))
    return addressBatchRow(c, s, name, role, i, seen)
  const u = c.data.auth.users.find(
    (x) => (x.username === name || (name.includes('@') && x.email === name)) && sameTenant(c.data, x),
  )
  const me = meOf(c.data)?.id ?? ''
  const home = invitesTo(c.data, s)
  // Someone who blocked the caller is as nobody, unless they are in or invited already, or, by username, on the
  // caller's own list.
  const there = !!u && direct(c.data, s).some((m) => m.userId === u.id)
  const own = !!u && !name.includes('@') && blockedBy(c.data, me, u.id)
  const hidden = !!u && home && !there && !own && !invitedTo(c.data, s, u.id) && blockedBy(c.data, u.id, me)
  if (!u || hidden) return out('not_found')
  if (seen.has(u.id)) return out('duplicate', u)
  seen.add(u.id)
  if (there) return out('already_member', u)
  if (!home) return out('ok', u)
  if (invitedTo(c.data, s, u.id)) return out('already_invited', u)
  if (blockedBy(c.data, me, u.id)) return out('blocked_person', u)
  return out('invited', u)
}

const addressOf = (text: string) => {
  const email = text.trim().toLowerCase()
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null
}

// The caller's own verified address is as their own username; every other one is invited unseen.
const ownAddress = (c: Ctx, email: string) => {
  const me = meOf(c.data)
  return !!me?.emailVerified && me.email.toLowerCase() === email
}

const waits = (c: Ctx, s: SpaceData, email: string) =>
  c.data.area.addressInvites.some((x) => x.space === s.info.id && x.email === email && x.expires > c.now())

function addAddress(c: Ctx, s: SpaceData, email: string, role: 'editor' | 'viewer') {
  c.data.area.addressInvites = c.data.area.addressInvites.filter((x) => x.space !== s.info.id || x.email !== email)
  const now = c.now()
  c.data.area.addressInvites.unshift({
    id: newId(c.data, '01FAI'),
    space: s.info.id,
    email,
    role,
    by: meOf(c.data)?.id ?? '',
    at: rfc3339(now),
    expires: now + 30 * DAY,
    sent: 1,
    last: now,
  })
}

function inviteByAddress(c: Ctx, s: SpaceData, text: string) {
  if (!invitesTo(c.data, s) || s.info.role === '') throw new Refusal(400, 'invalid', 'This space does not invite.')
  const email = addressOf(text)
  if (!email) throw new Refusal(400, 'invalid', 'That is no email address.')
  if (c.body.role === 'owner') throw new Refusal(409, 'address_cannot_own', 'An address cannot be an owner.')
  if (ownAddress(c, email)) throw new Refusal(409, 'already_member', 'Already a member.')
  if (waits(c, s, email)) throw new Refusal(409, 'already_invited', 'There is an open invitation.')
  addAddress(c, s, email, c.body.role as 'editor' | 'viewer')
  return reply(202, { invited: true } satisfies InvitedAnswer)
}

// A row of a batch of a space of the home whose text is an address.
function addressBatchRow(c: Ctx, s: SpaceData, text: string, role: string, i: number, seen: Set<string>): BatchRowOut {
  const out = (status: BatchRowOut['status'], more: Partial<BatchRowOut> = {}): BatchRowOut => ({
    row: i + 1,
    user: text,
    role,
    status,
    ...more,
  })
  const email = addressOf(text)
  if (!email) return out('invalid')
  if (seen.has(email)) return out('duplicate')
  seen.add(email)
  if (role === 'owner')
    return out('forbidden', { code: 'address_cannot_own', detail: 'An address cannot be an owner.' })
  if (ownAddress(c, email)) return out('already_member')
  if (waits(c, s, email)) return out('already_invited')
  return out('invited')
}

function ofAddress(c: Ctx, s: SpaceData) {
  if (!s.info.permissions.includes('members'))
    throw new Refusal(403, 'no_permission', 'You need the members permission for this.')
  return listed(c.data, s, c.now()).find((x) => x.id === c.params.id)
}

// The people search: by the rules of the personal home there, and by name in an organization.
function found(c: Ctx, home: boolean) {
  const q = c.query.get('q') ?? ''
  const d = c.data
  const rows =
    home && d.auth.mode === 'accounts'
      ? homeSearch(d, meOf(d)?.id ?? '', q)
      : d.auth.users.filter((u) => sameTenant(d, u) && matches(u, q))
  return rows.slice(0, 20).map(personRef)
}

export const memberRoutes: Route[] = [
  [
    'GET',
    '/api/spaces/:space/members',
    (c): MembersResponse => {
      const s = spaceOf(c)
      const rows = [...direct(c.data, s)].sort((a, b) => rank(c.data, a.role) - rank(c.data, b.role))
      return {
        members: rows.map((r) => memberOf(c.data, s, r)),
        groups: groupsIn(c.data, s).map((g) => groupMember(c.data, g)),
        general: openToOf(c.data, s),
        invited: invitedList(c.data, s, c.now()),
        adding: { mail: true, registration: true },
      }
    },
  ],
  [
    'POST',
    '/api/spaces/:space/members',
    (c): Member | ReturnType<typeof reply> => {
      const s = spaceOf(c)
      const me = meOf(c.data)?.id ?? ''
      if (c.body.email !== undefined) return inviteByAddress(c, s, String(c.body.email))
      const u = c.data.auth.users.find((x) => x.username === c.body.username)
      if (invitesTo(c.data, s) && s.info.role !== '') {
        if (u && direct(c.data, s).some((m) => m.userId === u.id))
          throw new Refusal(409, 'already_member', 'Already a member.')
        if (u && invitedTo(c.data, s, u.id)) throw new Refusal(409, 'already_invited', 'There is an open invitation.')
        if (u && blockedBy(c.data, me, u.id)) throw new Refusal(409, 'blocked_person', 'You blocked this person.')
        if (!u || blockedBy(c.data, u.id, me)) throw new Refusal(404, 'user_not_found', 'There is no such person.')
        invite(c, s, u.id, c.body.role)
        return reply(202, { invited: true } satisfies InvitedAnswer)
      }
      if (!u) throw new Refusal(404, 'not_found', 'nobody has that name')
      const row = { userId: u.id, role: c.body.role as RoleRef }
      direct(c.data, s).push(row)
      return memberOf(c.data, s, row, false)
    },
  ],
  [
    'POST',
    '/api/spaces/:space/members/batch',
    (c) => {
      const s = spaceOf(c)
      const rows = c.body.rows as { user?: string; role?: string }[]
      const seen = new Set<string>()
      const results = rows.map((r, i) => batchRow(c, s, r, i, seen))
      const summary: Record<string, number> = {}
      for (const r of results) summary[r.status] = (summary[r.status] ?? 0) + 1
      if (!c.body.dryRun)
        for (const r of results)
          if (r.status === 'ok') direct(c.data, s).push({ userId: r.userId!, role: r.role || 'editor' })
          else if (r.status === 'invited' && r.userId) invite(c, s, r.userId, r.role || 'editor')
          else if (r.status === 'invited')
            addAddress(c, s, r.user.trim().toLowerCase(), r.role === 'viewer' ? 'viewer' : 'editor')
      return { dryRun: !!c.body.dryRun, results, summary }
    },
  ],
  [
    'GET',
    '/api/spaces/:space/members/effective',
    (c) => {
      const s = spaceOf(c)
      const q = c.query.get('q') ?? ''
      const ids = new Set(direct(c.data, s).map((m) => m.userId))
      for (const g of groupsIn(c.data, s))
        for (const id of c.data.admin.groups.find((x) => x.id === g.groupId)?.members ?? []) ids.add(id)
      const items: EffectiveMember[] = [...ids]
        .map((id) => userOf(c.data, id))
        .filter((u): u is UserRec => !!u && matches(u, q))
        .map((u) => {
          const own = direct(c.data, s).find((m) => m.userId === u.id)?.role ?? ''
          const role = strongest(c.data, own, viaGroups(c.data, s, u.id))
          return {
            userId: u.id,
            username: u.username,
            name: u.name,
            role,
            ...named('roleName', nameOf(c.data, role)),
            permissions: permissionsOf(c.data, role),
            directRole: own,
            ...named('directRoleName', nameOf(c.data, own)),
            groups: groupsIn(c.data, s)
              .filter((g) => c.data.admin.groups.find((x) => x.id === g.groupId)?.members.includes(u.id))
              .map((g) => ({
                groupId: g.groupId,
                name: c.data.admin.groups.find((x) => x.id === g.groupId)!.name,
                role: g.role,
                ...named('roleName', nameOf(c.data, g.role)),
              })),
            you: u.id === meOf(c.data)?.id,
          }
        })
      return { items, next: '', general: openToOf(c.data, s) }
    },
  ],
  [
    'PATCH',
    '/api/spaces/:space/members/:user',
    (c) => {
      const s = spaceOf(c)
      const row = direct(c.data, s).find((m) => m.userId === c.params.user)
      if (!row) throw new Refusal(404, 'not_found', 'not a member')
      row.role = c.body.role
      syncInfo(c.data, s)
      return memberOf(c.data, s, row, false)
    },
  ],
  [
    'DELETE',
    '/api/spaces/:space/members/:user',
    (c) => {
      const s = spaceOf(c)
      const rows = direct(c.data, s)
      const row = rows.find((m) => m.userId === c.params.user)
      if (row) remove(rows, row)
      else {
        const open = invitedTo(c.data, s, c.params.user)
        if (open && s.info.permissions.includes('members')) remove(c.data.area.spaceInvites, open)
      }
      // Leaving: the space is no longer the person's.
      if (c.params.user === meOf(c.data)?.id) c.data.spaces = c.data.spaces.filter((x) => x !== s)
    },
  ],

  [
    'DELETE',
    '/api/spaces/:space/invited/:id',
    (c) => {
      const x = ofAddress(c, spaceOf(c))
      if (x) remove(c.data.area.addressInvites, x)
      return reply(204)
    },
  ],
  [
    'POST',
    '/api/spaces/:space/invited/:id/resend',
    (c): AddressInvite => {
      const x = ofAddress(c, spaceOf(c))
      if (!x || x.expires <= c.now()) throw new Refusal(404, 'not_found', 'There is no such invitation.')
      if (x.sent >= SENDS || x.last + RESEND_MS > c.now())
        throw new Refusal(429, 'rate_limited', 'The invitation was sent a moment ago.')
      Object.assign(x, { sent: x.sent + 1, last: c.now() })
      return addressRow(c.data, x, c.now())
    },
  ],

  // groups in a space
  [
    'POST',
    '/api/spaces/:space/groups',
    (c): GroupMember => {
      const s = spaceOf(c)
      const row = { groupId: c.body.groupId as string, role: c.body.role as RoleRef }
      groupsIn(c.data, s).push(row)
      syncInfo(c.data, s)
      return groupMember(c.data, row)
    },
  ],
  [
    'PATCH',
    '/api/spaces/:space/groups/:group',
    (c): GroupMember => {
      const s = spaceOf(c)
      const row = groupsIn(c.data, s).find((g) => g.groupId === c.params.group)
      if (!row) throw new Refusal(404, 'not_found', 'not in the space')
      row.role = c.body.role
      syncInfo(c.data, s)
      return groupMember(c.data, row)
    },
  ],
  [
    'DELETE',
    '/api/spaces/:space/groups/:group',
    (c) => {
      const s = spaceOf(c)
      c.data.area.spaceGroups[s.info.id] = groupsIn(c.data, s).filter((g) => g.groupId !== c.params.group)
      syncInfo(c.data, s)
    },
  ],

  // finding people and groups
  [
    'GET',
    '/api/spaces/:space/people',
    (c) => ({ people: found(c, invitesTo(c.data, spaceOf(c)) || spaceOf(c).info.personal) }),
  ],
  ['GET', '/api/people', (c) => ({ people: found(c, actingTenant(c) === HOME_ID && !c.query.get('group')) })],
  [
    'GET',
    '/api/groups',
    (c) => ({
      groups: c.data.admin.groups
        .filter((g) => g.name.toLowerCase().includes((c.query.get('q') ?? '').toLowerCase()))
        .slice(0, 20)
        .map(({ id, name, source }) => ({ id, name, source })),
    }),
  ],
]
