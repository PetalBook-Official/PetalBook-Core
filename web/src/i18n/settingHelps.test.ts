import { describe, expect, it } from 'vitest'
import { tenantsEn } from './tenants/en-US'
import { tenantsZhCN } from './tenants/zh-CN'
import { tenantsZhTW } from './tenants/zh-TW'

// What a setting says of itself is read on a phone too: about two sentences, and three lines there.
const width = (s: string) => [...s].reduce((n, c) => n + (c > '\u00ff' ? 1 : 0.5), 0)

describe('the explanation of a setting', () => {
  it.each([
    ['zh-CN', tenantsZhCN.settings.helps, 72, 2, /。/g],
    ['zh-TW', tenantsZhTW.settings.helps, 72, 2, /。/g],
    ['en-US', tenantsEn.settings.helps, 92, 3, /[.?](?= |$)/g],
  ] as const)('is short in %s', (_name, helps, most, sentences, end) => {
    const long = Object.entries(helps as Record<string, string>)
      .filter(([, text]) => width(text) > most || (text.match(end)?.length ?? 0) > sentences)
      .map(([key, text]) => `${key} (${width(text)}): ${text}`)
    expect(long).toEqual([])
  })
})
