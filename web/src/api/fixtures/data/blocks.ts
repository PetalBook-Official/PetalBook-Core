// What blocking and the invitations to spaces turn on (docs/api.md, "Blocking, and invitations to a space"), in one
// place so that every route that reaches a person answers by the same rule.

import type { FixtureData, SpaceData } from './model.ts'
import type { UserRec } from './people.ts'
import { HOME_ID, tenantOfSpace } from '../places.ts'

export const blockedBy = (d: FixtureData, by: string, user: string) =>
  d.area.blocks.some((b) => b.by === by && b.user === user)

// A space of the personal home that people are invited to (not a personal one).
export const invitesTo = (d: FixtureData, s: SpaceData) =>
  d.auth.mode === 'accounts' && !d.auth.local && tenantOfSpace(s) === HOME_ID && !s.info.personal

// The spaces of the personal home a person is a direct member of; one with no record has the signed-in person alone.
export function directSpaces(d: FixtureData, userId: string): SpaceData[] {
  return d.spaces.filter((s) => {
    if (tenantOfSpace(s) !== HOME_ID) return false
    const rows = d.area.members[s.info.id]
    return rows ? rows.some((m) => m.userId === userId) : userId === d.auth.signedIn && s.info.directRole !== ''
  })
}

export const knows = (d: FixtureData, me: string, other: string) =>
  directSpaces(d, me).some((s) => d.area.members[s.info.id]?.some((m) => m.userId === other))

// An invitation lasts while who sent it owns the space. A space the fixture keeps no members of is taken as theirs.
export const stillOwns = (d: FixtureData, space: string, by: string) =>
  d.area.members[space]?.some((m) => m.userId === by && m.role === 'owner') ?? true

const WHOLE = /^@([^@\s]{2,32})$/

// The people search of the personal home: A who blocked the caller is left out; "@name" and a whole address find one
// account; anything else matches, under `known`, only people the caller shares a space with.
export function homeSearch(d: FixtureData, me: string, q: string): UserRec[] {
  const text = q.trim().toLowerCase()
  const visible = d.auth.users.filter((u) => !u.disabled && !blockedBy(d, u.id, me))
  if (text.startsWith('@')) {
    const name = WHOLE.exec(text)?.[1]
    return visible.filter((u) => u.username === name)
  }
  if (/^[^@\s]+@[^@\s]+$/.test(text)) return visible.filter((u) => u.emailVerified && u.email.toLowerCase() === text)
  if (text.length < 2) return []
  const all = d.admin.settings.find((s) => s.key === 'people.homeSearch')?.site.value === 'all'
  return visible.filter(
    (u) =>
      (u.username.toLowerCase().includes(text) || u.name.toLowerCase().includes(text)) && (all || knows(d, me, u.id)),
  )
}
