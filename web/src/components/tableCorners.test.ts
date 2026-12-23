import { expect, it } from 'vitest'

const sources = import.meta.glob<string>('/src/**/*.tsx', { query: '?raw', import: 'default', eager: true })

// A table whose borders are collapsed draws square corners whatever its radius says: the frame belongs to a box around it.
it('no table with collapsed borders has a radius of its own', () => {
  const square = Object.entries(sources).flatMap(([file, text]) =>
    (text.match(/<table\b[^>]*>/g) ?? [])
      .filter((t) => t.includes('border-collapse') && t.includes('rounded'))
      .map(() => file),
  )
  expect(square).toEqual([])
})
