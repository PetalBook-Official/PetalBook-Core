// Scenes a test sets up in the fixture's data before the page opens: other people, a space someone else owns, groups.
// Nothing here goes through a route, so none of it is checked.

import type { SpaceRole } from '../../types.ts'
import type { SharingAccess } from './sharing.ts'
import { newId } from '../kit.ts'
import type { FixtureServer } from '../server.ts'
import type { GroupRec } from './admin.ts'
import { addNotification } from './area.ts'
import { emptySpace, sharedSpace, type FixtureData } from './model.ts'
import { DEMO_MEMBER, type UserRec } from './people.ts'

// Another person of the same tenant (an account that exists; nobody signs in as them).
export function addPerson(d: FixtureData, username: string, over: Partial<UserRec> = {}): UserRec {
  const person: UserRec = {
    ...structuredClone(DEMO_MEMBER),
    id: newId(d, '01FP'),
    username,
    name: `名 ${username}`,
    email: '',
    emailVerified: false,
    ...over,
  }
  d.auth.users.push(person)
  return person
}

// A group of people, by id of the people.
export function addGroup(
  d: FixtureData,
  name: string,
  members: string[] = [],
  source: GroupRec['source'] = 'local',
): GroupRec {
  const at = '2026-11-01T08:00:00Z'
  const group: GroupRec = {
    id: newId(d, '01FG'),
    name,
    description: '',
    source,
    people: members.length,
    admins: 0,
    spaces: 0,
    mappedFrom: [],
    created: at,
    updated: at,
    members,
    adminIds: [],
    spaceRefs: [],
  }
  d.admin.groups.push(group)
  return group
}

// A space someone else owns, in which the signed-in person is `role`. `owner.request` acts on it as its owner would.
export function shareSpace(fx: FixtureServer, role: SpaceRole, name = '团队', ownerName = 'sharer') {
  const d = fx.data
  const person = addPerson(d, ownerName)
  const data = sharedSpace(d, role, name)
  const space = data.info.id
  d.area.members[space] = [
    { userId: person.id, role: 'owner' },
    { userId: d.auth.users[0].id, role },
  ]
  return {
    space,
    data,
    owner: {
      id: person.id,
      request: (method: string, path: string, body?: unknown) => fx.call(method, path, body),
    },
  }
}

// Requests made behind the page's back, as the signed-in person would make them.
export const adminOf = (fx: FixtureServer) => (method: string, path: string, body?: unknown) =>
  fx.call(method, path, body)

// Another person, with a request function that acts on the server (the fixture has one caller: whoever is signed in).
export function makePerson(fx: FixtureServer, username: string) {
  const person = addPerson(fx.data, username)
  return { id: person.id, username, request: adminOf(fx) }
}

// A space the signed-in person is not a member of (an administrator can see it in the list, and may open it in a view).
export function foreignSpace(fx: FixtureServer, name = '别人的') {
  const space = emptySpace({
    id: newId(fx.data, '01FO'),
    name,
    role: '',
    directRole: '',
    permissions: [],
  })
  fx.data.spaces.push(space)
  return space
}

// A space of an organization that the signed-in person is no member of, open to everyone in it (docs/api.md, "Sharing").
export function openedSpace(fx: FixtureServer, tenant: string, access: SharingAccess = 'read', name = '手册') {
  const space = foreignSpace(fx, name)
  space.tenant = tenant
  space.access = access
  return space
}

// The signed-in person is added to a space by someone who owns it: the space, and the notification of the kind invite.
// `at` is when (a later one is listed first).
export function invitedBy(fx: FixtureServer, who = 'sharer', role: SpaceRole = 'editor', name = '团队', at?: string) {
  const shared = shareSpace(fx, role, name, who)
  addNotification(fx.data, 'invite', shared.space, { space: name, role, by: `名 ${who}` }, at)
  return shared
}

// The signed-in person is invited to a space of the personal home: the invitation that waits, and its notice.
export function inviteMe(
  d: FixtureData,
  who = 'olive',
  role: SpaceRole = 'editor',
  name = '团队',
  at = '2026-12-20T10:00:00Z',
) {
  const me = d.auth.users[0].id
  const by = d.auth.users.find((u) => u.username === who) ?? addPerson(d, who)
  const space = newId(d, '01FSI')
  d.area.spaceInvites.push({ space, name, userId: me, role, by: by.id, at })
  addNotification(d, 'invite', space, { space: name, role, by: by.name, byId: by.id, invited: true }, at)
  return { space, by }
}

