// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { EditorView } from '@codemirror/view'
import { sharedSpace } from '@/api/fixtures/data/model'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { click as menuClick } from '@/components/editor/pageTestKit'
import { byLabel, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { t } from '@/i18n'

// A save of the header alone (the cover, the icon) made beside an open editor: every view of the header the person can
// type into shows the saved keys before the next keystroke is read, so what is typed next and saved keeps them.

let wide = false
const realMatchMedia = window.matchMedia
beforeAll(() => {
  installDomShims()
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  }
  document.elementFromPoint ??= () => null
})
beforeEach(() => {
  localStorage.clear()
  wide = false
  window.matchMedia = ((query: string) => ({
    matches: wide && query.includes('min-width: 768px'),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia
})
let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  window.matchMedia = realMatchMedia
})

let space = ''
let pageId = ''
type Owner = (method: string, path: string, body?: unknown) => { status: number; body: any }
let owner: Owner

type View = 'source with header' | 'split with header' | 'source'

async function openPage(view: View, meta: Record<string, unknown> = {}) {
  localStorage.setItem('pb.editor.mode', view.startsWith('split') ? 'split' : 'source')
  wide = view.startsWith('split')
  m = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      space = sharedSpace(fx.data, 'owner').info.id
      owner = fx.on(space) as Owner
      pageId = owner('POST', '/pages', {
        folder: 'Notes',
        meta: { title: '头部', ...meta },
        body: '![湖](lake.jpg)\n\n开头\n',
      }).body.id
      return [`/s/${space}/p/${pageId}`]
    },
    routes: [
      {
        path: '/s/:space/p/:id',
        element: (
          <SidebarProvider>
            <QuickCaptureProvider>
              <FileOpsProvider>
                <PageEditor />
              </FileOpsProvider>
            </QuickCaptureProvider>
          </SidebarProvider>
        ),
      },
    ],
  })
  await settle(() => document.querySelector('.cm-content') !== null, 'the source view')
  if (view.endsWith('with header')) {
    await click(document.querySelector('[data-slot="source-header-toggle"]'))
    await settle(() => /title:\s*"?头部/.test(sourceText()), 'the header in the text')
  }
}

const sourceView = () => EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-editor')!)!
const sourceText = () => sourceView().state.doc.toString()
// A keystroke in the source view, at the end of the text.
const typeInSource = (text: string) =>
  act(async () => {
    const v = sourceView()
    v.dispatch({ changes: { from: v.state.doc.length, insert: text }, userEvent: 'input.type' })
  })
// A keystroke in the source view, replacing `from` with `to`.
const editSource = (from: string, to: string) =>
  act(async () => {
    const v = sourceView()
    const at = v.state.doc.toString().indexOf(from)
    if (at < 0) throw new Error(`not in the source: ${from}`)
    v.dispatch({ changes: { from: at, to: at + from.length, insert: to }, userEvent: 'input.type' })
  })
const fileOf = () => owner('GET', `/pages/${pageId}`).body as { meta: Record<string, unknown>; body: string }
const saveNow = () =>
  act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true }))
  })
const conflictShown = () => document.body.textContent?.includes(t.conflict.title) ?? false

const openMenu = async () => {
  await menuClick(byLabel(t.editor.more)!)
  await settle(() => document.querySelector('[data-slot="action-menu"]') !== null, 'the menu')
}
const menuItem = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="action-menu"] [role="option"]')].find(
    (o) => o.textContent?.trim() === label,
  ) ?? null

async function setCover() {
  await openMenu()
  await click(menuItem(t.cover.add))
  const dialog = () => document.querySelector<HTMLElement>('[data-slot="cover-dialog"]')
  await settle(() => dialog()?.querySelector('button[aria-pressed]') != null, 'the dialog with the page picture')
  await click(dialog()!.querySelector<HTMLButtonElement>('button[aria-pressed]'))
  await settle(() => fileOf().meta.cover === '/Notes/lake.jpg' && dialog() === null, 'the cover saved')
}

