import { describe, expect, it } from 'vitest'
import { fitGroups, type FitGroup } from './toolbarFit'

// Widths as the toolbar measures them, in display order; the text style menu and the `+` are pinned.
const GROUPS: FitGroup[] = [
  { id: 'history', width: 66 },
  { id: 'block', width: 104, pinned: true },
  { id: 'text', width: 168 },
  { id: 'lists', width: 168 },
  { id: 'insert', width: 168 },
  { id: 'extras', width: 168 },
  { id: 'plus', width: 32, pinned: true },
]
const OPTS = { between: 14, more: 32 }
// 874 of groups and six gaps of 14.
const WHOLE = 874 + 6 * 14

const ids = (width: number, groups = GROUPS) => fitGroups(groups, width, OPTS)

describe('which groups fit the toolbar', () => {
  it('keeps every group while the whole row fits, and has no menu', () => {
    const fit = ids(WHOLE)
    expect(fit.visible).toEqual(['history', 'block', 'text', 'lists', 'insert', 'extras', 'plus'])
    expect(fit.hidden).toEqual([])
    expect(ids(WHOLE + 500).hidden).toEqual([])
  })

  it('moves the last group first, and makes room for the More button as soon as one leaves', () => {
    // One pixel short: the last group leaves, and the button for the menu has to fit as well.
    const fit = ids(WHOLE - 1)
    expect(fit.hidden).toEqual(['extras'])
    expect(fit.visible).toEqual(['history', 'block', 'text', 'lists', 'insert', 'plus'])
    // Without extras the row is 776 wide, and with the button (32 and a gap) 822: it fits from 822.
    expect(ids(822).hidden).toEqual(['extras'])
    expect(ids(821).hidden).toEqual(['insert', 'extras'])
  })

  it('collapses a whole group at a time: never a lone half group', () => {
    for (let width = 0; width <= WHOLE; width += 7) {
      const { visible, hidden } = ids(width)
      for (const g of GROUPS) {
        // Every group is in one place only, and is whole there (the row has widths of groups, not of buttons).
        expect(visible.includes(g.id) !== hidden.includes(g.id)).toBe(true)
      }
      // What leaves is always the end: a group is hidden only when every unpinned group after it is hidden too.
      const unpinned = GROUPS.filter((g) => !g.pinned).map((g) => g.id)
      const firstGone = unpinned.findIndex((id) => hidden.includes(id))
      if (firstGone >= 0) expect(unpinned.slice(firstGone).every((id) => hidden.includes(id))).toBe(true)
    }
  })

  it('never drops the pinned groups, even where nothing fits', () => {
    expect(ids(0).visible).toEqual(['block', 'plus'])
    expect(ids(0).hidden).toEqual(['history', 'text', 'lists', 'insert', 'extras'])
    // 104 + 14 + 32 = 150 of pinned groups, 46 for the More button; undo and redo need 80 more.
    expect(ids(275).visible).toEqual(['block', 'plus'])
    expect(ids(276).visible).toEqual(['history', 'block', 'plus'])
  })

  it('brings groups back in priority order as the row grows', () => {
    const order = [0, 150, 196, 276, 458, 640, 822, WHOLE].map((w) => ids(w).visible.length)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(ids(276).visible).toEqual(['history', 'block', 'plus'])
    expect(ids(458).visible).toEqual(['history', 'block', 'text', 'plus'])
    expect(ids(640).visible).toEqual(['history', 'block', 'text', 'lists', 'plus'])
  })

  it('takes a wider pinned group into account (the table menu next to the +)', () => {
    const inTable = GROUPS.map((g) => (g.id === 'plus' ? { ...g, width: 66 } : g))
    expect(ids(276).visible).toEqual(['history', 'block', 'plus'])
    expect(ids(276, inTable).visible).toEqual(['block', 'plus'])
  })
})
