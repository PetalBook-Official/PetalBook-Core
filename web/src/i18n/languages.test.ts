import { describe, expect, it } from 'vitest'
import cases from './languages.cases.json'
import registry from './languages.json'
import {
  CONTENT_TAGS,
  LANGUAGE_TAGS,
  LANGUAGES,
  contentOf,
  fallback,
  offered,
  resolveAcceptLanguage,
  resolveLanguage,
} from './languages'

// The Go package engine/locale runs the same cases file (languages.cases.json), so the two read a language alike.
describe('the registry', () => {
  it('is the list the Go registry wrote', () => {
    expect(LANGUAGES).toEqual(registry)
    expect([...LANGUAGE_TAGS]).toEqual(registry.map((l) => l.tag))
    expect([...CONTENT_TAGS]).toEqual(registry.filter((l) => !('contentOf' in l)).map((l) => l.tag))
  })

  it('offers the tags with content, named in themselves', () => {
    expect(offered().map((l) => [l.tag, l.name])).toEqual([
      ['en-US', 'English'],
      ['zh-CN', '简体中文'],
      ['zh-TW', '繁體中文'],
    ])
  })

  it('reads a tag as itself', () => {
    for (const tag of LANGUAGE_TAGS) expect(resolveLanguage(tag)).toBe(tag)
  })

  it('has a content tag for every language, one step away', () => {
    for (const l of LANGUAGES) {
      expect(CONTENT_TAGS).toContain(contentOf(l.tag))
      expect(LANGUAGES.find((c) => c.tag === contentOf(l.tag))?.contentOf).toBeUndefined()
    }
  })
})

describe('resolveLanguage', () => {
  it.each(cases.resolve)('%j is %j', (input, want) => {
    expect(resolveLanguage(input)).toBe(want)
  })

  it('reads nothing that is not a string', () => {
    expect(resolveLanguage(null)).toBe('')
    expect(resolveLanguage(undefined)).toBe('')
    expect(resolveLanguage(5)).toBe('')
  })
})

describe('resolveAcceptLanguage', () => {
  it.each(cases.acceptLanguage)('%j is %j', (input, want) => {
    expect(resolveAcceptLanguage(input)).toBe(want)
  })

  // The cost of a header is capped: its first 4 KiB and its first 32 entries are read.
  it('reads its first 32 entries and its first 4 KiB only', () => {
    const junk = (n: number) => 'xx;q=0.5,'.repeat(n).replace(/,$/, '')
    expect(resolveAcceptLanguage(junk(32) + ',zh-CN')).toBe('')
    expect(resolveAcceptLanguage(junk(31) + ',zh-CN')).toBe('zh-CN')
    expect(resolveAcceptLanguage(','.repeat(32) + 'zh-CN')).toBe('')
    const pad = 'xx;' + 'a=b;'.repeat(1100)
    expect(resolveAcceptLanguage(pad + ',zh-CN')).toBe('')
    expect(resolveAcceptLanguage('zh-CN,' + pad)).toBe('zh-CN')
    expect(resolveAcceptLanguage(' '.repeat(4090) + 'zh-CN;q=0.9,en')).toBe('')
  })
})

describe('contentOf and fallback', () => {
  it.each(cases.contentOf.filter(([tag]) => LANGUAGE_TAGS.includes(tag as never)))(
    'content of %j is %j',
    (tag, want) => {
      expect(contentOf(tag as (typeof LANGUAGE_TAGS)[number])).toBe(want)
    },
  )

  it.each(cases.fallback)('falls back from $tag with default $default', ({ tag, default: def, want }) => {
    expect(fallback(tag, def)).toEqual(want)
  })
})
