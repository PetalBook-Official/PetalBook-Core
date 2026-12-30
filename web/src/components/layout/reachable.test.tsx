// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { emptySpace, type FixtureData } from '@/api/fixtures/data/model'
import { addFolders } from '@/api/fixtures/data/scenes'
import { forgetPlaces } from '@/lib/navPlaces'
import { t } from '@/i18n'
import { tfb } from '@/i18n/feedback'
import { tmo } from '@/i18n/moderation'
import { to } from '@/i18n/onboard'
import { onButton } from '@/i18n/menuWords'
import { byLabel, click, installDomShims, settle } from '@/testing/harness'
import { barShown, entry, openApp, setWidth, where, type PhoneApp } from '@/testing/phoneApp'

// A phone app has no drawer, so whatever the sidebar leads to is reached without it: from the bar, Home and "Me".

beforeAll(installDomShims)

let app: PhoneApp | undefined
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  await app?.close()
  app = undefined
})

const links = (sel: string) =>
  [...document.querySelectorAll<HTMLAnchorElement>(`${sel} a[href]`)].map((a) => a.getAttribute('href')!)
const me = () => document.querySelector<HTMLElement>('[data-slot="me-page"]')
const rowsOf = (el: Element | null) =>
  [...(el?.querySelectorAll('button, a') ?? [])].map((e) => e.querySelector('span span')?.textContent ?? e.textContent)
const openMe = async () => {
  await barShown()
  await click(entry('me'))
  await settle(() => me() !== null, 'me')
}
const items = () => [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent)

const scene = (d: FixtureData) => {
  addFolders(d, 14, { each: 0 })
  d.spaces.push(emptySpace({ id: '01FSRESEAR', name: 'Research' }))
}

describe('on a phone', () => {
  it('has on Home every place that the drawer lists', async () => {
    app = await openApp((fx) => `/s/${fx.data.spaces[0].info.id}/`, { data: scene })
    await barShown()
    await settle(() => links('[data-slot="home-places"]').some((h) => h.endsWith('/folders')), 'the places')
    // (The recent pages beside the first of them.)
    const have = links('[data-slot="home"]')
    // Home's bar has the space's capsule where the drawer's button is on other pages.
    await app.close()
    app = await openApp((fx) => `/s/${fx.data.spaces[0].info.id}/recent`, { data: scene })
    await settle(() => document.querySelector(`[aria-label="${t.nav.toggleSidebar}"]`) !== null, 'the toggle')
    await click(byLabel(t.nav.toggleSidebar))
    await settle(() => document.querySelector('[data-mobile="true"] [role="tree"]') !== null, 'the drawer')
    await settle(() => links('[data-mobile="true"]').some((h) => h.endsWith('/tags')), 'its tags')
    const drawer = document.querySelector('[data-mobile="true"]')!
    // What the bar has is not in the drawer a second time.
    expect(drawer.querySelector(`[aria-label="${t.nav.search}"]`)).toBeNull()
    expect(drawer.textContent).not.toContain(t.nav.quickNote)
    expect(drawer.querySelector('[data-slot="sidebar-footer"]')).toBeNull()
    const base = `/s/${app.space}`
    // A folder, a tag and a page of the tree are each on the page of their kind, which is among the places; a favorite is on
    // Home itself, the space's own home is the bar's first entry, and an import is on "Me".
    const inside = new RegExp(`^${base}/(f/.+|t/.+|p/.+|import.*)$`)
    const wanted = links('[data-mobile="true"]').filter((h) => !inside.test(h) && h !== `${base}/`)
    expect(wanted.length).toBeGreaterThan(5)
    expect(wanted.filter((h) => !have.includes(h))).toEqual([])
  })

  it('has on "Me" the person, the spaces and the foot of the sidebar', async () => {
    app = await openApp((fx) => `/s/${fx.data.spaces[0].info.id}/`, { data: scene })
    await openMe()
    await settle(() => (me()!.textContent ?? '').includes(onButton(tfb.menu)), 'the feedback')
    const words = me()!.textContent!
    for (const w of [
      'Research',
      t.spaces.allSpaces,
      onButton(t.spaces.new),
      t.userMenu.settings,
      onButton(t.nav.import),
      t.userMenu.admin,
      to.help.tour,
      to.help.repo,
      to.help.admin,
      onButton(tfb.menu),
      tmo.rules.title,
      t.theme.dark,
      t.userMenu.signOut,
    ])
      expect(words, w).toContain(w)
    // What the switcher does with the space in use.
    await click(document.querySelector(`[data-slot="me-page"] button[aria-label^="${t.spaces.current}"]`))
    await settle(() => items().length > 0, 'the menu of the space')
    expect(items()).toEqual([t.spaces.rename, t.spaces.settings])
  })

  it('has no top bar on "Me", and its name for a screen reader', async () => {
    app = await openApp((fx) => `/s/${fx.data.spaces[0].info.id}/`, { data: scene })
    await openMe()
    expect(document.querySelector('header[data-fold]')).toBeNull()
    expect([...document.querySelectorAll('h1')].map((h) => h.className)).toEqual(['sr-only'])
  })

  it('opens the settings over "Me", and another space from it', async () => {
    app = await openApp((fx) => `/s/${fx.data.spaces[0].info.id}/`, { data: scene })
    await openMe()
    const row = (w: string) => [...me()!.querySelectorAll('button, a')].find((e) => e.textContent?.includes(w))
    await click(row('Research'))
    await settle(() => where() === '/s/01FSRESEAR/', 'the other space')
    await click(entry('me'))
    await settle(() => me() !== null, 'me again')
    await click(row(t.userMenu.settings))
    await settle(() => where() === '/settings', 'the list of the settings')
  })

  it('has no person, sign-out or administration on "Me" without accounts, and says so by leaving them out', async () => {
    app = await openApp((fx) => `/s/${fx.data.spaces[0].info.id}/`, { mode: 'single', local: true })
    await openMe()
    const words = rowsOf(me()).join('\n')
    for (const w of [t.userMenu.signOut, t.userMenu.admin, t.spaces.allSpaces]) expect(words).not.toContain(w)
    for (const w of [t.userMenu.settings, to.help.tour, t.theme.dark, onButton(t.spaces.new)])
      expect(words).toContain(w)
    await click(document.querySelector(`[data-slot="me-page"] button[aria-label^="${t.spaces.current}"]`))
    await settle(() => items().length > 0, 'the menu of the space')
    expect(items()).toContain(t.spaces.removeFromApp)
  })
})

describe('on a wider page', () => {
  it('has the sidebar as it was, no places on Home, and no "Me"', async () => {
    app = await openApp('/me', { width: 1280, data: scene })
    await settle(() => document.querySelector('[data-slot="home"]') !== null, 'home in place of Me')
    expect(document.querySelector('[data-slot="home-places"]')).toBeNull()
    expect(document.body.textContent).toContain(t.nav.quickNote)
    expect(byLabel(t.nav.search)).not.toBeNull()
    expect(document.querySelector('[data-slot="sidebar-footer"]')).not.toBeNull()
    // There is no "?" of its own: what it held is in the account menu.
    expect(document.querySelector(`[data-slot="sidebar-footer"] button[aria-label="${to.help.label}"]`)).toBeNull()
    expect(document.querySelector('[data-slot="bell"]')).not.toBeNull()
    await act(async () => setWidth(390))
    expect(document.querySelector('[data-slot="home-places"]')).not.toBeNull()
  })
})
