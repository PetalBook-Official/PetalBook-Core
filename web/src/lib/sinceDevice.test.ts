// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { allChanges, changesAfter, noteSince, placeOf, sinceOf, takenNow, type Change, type Since } from './sinceDevice'

const at = (n: number, change: Change, here?: true): Since => ({ ...change, at: n, ...(here ? { here } : {}) })
beforeEach(() => localStorage.clear())

describe('where a page is after what was changed here', () => {
  it('the last change that names it counts: one that was moved after its deletion had been restored', () => {
    const since = [at(1, { gone: ['p'] }), at(2, { moved: ['p'], to: 'B' }), at(3, { from: 'B', to: 'C' })]
    expect(placeOf(since, 'p', 'A')).toBe('C')
    expect(placeOf([at(1, { goneUnder: 'A' }), at(2, { moved: ['p'], to: 'B' })], 'p', 'A')).toBe('B')
    expect(placeOf(since.slice(0, 1), 'p', 'A')).toBeNull()
  })

  it('what the device took itself is in what it says, and ends what was before it', () => {
    noteSince('u', 's', at(1, { from: 'P', to: 'Q' }))
    noteSince('u', 's', at(2, { moved: ['p'], to: 'P' }, true))
    // The engine says it is in P by now.
    expect(placeOf(sinceOf('u', 's', 0), 'p', 'P')).toBe('P')
    expect(placeOf(sinceOf('u', 's', 0), 'other', 'P')).toBe('Q')
    // An answer from before both does not know of either.
    expect(placeOf(changesAfter('u', 's', 0), 'p', 'A')).toBe('P')
  })
})

describe('how much is remembered', () => {
  it('not without end, and an answer from before what was forgotten stays as it came', () => {
    for (let n = 1; n <= 510; n++) noteSince('u', 's', at(n, { gone: [`p${n}`] }))
    expect(allChanges('u', 's')).toHaveLength(500)
    expect(changesAfter('u', 's', 9)).toEqual([])
    expect(changesAfter('u', 's', 10)).toHaveLength(500)
  })

  it('a change of very many pages is remembered whole', () => {
    const gone = Array.from({ length: 6000 }, (_, i) => `p${i}`)
    noteSince('u', 's', at(1, { gone: ['a'] }))
    noteSince('u', 's', at(2, { gone }))
    expect(changesAfter('u', 's', 1)).toHaveLength(1)
    expect(changesAfter('u', 's', 0)).toEqual([])
  })
})

describe('the time of a change', () => {
  it('is its own, also for two in one millisecond', () => {
    vi.spyOn(Date, 'now').mockReturnValue(1000)
    try {
      const [a, b] = [takenNow({ gone: ['a'] }, false), takenNow({ gone: ['b'] }, false)]
      expect(a.at).toBeGreaterThan(1000)
      expect(b.at).toBeGreaterThan(a.at)
    } finally {
      vi.restoreAllMocks()
    }
  })

  it('that is still to come was noted by a wrong clock, and hides nothing', () => {
    noteSince('u', 's', at(Date.now() - 1000, { gone: ['a'] }))
    noteSince('u', 's', at(Date.now() + 86_400_000, { gone: ['restored'] }))
    expect(changesAfter('u', 's', 0)).toHaveLength(1)
    // What the engine says of a kept space is another matter: it still has to hear of it.
    expect(sinceOf('u', 's', 0)).toHaveLength(2)
  })
})
