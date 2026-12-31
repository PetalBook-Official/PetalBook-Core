// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { EditorView } from '@codemirror/view'
import { sharedSpace } from '@/api/fixtures/data/model'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import PageEditor from '@/pages/PageEditor'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

// Side by side in a window that becomes too narrow for it: the pane the person was in is the one that stays, with its
// focus and its caret, and both are there again when it is wide. (Where the text then stands is measured in a browser.)

let wide = true
const watchers = new Set<(e: Event) => void>()
const makeWide = (now: boolean) =>
  act(async () => {
    wide = now
    for (const tell of [...watchers]) tell(new Event('change'))
  })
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
  localStorage.setItem('pb.editor.mode', 'split')
  wide = true
  watchers.clear()
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes('max-width: 767px') ? !wide : wide && query.includes('min-width: 768px')
    },
    media: query,
    addEventListener: (_: string, fn: (e: Event) => void) => void (query.includes('width') && watchers.add(fn)),
    removeEventListener: (_: string, fn: (e: Event) => void) => void watchers.delete(fn),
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

async function openSplit() {
  m = await mount(null, {
    signIn: true,
    fixtures: { mode: 'accounts' },
    entries: (fx) => {
      const space = sharedSpace(fx.data, 'owner').info.id
      const made = fx.on(space)('POST', '/pages', {
        folder: 'Notes',
        meta: { title: '并排' },
        body: '第一段\n\n第二段\n',
      })
      return [`/s/${space}/p/${(made.body as { id: string }).id}`]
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
  await settle(() => !!document.querySelector('.cm-content') && !!prose(), 'the two panes')
}
const source = () => document.querySelector<HTMLElement>('.cm-content')
const prose = () => document.querySelector<HTMLElement>('.pb-prose')
const richHidden = () => prose()!.closest('.hidden') !== null

describe('side by side in a window made narrow', () => {
  it('keeps the source when the person was in it, with its focus and caret, and has both again when wide', async () => {
    await openSplit()
    const text = source()!
    const view = EditorView.findFromDOM(text)!
    await act(async () => {
      view.focus()
      view.dispatch({ selection: { anchor: 6 } })
    })
    for (const now of [false, true, false]) await makeWide(now)
    expect(source()).toBe(text)
    expect(richHidden()).toBe(true)
    expect(document.activeElement).toBe(text)
    expect(view.state.selection.main.head).toBe(6)
    await makeWide(true)
    expect(source()).toBe(text)
    expect(richHidden()).toBe(false)
    expect(document.activeElement).toBe(text)
    expect(localStorage.getItem('pb.editor.mode')).toBe('split')
  })

  it('keeps the editor when the person was in it last, or in neither', async () => {
    await openSplit()
    await makeWide(false)
    expect(source()).toBeNull()
    expect(richHidden()).toBe(false)
    await makeWide(true)
    await settle(() => source() !== null, 'the source again')
    await act(async () => source()!.focus())
    await act(async () => prose()!.focus())
    await makeWide(false)
    expect(source()).toBeNull()
    expect(document.activeElement).toBe(prose())
  })

  it('keeps the editor after a stay in it alone, though the source was typed in before', async () => {
    await openSplit()
    await act(async () => source()!.focus())
    const choose = async (label: string) => {
      const button = [...document.querySelectorAll<HTMLElement>('button, [role="radio"]')].find(
        (b) => b.getAttribute('aria-label') === label || b.textContent === label,
      )
      await act(async () => button!.click())
    }
    await choose(t.modes.rich)
    await settle(() => source() === null, 'the editor alone')
    await choose(t.modes.split)
    await settle(() => source() !== null, 'the two panes')
    await makeWide(false)
    expect(source()).toBeNull()
    expect(richHidden()).toBe(false)
  })
})
