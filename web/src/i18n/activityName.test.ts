import { describe, expect, it } from 'vitest'
import { NAV_ENTRIES } from '@/lib/navEntries'
import { notifyEn } from './notify/en-US.ts'
import { navEn } from './nav/en-US.ts'

// In English the place is "Activity" everywhere: in the bar of a phone, where a longer word reaches into the next entry,
// at the bell and as the title of the page. What the system or the browser shows is a notification.
describe('the name of Activity', () => {
  it('is one word in every place', () => {
    expect(NAV_ENTRIES.find((e) => e.id === 'notifications')!.label).toEqual({
      'en-US': 'Activity',
      'zh-CN': '通知',
      'zh-TW': '通知',
    })
    expect([notifyEn.title, notifyEn.bell.label]).toEqual(['Activity', 'Activity'])
    const page = Object.entries(notifyEn).filter(([part]) => !['app', 'browser', 'push', 'items'].includes(part))
    const words = (v: unknown): string[] =>
      typeof v === 'string'
        ? [v]
        : typeof v === 'function'
          ? [String(v(2))]
          : v && typeof v === 'object'
            ? Object.values(v).flatMap(words)
            : []
    expect([...page.flatMap(([, v]) => words(v)), ...words(navEn)].filter((w) => /notification/i.test(w))).toEqual([])
  })
})