// An address invited to a space by `by` (the signed-in person), as GET members lists it. `days` from now until it
// ends; a negative one has ended.
export function inviteTo(
  d: FixtureData,
  space: string,
  email: string,
  role: 'editor' | 'viewer' = 'editor',
  { by = d.auth.users[0].id, at = '2026-12-24T09:00:00Z', days = 30 } = {},
) {
  const row = {
    id: newId(d, '01FAI'),
    space,
    email,
    role,
    by,
    at,
    expires: Date.now() + days * 86_400_000,
    sent: 1,
    last: Date.parse(at),
  }
  d.area.addressInvites.push(row)
  return row
}

// `n` people the signed-in person has blocked, the latest first.
export function blockPeople(d: FixtureData, n: number, names: string[] = []) {
  const me = d.auth.users[0].id
  return Array.from({ length: n }, (_, i) => {
    const u = addPerson(d, `blocked${i + 1}`, names[i] ? { name: names[i] } : {})
    d.area.blocks.push({ by: me, user: u.id, at: new Date(Date.UTC(2026, 11, 1) - i * 3_600_000).toISOString() })
    return u
  })
}

// `n` more spaces of the person's own, named "Space 01"…, for a list that needs a search box and a page of all of
// them. Each has the visit time `visits[i]` (minutes ago, when given) and is pinned when `pinned` holds its index.
// The first is not the personal one: that stays the demo's.
export function addSpaces(
  d: FixtureData,
  n: number,
  opts: { pinned?: number[]; visits?: (number | null)[]; names?: string[]; now?: number; pages?: boolean } = {},
): void {
  const now = opts.now ?? Date.now()
  for (let i = 0; i < n; i++) {
    const s = emptySpace({
      id: `01FMANY${String(i + 1).padStart(3, '0')}`,
      name: opts.names?.[i] ?? `Space ${String(i + 1).padStart(2, '0')}`,
    })
    const visited = opts.visits?.[i]
    if (visited != null) s.info.visitedAt = new Date(now - visited * 60_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
    const pin = opts.pinned?.indexOf(i) ?? -1
    if (pin >= 0) {
      s.info.pinned = true
      // In the order of the list given, one minute apart.
      s.info.pinnedAt = new Date(now - (n + 10 - pin) * 60_000).toISOString()
    }
    // With `pages`, two spaces in three have pages that say "notes" (one to seven; the sixth and seventh make a search
    // of every space say there is more in it), for the search over every space to find.
    if (opts.pages && i % 3 !== 2) {
      const count = (i % 7) + 1
      for (let k = 1; k <= count; k++) {
        const id = `01FMANY${String(i + 1).padStart(3, '0')}P${String(k).padStart(2, '0')}`
        s.pages.push({
          id,
          folder: '',
          file: `${s.info.name} ${k}.md`,
          meta: { id, title: `${s.info.name}: notes ${k}`, created: '2026-11-20' },
          body: `Some notes about ${s.info.name.toLowerCase()}, number ${k}.\n`,
          updated: now - (i * 7 + k) * 3_600_000,
        })
      }
    }
    d.spaces.push(s)
  }
}

// `n` more top-level folders in the first space, named "Area 01"…, for a sidebar and a page that must be bounded. Each
// has `each` subfolders "Sub 01"… (2 when not given; `kids[i]` for the i-th instead), and the one named by `names[i]` takes
// that name instead.
export function addFolders(
  d: FixtureData,
  n: number,
  opts: { each?: number; kids?: number[]; names?: string[] } = {},
): void {
  const s = d.spaces[0]
  for (let i = 0; i < n; i++) {
    const top = opts.names?.[i] ?? `Area ${String(i + 1).padStart(2, '0')}`
    s.folders.push(top)
    for (let k = 0; k < (opts.kids?.[i] ?? opts.each ?? 2); k++)
      s.folders.push(`${top}/Sub ${String(k + 1).padStart(2, '0')}`)
  }
}
