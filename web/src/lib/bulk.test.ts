import { describe, expect, it } from 'vitest'
import { ApiError } from '@/api/client'
import type { PageType } from '@/api/types'
import { fieldChoices, parseTags, refusedPagesOf, tagsProblem } from './bulk'

const TYPE: PageType = {
  name: 'task',
  title: '任务',
  rev: 'r',
  fields: [
    { key: 'status', title: '状态', kind: 'select', options: ['todo', 'done'] },
    { key: 'title', title: '', kind: 'text' },
    { key: 'note', title: '', kind: 'text' },
  ],
}

describe('fieldChoices', () => {
  it('lists the type properties in their order, then the header fields, once each', () => {
    const keys = fieldChoices(TYPE).map((c) => `${c.header ? 'h' : 'p'}:${c.key}`)
    expect(keys).toEqual(['p:status', 'p:note', 'h:title', 'h:subtitle', 'h:source', 'h:created', 'h:icon', 'h:color'])
    expect(fieldChoices(TYPE)[0].options).toEqual(['todo', 'done'])
  })
  it('has only the header fields without a type, or with one that cannot be used', () => {
    expect(fieldChoices(undefined).every((c) => c.header)).toBe(true)
    expect(fieldChoices({ ...TYPE, error: 'bad' }).every((c) => c.header)).toBe(true)
  })
  it('never offers the id, the type or the tags', () => {
    const keys = fieldChoices(TYPE).map((c) => c.key)
    for (const k of ['id', 'type', 'tags']) expect(keys).not.toContain(k)
  })
})

describe('parseTags', () => {
  it('splits on commas and new lines, trims and keeps each once', () => {
    expect(parseTags(' a, b，a\n c ,, ')).toEqual(['a', 'b', 'c'])
    expect(parseTags('   ')).toEqual([])
  })
})

describe('tagsProblem', () => {
  it('wants a tag, at most 20 in each list, and none in both', () => {
    expect(tagsProblem([], [])).toEqual({ kind: 'none' })
    expect(tagsProblem(['a'], [])).toBeNull()
    expect(tagsProblem([], ['a'])).toBeNull()
    expect(
      tagsProblem(
        Array.from({ length: 21 }, (_, i) => `t${i}`),
        [],
      ),
    ).toEqual({ kind: 'many' })
    expect(
      tagsProblem(
        Array.from({ length: 20 }, (_, i) => `t${i}`),
        ['x'],
      ),
    ).toBeNull()
    expect(tagsProblem(['a', 'b'], ['b'])).toEqual({ kind: 'both', tag: 'b' })
  })
})

describe('refusedPagesOf', () => {
  it('reads the pages of a 422', () => {
    const e = new ApiError(422, 'invalid', 'x', undefined, undefined, undefined, undefined, {
      error: 'invalid',
      pages: [{ id: 'A', reason: 'no' }, { id: 3 }, null],
    })
    expect(refusedPagesOf(e)).toEqual([{ id: 'A', reason: 'no' }])
  })
  it('is empty for any other answer', () => {
    expect(
      refusedPagesOf(new ApiError(400, 'invalid', 'x', undefined, undefined, undefined, undefined, { pages: [] })),
    ).toEqual([])
    expect(refusedPagesOf(new Error('x'))).toEqual([])
    expect(refusedPagesOf(null)).toEqual([])
  })
})
