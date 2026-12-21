// The pictures the mock plays (docs/api.md, "Avatars and brand icons"): every person has the default avatar (initials
// and a color chosen by the id, by the server's own rules: lib/avatar) until they set one, every organization no logo
// until one is set. A picture is kept as the bytes the page sent (data/avatars.ts holds them per fixture server), and
// answers at its address; the address changes with every new picture (`v`).

import { colorOf, initialsOf } from '../../../lib/avatar.ts'
import type { Avatar, IconColor } from '../../types.ts'
import type { FixtureData } from './model.ts'

export { colorOf, initialsOf }

// Two small pictures: a gradient for a person, a checker for an organization. Used for what is seeded and for a
// picture taken from a provider (the mock fetches nothing).
const PERSON_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAACRElEQVR42gXBQafsMBQA4P7ELqurrKqLLKKrwyU6hKkwHEq0hFYohxItoVFKGEaHy+X9ovd92V3CzX7uSt78cTfqhuct9a1et8Yb+9uY2463szdNt3d3WLJU/iQmU/VIXKXmmUAn+UoKk+4TmmTGZG1yUyKX/JICZbGUkT1ipSJ/xkZHeEWJUfVRm4hjNDbaKToXaYmeYlizrXxsTG3Vc+N6a14b4Cb7TZlNjxvazUybdZtbNqLNr1vwGZWK2JMqTfxFDRL0JA2pkbQlnMg4sgs5IlrJewp7NpfPmem5es0c56afwcxynJWd9TSjm80yW5rdOpOf/T6HkA2lHthrqHDg/dCYAcZB2kFNg3YDLoOhwa6D8wPtgw9DODIsX8gQqx65wWZEsCgnVA71gkhoVrQe3Y4U0B8YzqwrsWN9V5mOj11jO5g66Tq1dJo6XDvjO7t3LnR0dP7swpW1Zd8y01Zjy23bTC24Vi6tolavLfrW7K0NrTtaOlt/tSFlUBpgI1QW+ASNA1hAEqgVtAfcwQSwB7gT6AKfILwzUY6CWVFNgjvRLAJIyFUoL/QuMAhzCHsKdwlKwr9F+GR1aWs21ZWr+VI3VMNaS1+rvdahxqM2Z22v2qWa3rX/1OGbsXJizLFqYZxYszLwTO5MBaYPhiczF7OJuTejD/NfFn6zonQFW4qKCr4WjS9gL2Qo1FHos8CrMKmw78J9CvoW/rcIf1leLjmjvFpz7vNmzyHk8sjVmesrx5Sbd24/ufvm9Jv7vzz8+w/rDbgQA3ZVdgAAAABJRU5ErkJggg=='
const ORG_PNG =
  'iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAABTElEQVR42n3RoYoFIRQG4PskN082mzebzZMnGUQMIrJMOGEQWQyyGAwiEwyyadIkX2PzvsS25WpYOOX88IX/nMeT94XfiF+Yf/38fP/Nxj3nVnMA/v6aP56yL/JG8sJyBNJzabUEkBNQfVE3UhdWI1CeK6sVgJqA6Yu5kbmwGYHx3FhtAMwIXpe3vZK90D2t++dr/rGruIuys7ZvI4BKoFBIK4wAVARRgDWYwFHJUeiR1mMEh4qHKAdrxwRcJa5Ql1Y3AqeiE8Wx5rbH0/fF38hf2I+lvefeag/gpyuFvoQbhQuHEQTPg9UBIEwg9iXeKF44jiB6Hq2OAHECqS/pRunCaQTJ82R1Akj//CFXkgvNac1j6axiFiWzlqcrnZWchZ5pPUdwqniKcrJ2TqBWUgutaa0jqCpWUSprdQKtklZoS2sbQVOxidJYa9sv4f0on5GzpS0AAAAASUVORK5CYII='
const fromBase64 = (b: string) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0))

export interface Stored {
  bytes: Uint8Array
  type: string
}
const kept = new WeakMap<FixtureData, Map<string, Stored>>()
const store = (d: FixtureData) => {
  let m = kept.get(d)
  if (!m) kept.set(d, (m = new Map()))
  return m
}

export type Owner = 'users' | 'tenants' | 'spaces'
const key = (owner: Owner, id: string) => `${owner}/${id}`
export const pictureUrl = (owner: Owner, id: string, v: number) => `/api/avatars/${owner}/${id}?v=${v}`
const versionOf = (url: string) => Number(/[?&]v=(\d+)/.exec(url)?.[1] ?? 0)

// Keeps the picture of an owner and returns its new address: the version is one more than the one before.
export function setPicture(
  d: FixtureData,
  owner: Owner,
  id: string,
  before: string | undefined,
  bytes?: Uint8Array,
  type?: string,
) {
  store(d).set(key(owner, id), {
    bytes: bytes && bytes.length > 0 ? bytes : fromBase64(owner === 'users' ? PERSON_PNG : ORG_PNG),
    type: type && type.startsWith('image/') ? type : 'image/png',
  })
  return pictureUrl(owner, id, (before ? versionOf(before) : 0) + 1)
}
export const picture = (d: FixtureData, owner: Owner, id: string): Stored | undefined => store(d).get(key(owner, id))
export const dropPicture = (d: FixtureData, owner: Owner, id: string) => void store(d).delete(key(owner, id))

// Seeds a person with a picture (the mock's people who have one).
export function givePicture(d: FixtureData, userId: string) {
  const u = d.auth.users.find((x) => x.id === userId)
  if (u) u.avatar = { url: setPicture(d, 'users', u.id, undefined) }
}
export function giveLogo(d: FixtureData, tenantId: string) {
  const t = d.admin.tenants.find((x) => x.id === tenantId)
  if (t) t.logo = { url: setPicture(d, 'tenants', t.id, undefined) }
}

// Fills what a record made anywhere in the mock lacks: run before each answer. A default avatar follows the name,
// as the server's does.
export function settleAvatars(d: FixtureData): void {
  for (const u of d.auth.users) {
    const a: Avatar | undefined = u.avatar
    if (!a || 'initials' in a)
      u.avatar = { initials: initialsOf(u.name ?? '', u.username ?? ''), colour: colorOf(u.id) }
  }
  for (const t of d.admin.tenants) if (t.logo === undefined) t.logo = null
  // A space has no icon until one is set (docs/api.md, "A space's icon"): the server says null, never leaves it out.
  for (const s of [...d.spaces, ...d.admin.otherSpaces]) if (s.info.icon === undefined) s.info.icon = null
}

// Gives a space an icon: an emoji or a Lucide name as text, or a picture (the mock's stand-in).
export function giveSpaceIcon(
  d: FixtureData,
  spaceId: string,
  icon: { emoji: string } | { icon: string; color?: IconColor } | 'picture',
) {
  const s = d.spaces.find((x) => x.info.id === spaceId)
  if (!s) return
  s.info.icon = icon === 'picture' ? { url: setPicture(d, 'spaces', s.info.id, undefined) } : icon
}
