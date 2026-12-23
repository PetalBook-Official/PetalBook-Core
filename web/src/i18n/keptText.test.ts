import { describe, expect, it } from 'vitest'
import { en } from './en-US'
import { templatesEn } from './templates/en-US'
import { templatesZhCN } from './templates/zh-CN'
import { zhCN } from './zh-CN'

// The same words are read in the app and in a browser: what is said of a text kept here speaks of the device.

const words = (v: unknown): string[] =>
  typeof v === 'string'
    ? [v]
    : typeof v === 'function'
      ? [String(v)]
      : Object.values((v ?? {}) as Record<string, unknown>).flatMap(words)

describe('the words about texts kept on the device', () => {
  it.each([
    ['zh-CN', zhCN, templatesZhCN],
    ['en-US', en, templatesEn],
  ])('%s names no browser', (_, t, templates) => {
    const all = words([t.editor, t.conflict, t.modes, t.local, t.remote, templates])
    expect(all.length).toBeGreaterThan(100)
    expect(all.filter((x) => /浏览器|browser/i.test(x))).toEqual([])
  })
})
