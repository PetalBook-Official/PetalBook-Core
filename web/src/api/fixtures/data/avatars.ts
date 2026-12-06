// The pictures the mock plays (docs/api.md, "Avatars and brand icons"): every person has the default avatar (initials
// and a colour chosen by the id) until they set one, every organisation no logo until one is set.

import type { FixtureData } from './model.ts'

// The initials of a name as the server makes them: the first letters of the first two words, or for a name without
// spaces (Chinese, say) its whole self when it has two characters and else its last two.
export function initialsOf(name: string, username: string): string {
  const n = (name || username || '?').trim() || '?'
  const words = n.split(/\s+/).filter(Boolean)
  if (words.length > 1) return (Array.from(words[0])[0] + Array.from(words[1])[0]).toUpperCase()
  const chars = Array.from(n)
  if (chars.length <= 2) return n.toUpperCase()
  return /^[\x20-\x7e]+$/.test(n) ? chars[0].toUpperCase() : chars.slice(-2).join('')
}

// One of twelve colours, stable for an id.
export function colourOf(id: string): number {
  let h = 0
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0
  return h % 12
}

// Fills what a record made anywhere in the mock lacks: run before each answer.
export function settleAvatars(d: FixtureData): void {
  for (const u of d.auth.users) {
    if (!(u as { avatar?: unknown }).avatar)
      (u as { avatar?: unknown }).avatar = { initials: initialsOf(u.name, u.username), colour: colourOf(u.id) }
  }
  for (const t of d.admin.tenants) {
    if ((t as { logo?: unknown }).logo === undefined) (t as { logo?: unknown }).logo = null
  }
}
