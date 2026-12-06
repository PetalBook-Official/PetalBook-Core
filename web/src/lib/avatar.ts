// The default picture of a person: initials and one of twelve colours. The rules are the server's
// (internal/avatar, docs/api.md "A person's avatar"), kept here in one place for the lists that carry no `avatar`
// yet and for the mock; avatar.test.ts holds a few cases of the server's own tests.
//
// The initials come from the name (the username when the name has no letter): a name of words gives the first letter
// of the first word and of the last one (one for a single word), in upper case; a name written with Han, Kana or
// Hangul characters gives the whole name when it has two, else its last two (the given name). The colour, 0 to 11,
// comes from the id (FNV-1a over its UTF-8 bytes), so it does not change when the name does.

import type { Avatar } from '../api/types.ts'

export const AVATAR_COLOURS = 12

const WIDE = /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]$/u
const NOT_WORD = /[^\p{L}\p{N}\p{M}]+/u

// One character in upper case when the language has a simple upper-case form of it (Go's unicode.ToUpper), else as it
// is: 'ß' stays 'ß', where toUpperCase() would give two letters.
const upper = (ch: string) => {
  const u = ch.toUpperCase()
  return Array.from(u).length === 1 ? u : ch
}

function initialsFrom(s: string): string {
  const words = s.split(NOT_WORD).filter((w) => w !== '')
  if (words.length === 0) return ''
  const first = Array.from(words[0])
  if (WIDE.test(first[0])) {
    const all = words.flatMap((w) => Array.from(w))
    return all.slice(-2).join('')
  }
  const last = words.length > 1 ? Array.from(words[words.length - 1]) : []
  return upper(first[0]) + (last.length ? upper(last[0]) : '')
}

export function initialsOf(name: string, fallback = ''): string {
  return initialsFrom(name) || initialsFrom(fallback) || '?'
}

export function colourOf(id: string): number {
  let h = 2166136261
  for (const b of new TextEncoder().encode(id)) h = Math.imul(h ^ b, 16777619) >>> 0
  return h % AVATAR_COLOURS
}

// What to show for a person: the avatar the server sent, else the default made here.
export function avatarOf(p: { id: string; name: string; username?: string; avatar?: Avatar }): Avatar {
  return p.avatar ?? { initials: initialsOf(p.name, p.username), colour: colourOf(p.id) }
}
