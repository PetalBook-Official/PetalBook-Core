// @vitest-environment jsdom
import { act } from 'react'
import type { Editor } from '@tiptap/core'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { forgetPlaces } from '@/lib/navPlaces'
import type { FixtureServer } from '@/api/fixtures/server'
import { typeText } from '@/markdown/testTyping'
import { click, installDomShims, settle } from '@/testing/harness'
import { openApp, type PhoneApp } from '@/testing/phoneApp'
import { t } from '@/i18n'

// Where the save state stands on a page (docs/design/editor-and-frontend.md, 8.3).

beforeAll(() => {
  installDomShims()
  // A toast is pressed like a card that can be swiped.
  Element.prototype.setPointerCapture ??= () => undefined
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect ??= () => new DOMRect()
})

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
    // The path keeps the width its current folder needs before the icon, so that the bar folds and nothing overlaps.
    expect(path.className.split(' ')).toContain('min-w-(--trail-min,0px)')
    // On the bar's last step the path gives way, so that the icon stays clear of the buttons.
    expect(path.className.split(' ')).toContain('fold-4:min-w-0')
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

describe('a version that was not made', () => {
  const editor = () => (document.querySelector('.pb-prose') as unknown as { editor: Editor }).editor
  const typed = (text: string) =>
    act(async () => {
      editor().commands.focus('end')
      typeText(editor(), text)
    })
  const save = () =>
    act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, cancelable: true }))
    })
  const messages = () =>
    [...document.querySelectorAll<HTMLElement>('[data-sonner-toast]')].filter((el) =>
      el.textContent!.includes(t.editor.save.versionLost),
    )
  const commits = () => app!.fx.requests.filter((r) => r.url.endsWith('/commit')).length
  // Saved, refused, and typed on.
  async function miss() {
    app = await openApp(page)
    await shown()
    app.fx.fail('POST', `/api/spaces/${app.space}/pages/${inFolder(app.fx).id}/commit`, 500, { code: 'internal' })
    await typed('甲')
    await save()
    await settle(() => commits() === 1, 'the refusal')
    await typed('乙')
    await settle(() => messages().length === 1, 'the message')
  }

  it('is said, in a region a screen reader hears, until it is tried again and made', async () => {
    await miss()
    expect(messages()[0].closest('[aria-live="polite"]')).not.toBeNull()
    app!.fx.clear()
    const again = [...messages()[0].querySelectorAll('button')].find((b) => b.textContent === t.editor.save.retry)!
    await click(again)
    await settle(() => icons()[0]!.dataset.icon === 'cloud-check' && messages().length === 0, 'the version')
    expect(commits()).toBe(2)
    const text = app!.fx.data.spaces[0].pages.find((p) => p.id === inFolder(app!.fx).id)
    expect(JSON.stringify(text)).toContain('甲乙')
  })

  it('makes room for the question of a conflict, and is back when the own text was kept', async () => {
    await miss()
    await settle(() => icons()[0]!.dataset.icon === 'cloud-check', 'the draft')
    const stored = app!.fx.data.spaces[0].drafts[inFolder(app!.fx).id]
    const path = `/api/spaces/${app!.space}/pages/${inFolder(app!.fx).id}/draft`
    const other = { baseRev: stored.baseRev, prev: stored.version, meta: stored.meta, body: '另一个窗口\n' }
    expect(app!.fx.call('PUT', path, other).status).toBe(200)
    await typed('丙')
    const keep = () => [...document.querySelectorAll('button')].find((b) => b.textContent === t.conflict.draftKeepMine)
    await settle(() => keep() !== undefined, 'the question')
    await settle(() => messages().length === 0, 'room for it')
    await click(keep())
    await settle(() => messages().length === 1, 'the message again')
    expect(commits()).toBe(1)
  })

  it('can be put away, and goes with the page', async () => {
    await miss()
    await click(messages()[0].querySelector('[data-close-button]'))
    await settle(() => messages().length === 0, 'the message gone')
    expect(commits()).toBe(1)
  })
})
