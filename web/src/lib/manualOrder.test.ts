import { describe, expect, it } from 'vitest'
import { arrangeBy, MAX_ORDER, mergeOrder, orderable, orderOf, placeBefore, shift } from './manualOrder.ts'

describe('placeBefore and shift', () => {
  it('puts a page before another, or last', () => {
    expect(placeBefore(['a', 'b', 'c'], 'c', 'a')).toEqual(['c', 'a', 'b'])
    expect(placeBefore(['a', 'b', 'c'], 'a', null)).toEqual(['b', 'c', 'a'])
    expect(placeBefore(['a', 'b', 'c'], 'a', 'gone')).toEqual(['b', 'c', 'a'])
    expect(placeBefore(['a', 'b'], 'x', 'b')).toEqual(['a', 'x', 'b'])
  })
  it('moves a page by places and stops at the ends', () => {
    expect(shift(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c'])
    expect(shift(['a', 'b', 'c'], 'b', 1)).toEqual(['a', 'c', 'b'])
    expect(shift(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c'])
    expect(shift(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c'])
    expect(shift(['a', 'b', 'c'], 'x', 1)).toEqual(['a', 'b', 'c'])
  })
})

describe('mergeOrder', () => {
  it('takes the whole of what is shown when nothing was in the order', () => {
    expect(mergeOrder([], ['c', 'a', 'b'])).toEqual(['c', 'a', 'b'])
  })
  it('puts a page of the rest at the top and keeps the others in their places', () => {
    // x and y were put in order; r1..r3 follow them by date.
    expect(mergeOrder(['x', 'y'], ['r3', 'x', 'y', 'r1', 'r2'])).toEqual(['r3', 'x', 'y', 'r1', 'r2'])
  })
  it('leaves the pages of other columns, and ids that are gone, where they are', () => {
    // A board column shows a1 a2; b1 is in another column; gone is no page any more.
    expect(mergeOrder(['a1', 'b1', 'gone', 'a2'], ['a2', 'a1'])).toEqual(['a2', 'b1', 'gone', 'a1'])
  })
  it('takes a page in from another column into the places of the column', () => {
    expect(mergeOrder(['a1', 'a2', 'b1'], ['a1', 'b1', 'a2'])).toEqual(['a1', 'b1', 'a2'])
  })
  it('keeps each id once', () => {
    expect(mergeOrder(['a', 'a', 'b'], ['b', 'a'])).toEqual(['b', 'a'])
  })
  it('holds at most the most, dropping ids that are not shown from the end', () => {
    const old = Array.from({ length: MAX_ORDER }, (_, i) => `o${i}`)
    const out = mergeOrder(old, ['n1', 'o0'])
    expect(out).toHaveLength(MAX_ORDER)
    expect(out?.[0]).toBe('n1')
    expect(out?.at(-1)).toBe('o0')
    expect(out).not.toContain('o999')
    expect(
      mergeOrder(
        [],
        Array.from({ length: MAX_ORDER + 1 }, (_, i) => `n${i}`),
      ),
    ).toBeNull()
  })
})

describe('the rest', () => {
  it('knows when pages can be put in order', () => {
    expect(orderable(null)).toBe(true)
    expect(orderable(MAX_ORDER)).toBe(true)
    expect(orderable(MAX_ORDER + 1)).toBe(false)
  })
  it('reads the order of a view', () => {
    expect(orderOf(null)).toEqual([])
    expect(orderOf({ order: ['a', 'b'] })).toEqual(['a', 'b'])
    expect(orderOf({} as never)).toEqual([])
  })
  it('shows rows in the order of a move, the others after', () => {
    const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }]
    expect(arrangeBy(rows, ['c', 'a']).map((r) => r.id)).toEqual(['c', 'a', 'b'])
    expect(arrangeBy(rows, null)).toEqual(rows)
    expect(arrangeBy(rows, ['gone', 'b']).map((r) => r.id)).toEqual(['b', 'a', 'c'])
  })
})
