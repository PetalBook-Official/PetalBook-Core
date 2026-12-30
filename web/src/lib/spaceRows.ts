// How many rows the list of spaces of "Me" had the last time, by organization: the room it keeps while it is read, so that
// what is under it does not move. A number, and nothing of any space. It goes at a sign-out with all that is the person's
// (lib/leftBehind); a view as somebody else has none.

import { lastingStorage } from './lastingStorage'
import { isLeaving } from './leftBehind'
import { viewAsId } from './viewAs'

const KEY = 'pb.spaceRows'
// Where nothing is known: a space, the way to all of them, and one more.
const FIRST = 3
// The most rows that list draws.
const MOST = 8

interface Kept {
  who: string
  places: Record<string, unknown>
}

function kept(who: string): Kept['places'] {
  try {
    const all = JSON.parse(lastingStorage()?.getItem(KEY) ?? 'null') as Kept | null
    return all?.who === who && typeof all.places === 'object' && all.places !== null ? all.places : {}
  } catch {
    return {}
  }
}

export function lastSpaceRows(who: string, place: string): number {
  const n = viewAsId() === null ? kept(who)[place] : undefined
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? Math.min(n, MOST) : FIRST
}

export function keepSpaceRows(who: string, place: string, rows: number): void {
  if (viewAsId() !== null || isLeaving()) return
  try {
    const places = { ...kept(who), [place]: rows }
    lastingStorage()?.setItem(KEY, JSON.stringify({ who, places } satisfies Kept))
  } catch {
    // No room: it is not known the next time.
  }
}
