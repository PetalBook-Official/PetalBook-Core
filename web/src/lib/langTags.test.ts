import { describe, expect, it } from 'vitest'
import { canonicalTag, matchTag } from './langTags'

describe('canonicalTag', () => {
  it('reads a loose or old tag as the full one', () => {
    for (const [loose, full] of [
      ['zh', 'zh-CN'],
      ['zh-Hans', 'zh-CN'],
      ['zh-hant', 'zh-TW'],
      ['zh-Hant-TW', 'zh-TW'],
      ['zh-Hant-HK', 'zh-HK'],
      [' en ', 'en-US'],
      ['ja', 'ja-JP'],
      ['pt', 'pt-BR'],
      ['yue-Hant', 'yue-HK'],
    ])
      expect(canonicalTag(loose), loose).toBe(full)
  })
  it('writes a full tag in canonical case and keeps any other valid tag as written', () => {
    expect(canonicalTag('ZH-cn')).toBe('zh-CN')
    expect(canonicalTag('pt-br')).toBe('pt-BR')
    expect(canonicalTag('en-GB')).toBe('en-GB')
    expect(canonicalTag('sw')).toBe('sw')
    expect(canonicalTag('sr-Latn')).toBe('sr-Latn')
  })
  it('refuses what is not a tag, or whose language is not a registered one', () => {
    for (const bad of ['', 'cn', 'english', 'zh_CN', 'und', 'x-foo', 'en-', '中文', 'zh Hans', 'a'.repeat(40)])
      expect(canonicalTag(bad), bad).toBeNull()
  })
})

describe('matchTag', () => {
  const have = ['zh-CN', 'zh-TW', 'en-US', 'pt-BR', 'ja-JP']
  it("matches a reader's language: the tag, the same script, the same language", () => {
    expect(matchTag('zh-CN', have)).toBe('zh-CN')
    expect(matchTag('zh-SG', have)).toBe('zh-CN')
    expect(matchTag('zh-HK', have)).toBe('zh-TW')
    expect(matchTag('zh-MO', have)).toBe('zh-TW')
    expect(matchTag('en-GB', have)).toBe('en-US')
    expect(matchTag('ja-JP', have)).toBe('ja-JP')
    expect(matchTag('pt', have)).toBe('pt-BR')
    expect(matchTag('pt-PT', have)).toBe('pt-BR')
  })
  it('prefers the exact tag and the registry order among equals', () => {
    expect(matchTag('zh-HK', ['zh-CN', 'zh-TW', 'zh-HK'])).toBe('zh-HK')
    expect(matchTag('zh-MO', ['zh-HK', 'zh-TW'])).toBe('zh-TW')
  })
  it('finds another script of the language when there is no better, and none for another language', () => {
    expect(matchTag('zh-TW', ['zh-CN', 'en-US'])).toBe('zh-CN')
    expect(matchTag('fr-FR', have)).toBeNull()
    expect(matchTag('', have)).toBeNull()
    expect(matchTag('en', [])).toBeNull()
  })
})
