import { describe, expect, it } from 'vitest'
import { offered } from '@/i18n/languages'
import { activeEntry, isNavId, NAV_ENTRIES, NAV_ICONS } from './navEntries'

describe('the entries of the bar', () => {
  it('are five, in the order of the apps', () => {
    expect(NAV_ENTRIES.map((e) => e.id)).toEqual(['home', 'search', 'new', 'notifications', 'me'])
    expect(new Set(NAV_ENTRIES.map((e) => e.order)).size).toBe(5)
  })

  it('each lead to a place or do something, and have an icon and words for every platform and language', () => {
    for (const e of NAV_ENTRIES) {
      expect([e.path, e.action].filter(Boolean), e.id).toHaveLength(1)
      expect(NAV_ICONS[e.icon.web], e.id).toBeDefined()
      expect(e.icon.ios && e.icon.android, e.id).toBeTruthy()
      for (const l of offered()) expect(e.label[l.tag as 'en-US'], `${e.id} ${l.tag}`).toBeTruthy()
    }
  })

  it('know their own ids', () => {
    expect(isNavId('me')).toBe(true)
    expect(isNavId('calendar')).toBe(false)
  })
})

describe('the entry an address belongs to', () => {
  it.each([
    ['/', 'home'],
    ['/s/x/', 'home'],
    ['/s/x/p/search', 'home'],
    ['/s/x/f/search', 'home'],
    ['/s/x/recent', 'home'],
    ['/todos', 'home'],
    ['/drop', 'home'],
    ['/spaces', 'home'],
    ['/s/x/search', 'search'],
    ['/notifications', 'notifications'],
    ['/me', 'me'],
    ['/menu', 'home'],
    ['/settings', 'me'],
    ['/settings/profile', 'me'],
    ['/admin', 'me'],
    ['/admin/users/list', 'me'],
  ])('%s: %s', (path, id) => expect(activeEntry(path)).toBe(id))
})
