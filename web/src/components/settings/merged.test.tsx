// @vitest-environment jsdom
// Blocked people, the groups one administers and the home page's text are parts of Security, Organizations and
// General: their old addresses and the search lead there.
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { FixtureData } from '@/api/fixtures/data/model'
import { shareSpace } from '@/api/fixtures/data/scenes'
import { t } from '@/i18n'
import { th } from '@/i18n/home'
import { tbl } from '@/i18n/blocking'
import { tg } from '@/i18n/groups'
import { addGroup } from '@/testing/adminScene'
import { boot, closeApp } from '@/testing/appScene'
import { click, installDomShims, settle, type } from '@/testing/harness'

beforeEach(() => {
  installDomShims()
  localStorage.clear()
})
afterEach(closeApp)

const here = () => window.location.pathname + window.location.search + window.location.hash
const page = () => document.querySelector('[data-slot="settings-dialog"]')?.textContent ?? ''
const nav = () =>
  [...document.querySelectorAll('[data-slot="settings-dialog"] nav a')].map((a) => a.textContent?.trim() ?? '')
const part = (id: string) => document.getElementById(id)
const go = (to: string) =>
  act(async () => {
    window.history.pushState({}, '', to)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
const hits = () => [...document.querySelectorAll<HTMLElement>('[data-slot="find-hits"] [role="option"]')]
// A hit of a part of that page.
const of = (h: HTMLElement, section: string) => h.dataset.find!.startsWith(`${section}:`)
const search = async (words: string) => {
  const field = () => document.querySelector<HTMLInputElement>('[data-slot="find-field"] input')
  await settle(() => field() !== null, 'the field')
  await type(field()!, words)
}

const administers = (d: FixtureData) => {
  const me = d.auth.users[0]!
  addGroup(d, 'Product', 'local', { members: [me.id], adminIds: [me.id] })
}

describe('the old addresses of the parts', () => {
  it('lead to the page that has the part now, with the query kept', async () => {
    await boot(administers, '/settings/blocked?x=1')
    await settle(() => part('blocked-heading') !== null, 'blocked')
    expect(here()).toBe('/settings/security?x=1#blocked-heading')
    await go('/settings/groups')
    await settle(() => part('my-admin-groups-heading') !== null, 'groups')
    expect(here()).toBe('/settings/organizations#my-admin-groups-heading')
    await go('/settings/home?x=2')
    await settle(() => part('home-heading') !== null, 'home')
    expect(here()).toBe('/settings/general?x=2#home-heading')
    expect(nav()).not.toContain(tbl.section.title)
    expect(nav()).not.toContain(tg.mine.title)
    expect(nav()).not.toContain(th.title)
  }, 30_000)

  it('keep a hash of their own', async () => {
    await boot(() => {}, '/settings/blocked#elsewhere')
    await settle(() => part('blocked-heading') !== null, 'blocked')
    expect(here()).toBe('/settings/security#elsewhere')
  })

  it('take the place of the entry, so that back does not come to them again', async () => {
    await boot(() => {}, '/settings/profile')
    await settle(() => nav().length > 0, 'the list')
    await go('/settings/blocked')
    await settle(() => part('blocked-heading') !== null, 'blocked')
    await act(async () => void window.history.back())
    await settle(() => window.location.pathname === '/settings/profile', 'back')
  })

  it('show the page, not the list, on a phone', async () => {
    const real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      ...real(query),
      matches: query.includes('max-width: 767px'),
    })) as typeof real
    try {
      await boot(() => {}, '/settings/blocked')
      await settle(() => part('blocked-heading') !== null, 'blocked')
      expect(window.location.pathname).toBe('/settings/security')
    } finally {
      window.matchMedia = real
    }
  })

  it('show no part to who may not have it', async () => {
    let space = ''
    await boot((d) => {
      space = shareSpace({ data: d } as never, 'editor').space
    }, '/settings/groups')
    await settle(() => window.location.pathname === '/settings/organizations', 'organizations')
    await settle(() => page().includes(t.settingsUi.sections.organizations), 'the page')
    expect(window.location.hash).toBe('')
    expect(part('my-admin-groups-heading')).toBeNull()
    await go(`/settings/home?space=${space}`)
    await settle(() => window.location.pathname === '/settings/general' && part('space-name-title') !== null, 'general')
    expect(window.location.hash).toBe('')
    expect(part('home-heading')).toBeNull()
  }, 30_000)
})

describe('the search', () => {
  it('finds each part by the name it had as a page, and lands on it', async () => {
    await boot(administers, '/settings/profile')
    for (const [words, section, id] of [
      [tbl.section.title, 'security', 'blocked-heading'],
      [tg.mine.title, 'organizations', 'my-admin-groups-heading'],
      [th.title, 'general', 'home-heading'],
    ] as const) {
      await search(words)
      const found = () => hits().find((h) => of(h, section) && h.textContent?.startsWith(words))
      await settle(() => found() !== undefined, words)
      await click(found())
      await settle(() => part(id) !== null, id)
      expect(window.location.pathname).toBe(`/settings/${section}`)
      await search('')
    }
  }, 60_000)

  it('has nothing of a part the person may not have', async () => {
    let space = ''
    await boot((d) => void (space = shareSpace({ data: d } as never, 'editor').space), '/settings/profile')
    localStorage.setItem('pb.space', space)
    await go(`/settings/general?space=${space}`)
    await settle(() => part('space-name-title') !== null, 'general')
    for (const [words, section] of [
      [tg.mine.title, 'organizations'],
      [th.title, 'general'],
    ] as const) {
      await search(words)
      await settle(() => document.querySelector('[data-slot="find-hits"]') !== null, 'searched')
      expect(hits().filter((h) => of(h, section) && h.textContent?.startsWith(words))).toEqual([])
      await search('')
    }
  }, 30_000)
})