async function setIcon() {
  await openMenu()
  await click(menuItem(t.icons.menu))
  await settle(() => document.querySelector('[data-slot="icon-picker"]') !== null, 'the picker')
  await type(document.querySelector<HTMLInputElement>('[data-slot="icon-picker"] input[type="search"]')!, '日历')
  await click(document.querySelector('[data-slot="icon-picker"] [role="option"][title="calendar"]'))
  await click([...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === t.icons.save))
  await settle(
    () => fileOf().meta.icon === 'calendar' && document.querySelector('[data-slot="icon-picker"]') === null,
    'saved',
  )
}

const actions = {
  cover: { set: setCover, key: 'cover', value: '/Notes/lake.jpg', line: /^cover:\s*"?\/Notes\/lake\.jpg"?$/m },
  icon: { set: setIcon, key: 'icon', value: 'calendar', line: /^icon:\s*"?calendar"?$/m },
} as const

describe.each(['cover', 'icon'] as const)('the %s saved beside an open source view', (which) => {
  const a = actions[which]

  it.each(['source with header', 'split with header'] as const)(
    'in %s: the header text shows it at once, and typing and saving keeps it',
    async (view) => {
      await openPage(view)
      await a.set()
      // The header in the text is the saved one before anything more is typed.
      await settle(() => a.line.test(sourceText()), 'the saved key in the header text')
      await typeInSource('写')
      await saveNow()
      await settle(() => fileOf().body.includes('开头\n写') || fileOf().body.includes('开头写'), 'the typed text saved')
      expect(fileOf().meta[a.key]).toBe(a.value)
      expect(conflictShown()).toBe(false)
    },
  )

  it('in source without the header: typing and saving keeps it', async () => {
    await openPage('source')
    await a.set()
    await typeInSource('写')
    await saveNow()
    await settle(() => fileOf().body.includes('写'), 'the typed text saved')
    expect(fileOf().meta[a.key]).toBe(a.value)
    expect(conflictShown()).toBe(false)
  })

  it('a key changed in the header text and not saved stays the person’s, next to the saved one', async () => {
    await openPage('source with header', { mood: 'calm' })
    await editSource('mood: "calm"', 'mood: "bright"')
    await a.set()
    await settle(() => a.line.test(sourceText()), 'the saved key in the header text')
    expect(sourceText()).toMatch(/^mood:\s*"?bright"?$/m)
    await typeInSource('写')
    await saveNow()
    await settle(() => fileOf().body.includes('写'), 'the typed text saved')
    expect(fileOf().meta[a.key]).toBe(a.value)
    expect(fileOf().meta.mood).toBe('bright')
    expect(conflictShown()).toBe(false)
  })
})

describe('a header that does not read while the cover is saved', () => {
  it('keeps its text as typed, and once it reads again the cover is in it and in what is saved', async () => {
    await openPage('source with header')
    await editSource('title: "头部"', 'title: "头部')
    await setCover()
    expect(sourceText()).toContain('title: "头部\n')
    await editSource('title: "头部', 'title: "头部二"')
    await settle(() => actions.cover.line.test(sourceText()), 'the cover in the header text')
    await typeInSource('写')
    await saveNow()
    await settle(() => fileOf().body.includes('写'), 'the typed text saved')
    expect(fileOf().meta).toMatchObject({ title: '头部二', cover: '/Notes/lake.jpg' })
    expect(conflictShown()).toBe(false)
  })
})

describe('one key changed two ways', () => {
  it('the icon typed in the header and not saved, then another picked: a conflict, where the person chooses', async () => {
    await openPage('source with header', { icon: 'star' })
    await editSource('icon: "star"', 'icon: "sun"')
    await setIcon()
    await saveNow()
    await settle(() => conflictShown(), 'the conflict')
    // Neither was written over the other.
    expect(fileOf().meta.icon).toBe('calendar')
    expect(sourceText()).toMatch(/^icon:\s*"?sun"?$/m)
  })
})
