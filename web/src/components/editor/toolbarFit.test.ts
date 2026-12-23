import { describe, expect, it } from 'vitest'
import { GROUPS, LEAVES, WORDS } from './editTools'
import { fitTools } from './toolbarFit'

// The sizes as the format bar measures them for a mouse: 32 px buttons, the text style menu 104 px, a worded button
// 40 px wider; 2 px between two buttons, 13 for a divider with its gaps, and "…" with the gap before it at the end.
const groups = GROUPS.slice(0, -1)
const ids = groups.flat() as string[]
const size: Record<string, number> = Object.fromEntries(ids.map((id) => [id, id === 'style' ? 104 : 32]))
const worded: Record<string, number> = Object.fromEntries(WORDS.flat().map((id) => [id, 72]))
const fit = (available: number, rows: readonly (readonly string[])[] = groups) =>
  fitTools(rows, { leaves: LEAVES, words: WORDS, size, worded, between: 13, gap: 2, end: 34, available })
// The row without words: the buttons, the gaps inside the groups, the dividers and "…".
const width = (shown: readonly string[], rows: readonly (readonly string[])[] = groups) => {
  const left = rows.map((g) => g.filter((id) => shown.includes(id))).filter((g) => g.length > 0)
  const buttons = left.flat().reduce((sum, id) => sum + size[id], 0)
  return buttons + left.reduce((sum, g) => sum + (g.length - 1) * 2, 0) + (left.length - 1) * 13 + 34
}
const WHOLE = width(ids)

describe('which tools fit the format bar', () => {
  it('keeps every tool, in the order of the groups, while the whole row fits', () => {
    expect(fit(WHOLE).shown).toEqual(ids)
    expect(fit(WHOLE).gone).toEqual([])
    expect(fit(WHOLE).worded).toEqual([])
  })

  it('takes tools away one at a time, the least used first', () => {
    const order: string[] = []
    let before = fit(WHOLE).gone
    for (let w = WHOLE - 1; w >= 0; w--) {
      const { gone, shown } = fit(w)
      const more = gone.filter((id) => !before.includes(id))
      expect(more.length, `at ${w}`).toBeLessThanOrEqual(1)
      order.push(...more)
      // Nothing comes back as the row narrows, and what stays keeps its place.
      expect(before.every((id) => gone.includes(id))).toBe(true)
      expect(shown).toEqual(ids.filter((id) => !gone.includes(id)))
      before = gone
    }
    expect(order).toEqual(LEAVES.filter((id) => ids.includes(id)))
    // The `+` never goes.
    expect(fit(0).shown).toEqual(['plus'])
  })

  it('fits what it shows, and gives one answer for a width', () => {
    for (let w = 100; w <= 2000; w++) {
      const { shown } = fit(w)
      expect(width(shown), `at ${w}`).toBeLessThanOrEqual(w)
    }
  })

  it('words the everyday inserts only when nothing has gone, a step at a time', () => {
    const steps = WORDS.map((_, i) => WORDS.slice(0, i + 1).flat() as string[])
    const seen: string[][] = []
    for (let w = 0; w <= 2000; w++) {
      const { gone, worded: words } = fit(w)
      if (gone.length > 0) expect(words, `at ${w}`).toEqual([])
      if (words.length > 0 && words.length !== seen.at(-1)?.length) seen.push(words)
    }
    expect(seen).toEqual(steps.map((s) => ids.filter((id) => s.includes(id))))
    // The words go first: a pixel less than the first step needs takes them, and no tool.
    expect(fit(WHOLE + 79).worded).toEqual([])
    expect(fit(WHOLE + 79).gone).toEqual([])
    expect(fit(WHOLE + 80).worded).toEqual(['table', 'image'])
  })

  it('has no divider for a group that is empty, and leaves out a tool that is not in the row', () => {
    const noPages = groups.map((g) => (g as readonly string[]).filter((id) => id !== 'page'))
    const rows = [['plus'], [], ['bold']] as const
    expect(
      fitTools(rows, { leaves: LEAVES, words: [], size, worded, between: 13, gap: 2, end: 34, available: 111 }).gone,
    ).toEqual([])
    expect(fit(2000, noPages).shown).not.toContain('page')
    expect(fit(2000, noPages).worded).not.toContain('page')
  })
})
