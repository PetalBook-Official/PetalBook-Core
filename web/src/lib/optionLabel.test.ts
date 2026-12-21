import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const value = { value: 'a', label: { 'zh-CN': '动画' } }

describe('optionLabel', () => {
  beforeEach(() => {
    vi.resetModules()
    localStorage.clear()
  })
  afterEach(() => localStorage.clear())

  it("is the label of the person's language, else of the default language in effect, else the value", async () => {
    localStorage.setItem('pb.lang', 'en-US')
    expect((await import('./optionLabel')).optionLabel(value)).toBe('a')
    vi.resetModules()
    localStorage.setItem('pb.lang.default', 'zh-CN')
    expect((await import('./optionLabel')).optionLabel(value)).toBe('动画')
    vi.resetModules()
    localStorage.setItem('pb.lang', 'zh-TW')
    expect(
      (await import('./optionLabel')).optionLabel({ value: 'a', label: { 'en-US': 'Anime', 'zh-CN': '动画' } }),
    ).toBe('动画')
  })
})
