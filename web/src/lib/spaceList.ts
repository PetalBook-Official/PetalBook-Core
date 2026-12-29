// What the space switcher and the All spaces page make of the list of spaces (docs/api.md, "Pinned and recent
// spaces"): the search (the name, case and accents ignored), the pinned spaces in the order they were pinned, and the
// ones visited last. The whole list is on the client, so none of this asks the server.
import type { SpaceInfo } from '@/api/types'

// Up to this many spaces the switcher lists them all, with no search box.
export const LIST_ALL_UP_TO = 10
// How many spaces visited last (and not pinned) the switcher adds to the pinned ones.
export const RECENT_SHOWN = 8
// How many the All spaces page draws at once.
export const PAGE_SIZE = 50
// How many a search in the switcher lists before it sends the person to the All spaces page.
export const SEARCH_SHOWN = 20

// A name or a query as it is compared: no case, no accents (é = e, and the full-width forms of a letter are the
// letter).
export function fold(s: string): string {
  return s.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase()
}

// Where the query stands in the name as it is written, as [start, end) of the name, or null: what a search marks.
export function matchRange(name: string, query: string): [number, number] | null {
  const q = fold(query.trim())
  if (q === '') return null
  // Letter by letter: a letter may fold to more than one, or to none (an accent written apart).
  let folded = ''
  const from: number[] = []
  const to: number[] = []
  let at = 0
  for (const letter of name) {
    for (const f of fold(letter)) {
      folded += f
      for (let i = 0; i < f.length; i++) {
        from.push(at)
        to.push(at + letter.length)
      }
    }
    at += letter.length
  }
  const i = folded.indexOf(q)
  return i < 0 ? null : [from[i]!, to[i + q.length - 1]!]
}

// The spaces whose name holds the query; all of them for an empty one.
export function searchSpaces(spaces: SpaceInfo[], query: string): SpaceInfo[] {
  const q = fold(query.trim())
  return q === '' ? spaces : spaces.filter((s) => fold(s.name).includes(q))
}

const at = (v: string | null | undefined) => (v ? Date.parse(v) || 0 : 0)

// The pinned spaces, the first pinned first. Pins made in one instant, or a server that gives none, keep the list's
// order.
export function pinnedSpaces(spaces: SpaceInfo[]): SpaceInfo[] {
  return spaces
    .map((s, i) => ({ s, i }))
    .filter((x) => x.s.pinned)
    .sort((a, b) => at(a.s.pinnedAt) - at(b.s.pinnedAt) || a.i - b.i)
    .map((x) => x.s)
}

// The spaces that are not pinned and were opened, the last opened first, at most `n`. `current` is the space in use:
// the list may not have heard yet that it was opened, so it takes the first place when it is not pinned.
export function recentSpaces(spaces: SpaceInfo[], current: string | null, n = RECENT_SHOWN): SpaceInfo[] {
  const seen = spaces
    .map((s, i) => ({ s, i }))
    .filter((x) => !x.s.pinned && x.s.visitedAt && x.s.id !== current)
    .sort((a, b) => at(b.s.visitedAt) - at(a.s.visitedAt) || a.i - b.i)
    .map((x) => x.s)
  const here = spaces.find((s) => s.id === current && !s.pinned)
  return (here ? [here, ...seen] : seen).slice(0, n)
}

// What the switcher lists for a person with many spaces and no search: the pinned spaces, then the recent ones.
export function switcherSpaces(spaces: SpaceInfo[], current: string | null): SpaceInfo[] {
  return [...pinnedSpaces(spaces), ...recentSpaces(spaces, current)]
}

// How many spaces a person may pin (the server answers 409 pin_limit past it).
export const MAX_PINNED = 20
