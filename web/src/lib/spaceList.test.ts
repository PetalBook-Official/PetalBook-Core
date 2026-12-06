import { describe, expect, it } from 'vitest'
import type { SpaceInfo } from '@/api/types'
import { fold, pinnedSpaces, recentSpaces, searchSpaces, switcherSpaces } from './spaceList'

const space = (id: string, name: string, over: Partial<SpaceInfo> = {}): SpaceInfo => ({
  id,
  name,
  role: 'owner',
  permissions: ['read'],
  personal: false,
  inbox: 'Inbox',
  ...over,
})
const ids = (l: SpaceInfo[]) => l.map((s) => s.id)

describe('the search', () => {
  it('ignores case and accents, and the width of a letter', () => {
    expect(fold('Café ÉCOLE')).toBe('cafe ecole')
    expect(fold('ＡＢＣ')).toBe('abc')
    const list = [space('a', 'Café notes'), space('b', 'Notes'), space('c', '读书')]
    expect(ids(searchSpaces(list, 'CAFE'))).toEqual(['a'])
    expect(ids(searchSpaces(list, 'notes'))).toEqual(['a', 'b'])
    expect(ids(searchSpaces(list, '读'))).toEqual(['c'])
    expect(ids(searchSpaces(list, '  '))).toEqual(['a', 'b', 'c'])
    expect(ids(searchSpaces(list, 'zzz'))).toEqual([])
  })
})

describe('the pinned spaces', () => {
  it('are in the order they were pinned, then the list’s', () => {
    const list = [
      space('a', 'A', { pinned: true, pinnedAt: '2026-12-01T10:00:00.500Z' }),
      space('b', 'B'),
      space('c', 'C', { pinned: true, pinnedAt: '2026-12-01T10:00:00.100Z' }),
      space('d', 'D', { pinned: true }),
    ]
    expect(ids(pinnedSpaces(list))).toEqual(['d', 'c', 'a'])
  })
})

describe('the recent spaces', () => {
  const list = [
    space('a', 'A', { visitedAt: '2026-12-01T10:00:00Z' }),
    space('b', 'B', { visitedAt: '2026-12-03T10:00:00Z' }),
    space('c', 'C', { visitedAt: '2026-12-02T10:00:00Z', pinned: true }),
    space('d', 'D'),
    space('e', 'E', { visitedAt: '2026-12-02T10:00:00Z' }),
  ]
  it('are the visited ones that are not pinned, the last visited first', () => {
    expect(ids(recentSpaces(list, null))).toEqual(['b', 'e', 'a'])
  })
  it('are at most eight', () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      space(`s${i}`, `S${i}`, { visitedAt: `2026-12-01T10:${String(i).padStart(2, '0')}:00Z` }),
    )
    expect(recentSpaces(many, null)).toHaveLength(8)
    expect(recentSpaces(many, null)[0].id).toBe('s11')
  })
  it('hold the space in use first, though the list has not heard that it was opened', () => {
    expect(ids(recentSpaces(list, 'd'))).toEqual(['d', 'b', 'e', 'a'])
    // Still eight at most.
    const many = Array.from({ length: 12 }, (_, i) => space(`s${i}`, `S${i}`, { visitedAt: '2026-12-01T10:00:00Z' }))
    expect(recentSpaces([...many, space('now', 'Now')], 'now')).toHaveLength(8)
    // A pinned space in use is among the pinned.
    expect(ids(recentSpaces(list, 'c'))).toEqual(['b', 'e', 'a'])
  })
  it('make the switcher’s list after the pinned ones', () => {
    expect(ids(switcherSpaces(list, null))).toEqual(['c', 'b', 'e', 'a'])
  })
})
