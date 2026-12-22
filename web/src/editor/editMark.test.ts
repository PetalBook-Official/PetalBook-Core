import { describe, expect, it } from 'vitest'
import { contains, formatMark, markOfVersion, mergeMarks, newEditorId, parseMark } from './editMark'

describe('the mark of a text', () => {
  it('is written and read back, the editor of the text first', () => {
    const mark = [
      { id: 'k3f9x2ab', n: 57 },
      { id: 'zz', n: 0 },
    ]
    expect(formatMark(mark)).toBe('k3f9x2ab-1l_zz-0')
    expect(parseMark('k3f9x2ab-1l_zz-0')).toEqual(mark)
    expect(markOfVersion('vQ_-x.k3f9x2ab-1l_zz-0')).toEqual(mark)
  })

  it('contains a text of the same editor taken at the same edit or an earlier one, and nothing else', () => {
    const server = parseMark('b-3_a-5')
    expect(contains(server, parseMark('a-5'))).toBe(true)
    expect(contains(server, parseMark('a-4_c-9'))).toBe(true)
    expect(contains(server, parseMark('a-6'))).toBe(false)
    expect(contains(server, parseMark('c-1_a-1'))).toBe(false)
  })

  it('proves nothing when there is none, or when it does not read', () => {
    const own = parseMark('a-1')
    for (const v of [undefined, 'v1', 'v1.', 'v1.A-1', 'v1.a', 'v1.a-', 'v1.a-1_', 'v1.a-1_b', 'v1.a--1', 'v1.a-1.b-2'])
      expect(contains(markOfVersion(v), own), String(v)).toBe(false)
    for (const v of [undefined, '', 'a', 'a-1 ', 7 as unknown as string])
      expect(contains(own, parseMark(v)), String(v)).toBe(false)
  })

  it('merged: each editor once with its latest edit, the first ones first', () => {
    expect(formatMark(mergeMarks(parseMark('a-2_b-1'), parseMark('b-4_c-1'), parseMark('a-1')))).toBe('a-2_b-4_c-1')
  })

  it('with too many, keeps the latest editors of both texts', () => {
    const long = (c: string) => Array.from({ length: 8 }, (_, i) => ({ id: `${c}${i}`, n: 1 }))
    expect(mergeMarks(long('a'), long('b')).map((e) => e.id)).toEqual(['a0', 'b0', 'a1', 'b1', 'a2', 'b2', 'a3', 'b3'])
  })

  it('stays short: the ones at the end go, and what the server takes is never exceeded', () => {
    const many = Array.from({ length: 12 }, () => ({ id: newEditorId(), n: Number.MAX_SAFE_INTEGER }))
    const merged = mergeMarks(many.slice(0, 1), many.slice(1))
    expect(merged).toEqual(many.slice(0, 8))
    expect(formatMark(merged)).toMatch(/^[a-z0-9_-]{1,200}$/)
  })
})
