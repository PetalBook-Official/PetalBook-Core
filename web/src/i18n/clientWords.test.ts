import { describe, expect, it } from 'vitest'
import { clientsEn } from './clients/en-US'
import { clientsZhCN } from './clients/zh-CN'
import { usageOverviewEn } from './usageOverview/en-US'
import { usageOverviewZhCN } from './usageOverview/zh-CN'

// No text shown in the app speaks of a browser, since the same page runs in the apps: a use through the web is "Web"
// (「网页端」), one's own device or program is "this device" or "client".

// Every text of a set of words, the made ones with a number and with a word.
function tryMake(make: (n: number) => unknown, n: number): unknown {
  // A word that is made from a name has no count.
  try {
    return make(n)
  } catch {
    return ''
  }
}
function texts(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (typeof value === 'function') {
    const make = value as (...args: unknown[]) => unknown
    // A count of one and of more: some words take the number as a number, some as its text.
    return [
      ...texts(make('x', 'x', 'x')),
      ...(value.length === 1 ? [...texts(tryMake(make, 1)), ...texts(tryMake(make, 2))] : []),
    ]
  }
  return value && typeof value === 'object' ? Object.values(value).flatMap(texts) : []
}

describe('the words about clients and their usage', () => {
  it.each(Object.entries({ clientsEn, clientsZhCN, usageOverviewEn, usageOverviewZhCN }))(
    '%s speaks of no browser',
    (_, words) => {
      const all = texts(words)
      expect(all.length).toBeGreaterThan(10)
      expect(all.filter((t) => /browser|浏览器/i.test(t))).toEqual([])
    },
  )
})
