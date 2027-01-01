// @vitest-environment jsdom
// The search of the settings and of the administration, over the whole app.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { at, boot, closeApp } from '@/testing/appScene'
import { click, installDomShims, press, settle, type } from '@/testing/harness'
import { tfd } from '@/i18n/find'

beforeEach(installDomShims)
afterEach(closeApp)

const field = () => document.querySelector<HTMLInputElement>('[data-slot="find-field"] input')
const hits = () => [...document.querySelectorAll<HTMLElement>('[data-slot="find-hits"] [role="option"]')]
const hit = (id: string) => hits().find((h) => h.dataset.find === id)
const status = () => document.querySelector('[data-slot="find-field"] [role="status"]')!.textContent
const marked = () => document.querySelector<HTMLElement>('[data-spot="on"]')
const list = () => field()!.closest('aside')!.querySelector('nav')!

async function search(words: string) {
  await settle(() => field() !== null, 'the field')
  await type(field()!, words)
}

describe('the search of the settings', () => {
  it('finds a setting by either language, opens its page and marks it, and gives the list back', async () => {
    await boot(() => {}, '/settings/profile')
    await search('页面宽度')
    await settle(() => hits().length > 0, 'the hits')
    expect(list().classList).toContain('invisible')
    expect(status()).toBe(tfd.count(hits().length))
    expect(hits()[0]!.getAttribute('aria-selected')).toBe('true')
    expect(field()!.getAttribute('aria-activedescendant')).toBe(hits()[0]!.id)
    await press(field()!, 'Enter')
    await settle(() => marked() !== null, 'the mark')
    expect(at()).toBe('/settings/preferences')
    expect(marked()!.dataset.slot).toBe('settings-row')
    // The first Escape empties the field, and the settings stay.
    await press(field()!, 'Escape')
    expect(field()!.value).toBe('')
    expect(hits()).toEqual([])
    expect(list().classList).not.toContain('invisible')
    expect(at()).toBe('/settings/preferences')
    await press(field()!, 'Escape')
    await settle(() => !at().startsWith('/settings'), 'closed')
  })

  it('moves among the hits by the arrows, and finds by the words people use', async () => {
    await boot(() => {}, '/settings/profile')
    await search('通行密钥')
    await settle(() => hit('security') !== undefined, 'security')
    await search('2FA')
    await settle(() => hit('security') !== undefined, 'security')
    await search('a')
    await settle(() => hits().length > 2, 'many')
    await press(field()!, 'ArrowDown')
    expect(hits()[1]!.getAttribute('aria-selected')).toBe('true')
    await press(field()!, 'ArrowUp')
    await press(field()!, 'ArrowUp')
    expect(hits().at(-1)!.getAttribute('aria-selected')).toBe('true')
  })

  it('says so when nothing is found, and has a button that empties the field', async () => {
    await boot(() => {}, '/settings/profile')
    await search('zzzz')
    await settle(() => status() === tfd.none, 'none')
    expect(document.querySelector('[data-slot="find-hits"]')!.textContent).toBe(tfd.none)
    await click(document.querySelector('[data-slot="find-clear"]'))
    expect(field()!.value).toBe('')
    expect(document.activeElement).toBe(field())
  })

  it('does not find what the person may not see', async () => {
    await boot(() => {}, '/settings/profile')
    await search('团体')
    await settle(() => status() !== '', 'searched')
    expect(hit('groups')).toBeUndefined()
  })

  it('stands at the top of the list on a phone', async () => {
    const real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      ...real(query),
      matches: query.includes('max-width: 767px'),
    })) as typeof real
    try {
      await boot(() => {}, '/settings')
      await search('页面宽度')
      await settle(() => hits().length > 0, 'the hits')
      expect(document.querySelector('[data-slot="settings-list"] nav')!.classList).toContain('hidden')
      await click(hits()[0])
      await settle(() => marked() !== null, 'the mark')
      expect(at()).toBe('/settings/preferences')
    } finally {
      window.matchMedia = real
    }
  })

  it('has one row with the ground: the one that was chosen', async () => {
    await boot(() => {}, '/settings/profile')
    await search('号')
    await settle(() => hits().length > 2, 'the hits')
    await click(hits()[2])
    expect(hits().map((h) => h.getAttribute('aria-selected'))).toEqual(hits().map((_, i) => String(i === 2)))
    expect(hits().filter((h) => h.classList.contains('bg-muted'))).toEqual([hits()[2]])
  })
})

describe('the search of the administration', () => {
  it.each([
    ['sessions.idleDays', '会话闲置失效天数'],
    ['signin.maxFailures', '每个用户名的失败上限'],
  ])('still finds %s by what it was called before', async (key, before) => {
    await boot(() => {}, '/admin')
    await search(before)
    await settle(() => hit(`setting:${key}`) !== undefined, 'the setting')
  })

  it('finds a tab and a setting of the scope, and marks the setting', async () => {
    await boot(() => {}, '/admin')
    await search('邀请')
    await settle(() => hit('users/invites') !== undefined, 'the tab')
    await search('quota.people')
    await settle(() => hit('setting:quota.people') !== undefined, 'the setting')
    await click(hit('setting:quota.people'))
    await settle(() => marked() !== null, 'the mark')
    expect(at()).toBe('/admin/tenants/settings')
    expect(marked()!.dataset.key).toBe('quota.people')
  })
})
