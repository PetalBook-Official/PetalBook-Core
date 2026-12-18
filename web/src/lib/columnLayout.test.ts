import { describe, expect, it } from 'vitest'
import {
  clampWidth,
  dropColumn,
  dropGap,
  layoutWidths,
  leastWidths,
  type LayoutColumn,
  migrateWidths,
  moveColumn,
  roomOf,
  stepColumn,
  widthMax,
} from '@/lib/columnLayout'

const ORDER = ['a', 'b', 'c', 'd']

describe('moving a column', () => {
  it('puts it before or after another', () => {
    expect(moveColumn(ORDER, 'a', 'c', 'before')).toEqual(['b', 'a', 'c', 'd'])
    expect(moveColumn(ORDER, 'a', 'c', 'after')).toEqual(['b', 'c', 'a', 'd'])
    expect(moveColumn(ORDER, 'd', 'a', 'before')).toEqual(['d', 'a', 'b', 'c'])
  })
  it('leaves the order alone for itself, strangers and no-op moves', () => {
    expect(moveColumn(ORDER, 'a', 'a', 'before')).toEqual(ORDER)
    expect(moveColumn(ORDER, 'x', 'a', 'before')).toEqual(ORDER)
    expect(moveColumn(ORDER, 'a', 'x', 'after')).toEqual(ORDER)
    expect(moveColumn(ORDER, 'b', 'c', 'before')).toEqual(ORDER)
  })
  it('keeps pinned columns where they are and moves the others among themselves', () => {
    const pinned = ['a', 'd']
    expect(moveColumn(ORDER, 'b', 'c', 'after', pinned)).toEqual(['a', 'c', 'b', 'd'])
    expect(moveColumn(ORDER, 'a', 'c', 'after', pinned)).toEqual(ORDER)
    expect(moveColumn(ORDER, 'b', 'a', 'before', pinned)).toEqual(ORDER)
    expect(moveColumn(['a', 'b', 'p', 'c'], 'c', 'a', 'before', ['p'])).toEqual(['c', 'a', 'p', 'b'])
  })
  it('steps by one among the shown columns, over the hidden ones, and stops at the ends', () => {
    expect(stepColumn(ORDER, ORDER, 'b', -1)).toEqual(['b', 'a', 'c', 'd'])
    expect(stepColumn(ORDER, ORDER, 'b', 1)).toEqual(['a', 'c', 'b', 'd'])
    expect(stepColumn(ORDER, ORDER, 'a', -1)).toEqual(ORDER)
    expect(stepColumn(ORDER, ORDER, 'd', 1)).toEqual(ORDER)
    // b is hidden: a steps right past c, the next shown one.
    expect(stepColumn(ORDER, ['a', 'c', 'd'], 'a', 1)).toEqual(['b', 'c', 'a', 'd'])
  })
  it('finds the gap under the pointer and drops into it', () => {
    const mids = [50, 150, 250]
    expect(dropGap(mids, 10)).toBe(0)
    expect(dropGap(mids, 100)).toBe(1)
    expect(dropGap(mids, 400)).toBe(3)
    expect(dropColumn(ORDER, ORDER, 'a', 4)).toEqual(['b', 'c', 'd', 'a'])
    expect(dropColumn(ORDER, ORDER, 'a', 3)).toEqual(['b', 'c', 'a', 'd'])
    expect(dropColumn(ORDER, ORDER, 'd', 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(dropColumn(ORDER, ORDER, 'b', 1)).toEqual(ORDER)
    expect(dropColumn(ORDER, ['a', 'c'], 'a', 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(dropColumn(ORDER, [], 'a', 0)).toEqual(ORDER)
  })
})

describe('column widths', () => {
  it('shares out the room, never more than there is', () => {
    expect(roomOf(1000, 236)).toBe(764)
    expect(roomOf(100, 236)).toBe(0)
  })
  it('holds a width between the least and the most (640, or the least when that is more)', () => {
    expect(widthMax(100)).toBe(640)
    expect(widthMax(700)).toBe(700)
    expect(clampWidth(20, 100, 300)).toBe(100)
    expect(clampWidth(999, 100, 300)).toBe(300)
    expect(clampWidth(150.4, 100, 300)).toBe(150)
  })
  it('turns widths saved as shares into pixels of the room now, and keeps pixels', () => {
    expect(migrateWidths({ a: 0.25, b: 0.5, c: 180 }, 800)).toEqual({ a: 200, b: 400, c: 180 })
    expect(migrateWidths({ a: 0.25, c: 180 }, 0)).toEqual({ c: 180 })
  })
})

describe('layout of the columns', () => {
  const col = (id: string, o: Partial<LayoutColumn> = {}): LayoutColumn => ({
    id,
    content: 0,
    min: 100,
    autoMax: 320,
    ...o,
  })
  const sum = (w: Record<string, number>) => Object.values(w).reduce((n, v) => n + v, 0)

  it('gives the others their content (within least and cap) and the flexible column the rest of the room', () => {
    const out = layoutWidths(
      [col('a', { flex: true, min: 120 }), col('b', { content: 150 }), col('c', { content: 900 })],
      1000,
    )
    expect(out.widths).toEqual({ a: 530, b: 150, c: 320 })
    expect(out.total).toBe(1000)
  })
  it('changes only the column that was sized: the flexible one takes the difference, the others keep their widths', () => {
    const base = [col('a', { flex: true, min: 120 }), col('b', { content: 150 }), col('c', { content: 200 })]
    const before = layoutWidths(base, 1000).widths
    const after = layoutWidths(
      base
        .map((c) => ({ ...c, saved: c.id === 'flex' ? undefined : before[c.id] }))
        .map((c) => (c.id === 'a' ? { ...c, saved: undefined } : c)),
      1000,
    ).widths
    expect(after).toEqual(before)
    const wider = layoutWidths([base[0], { ...base[1], saved: 250 }, { ...base[2], saved: before.c }], 1000).widths
    expect(wider.b).toBe(250)
    expect(wider.c).toBe(before.c)
    expect(wider.a).toBe(before.a - 100)
    expect(sum(wider)).toBe(1000)
  })
  it('holds a sized column between its least and its most', () => {
    const out = layoutWidths(
      [col('a', { flex: true }), col('b', { content: 150, saved: 5 }), col('c', { content: 150, saved: 5000 })],
      1000,
    )
    expect(out.widths.b).toBe(100)
    expect(out.widths.c).toBe(out.max.c)
    expect(out.max.c).toBe(widthMax(100))
  })
  it('lets the table grow past the room, and scroll, once the flexible column is at its least', () => {
    const out = layoutWidths(
      [col('a', { flex: true, min: 150 }), col('b', { saved: 500 }), col('c', { saved: 400 })],
      800,
    )
    expect(out.widths).toEqual({ a: 150, b: 500, c: 400 })
    expect(out.total).toBe(1050)
  })
  it('squeezes columns the person did not size before it scrolls, never below their least', () => {
    const out = layoutWidths(
      [col('a', { flex: true, min: 200 }), col('b', { content: 300 }), col('c', { content: 300 })],
      600,
    )
    expect(out.widths.a).toBe(200)
    expect(out.widths.b + out.widths.c).toBe(400)
    const tight = layoutWidths(
      [col('a', { flex: true, min: 200 }), col('b', { content: 300 }), col('c', { content: 300 })],
      400,
    )
    expect(tight.widths).toEqual({ a: 200, b: 100, c: 100 })
    expect(tight.total).toBe(400)
  })
  it('keeps a width the person gave the flexible column, and then leaves the room unfilled', () => {
    const out = layoutWidths([col('a', { flex: true, saved: 250 }), col('b', { content: 150 })], 1000)
    expect(out.widths).toEqual({ a: 250, b: 150 })
    expect(out.max.a).toBeGreaterThanOrEqual(1000)
  })
  it('takes a table never measured as its least widths', () => {
    const out = layoutWidths([col('a', { flex: true }), col('b')], 0)
    expect(out.widths).toEqual({ a: 100, b: 100 })
  })
})

describe('least widths in a narrow box', () => {
  const cols = [
    { id: 'a', min: 180, narrowMin: 140 },
    { id: 'b', min: 100, narrowMin: 100 },
  ]
  it('keeps the declared least widths while they fit, narrow or not', () => {
    expect(leastWidths(cols, 300, true)).toEqual({ a: 180, b: 100 })
    expect(leastWidths(cols, 100, false)).toEqual({ a: 180, b: 100 })
  })
  it('takes the narrow ones only in a narrow box where the declared ones do not fit', () => {
    expect(leastWidths(cols, 250, true)).toEqual({ a: 140, b: 100 })
  })
  it('keeps the declared least widths when even the narrow ones would not fit: the table scrolls, nothing is cut', () => {
    expect(leastWidths(cols, 200, true)).toEqual({ a: 180, b: 100 })
  })
})
