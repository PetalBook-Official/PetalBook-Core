// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetPlaces } from '@/lib/navPlaces'
import { t } from '@/i18n'
import { click, installDomShims, press, settle } from '@/testing/harness'
import { openApp, where, type PhoneApp } from '@/testing/phoneApp'
import type { FixtureData } from '@/api/fixtures/data/model'
import { tnav } from '@/i18n/nav'
import { navLabel } from '@/lib/navEntries'
import type { FixtureServer } from '@/api/fixtures/server'

// The path of a document, which a phone's bar no longer has, is at the head of the page's "…" menu.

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
const header = () => document.querySelector('[data-slot="action-menu-header"]')
async function openMenu(width?: number, data?: (d: FixtureData) => void) {
  app = await openApp((fx) => `${base(fx)}/p/${deep(fx).id}`, { width, data })
  await settle(() => document.querySelector('.pb-title') !== null, 'the page')
  await click(document.querySelector(`header button[aria-label="${t.editor.more}"]`))
  await settle(() => document.querySelector('[role="option"]') !== null, 'the menu')
}

describe('the path in the page’s menu', () => {
  it('is all there on a phone, each part a link', async () => {
    await openMenu()
    const parts = deep(app!.fx).folder.split('/')
    const links = [...header()!.querySelectorAll('a')]
    expect(links).toHaveLength(parts.length + 1)
    expect(links.slice(1).map((a) => a.textContent)).toEqual(parts)
    expect(links.at(-1)!.getAttribute('href')).toBe(`${base(app!.fx)}/f/${parts.map(encodeURIComponent).join('/')}`)
    expect(header()!.querySelector(`nav[aria-label="${t.manage.trail}"]`)).not.toBeNull()
    expect(links[0].className.split(' ')).toContain('min-h-11')
  })

  it('closes the menu as one is followed', async () => {
    await openMenu()
    await click(header()!.querySelector('a'))
    await settle(() => where() === `${base(app!.fx)}/f`, 'the top level')
    await settle(() => header() === null, 'the menu gone')
  })

  it('leaves the keys of the list to the list', async () => {
    await openMenu()
    await press(header()!.querySelector('a')!, 'ArrowDown')
    expect(document.querySelector('[role="option"][aria-selected="true"]')).toBeNull()
  })

  it('is not there from 768 px, where the bar has it', async () => {
    await openMenu(1024)
    expect(header()).toBeNull()
    expect(document.querySelector(`header nav[aria-label="${t.manage.trail}"]`)).not.toBeNull()
  })
})

describe('Search and New in the page’s menu', () => {
  const rows = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')]

  it('are the first two on a phone, which has no bar at the bottom of a document', async () => {
    await openMenu()
    expect(
      rows()
        .slice(0, 2)
        .map((r) => r.textContent),
    ).toEqual([navLabel('search'), navLabel('new')])
    await click(rows()[0]!)
    await settle(
      () => document.querySelector('[data-slot="search-dialog"], input[type="search"], [role="combobox"]') !== null,
      'the search',
    )
  })

  it('open the quick note', async () => {
    await openMenu()
    await click(rows()[1]!)
    await settle(
      () => (document.querySelector('[role="dialog"]')?.textContent ?? '').includes(t.nav.quickNote),
      'the note',
    )
  })

  it('dim New, and say why, where the space can only be read', async () => {
    await openMenu(undefined, (d) => void (d.spaces[0].info.role = 'viewer'))
    const row = rows()[1]!
    expect(row.getAttribute('aria-disabled')).toBe('true')
    expect(row.textContent).toContain(tnav.readOnly)
    expect(rows()[0]!.getAttribute('aria-disabled')).toBeNull()
  })

  it('are not there from 768 px', async () => {
    await openMenu(1024)
    expect(rows().map((r) => r.textContent)).not.toContain(navLabel('new'))
  })
})
