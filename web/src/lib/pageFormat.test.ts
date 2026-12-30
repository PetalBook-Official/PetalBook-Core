import { expect, it } from 'vitest'
import cases from '../../../engine/page/testdata/formats.json'
import { isNewerFormat } from './pageFormat'

// The cases the engine is tested with (engine/page/testdata/formats.json).
it.each(cases as { yaml: string; value?: unknown; newer: boolean }[])(
  'reads $yaml as the engine does',
  ({ value, newer }) => {
    expect(isNewerFormat({ meta: { petalbook_format: value } })).toBe(newer)
  },
)

it('takes the word of the server', () => {
  expect(isNewerFormat(undefined)).toBe(false)
  expect(isNewerFormat({ meta: {} })).toBe(false)
  expect(isNewerFormat({ newerFormat: true, meta: {} })).toBe(true)
})
