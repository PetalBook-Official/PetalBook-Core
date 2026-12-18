import { describe, expect, it } from 'vitest'
import { LANGUAGE_TAGS } from '@/i18n/languages'
import { weekStartsOnMonday } from './weekStart'

const info = (firstDay: number) => ({ firstDay })

describe('the first day of the week', () => {
  it('is what the browser says when it has week info (getWeekInfo, or the older weekInfo)', () => {
    expect(weekStartsOnMonday('en-US', () => ({ getWeekInfo: () => info(1) }))).toBe(true)
    expect(weekStartsOnMonday('zh-CN', () => ({ getWeekInfo: () => info(7) }))).toBe(false)
    expect(weekStartsOnMonday('en-GB', () => ({ weekInfo: info(1) }))).toBe(true)
    expect(weekStartsOnMonday('zh-TW', () => ({ weekInfo: info(7) }))).toBe(false)
  })

  it('is the table when the browser has none (Firefox) or throws', () => {
    const none = () => ({})
    expect(Object.fromEntries(LANGUAGE_TAGS.map((t) => [t, weekStartsOnMonday(t, none)]))).toEqual({
      'en-US': false,
      'en-GB': true,
      'zh-CN': true,
      'zh-TW': false,
      'zh-HK': false,
      'zh-SG': false,
    })
    expect(
      weekStartsOnMonday('en-GB', () => {
        throw new RangeError('no')
      }),
    ).toBe(true)
  })

  it("agrees with this browser for every registry tag (the table is CLDR's)", () => {
    for (const t of LANGUAGE_TAGS) {
      const l = new Intl.Locale(t) as { getWeekInfo?: () => { firstDay: number } }
      if (l.getWeekInfo) expect(weekStartsOnMonday(t, () => ({}))).toBe(l.getWeekInfo().firstDay === 1)
    }
  })
})
