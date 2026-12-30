import { expect, it } from 'vitest'
import { isNewerFormat } from './pageFormat'

it('a page is of a newer format when the server says so, or its header has a higher number', () => {
  expect(isNewerFormat(undefined)).toBe(false)
  expect(isNewerFormat({ meta: {} })).toBe(false)
  for (const v of [1, 0, null, '', 'next', [], 'x2'])
    expect(isNewerFormat({ meta: { petalbook_format: v } })).toBe(false)
  for (const v of [2, '3']) expect(isNewerFormat({ meta: { petalbook_format: v } })).toBe(true)
  expect(isNewerFormat({ newerFormat: true, meta: {} })).toBe(true)
})
