// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetPlaces } from '@/lib/navPlaces'
import type { FixtureServer } from '@/api/fixtures/server'
import { click, installDomShims, settle } from '@/testing/harness'
import { openApp, type PhoneApp } from '@/testing/phoneApp'
import { t } from '@/i18n'

// Where the save state stands on a page (docs/design/editor-and-frontend.md, 8.3).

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
  window.history.replaceState(null, '', '/')
})

const base = (fx: FixtureServer) => `/s/${fx.data.spaces[0].info.id}`
const inFolder = (fx: FixtureServer) => fx.data.spaces[0].pages.find((p) => p.folder !== '')!
const page = (fx: FixtureServer) => `${base(fx)}/p/${inFolder(fx).id}`
const icons = () => [...document.querySelectorAll<HTMLElement>('[data-slot="save-state"]')]
const shown = () => settle(() => icons().length > 0 && document.querySelector('.pb-title') !== null, 'the page')

describe('the save state of a page', () => {
  it('is in the capsule of the name on a phone, and not among the actions', async () => {
    app = await openApp(page)
    await shown()
    expect(icons()).toHaveLength(1)
    expect(icons()[0]!.closest('[data-slot="bar-page-title"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="bar-status"]')).toBeNull()
  })

  it('stands after the path from 768 px', async () => {
    app = await openApp(page, { width: 1024 })
    await shown()
    expect(icons()).toHaveLength(1)
    const path = document.querySelector(`header nav[aria-label="${t.manage.trail}"]`)!
    expect(path.compareDocumentPosition(icons()[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(icons()[0]!.closest('[data-slot="bar-title"]')).not.toBeNull()
    // The path keeps the width of its names' least widths before the icon, so that the bar folds and nothing overlaps.
    expect(path.className.split(' ')).toContain('not-last:min-w-min')
    // On the bar's last step the path gives way and is cut, so that the icon stays clear of the buttons.
    expect(path.className.split(' ')).toContain('fold-4:overflow-x-clip')
  })

  it('starts the actions of a peek', async () => {
    app = await openApp((fx) => `${base(fx)}/recent?peek=${inFolder(fx).id}`, { width: 1280 })
    await settle(() => document.querySelector('[data-slot="peek"] [data-slot="save-state"]') !== null, 'the peek')
    expect(icons()).toHaveLength(1)
    expect(icons()[0]!.closest('[data-slot="bar-actions"]')).not.toBeNull()
  })

  it('stays in the history', async () => {
    app = await openApp(page, { width: 1280 })
    await shown()
    await click(document.querySelector(`header button[aria-label="${t.history.open}"]`))
    await settle(() => document.querySelector(`header button[aria-label="${t.history.open}"]`) === null, 'the history')
    expect(icons()).toHaveLength(1)
  })
})
