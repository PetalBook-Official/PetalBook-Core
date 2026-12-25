// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetPlaces } from '@/lib/navPlaces'
import { t } from '@/i18n'
import { click, installDomShims, settle } from '@/testing/harness'
import { openApp, where, type PhoneApp } from '@/testing/phoneApp'
import type { FixtureData } from '@/api/fixtures/data/model'
import { tnav } from '@/i18n/nav'
import { navLabel } from '@/lib/navEntries'
import type { FixtureServer } from '@/api/fixtures/server'

// What a phone's document has in its bar and in its "…" menu: no path anywhere, the folder as one item, Search and New,
// and the star in the bar.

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

const deep = (fx: FixtureServer) =>
  [...fx.data.spaces[0].pages].sort((a, b) => b.folder.split('/').length - a.folder.split('/').length)[0]
const base = (fx: FixtureServer) => `/s/${fx.data.spaces[0].info.id}`
async function openMenu(width?: number, data?: (d: FixtureData) => void) {
  app = await openApp((fx) => `${base(fx)}/p/${deep(fx).id}`, { width, data })
  await settle(() => document.querySelector('.pb-title') !== null, 'the page')
  await click(document.querySelector(`header button[aria-label="${t.editor.more}"]`))
  await settle(() => document.querySelector('[role="option"]') !== null, 'the menu')
}

const rows = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')]
const names = () => rows().map((r) => r.textContent)

describe('the folder in the page’s menu', () => {
  it('is one item, the first on a phone, and there is no path', async () => {
    await openMenu()
    expect(names()[0]).toBe(t.pageMenu.goToFolder)
    expect(document.querySelector(`nav[aria-label="${t.manage.trail}"]`)).toBeNull()
    await click(rows()[0]!)
    const folder = deep(app!.fx).folder.split('/').map(encodeURIComponent).join('/')
    await settle(() => where() === `${base(app!.fx)}/f/${folder}`, 'the folder')
  })

  it('is not there from 768 px, where the bar has the path', async () => {
    await openMenu(1024)
    expect(names()).not.toContain(t.pageMenu.goToFolder)
    expect(document.querySelector(`header nav[aria-label="${t.manage.trail}"]`)).not.toBeNull()
  })
})

describe('the star of a document on a phone', () => {
  const star = () => document.querySelector<HTMLElement>('header [data-slot="favorite-star"]')!

  it('is in the bar at every step, and what is used less leaves before it', async () => {
    await openMenu()
    expect(star().className).not.toMatch(/fold-\d:hidden/)
    const button = (label: string) => document.querySelector(`header button[aria-label="${label}"]`)!.className
    expect(button(t.history.open)).toContain('fold-2:hidden')
    expect(button(t.pageLinks.backlinksOpen)).toContain('fold-2:hidden')
    expect(button(t.editor.saveVersion)).toContain('fold-4:hidden')
    expect(names()).not.toContain(t.fav.addPage)
  })

  it('adds the page and takes it off, and says which it is', async () => {
    await openMenu()
    const was = star().getAttribute('aria-pressed')
    await click(star())
    await settle(() => star().getAttribute('aria-pressed') !== was, 'the change')
    expect(star().querySelector('svg')!.getAttribute('class')).toContain('transition-')
  })
})

describe('Search and New in the page’s menu', () => {
  it('come right after the folder on a phone, which has no bar at the bottom of a document', async () => {
    await openMenu()
    expect(
      rows()
        .slice(1, 4)
        .map((r) => r.textContent),
    ).toEqual([navLabel('search'), t.manage.newPage, t.nav.quickNote])
    await click(rows()[1]!)
    await settle(
      () => document.querySelector('[data-slot="search-dialog"], input[type="search"], [role="combobox"]') !== null,
      'the search',
    )
  })

  it('open the quick note', async () => {
    await openMenu()
    await click(rows()[3]!)
    await settle(
      () => (document.querySelector('[role="dialog"]')?.textContent ?? '').includes(t.nav.quickNote),
      'the note',
    )
  })

  it('dim New, and say why, where the space can only be read', async () => {
    await openMenu(undefined, (d) => Object.assign(d.spaces[0].info, { role: 'viewer', permissions: ['read'] }))
    for (const row of rows().slice(2, 4)) {
      expect(row.getAttribute('aria-disabled')).toBe('true')
      expect(row.textContent).toContain(tnav.readOnly)
    }
    expect(rows()[1]!.getAttribute('aria-disabled')).toBeNull()
  })

  it('are not there from 768 px', async () => {
    await openMenu(1024)
    expect(names()).not.toContain(t.nav.quickNote)
    expect(names()).not.toContain(t.manage.newPage)
  })
})
